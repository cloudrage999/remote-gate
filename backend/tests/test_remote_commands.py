"""The command history of remote terminals (infra/commands.py): what a person typed up to Enter, with their line editing applied,
never what they typed at a password prompt."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))
from infra.commands import CommandLog  # noqa: E402


def run(steps):
    out = []
    log = CommandLog(lambda line, edited: out.append((line, edited)))
    for kind, data in steps:
        (log.shown if kind == "o" else log.typed)(data)
    return out


def test_a_command_line_with_its_editing_applied():
    assert run([("o", b"ops@web:~$ "), ("i", b"ls -la\r")]) == [("ls -la", False)]
    assert run([("o", b"$ "), ("i", b"lx\x7fs\r")]) == [("ls", False)]                              # backspace
    assert run([("o", b"$ "), ("i", b"rm -rf /\x15echo ok\r")]) == [("echo ok", False)]               # Ctrl+U
    assert run([("o", b"$ "), ("i", b"cat a b\x17c\r")]) == [("cat a c", False)]                      # Ctrl+W
    assert run([("o", b"$ "), ("i", b"tail -f x"), ("i", b"\x03"), ("i", b"uptime\r")]) == [("uptime", False)]   # Ctrl+C drops the line


def test_history_and_completion_mark_the_line_as_edited():
    assert run([("o", b"$ "), ("i", b"\x1b[A\r")]) == []                          # only an arrow: nothing typed to keep
    assert run([("o", b"$ "), ("i", b"sys\t"), ("i", b"status\r")]) == [("sysstatus", True)]
    assert run([("o", b"$ "), ("i", b"git sta\x1b[Dtus\r")]) == [("git statu" "s", True)]


def test_nothing_typed_at_a_password_prompt_is_kept():
    assert run([("o", b"[sudo] password for ops: "), ("i", b"hunter2\r")]) == []
    assert run([("o", b"Enter passphrase for key '/home/ops/.ssh/id': "), ("i", b"s3cret\r")]) == []
    assert run([("o", b"Password: "), ("i", b"x\r"), ("o", b"\r\nops@web:~$ "), ("i", b"whoami\r")]) == [("whoami", False)]


def test_empty_lines_are_not_kept_and_long_lines_are_cut():
    assert run([("o", b"$ "), ("i", b"\r\r   \r")]) == []
    line = run([("o", b"$ "), ("i", b"x" * 5000 + b"\r")])[0][0]
    assert len(line) == 2000
