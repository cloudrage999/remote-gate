"""Session history and recordings: every remote session (terminal, Windows / VNC desktop, opening a server's files) is one row
in remote_sessions, from open to close, with who, which server, from where, how long, how it ended and, when recording is on,
its recording. Refused attempts are rows too (outcome "denied", with the reason), and sessions whose connection failed are
"failed". Everyone sees their own history (Remote Access > My activity); administrators see everyone's, the audit of every
remote action and policy change, and can export both as CSV (Remote Access > Administration).

Recordings
- Desktops: guacd writes the Guacamole protocol stream to RECORDINGS/<session id> (the browser replays it with the same
  client that draws live desktops).
- Terminals: the backend writes what the terminal SHOWED as asciicast v2 (RECORDINGS/terminal/<session id>.cast):
  output and window size changes with their times. Keystrokes are NOT recorded: passwords typed at a prompt are not echoed,
  so they never reach a recording.
Both are kept for `keep_recordings_days` (setting) and deleted after; the history rows stay.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, Response

from auth import get_current_user
from deps import require_admin
from . import api as A

log = logging.getLogger(__name__)
RECORDINGS = os.getenv("REMOTE_RECORDINGS", "/var/lib/guacd/recordings")
TERMINAL_DIR = os.path.join(RECORDINGS, "terminal")
MAX_CAST_BYTES = int(os.getenv("REMOTE_MAX_TERMINAL_RECORDING_MB", "200")) * 1024 * 1024

# the table is created with the other Infrastructure tables (store.SCHEMA)


def client_ip(ws) -> str:          # a WebSocket or a Request
    h = getattr(ws, "headers", None) or {}
    c = getattr(ws, "client", None)
    ip = h.get("x-real-ip") or (h.get("x-forwarded-for") or "").split(",")[0].strip() or (c.host if c else "")
    return str(ip)[:64]


async def opened(sess: str, user: Dict[str, Any], server: Dict[str, Any], protocol: str, ip: str, recording: str) -> None:
    try:
        await A.St().exec("INSERT INTO remote_sessions (id, user_id, username, server_id, server_name, host, protocol, client_ip, recording) "
                          "VALUES (:i, :u, :un, :s, :sn, :h, :p, :ip, :rec) ON CONFLICT (id) DO NOTHING",
                          i=sess, u=user.get("user_id"), un=(user.get("username") or "")[:64], s=server.get("id"), sn=(server.get("name") or "")[:80],
                          h=(server.get("host") or "")[:255], p=protocol, ip=ip, rec=recording)
    except Exception as e:                       # the history must never stop a session
        log.warning("session history: open not recorded: %s", e)


async def closed(sess: str, reason: str, bytes_out: int = 0, bytes_in: int = 0, outcome: str = "ok") -> None:
    """outcome: ok (it ran and was closed), ended (taken away: access removed, an administrator ended it, ...), failed (the
    connection itself did not work)."""
    try:
        await A.St().exec("UPDATE remote_sessions SET ended_at = now(), end_reason = :r, bytes_out = :o, bytes_in = :n, outcome = :oc "
                          "WHERE id = :i AND ended_at IS NULL",
                          i=sess, r=(reason or "")[:200], o=int(bytes_out), n=int(bytes_in), oc=outcome[:10])
    except Exception as e:
        log.warning("session history: close not recorded: %s", e)


async def denied(user: Dict[str, Any], sid: int, protocol: str, reason: str, ip: str = "") -> None:
    """A refused attempt (no grant for this kind of access, outside the allowed networks, sessions turned off, unknown server,
    host key not approved): one finished row, outcome "denied"."""
    import secrets
    try:
        srv = await A.St().server(sid) if A._store is not None else None
        await A.St().exec("INSERT INTO remote_sessions (id, user_id, username, server_id, server_name, host, protocol, client_ip, ended_at, end_reason, outcome) "
                          "VALUES (:i, :u, :un, :s, :sn, :h, :p, :ip, now(), :r, 'denied')",
                          i=secrets.token_hex(8), u=user.get("user_id"), un=(user.get("username") or "")[:64], s=sid if srv else None,
                          sn=((srv or {}).get("name") or f"server {sid}")[:80], h=((srv or {}).get("host") or "")[:255],
                          p=protocol[:10], ip=(ip or "")[:64], r=(reason or "")[:200])
    except Exception as e:
        log.warning("session history: refused attempt not recorded: %s", e)


class TerminalRecorder:
    """asciicast v2: a JSON header line, then one [seconds, "o", text] line per output chunk ([t, "r", "COLSxROWS"] on resize).
    Writes are buffered and flushed at most once a second; past MAX_CAST_BYTES the recording stops (the session goes on)."""

    def __init__(self, sess: str, cols: int, rows: int, title: str):
        self.path = os.path.join(TERMINAL_DIR, f"{sess}.cast")
        self.t0 = time.monotonic()
        self.size = 0
        self.buf: List[str] = []
        self.last_flush = 0.0
        self.ok = True
        try:
            os.makedirs(TERMINAL_DIR, exist_ok=True)
            self.f = open(self.path, "w", encoding="utf-8")
            self._line(json.dumps({"version": 2, "width": cols, "height": rows, "timestamp": int(time.time()), "title": title[:120]}))
        except OSError as e:
            log.warning("terminal recording not possible (%s): %s", self.path, e)
            self.ok = False

    def _line(self, s: str) -> None:
        self.buf.append(s + "\n")
        self.size += len(s) + 1
        if self.size > MAX_CAST_BYTES:
            self.buf.append(json.dumps([round(time.monotonic() - self.t0, 3), "o", "\r\n[recording stopped: size limit reached]\r\n"]) + "\n")
            self.close()
            return
        now = time.monotonic()
        if now - self.last_flush > 1:
            self.flush()
            self.last_flush = now

    def output(self, data: bytes) -> None:
        if self.ok:
            self._line(json.dumps([round(time.monotonic() - self.t0, 3), "o", data.decode("utf-8", "replace")]))

    def resize(self, cols: int, rows: int) -> None:
        if self.ok:
            self._line(json.dumps([round(time.monotonic() - self.t0, 3), "r", f"{cols}x{rows}"]))

    def flush(self) -> None:
        if self.ok and self.buf:
            try:
                self.f.write("".join(self.buf))
                self.f.flush()
            except OSError:
                self.ok = False
            self.buf = []

    def close(self) -> None:
        if self.ok:
            self.flush()
            try:
                self.f.close()
            except OSError:
                pass
            self.ok = False


def recording_file(sess: str, kind: str) -> Optional[str]:
    if not sess.isalnum():
        return None
    p = os.path.join(TERMINAL_DIR, f"{sess}.cast") if kind == "terminal" else os.path.join(RECORDINGS, sess) if kind == "desktop" else None
    return p if p and os.path.isfile(p) else None


async def prune_loop() -> None:
    """Deletes recordings past the retention (setting keep_recordings_days), hourly. Safe on every backend: deleting twice is harmless."""
    while True:
        try:
            days = int((await A.St().settings()).get("keep_recordings_days") or 30)
            rows = await A.St().all("SELECT id, recording FROM remote_sessions WHERE recording IN ('terminal', 'desktop') "
                                    "AND started_at < now() - make_interval(days => :d) LIMIT 1000", d=days)
            for r in rows:
                p = recording_file(r["id"], r["recording"])
                if p:
                    try:
                        os.remove(p)
                    except OSError:
                        continue
                await A.St().exec("UPDATE remote_sessions SET recording = 'deleted' WHERE id = :i", i=r["id"])
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.info("recording retention: %s", e)
        await asyncio.sleep(3600)


# ---- API -----------------------------------------------------------------------------------------------------------------------
router = APIRouter(prefix="/api/infra/access", tags=["remote sessions"])
mine_router = APIRouter(prefix="/api/remote", tags=["remote sessions"])
LABEL = {"ssh": "Terminal", "rdp": "Desktop", "vnc": "VNC desktop", "files": "Files"}


async def _history(user_id: Optional[int], server_id: Optional[int], protocol: Optional[str], outcome: Optional[str], q: str,
                   before: Optional[float], since: Optional[float], limit: int) -> List[Dict[str, Any]]:
    where, p = ["true"], {"lim": limit}
    if user_id is not None:
        where.append("user_id = :u"); p["u"] = user_id
    if server_id is not None:
        where.append("server_id = :s"); p["s"] = server_id
    if protocol:
        where.append("protocol = :p"); p["p"] = protocol
    if outcome:
        where.append("outcome = :oc"); p["oc"] = outcome
    if q:
        where.append("(username ILIKE :q OR server_name ILIKE :q OR host ILIKE :q OR client_ip ILIKE :q OR end_reason ILIKE :q)"); p["q"] = f"%{q}%"
    if before:
        where.append("started_at < to_timestamp(:b)"); p["b"] = before
    if since:
        where.append("started_at >= to_timestamp(:si)"); p["si"] = since
    rows = await A.St().all(f"SELECT *, EXTRACT(EPOCH FROM started_at) AS t0, EXTRACT(EPOCH FROM ended_at) AS t1 FROM remote_sessions "
                            f"WHERE {' AND '.join(where)} ORDER BY started_at DESC LIMIT :lim", **p)
    out = []
    for r in rows:
        rec = r["recording"]
        if rec in ("terminal", "desktop") and not recording_file(r["id"], rec):
            rec = "missing" if r["t1"] else rec            # finished but no file (gateway could not write it); open: still being written
        out.append({"id": r["id"], "user_id": r["user_id"], "username": r["username"], "server_id": r["server_id"], "server": r["server_name"],
                    "host": r.get("host") or "", "protocol": r["protocol"], "client_ip": r["client_ip"], "started": float(r["t0"]),
                    "ended": float(r["t1"]) if r["t1"] else None, "end_reason": r["end_reason"], "outcome": r.get("outcome") or "ok",
                    "bytes_out": r["bytes_out"], "bytes_in": r["bytes_in"], "recording": rec})
    return out


async def _week(user_id: Optional[int] = None) -> Dict[str, float]:
    who = "AND user_id = :u" if user_id is not None else ""
    agg = await A.St().one("SELECT count(*) FILTER (WHERE outcome <> 'denied') AS n, count(DISTINCT user_id) AS people, "
                           "COALESCE(sum(EXTRACT(EPOCH FROM (COALESCE(ended_at, now()) - started_at))) FILTER (WHERE outcome <> 'denied'), 0) AS secs, "
                           "count(*) FILTER (WHERE recording IN ('terminal', 'desktop')) AS recorded, "
                           "count(*) FILTER (WHERE outcome = 'denied') AS denied, count(*) FILTER (WHERE outcome = 'failed') AS failed, "
                           "count(DISTINCT server_id) AS servers "
                           f"FROM remote_sessions WHERE started_at > now() - interval '7 days' {who}", **({"u": user_id} if user_id is not None else {}))
    return {k: float(v or 0) for k, v in (agg or {}).items()}


def _csv(rows: List[Dict[str, Any]], cols: List[tuple], name: str) -> Response:
    import csv, io
    from datetime import datetime, timezone
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([h for h, _ in cols])
    for r in rows:
        w.writerow([f(r) for _, f in cols])
    return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}-{datetime.now(timezone.utc):%Y%m%d-%H%M}.csv"', "Cache-Control": "no-store"})


def _ts(t) -> str:
    from datetime import datetime, timezone
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC") if t else ""


SESSION_CSV = [("Started", lambda r: _ts(r["started"])), ("Ended", lambda r: _ts(r["ended"])),
               ("Duration (s)", lambda r: int((r["ended"] or time.time()) - r["started"]) if r["outcome"] != "denied" else 0),
               ("Person", lambda r: r["username"]), ("Server", lambda r: r["server"]), ("Address", lambda r: r["host"]),
               ("Kind", lambda r: LABEL.get(r["protocol"], r["protocol"])), ("Outcome", lambda r: r["outcome"]),
               ("Ended because / refused because", lambda r: r["end_reason"]), ("From", lambda r: r["client_ip"]),
               ("Sent to server (bytes)", lambda r: r["bytes_in"]), ("Received (bytes)", lambda r: r["bytes_out"]), ("Recording", lambda r: r["recording"])]


@router.get("/history")
async def history(user=Depends(require_admin), user_id: Optional[int] = None, server_id: Optional[int] = None,
                  protocol: Optional[str] = Query(None, pattern="^(ssh|rdp|vnc|files)$"), outcome: Optional[str] = Query(None, pattern="^(ok|ended|failed|denied)$"),
                  q: str = Query("", max_length=80), before: Optional[float] = None, since: Optional[float] = None,
                  limit: int = Query(100, ge=1, le=5000), format: str = Query("json", pattern="^(json|csv)$")):
    rows = await _history(user_id, server_id, protocol, outcome, q, before, since, limit)
    if format == "csv":
        A.audit(user, "remote_history_exported", f"{len(rows)} sessions", "info")
        return _csv(rows, SESSION_CSV, "remote-sessions")
    return {"sessions": rows, "week": await _week()}


@mine_router.get("/history")
async def my_history(user=Depends(get_current_user), outcome: Optional[str] = Query(None, pattern="^(ok|ended|failed|denied)$"),
                     before: Optional[float] = None, limit: int = Query(100, ge=1, le=2000), format: str = Query("json", pattern="^(json|csv)$")):
    """Your own sessions and attempts (everyone): Remote Access > My activity."""
    rows = await _history(int(user["user_id"]), None, None, outcome, "", before, None, limit)
    for r in rows:
        r.pop("recording", None)
    if format == "csv":
        return _csv(rows, [c for c in SESSION_CSV if c[0] != "Recording"], "my-remote-sessions")
    return {"sessions": rows, "week": await _week(int(user["user_id"]))}


# what the audit of Remote Access covers: sessions, refusals, file actions during sessions, and every administrator change to
# servers, grants, networks and settings
AUDIT_LIKE = ("remote_%", "infra_server_%", "infra_host_key_%", "infra_settings")


async def _audit_rows(user_id: Optional[int], q: str, kind: str, since: Optional[float], before: Optional[float], limit: int) -> List[Dict[str, Any]]:
    from sqlalchemy import text
    from database import AsyncSessionLocal
    where = ["(" + " OR ".join(f"event_type LIKE :l{i}" for i in range(len(AUDIT_LIKE))) + ")"]
    p: Dict[str, Any] = {f"l{i}": v for i, v in enumerate(AUDIT_LIKE)}
    p["lim"] = limit
    if user_id is not None:
        where.append("user_id = :u"); p["u"] = user_id
    if q:
        where.append("(username ILIKE :q OR detail ILIKE :q OR event_type ILIKE :q)"); p["q"] = f"%{q}%"
    if kind == "sessions":
        where.append("event_type IN ('remote_session_open', 'remote_session_close', 'remote_session_ended', 'remote_session_denied', 'remote_session_failed', 'remote_session_end_requested')")
    elif kind == "files":
        where.append("(event_type LIKE 'remote_file_%' OR event_type = 'remote_recording_viewed')")
    elif kind == "policy":
        where.append("(event_type LIKE 'remote_access_%' OR event_type LIKE 'infra_%' OR event_type = 'remote_history_exported')")
    elif kind == "denied":
        where.append("(event_type IN ('remote_session_denied', 'remote_session_failed') OR severity = 'error')")
    if since:
        where.append("created_at >= to_timestamp(:si)"); p["si"] = since
    if before:
        where.append("created_at < to_timestamp(:b)"); p["b"] = before
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(text(f"SELECT id, user_id, username, event_type, severity, detail, ip_address, EXTRACT(EPOCH FROM created_at) AS t "
                                      f"FROM audit_log WHERE {' AND '.join(where)} ORDER BY created_at DESC LIMIT :lim"), p)).mappings().all()
    return [{"id": r["id"], "user_id": r["user_id"], "username": r["username"] or "", "event": r["event_type"], "severity": r["severity"] or "info",
             "detail": r["detail"] or "", "ip": r["ip_address"] or "", "at": float(r["t"])} for r in rows]


AUDIT_CSV = [("When", lambda r: _ts(r["at"])), ("Person", lambda r: r["username"]), ("Event", lambda r: r["event"]),
             ("Severity", lambda r: r["severity"]), ("Detail", lambda r: r["detail"]), ("From", lambda r: r["ip"])]


@router.get("/audit")
async def audit(user=Depends(require_admin), user_id: Optional[int] = None, q: str = Query("", max_length=80),
                kind: str = Query("all", pattern="^(all|sessions|files|policy|denied)$"), since: Optional[float] = None, before: Optional[float] = None,
                limit: int = Query(200, ge=1, le=10000), format: str = Query("json", pattern="^(json|csv)$")):
    """Everything that happened in Remote Access (administrators): sessions opened, closed, ended or refused, file actions
    during sessions, recordings viewed, and every change to servers, grants, networks and settings."""
    rows = await _audit_rows(user_id, q, kind, since, before, limit)
    if format == "csv":
        A.audit(user, "remote_history_exported", f"audit: {len(rows)} entries ({kind})", "info")
        return _csv(rows, AUDIT_CSV, "remote-access-audit")
    return {"events": rows}


@mine_router.get("/activity")
async def my_activity(user=Depends(get_current_user), limit: int = Query(100, ge=1, le=1000)):
    """Your own Remote Access actions (everyone): sessions, refusals and file actions."""
    rows = await _audit_rows(int(user["user_id"]), "", "all", None, None, limit)
    return {"events": [r for r in rows if r["event"].startswith("remote_")]}
@router.get("/sessions/{sess}/recording")
async def recording(sess: str, user=Depends(require_admin)):
    r = await A.St().one("SELECT * FROM remote_sessions WHERE id = :i", i=sess[:32])
    if not r or r["recording"] not in ("terminal", "desktop"):
        raise HTTPException(404, "No recording for this session")
    p = recording_file(sess, r["recording"])
    if not p:
        raise HTTPException(404, "The recording file is not there (deleted, or the gateway could not write it)")
    A.audit(user, "remote_recording_viewed", f"{r['protocol']} session of {r['username']} on {r['server_name']}", "warning")
    return FileResponse(p, media_type="text/plain; charset=utf-8", headers={"Cache-Control": "no-store", "X-Recording-Kind": r["recording"]})
