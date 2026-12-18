"""Session history and recordings: every remote session (terminal, Windows / VNC desktop) is one row in remote_sessions, from
open to close, with who, which server, from where, how long, how it ended and, when recording is on, its recording.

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
from fastapi.responses import FileResponse

from deps import require_admin
from . import api as A

log = logging.getLogger(__name__)
RECORDINGS = os.getenv("REMOTE_RECORDINGS", "/var/lib/guacd/recordings")
TERMINAL_DIR = os.path.join(RECORDINGS, "terminal")
MAX_CAST_BYTES = int(os.getenv("REMOTE_MAX_TERMINAL_RECORDING_MB", "200")) * 1024 * 1024

# the table is created with the other Infrastructure tables (store.SCHEMA)


def client_ip(ws) -> str:
    h = getattr(ws, "headers", None) or {}
    c = getattr(ws, "client", None)
    ip = h.get("x-real-ip") or (h.get("x-forwarded-for") or "").split(",")[0].strip() or (c.host if c else "")
    return str(ip)[:64]


async def opened(sess: str, user: Dict[str, Any], server: Dict[str, Any], protocol: str, ip: str, recording: str) -> None:
    try:
        await A.St().exec("INSERT INTO remote_sessions (id, user_id, username, server_id, server_name, protocol, client_ip, recording) "
                          "VALUES (:i, :u, :un, :s, :sn, :p, :ip, :rec) ON CONFLICT (id) DO NOTHING",
                          i=sess, u=user.get("user_id"), un=(user.get("username") or "")[:64], s=server.get("id"), sn=(server.get("name") or "")[:80],
                          p=protocol, ip=ip, rec=recording)
    except Exception as e:                       # the history must never stop a session
        log.warning("session history: open not recorded: %s", e)


async def closed(sess: str, reason: str, bytes_out: int = 0, bytes_in: int = 0) -> None:
    try:
        await A.St().exec("UPDATE remote_sessions SET ended_at = now(), end_reason = :r, bytes_out = :o, bytes_in = :n WHERE id = :i AND ended_at IS NULL",
                          i=sess, r=(reason or "")[:200], o=int(bytes_out), n=int(bytes_in))
    except Exception as e:
        log.warning("session history: close not recorded: %s", e)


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


# ---- API (administrators) ---------------------------------------------------------------------------------------------------------
router = APIRouter(prefix="/api/infra/access", tags=["remote sessions"])


@router.get("/history")
async def history(user=Depends(require_admin), user_id: Optional[int] = None, server_id: Optional[int] = None,
                  protocol: Optional[str] = Query(None, pattern="^(ssh|rdp|vnc)$"), q: str = Query("", max_length=80),
                  before: Optional[float] = None, limit: int = Query(100, ge=1, le=500)):
    where, p = ["true"], {"lim": limit}
    if user_id is not None:
        where.append("user_id = :u"); p["u"] = user_id
    if server_id is not None:
        where.append("server_id = :s"); p["s"] = server_id
    if protocol:
        where.append("protocol = :p"); p["p"] = protocol
    if q:
        where.append("(username ILIKE :q OR server_name ILIKE :q OR client_ip ILIKE :q)"); p["q"] = f"%{q}%"
    if before:
        where.append("started_at < to_timestamp(:b)"); p["b"] = before
    rows = await A.St().all(f"SELECT *, EXTRACT(EPOCH FROM started_at) AS t0, EXTRACT(EPOCH FROM ended_at) AS t1 FROM remote_sessions "
                            f"WHERE {' AND '.join(where)} ORDER BY started_at DESC LIMIT :lim", **p)
    out = []
    for r in rows:
        rec = r["recording"]
        if rec in ("terminal", "desktop") and not recording_file(r["id"], rec):
            rec = "missing" if r["t1"] else rec            # finished but no file (gateway could not write it); open: still being written
        out.append({"id": r["id"], "user_id": r["user_id"], "username": r["username"], "server_id": r["server_id"], "server": r["server_name"],
                    "protocol": r["protocol"], "client_ip": r["client_ip"], "started": float(r["t0"]), "ended": float(r["t1"]) if r["t1"] else None,
                    "end_reason": r["end_reason"], "bytes_out": r["bytes_out"], "bytes_in": r["bytes_in"], "recording": rec})
    agg = await A.St().one("SELECT count(*) AS n, count(DISTINCT user_id) AS people, "
                           "COALESCE(sum(EXTRACT(EPOCH FROM (COALESCE(ended_at, now()) - started_at))), 0) AS secs, "
                           "count(*) FILTER (WHERE recording IN ('terminal', 'desktop')) AS recorded "
                           "FROM remote_sessions WHERE started_at > now() - interval '7 days'")
    return {"sessions": out, "week": {k: float(v or 0) for k, v in (agg or {}).items()}}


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
