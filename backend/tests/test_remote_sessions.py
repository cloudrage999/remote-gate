"""Session recordings: the terminal recorder's file format and limits, and recording file lookup."""
import json

from infra import sessions as S


def _rec(tmp_path, monkeypatch, limit=None):
    monkeypatch.setattr(S, "TERMINAL_DIR", str(tmp_path / "terminal"))
    monkeypatch.setattr(S, "RECORDINGS", str(tmp_path))
    if limit:
        monkeypatch.setattr(S, "MAX_CAST_BYTES", limit)
    return S.TerminalRecorder("abc123", 100, 30, "dana on web-01")


def test_asciicast_header_output_and_resize(tmp_path, monkeypatch):
    r = _rec(tmp_path, monkeypatch)
    r.output(b"hello \xe2\x9c\x93\r\n")
    r.resize(120, 40)
    r.close()
    lines = (tmp_path / "terminal" / "abc123.cast").read_text().splitlines()
    head = json.loads(lines[0])
    assert head["version"] == 2 and head["width"] == 100 and head["height"] == 30 and head["title"] == "dana on web-01"
    ev = [json.loads(x) for x in lines[1:]]
    assert ev[0][1:] == ["o", "hello \u2713\r\n"] and ev[1][1:] == ["r", "120x40"]
    assert ev[0][0] <= ev[1][0]                          # times never go backwards


def test_invalid_utf8_does_not_break_the_recording(tmp_path, monkeypatch):
    r = _rec(tmp_path, monkeypatch)
    r.output(b"\xff\xfe broken")
    r.close()
    lines = (tmp_path / "terminal" / "abc123.cast").read_text().splitlines()
    assert "broken" in json.loads(lines[1])[2]


def test_size_limit_stops_recording_not_the_session(tmp_path, monkeypatch):
    r = _rec(tmp_path, monkeypatch, limit=2000)
    for _ in range(200):
        r.output(b"x" * 100)                              # keeps being called: must not raise after the stop
    text = (tmp_path / "terminal" / "abc123.cast").read_text()
    assert "recording stopped: size limit reached" in text
    assert len(text) < 4000


def test_unwritable_folder_only_disables_recording(tmp_path, monkeypatch):
    blocker = tmp_path / "terminal"
    blocker.write_text("a file where the folder should be")
    monkeypatch.setattr(S, "TERMINAL_DIR", str(blocker))
    r = S.TerminalRecorder("abc123", 80, 24, "t")
    r.output(b"still fine")                               # no exception: the session goes on
    r.close()
    assert r.ok is False


def test_recording_file_lookup_refuses_paths(tmp_path, monkeypatch):
    monkeypatch.setattr(S, "RECORDINGS", str(tmp_path))
    monkeypatch.setattr(S, "TERMINAL_DIR", str(tmp_path / "terminal"))
    (tmp_path / "terminal").mkdir()
    (tmp_path / "terminal" / "abc123.cast").write_text("{}")
    (tmp_path / "def456").write_text("desktop")
    assert S.recording_file("abc123", "terminal")
    assert S.recording_file("def456", "desktop")
    assert S.recording_file("../etc/passwd", "desktop") is None
    assert S.recording_file("abc123", "other") is None
    assert S.recording_file("missing0", "terminal") is None
