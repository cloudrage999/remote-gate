"""The command lines people type in remote terminals, kept as their history.

What is kept is what the person typed up to Enter, with the line editing they did (backspace, Ctrl+U, Ctrl+W) applied. A line
edited with the shell's own history or completion (arrow keys, Tab) cannot be rebuilt from the keys alone: it is kept as typed,
marked "edited". A line typed while the terminal showed a password or passphrase prompt is never kept, nor is anything typed
while the shell echoes nothing back (a secret being entered). Screen recordings (sessions.TerminalRecorder) stay what they were:
what the screen showed, never the keystrokes.
"""
from __future__ import annotations

import re
from typing import Any, Callable, Dict, List, Optional

MAX_LINE = 2000
SECRET_PROMPT = re.compile(rb"(pass(word|phrase|code)?|pin|secret|token|otp|verification code)[^\n]{0,40}[:?]\s*$", re.I)


class CommandLog:
    """Feed it what the person types (typed()) and what the terminal shows (shown()); it calls `emit(line, edited)` for each
    command line entered."""

    def __init__(self, emit: Callable[[str, bool], None]):
        self.emit = emit
        self.line: List[str] = []
        self.edited = False
        self.tail = b""              # the end of what the terminal showed last (to see a password prompt)
        self.secret = False
        self.esc = ""                # an escape sequence being typed (arrow keys ...)

    def shown(self, data: bytes) -> None:
        self.tail = (self.tail + data)[-200:]
        last = self.tail.rsplit(b"\n", 1)[-1]
        self.secret = bool(SECRET_PROMPT.search(re.sub(rb"\x1b\[[0-9;?]*[A-Za-z]", b"", last)))

    def typed(self, data: bytes) -> None:
        for ch in data.decode("utf-8", "replace"):
            if self.esc:
                self.esc += ch
                if len(self.esc) > 1 and (ch.isalpha() or ch == "~"):
                    if self.esc[-1] in "ABCD" or self.esc.endswith("~"):
                        self.edited = True          # arrows / Home / End / Delete: the shell edits the line
                    self.esc = ""
                continue
            if ch == "\x1b":
                self.esc = ch
            elif ch in "\r\n":
                self._enter()
            elif ch in "\x7f\x08":
                if self.line:
                    self.line.pop()
            elif ch == "\x15":                      # Ctrl+U
                self.line.clear()
            elif ch == "\x17":                      # Ctrl+W
                while self.line and self.line[-1] == " ":
                    self.line.pop()
                while self.line and self.line[-1] != " ":
                    self.line.pop()
            elif ch == "\x03":                      # Ctrl+C: the line is abandoned
                self.line.clear()
                self.edited = False
            elif ch == "\t" or ch == "\x12":        # completion, reverse search: the shell changes the line
                self.edited = True
            elif ch >= " " and len(self.line) < MAX_LINE:
                self.line.append(ch)

    def _enter(self) -> None:
        text = "".join(self.line).strip()
        secret = self.secret
        self.line.clear()
        edited, self.edited = self.edited, False
        if text and not secret:
            self.emit(text, edited)


async def save(store, session_id: str, user: Dict[str, Any], server: Dict[str, Any], line: str, edited: bool) -> None:
    await store.exec("INSERT INTO remote_commands (session_id, user_id, username, server_id, server_name, command, edited) "
                     "VALUES (:s, :u, :n, :sv, :sn, :c, :e)", s=session_id or "", u=user.get("user_id"), n=str(user.get("username") or "")[:64],
                     sv=server.get("id"), sn=str(server.get("name") or "")[:80], c=line[:MAX_LINE], e=edited)


async def history(store, user: Dict[str, Any], *, everybody: bool = False, user_id: Optional[int] = None, server_id: Optional[int] = None,
                  q: str = "", limit: int = 200, unique: bool = False) -> List[Dict[str, Any]]:
    """A person's own commands, newest first; an administrator may ask for everybody's (optionally one person's)."""
    where, p = [], {"lim": max(1, min(int(limit), 2000))}
    if not everybody:
        where.append("user_id = :me"); p["me"] = user.get("user_id")
    elif user_id is not None:
        where.append("user_id = :uid"); p["uid"] = int(user_id)
    if server_id is not None:
        where.append("server_id = :sid"); p["sid"] = int(server_id)
    if q:
        where.append("command ILIKE :q"); p["q"] = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    w = ("WHERE " + " AND ".join(where)) if where else ""
    if unique:        # the newest use of each distinct command (what Ctrl+Shift+R offers)
        sql = (f"SELECT DISTINCT ON (command) id, command, server_id, server_name, username, edited, at FROM remote_commands {w} "
               f"ORDER BY command, at DESC")
        rows = await store.all(f"SELECT * FROM ({sql}) x ORDER BY at DESC LIMIT :lim", **p)
    else:
        rows = await store.all(f"SELECT id, session_id, user_id, username, server_id, server_name, command, edited, at FROM remote_commands {w} "
                               f"ORDER BY at DESC LIMIT :lim", **p)
    for r in rows:
        r["at"] = r["at"].timestamp() if hasattr(r.get("at"), "timestamp") else r.get("at")
    return rows
