"""#2631: the patrol runner's report additions (poc/webgpu-zuerich/tools/patrol_shots.py) on their pure parts -- no
browser, no GPU. The envelope of one finding, the fingerprint (identical to the receiver's), new vs known against the
service's list, the flags (--report-service never carries the token, --loops) and the summary line. The Playwright
flow itself runs on the GPU browser (PW_CDP_ENDPOINT), as ever."""
import importlib.util
import json
import shutil
import subprocess
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


patrol_shots = load_module("patrol_shots", ROOT / "poc" / "webgpu-zuerich" / "tools" / "patrol_shots.py")
server = load_module("anomaly_server", ROOT / "tools" / "anomaly-receiver" / "server.py")

FINDING = {"kind": "floating", "id": 42, "x": 10.04, "z": -5.06, "value": 0.7, "text": "Haus schwebt",
           "key": "floating:42", "label": "Haus schwebt", "mode": "derived",
           "view": {"x": 33.5, "z": -30.12, "th": 1.204}}


def test_fingerprint_equals_the_services():
    for game, kind, identifier in [("zuerich", "floating", 42), ("zuerich", "road", "w123"),
                                    ("hochrhein", "house", "h1")]:
        assert patrol_shots.fingerprint(game, kind, identifier) == server.fingerprint(game, kind, identifier)
    assert patrol_shots.fingerprint("zuerich", "floating", 42) == "zuerich:floating:42"


def test_envelope_from_finding_is_the_services_shape():
    envelope = patrol_shots.envelope_from_finding("zuerich", FINDING, run="run-1", version="0.2.0")
    assert set(envelope) == {"game", "kind", "id", "value", "text", "pose", "repro", "version", "run", "source"}
    assert envelope["game"] == "zuerich" and envelope["kind"] == "floating" and envelope["id"] == 42
    assert envelope["value"] == 0.7 and envelope["text"] == "Haus schwebt"
    assert envelope["run"] == "run-1" and envelope["version"] == "0.2.0"
    assert envelope["source"] == "patrol"
    assert envelope["pose"]["x"] == 10.04 and envelope["pose"]["z"] == -5.06
    assert envelope["pose"]["heading"] == 1.204
    assert "png" not in envelope                                   # the runner's fallback never sends a PNG
    assert "?at=33.5,-30.1,1.2" in envelope["repro"], envelope["repro"]   # the view's pose, as reproLink rounds it
    assert server.validate_envelope(envelope) is None               # the receiver takes it as it is


def test_envelope_from_finding_without_a_view_still_validates():
    bare = {"kind": "road", "id": "w123", "x": -5, "z": 7.25, "value": -2, "text": "Strasse vs. Gelände"}
    envelope = patrol_shots.envelope_from_finding("zuerich", bare, run="run-1", version="")
    assert envelope["pose"]["x"] == -5 and envelope["pose"]["z"] == 7.25
    assert envelope["pose"]["heading"] is None
    assert server.validate_envelope(envelope) is None


def test_diff_known_splits_new_and_known():
    listed = [{"fingerprint": "zuerich:floating:42"}, {"fingerprint": "zuerich:road:w123"}]
    findings = [
        FINDING,
        {**FINDING, "kind": "road", "id": "w123", "key": "road:w123"},
        {**FINDING, "kind": "buried", "id": 7, "key": "buried:7"},
    ]
    new, known = patrol_shots.diff_known(findings, listed, "zuerich")
    assert [finding["id"] for finding in new] == [7]
    assert sorted(str(finding["id"]) for finding in known) == ["42", "w123"]


def test_summary_line_counts_kinds_new_known_route_and_completeness():
    line = patrol_shots.summary_line({"floating": 2, "road": 1}, new=2, known=1,
                                     reached_m=340, route_m=1200, completed=False)
    for part in ("floating 2", "road 1", "2 new, 1 known", "340 of 1200 m", "incomplete"):
        assert part in line, part
    done = patrol_shots.summary_line({}, new=0, known=0, reached_m=1200, route_m=1200, completed=True)
    assert done.endswith("complete")                              # and not a word about the budget


def test_parse_args_takes_loops_and_report_service():
    args = patrol_shots.parse_args(["--out", "out"])
    assert args.loops == 1 and args.report_service is None
    args = patrol_shots.parse_args(["--out", "out", "--loops", "3",
                                    "--report-service", "https://anomaly.home.freaxnx01.ch"])
    assert args.loops == 3 and args.report_service == "https://anomaly.home.freaxnx01.ch"


# --- #2633: the per-game table -- the runner drives the game itself with --game hochrhein --


def test_hochrhein_page_url_opens_the_game_not_the_poc():
    args = patrol_shots.parse_args(["--out", "o", "--game", "hochrhein", "--report-service", "https://anomaly.home.freaxnx01.ch"])
    url = patrol_shots.page_url("http://192.168.1.5:1234", args)
    assert url.startswith("http://192.168.1.5:1234/index.html?")
    assert "webgpu-zuerich" not in url and "reportservice=https%3A%2F%2F" in url and "token" not in url.lower()
    assert args.modes == ["drive"]


def test_zuerich_stays_the_default():
    args = patrol_shots.parse_args(["--out", "o"])
    assert args.game == "zuerich" and args.modes == list(patrol_shots.MODES)


def test_hochrhein_token_goes_to_its_own_storage_key():
    assert patrol_shots.GAMES["hochrhein"]["token_key"] == "anomaly-token"
    assert patrol_shots.GAMES["zuerich"]["token_key"] == "zuerich-report-token"


def test_hochrhein_cannot_beam_and_has_no_warp_or_webgpu():
    assert patrol_shots.GAMES["hochrhein"]["beam"] is False and patrol_shots.GAMES["zuerich"]["beam"] is True
    with pytest.raises(SystemExit):
        patrol_shots.parse_args(["--out", "o", "--game", "hochrhein", "--webgpu"])
    with pytest.raises(SystemExit):
        patrol_shots.parse_args(["--out", "o", "--game", "hochrhein", "--from-list", "funde.txt"])


def test_grid_is_a_hochrhein_option():
    assert patrol_shots.parse_args(["--out", "o"]).grid is False
    assert patrol_shots.parse_args(["--out", "o", "--game", "hochrhein", "--grid"]).grid is True
    with pytest.raises(SystemExit):
        patrol_shots.parse_args(["--out", "o", "--grid"])


def test_hochrhein_envelope_from_a_finding_without_a_view_is_valid():
    finding = {"kind": "roadGap", "id": "70,-19", "x": 1684.0, "z": -439.0, "value": 3.88, "key": "roadGap:70,-19"}
    envelope = patrol_shots.envelope_from_finding("hochrhein", finding, "run-1", "2.0.0", "https://h/")
    assert patrol_shots.fingerprint("hochrhein", "roadGap", "70,-19") == "hochrhein:roadGap:70,-19"
    assert server.validate_envelope(envelope) is None


def test_page_url_appends_the_report_service_but_never_a_token():
    args = patrol_shots.parse_args(["--out", "out", "--report-service",
                                    "https://anomaly.home.freaxnx01.ch:8443/anomaly"])
    url = patrol_shots.page_url("http://192.168.1.5:1234", args)
    assert "reportservice=" in url
    assert "reportservice=https%3A%2F%2Fanomaly.home.freaxnx01.ch%3A8443%2Fanomaly" in url
    assert "token" not in url.lower()                             # the token travels in localStorage, never the URL
    bare = patrol_shots.page_url("http://192.168.1.5:1234", patrol_shots.parse_args(["--out", "out"]))
    assert "reportservice" not in bare

def test_report_findings_posts_the_missing_ones_to_a_real_receiver(tmp_path, monkeypatch):
    """The fallback against the real receiver (tools/anomaly-receiver/server.py) on loopback: the envelopes pass its
    validation, the first run posts everything, the second nothing -- the service dedups on the fingerprint."""
    monkeypatch.setenv("ANOMALY_STORAGE", str(tmp_path))
    monkeypatch.delenv("ANOMALY_TOKEN", raising=False)
    monkeypatch.delenv("ANOMALY_GAMES", raising=False)
    httpd = server.make_server("127.0.0.1", 0)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        service = f"http://127.0.0.1:{httpd.server_address[1]}"
        findings = [FINDING, {**FINDING, "kind": "road", "id": "w123", "key": "road:w123"}]
        assert patrol_shots.report_findings(service, None, findings, "zuerich", "run-1", "0.2.0", "https://x/") == (2, 0, 2)
        listed = patrol_shots.service_get_reports(service, None, "zuerich")
        assert sorted(record["fingerprint"] for record in listed) == ["zuerich:floating:42", "zuerich:road:w123"]
        assert listed[0]["runs"] == ["run-1"]                       # the run id travelled along
        assert patrol_shots.report_findings(service, None, findings, "zuerich", "run-2", "0.2.0", "https://x/") == (0, 2, 0)
    finally:
        httpd.shutdown()


def test_report_findings_unreachable_service_answers_none():
    assert patrol_shots.report_findings("http://127.0.0.1:1", None, [FINDING], "zuerich", "run-1", "0.2.0") is None


def test_contact_sheets_withoutFfmpeg_makesPaddedPillowSheets(tmp_path, monkeypatch):
    """#2645: the Windows runners have no ffmpeg; the sheets are 4x4 tiles of 480x270, the last one padded black."""
    from PIL import Image
    monkeypatch.setenv("PATH", "")
    for number in range(1, 18):
        Image.new("RGB", (1920, 1080), (200, 30, 30)).save(tmp_path / f"finding-{number:03d}-road.png")
    assert patrol_shots.contact_sheets(tmp_path) == ["sheet-finding-01.jpg", "sheet-finding-02.jpg"]
    for name in ("sheet-finding-01.jpg", "sheet-finding-02.jpg"):
        with Image.open(tmp_path / name) as sheet:
            assert sheet.size == (1920, 1080)


def test_service_calls_dropedConnection_answerNoneNotException():
    """#2645: a server that dies mid-answer raises IncompleteRead (an HTTPException, no OSError)."""
    import socket
    listener = socket.create_server(("127.0.0.1", 0))

    def drop():
        for _ in range(2):
            connection, _address = listener.accept()
            connection.recv(1024)
            connection.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n[")
            connection.close()
    threading.Thread(target=drop, daemon=True).start()
    service = f"http://127.0.0.1:{listener.getsockname()[1]}"
    assert patrol_shots.service_get_reports(service, None, "zuerich") is None
    assert patrol_shots.service_post_report(service, None, {}) in (True, False)
    listener.close()


# --- #2660: resolve the PoC version from the release tag and serve it in version.js --

def _git_runner(listings):
    """A fake subprocess.run: answers `git tag --list` from `listings` in order, records every call."""
    calls = []

    def run(cmd, **kwargs):
        calls.append(cmd)
        if cmd[:3] == ["git", "tag", "--list"]:
            out = listings.pop(0)
            return subprocess.CompletedProcess(cmd, 0, stdout=out, stderr="")
        return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

    run.calls = calls
    return run


def test_latest_zuerich_version_picksHighestByVersionOrder():
    run = _git_runner(["zuerich-v0.8.1\nzuerich-v0.10.0\nzuerich-v0.9.0\n"])
    assert patrol_shots.latest_zuerich_version(run=run) == "0.10.0"


def test_latest_zuerich_version_noTags_fetchesOnceThenGivesNone():
    run = _git_runner(["", ""])
    assert patrol_shots.latest_zuerich_version(run=run) is None
    assert sum(1 for c in run.calls if c[:2] == ["git", "fetch"]) == 1


def test_latest_zuerich_version_gitFails_isNone():
    def run(cmd, **kwargs):
        raise OSError("no git")
    assert patrol_shots.latest_zuerich_version(run=run) is None


def test_version_js_validVersion_setsGlobal():
    assert patrol_shots.version_js("0.9.0") == 'window.GAME_VERSION = "0.9.0";\n'


def test_version_js_notSemver_isNone():
    assert patrol_shots.version_js('0.9.0"; alert(1); "') is None
    assert patrol_shots.version_js(None) is None


def _get(server, path):
    import urllib.request
    port = server.server_address[1]
    with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=5) as response:
        return response.status, response.headers.get("Content-Type"), response.read()


def test_make_handler_servesTheResolvedVersion_andTheRestFromDisk():
    import http.server
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0),
                                             patrol_shots.make_handler(directory=ROOT, version="0.9.0"))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        status, content_type, body = _get(server, "/poc/webgpu-zuerich/version.js")
        assert status == 200 and content_type == "text/javascript"
        assert body == b'window.GAME_VERSION = "0.9.0";\n'
        _, _, index = _get(server, "/poc/webgpu-zuerich/index.html")
        # bytes, not read_text(): Windows checks out CRLF and read_text would translate it, the server sends it raw
        assert index == (ROOT / "poc" / "webgpu-zuerich" / "index.html").read_bytes()
    finally:
        server.shutdown()


def test_make_handler_withoutVersion_servesTheCheckoutPlaceholder():
    import http.server
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0),
                                             patrol_shots.make_handler(directory=ROOT, version=None))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        _, _, body = _get(server, "/poc/webgpu-zuerich/version.js")
        assert body == (ROOT / "poc" / "webgpu-zuerich" / "version.js").read_bytes()
        assert b"0.0.0" in body
    finally:
        server.shutdown()


# --- #2794: an area without a route and black sessions -- pure parts and the exit codes, no browser ---------------------

def png_file(path, color):
    from PIL import Image
    Image.new("RGB", (320, 180), color).save(path)
    return path


def test_png_is_black_tellsBlackFromScene_andNeverRaises(tmp_path):
    pytest.importorskip("PIL")
    assert patrol_shots.png_is_black(png_file(tmp_path / "b.png", (0, 0, 0)))
    assert not patrol_shots.png_is_black(png_file(tmp_path / "s.png", (90, 120, 200)))
    (tmp_path / "x.png").write_bytes(b"not an image")
    assert not patrol_shots.png_is_black(tmp_path / "x.png")
    assert not patrol_shots.png_is_black(tmp_path / "missing.png")


def test_count_black_countsTheNamedShots(tmp_path):
    pytest.importorskip("PIL")
    png_file(tmp_path / "a.png", (0, 0, 0))
    png_file(tmp_path / "b.png", (90, 120, 200))
    png_file(tmp_path / "c.png", (1, 1, 1))
    assert patrol_shots.count_black(tmp_path, ["a.png", "b.png", "c.png"]) == 2


def test_black_session_needsMostShotsBlack():
    assert patrol_shots.black_session({"shots": 10, "black_shots": 9})
    assert patrol_shots.black_session({"shots": 10, "black_shots": 5})
    assert not patrol_shots.black_session({"shots": 10, "black_shots": 4})
    assert not patrol_shots.black_session({"shots": 0, "black_shots": 0})
    assert not patrol_shots.black_session({})


def test_exit_codes_areDistinct_andMatchTheTimersView():
    nightly = load_module("nightly_patrol_for_codes", ROOT / "tools" / "nightly-patrol" / "nightly_patrol.py")
    assert (patrol_shots.EXIT_NO_ROUTE, patrol_shots.EXIT_BLACK) == (nightly.NO_ROUTE_EXIT, nightly.BLACK_EXIT) == (4, 5)
    assert patrol_shots.EXIT_REFUSED == 3
    assert patrol_shots.BLACK_SHARE == nightly.BLACK_SHARE


class FakePage:
    def __init__(self, started):
        self.started = started

    def evaluate(self, script, *args):
        return self.started if "setFacadeMode" in script or "patrol.start" in script else None


class FakeContext:
    closed = False

    def close(self):
        self.closed = True


def test_patrol_mode_noRoute_raisesNoRoute_andClosesThePage(tmp_path, monkeypatch):
    context = FakeContext()
    monkeypatch.setattr(patrol_shots, "open_page", lambda browser, url, args: (context, FakePage(False), []))
    args = patrol_shots.parse_args(["--out", str(tmp_path), "--cx", "314", "--cz", "-891"])
    with pytest.raises(patrol_shots.NoRoute) as raised:
        patrol_shots.patrol_mode(None, "http://x", tmp_path / "photo", args, "photo")
    assert "no route from (314.0, -891.0)" in str(raised.value) and context.closed


class FinishedPage:
    """A page whose patrol has already ended; `trace` is what the trace expression answers, or raises."""

    def __init__(self, trace):
        self.trace = trace

    def evaluate(self, script, *args):
        if "__trace" in script:
            if isinstance(self.trace, Exception):
                raise self.trace
            return self.trace
        if "patrol" in script and "findings" in script:
            return {"running": False, "paused": False, "findings": [], "counts": {},
                    "progress": {"s": 0, "total": 100, "centre": [0, 0]}, "car": {"x": 0, "z": 0, "heading": 0}}
        return None


@pytest.mark.parametrize("game", ["zuerich", "hochrhein"])
def test_patrol_record_holds_the_trace(tmp_path, game):
    args = patrol_shots.parse_args(["--out", str(tmp_path), "--game", game])
    record = patrol_shots.patrol(FinishedPage([[[0, 0], [10, 0]]]), tmp_path, args)
    assert record["trace"] == [[[0, 0], [10, 0]]]


def test_patrol_record_traceFails_isEmpty_andTheRunReturns(tmp_path):
    args = patrol_shots.parse_args(["--out", str(tmp_path)])
    record = patrol_shots.patrol(FinishedPage(RuntimeError("page gone")), tmp_path, args)
    assert record["trace"] == [] and record["completed"] is True


def test_zuerich_position_readsTheCarPose_andIsNullWhilePaused():
    """The every-frame getter uses the light carPose(), never state(), which builds the whole fingerprint."""
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    script = """let paused = false;
      const window = { __poc: { patrol: { get paused() { return paused; } }, carPose: () => ({ x: 1, y: 2, z: 3, tile: null }),
                                state: () => { throw new Error('state() is too heavy for every frame'); } } };
      const position = %s;
      const driving = position(); paused = true;
      console.log(JSON.stringify([driving.x, driving.z, position()]));""" % patrol_shots.GAMES["zuerich"]["position"]
    done = subprocess.run(["node", "-e", script], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    assert json.loads(done.stdout) == [1, 3, None]


class UntraceablePage:
    """A page that refuses the injected script (a CSP, a missing file)."""

    def add_script_tag(self, path):
        raise RuntimeError("script blocked")


def test_start_trace_scriptRefused_logsAndReturns(capsys):
    patrol_shots.start_trace(UntraceablePage(), patrol_shots.GAMES["zuerich"])
    assert "trace not started: RuntimeError" in capsys.readouterr().out


@pytest.mark.parametrize("broken", ["position", "running"])
def test_trace_loop_throwingGetter_cutsAndKeepsRunning(broken):
    """The in-page loop in node: the getter throws on the first tick and once later; the loop goes on and cuts there."""
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    getters = {"position": "() => ({ x: at, z: 0 })", "running": "() => true"}
    getters[broken] = "() => { if (at === 0 || at === 30) throw new Error('not ready'); return %s; }" % (
        "{ x: at, z: 0 }" if broken == "position" else "true")
    loop = patrol_shots.TRACE_LOOP % (getters["position"], getters["running"])
    script = """const window = globalThis; let at = 0, next = null;
      globalThis.requestAnimationFrame = (tick) => { next = tick; };
      %s
      const create = window.patrolTrace.create;
      window.patrolTrace = { create: () => create({ jump: 40 }) };   // this test moves 10 m a tick: the loop is under test, not the jump
      (%s)();
      for (at = 10; at <= 50; at += 10) { const tick = next; next = null; tick(); }
      console.log(JSON.stringify(window.__trace.segments()));""" % (
        patrol_shots.TRACE_SCRIPT.read_text(encoding="utf-8"), loop)
    done = subprocess.run(["node", "-e", script], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    assert json.loads(done.stdout) == [[[10, 0], [20, 0]], [[40, 0], [50, 0]]]


def fake_main(monkeypatch, tmp_path, outcome):
    """main() with the browser, the server and the Playwright runtime replaced; `outcome` is what patrol_mode does."""
    class Playwright:
        def __enter__(self):
            return type("P", (), {"chromium": None})()

        def __exit__(self, *exc):
            return False

    class Browser:
        def close(self):
            pass

    monkeypatch.setattr(patrol_shots, "sync_playwright", Playwright)
    monkeypatch.setattr(patrol_shots, "open_browser", lambda p, endpoint: Browser())
    monkeypatch.setattr(patrol_shots, "serve", lambda endpoint: (type("H", (), {"shutdown": lambda self: None})(), "http://x"))
    monkeypatch.setattr(patrol_shots.gpu_browser, "resolve_endpoint", lambda env: (None, None))
    monkeypatch.setattr(patrol_shots, "patrol_mode", outcome)
    return patrol_shots.main(["--out", str(tmp_path), "--modes", "photo"])


def test_main_noRoute_exitsFour_notThree(tmp_path, monkeypatch):
    def outcome(*args):
        raise patrol_shots.NoRoute("the zuerich patrol found no route from (314.0, -891.0)")
    assert fake_main(monkeypatch, tmp_path, outcome) == 4


def test_main_softwareRenderer_stillExitsThree(tmp_path, monkeypatch):
    def outcome(*args):
        raise patrol_shots.Refused("software WebGL renderer")
    assert fake_main(monkeypatch, tmp_path, outcome) == 3


def test_main_blackSession_writesTheSummary_thenExitsFive(tmp_path, monkeypatch):
    record = {"mode": "photo", "counts": {}, "reached_m": 9, "route_m": 9, "completed": True, "seconds": 1, "shots": 10, "black_shots": 10}
    assert fake_main(monkeypatch, tmp_path, lambda *args: record) == 5
    summary = __import__("json").loads((tmp_path / "summary.json").read_text())
    assert summary["photo"]["black_shots"] == 10 and summary["photo"]["shots"] == 10


def test_main_cleanSession_exitsZero(tmp_path, monkeypatch):
    record = {"mode": "photo", "counts": {}, "reached_m": 9, "route_m": 9, "completed": True, "seconds": 1, "shots": 10, "black_shots": 0}
    assert fake_main(monkeypatch, tmp_path, lambda *args: record) == 0
