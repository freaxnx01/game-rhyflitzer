"""#2419: the Zürich anomaly report receiver (tools/anomaly-receiver/, Python stdlib only, dev only). The pure validators
and the CORS/token rules are unit-tested; the HTTP contract (one JSON envelope -> two stored files) runs against a real
ThreadingHTTPServer on port 0 with a temporary storage dir. No browser, no network beyond loopback.

#2631: the multi-game envelope (game, kind, id, ...), the fingerprint records under <storage>/<game>/ and their status
machine are tested the same way."""
import base64
import hashlib
import http.client
import json
import os
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote, urlsplit

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools" / "anomaly-receiver"))
import server  # noqa: E402  (the receiver under test; a dashed directory, so sys.path over a package)

STEM = "anomalie-zuerich-20261221-193005"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def png_bytes(size=1024):
    return PNG_MAGIC + os.urandom(size)


def report_dict(**over):
    report = {
        "kind": "zuerich-anomaly", "schema": 1, "savedAt": "2026-12-21T19:30:05+01:00",
        "position": {"x": 10.0, "z": -5.0, "y": 400.0, "E": 2683385, "N": 1247380, "lat": 47.37, "lon": 8.54},
        "heading": {"th": 0, "bearingDeg": 90},
        "camera": {"label": "Verfolgung", "position": [0, 0, 0], "direction": [0, 0, -1]},
        "look": {"time": "golden", "wet": False, "facade": "derived"},
        "tile": {"id": "0690504ff306", "pipelineVersion": "1", "built": "2026-12-07T10:18:24+00:00"},
        "build": {"gameVersion": "0.2.0", "poc": "webgpu-zuerich", "backend": "webgpu", "userAgent": "pytest"},
        "repro": "https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/?at=10,-5,0",
    }
    report.update(over)
    return report


def envelope(stem=STEM, png=None, report=None):
    return {"stem": stem, "png": base64.b64encode(png_bytes() if png is None else png).decode(), "report": report or report_dict()}


def new_envelope(**over):
    """The #2631 multi-game envelope: a finding plus pose, repro link and run facts, as the reporter posts it."""
    envelope_ = {
        "game": "zuerich", "kind": "floating", "id": 42, "value": 0.7, "text": "Haus schwebt",
        "pose": {"x": 10.0, "z": -5.0, "y": 402.0, "heading": 0.5,
                 "lv95": {"E": 2683385, "N": 1247380}, "wgs84": {"lat": 47.37, "lon": 8.54}},
        "repro": "?at=10,-5,0.5", "version": "0.2.0", "run": "run-1", "source": "patrol",
    }
    envelope_.update(over)
    return envelope_


def read_record(storage, fingerprint):
    """The stored record of a fingerprint, straight from the storage dir."""
    return json.loads(server.record_paths(storage, fingerprint)[0].read_text(encoding="utf-8"))


@pytest.fixture
def receiver(tmp_path, monkeypatch):
    monkeypatch.setenv("ANOMALY_STORAGE", str(tmp_path))
    monkeypatch.delenv("ANOMALY_TOKEN", raising=False)
    monkeypatch.delenv("ANOMALY_ORIGINS", raising=False)
    monkeypatch.delenv("ANOMALY_GAMES", raising=False)
    httpd = server.make_server("127.0.0.1", 0)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}", tmp_path
    httpd.shutdown()


def request(url, method="GET", body=None, headers=None):
    """(status, headers, body) of one request; an HTTP error is an answer, not an exception."""
    request_ = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(request_, timeout=10) as response:
            return response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read()


def post_report(base, body, content_type="application/json", authorization=None):
    headers = {"Content-Type": content_type}
    if authorization is not None:
        headers["Authorization"] = authorization
    data = json.dumps(body).encode("utf-8")
    return request(base + "/report", method="POST", body=data, headers=headers)


def get(base, path, authorization=None):
    headers = {} if authorization is None else {"Authorization": authorization}
    return request(base + path, headers=headers)


def post_json(base, path, body, authorization=None):
    headers = {"Content-Type": "application/json"}
    if authorization is not None:
        headers["Authorization"] = authorization
    return request(base + path, method="POST", body=json.dumps(body).encode("utf-8"), headers=headers)


def resolve(base, fp, body, authorization=None):
    """POST /reports/<fp>/resolution, the fingerprint percent-encoded in the path."""
    return post_json(base, f"/reports/{quote(fp)}/resolution", body, authorization)


def test_validate_stem_rejects_bad_names():
    assert server.validate_stem(STEM) is None
    for bad in ["", "../x", "anomalie-zuerich-20261221-1930", "anomalie-zuerich-202612219-193005",
                "other-zuerich-20261221-193005", "anomalie-zuerich-20261221-193005.png"]:
        assert server.validate_stem(bad) is not None, bad


def test_validate_png_rejects_broken_payloads():
    assert server.validate_png(base64.b64encode(png_bytes()).decode("ascii")) is None
    assert server.validate_png("not base64 !!") is not None          # not base64 at all
    assert server.validate_png(base64.b64encode(b"GIF89a" + os.urandom(256)).decode("ascii")) is not None   # wrong magic
    over = base64.b64encode(png_bytes(6 * 1024 * 1024 + 1)).decode("ascii")
    assert server.validate_png(over) is not None                       # over 6 MiB


def test_validate_report_rejects_broken_sheets():
    assert server.validate_report(report_dict()) is None
    assert server.validate_report(report_dict(kind="other")) is not None
    assert server.validate_report(report_dict(schema=2)) is not None
    nan = report_dict()
    nan["position"]["x"] = float("nan")
    assert server.validate_report(nan) is not None                    # NaN is not a finite number
    without_repro = {key: value for key, value in report_dict().items() if key != "repro"}
    assert server.validate_report(without_repro) is not None
    assert server.validate_report(report_dict(userAgent="x" * 70000)) is not None   # over 64 KiB


def test_origin_allowed():
    assert server.origin_allowed("https://rhyflitzer.ch")
    assert server.origin_allowed("https://github.freaxnx01.ch")
    assert server.origin_allowed("https://freax.games")   # the game's home since github.freaxnx01.ch redirects there
    assert server.origin_allowed("http://localhost:8000")
    assert server.origin_allowed("http://127.0.0.1:3456")
    assert not server.origin_allowed("https://evil.example")
    assert not server.origin_allowed("http://localhost.evil.example")
    assert not server.origin_allowed("")


def test_origin_allowed_reads_extra_origins(monkeypatch):
    monkeypatch.setenv("ANOMALY_ORIGINS", "https://dev.example, https://other.example")
    assert server.origin_allowed("https://dev.example")
    assert server.origin_allowed("https://other.example")
    assert not server.origin_allowed("https://evil.example")


def test_origin_allowed_port_wildcard(monkeypatch):
    monkeypatch.setenv("ANOMALY_ORIGINS", "http://192.168.1.108:*")
    assert server.origin_allowed("http://192.168.1.108:37497")
    assert server.origin_allowed("http://192.168.1.108:80")
    assert not server.origin_allowed("http://192.168.1.109:37497")
    assert not server.origin_allowed("https://192.168.1.108:37497")      # scheme must match
    assert not server.origin_allowed("http://192.168.1.108.evil.example:37497")
    assert not server.origin_allowed("http://192.168.1.108:abc")


def test_origin_allowed_wildcards_fail_closed(monkeypatch):
    monkeypatch.setenv("ANOMALY_ORIGINS", "*, http://*:*, http://*.example:*, http://:*")
    assert not server.origin_allowed("https://evil.example")
    assert not server.origin_allowed("http://anything.example:8000")
    assert not server.origin_allowed("http://10.0.0.1:8000")


def test_check_token_open_when_unset():
    assert server.check_token(None, None) is True
    assert server.check_token("Bearer anything", None) is True
    assert server.check_token(None, "secret") is False
    assert server.check_token("Bearer wrong", "secret") is False
    assert server.check_token("secret", "secret") is False            # the Bearer scheme is required
    assert server.check_token("Bearer secret", "secret") is True


def test_health_answers_ok(receiver):
    base, _ = receiver
    status, headers, body = request(base + "/health")
    assert status == 200
    assert json.loads(body) == {"ok": True}


def test_report_stores_the_pair_once(receiver):
    base, storage = receiver
    status, headers, body = post_report(base, envelope())
    assert status == 201, body
    assert json.loads(body) == {"stem": STEM}
    png_file, json_file = storage / f"{STEM}.png", storage / f"{STEM}.json"
    assert png_file.read_bytes()[:8] == PNG_MAGIC
    saved = json.loads(json_file.read_text(encoding="utf-8"))
    assert saved["kind"] == "zuerich-anomaly" and saved["repro"].startswith("https://")
    # the same stem again (a double press in one second): refused, nothing overwritten
    status, _, body = post_report(base, envelope())
    assert status == 409, body
    assert png_file.read_bytes()[:8] == PNG_MAGIC


def test_report_rejects_a_broken_body(receiver):
    base, _ = receiver
    status, _, body = post_report(base, envelope(stem="../evil"))
    assert status == 400, body
    nan = report_dict()
    nan["position"]["x"] = float("nan")
    status, _, body = post_report(base, envelope(report=nan))
    assert status == 400, body


def test_report_rejects_a_wrong_content_type(receiver):
    base, _ = receiver
    status, _, body = post_report(base, envelope(), content_type="text/plain")
    assert status == 415, body


def test_report_rejects_a_bad_token(receiver, monkeypatch):
    base, _ = receiver
    monkeypatch.setenv("ANOMALY_TOKEN", "secret")
    status, _, body = post_report(base, envelope())                  # no Authorization header
    assert status == 401, body
    status, _, body = post_report(base, envelope(), authorization="Bearer wrong")
    assert status == 401, body
    status, _, body = post_report(base, envelope(), authorization="Bearer secret")
    assert status == 201, body


def test_report_rejects_an_oversized_body(receiver):
    base, storage = receiver
    try:
        status, _, body = post_report(base, envelope(png=png_bytes(7 * 1024 * 1024)))   # over 8 MiB as base64
    except (ConnectionError, urllib.error.URLError):   # BrokenPipe, Reset, and Windows' Aborted (WinError 10053)
        status = 413   # refused from the header before the body was read: the sender may see the closed connection first
    assert status == 413
    assert list(storage.iterdir()) == []


def test_options_preflight_sets_cors_only_for_allowed_origins(receiver):
    base, _ = receiver
    for origin, allowed in [("https://rhyflitzer.ch", True), ("http://localhost:8000", True), ("https://evil.example", False)]:
        status, headers, _ = request(base + "/report", method="OPTIONS",
                                     headers={"Origin": origin, "Access-Control-Request-Method": "POST"})
        assert status == 204, (origin, status)
        assert ("Access-Control-Allow-Origin" in headers) == allowed, origin
        assert ("Access-Control-Allow-Private-Network" in headers) == allowed, origin
        if allowed:
            assert headers["Access-Control-Allow-Origin"] == origin
            assert headers["Access-Control-Allow-Headers"] == "Authorization, Content-Type"


def test_report_refuses_an_oversized_content_length_before_reading_the_body(receiver):
    """The size limit is enforced from Content-Length alone: the headers claim 9 MiB, no body byte follows, and the
    answer is a 413 at once instead of a read that waits for (or swallows) the body."""
    import socket
    base, _ = receiver
    port = int(base.rsplit(":", 1)[1])
    with socket.create_connection(("127.0.0.1", port), timeout=3) as sock:
        sock.sendall(b"POST /report HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
                     b"Content-Length: " + str(9 * 1024 * 1024).encode() + b"\r\n\r\n")
        assert sock.recv(64).startswith(b"HTTP/1.0 413")   # a timeout here means the server waits for the body


def test_stem_accepts_ascii_digits_only():
    assert server.validate_stem("anomalie-zuerich-١٢٣٤٥٦٧٨-١٢٣٤٥٦") is not None


def test_report_answers_deeply_nested_json_with_400(receiver):
    base, _ = receiver
    status, _, body = request(base + "/report", method="POST", body=(b"[" * 200000 + b"]" * 200000),
                              headers={"Content-Type": "application/json"})
    assert status == 400, body


# --- #2631: the multi-game envelope, the games config and the fingerprint records ---


def test_fingerprint_is_game_kind_id():
    assert server.fingerprint("zuerich", "floating", 42) == "zuerich:floating:42"
    assert server.fingerprint("hochrhein", "house", "w123") == "hochrhein:house:w123"


def test_record_paths_hash_the_fingerprint(tmp_path):
    json_path, png_path = server.record_paths(tmp_path, "zuerich:floating:42")
    digest = hashlib.sha1(b"zuerich:floating:42").hexdigest()[:16]
    assert json_path == tmp_path / "zuerich" / f"zuerich--{digest}.json"
    assert png_path == tmp_path / "zuerich" / f"zuerich--{digest}.png"


def test_games_default_has_zuerich_and_hochrhein():
    games = server.games()
    assert games["zuerich"] == {"repo": "freaxnx01/game-rhyflitzer", "label": "game:zuerich"}
    assert games["hochrhein"] == {"repo": "freaxnx01/game-rhyflitzer", "label": "game:hochrhein"}


def test_games_reads_the_anomaly_games_file(tmp_path, monkeypatch):
    config = tmp_path / "games.json"
    config.write_text(json.dumps({
        "zuerich": {"repo": "freaxnx01/game-rhyflitzer", "label": "game:zuerich"},
        "basel": {"repo": "freaxnx01/game-basel", "label": "game:basel"},
    }), encoding="utf-8")
    monkeypatch.setenv("ANOMALY_GAMES", str(config))
    games = server.games()
    assert set(games) == {"zuerich", "basel"}
    assert games["basel"] == {"repo": "freaxnx01/game-basel", "label": "game:basel"}


def test_report_new_envelope_creates_an_open_record(receiver):
    base, storage = receiver
    status, _, body = post_report(base, new_envelope())
    assert status == 201, body
    assert json.loads(body) == {"fingerprint": "zuerich:floating:42", "new": True, "status": "open"}
    record = read_record(storage, "zuerich:floating:42")
    assert record["game"] == "zuerich" and record["kind"] == "floating" and record["id"] == 42
    assert record["status"] == "open" and record["seen"] == 1 and record["runs"] == ["run-1"]
    assert record["pose"]["x"] == 10.0 and record["pose"]["z"] == -5.0
    assert record["repro"] == "?at=10,-5,0.5" and record["version"] == "0.2.0"
    assert record["png"] is None and record["resolution"] is None
    assert record["first_seen"] == record["last_seen"]


def test_report_repeat_sighting_takes_the_latest_evidence(receiver):
    base, storage = receiver
    first, second = PNG_MAGIC + b"one", PNG_MAGIC + b"two"
    status, _, body = post_report(base, new_envelope(png=base64.b64encode(first).decode()))
    assert status == 201, body
    json_path, png_path = server.record_paths(storage, "zuerich:floating:42")
    assert png_path.read_bytes() == first
    assert read_record(storage, "zuerich:floating:42")["png"] == png_path.name
    first_seen = read_record(storage, "zuerich:floating:42")["first_seen"]
    # a repeat sighting is not new: seen/last_seen/runs bump, and the newer evidence replaces the old one --
    # a fixed patrol camera or link must reach the records the service already holds
    later = new_envelope(png=base64.b64encode(second).decode(), run="run-2")
    later.update(value=0.9, text="later text", pose={"x": 11.0, "z": -6.0, "heading": 1.0}, repro="?at=11,-6,1", version="0.3.0")
    status, _, body = post_report(base, later)
    assert status == 200, body
    assert json.loads(body) == {"fingerprint": "zuerich:floating:42", "new": False, "status": "open"}
    record = read_record(storage, "zuerich:floating:42")
    assert record["seen"] == 2 and record["runs"] == ["run-1", "run-2"]
    assert record["first_seen"] == first_seen and record["last_seen"] >= first_seen
    assert png_path.read_bytes() == second
    assert record["value"] == 0.9 and record["text"] == "later text"
    assert record["pose"]["x"] == 11.0 and record["repro"] == "?at=11,-6,1" and record["version"] == "0.3.0"


def test_report_repeat_sighting_without_a_png_keeps_the_stored_one(receiver):
    base, storage = receiver
    status, _, body = post_report(base, new_envelope(png=base64.b64encode(PNG_MAGIC + b"one").decode()))
    assert status == 201, body
    status, _, body = post_report(base, new_envelope(run="run-2"))
    assert status == 200, body
    _, png_path = server.record_paths(storage, "zuerich:floating:42")
    assert png_path.read_bytes() == PNG_MAGIC + b"one"
    assert read_record(storage, "zuerich:floating:42")["png"] == png_path.name


def test_report_new_envelope_without_a_png_stores_a_later_one(receiver):
    base, storage = receiver
    status, _, body = post_report(base, new_envelope())
    assert status == 201, body
    later = base64.b64encode(PNG_MAGIC + b"late").decode()
    status, _, body = post_report(base, new_envelope(png=later))
    assert status == 200, body
    _, png_path = server.record_paths(storage, "zuerich:floating:42")
    assert png_path.read_bytes() == PNG_MAGIC + b"late"
    assert read_record(storage, "zuerich:floating:42")["png"] == png_path.name


def test_report_rejects_an_unknown_game(receiver):
    base, storage = receiver
    status, _, body = post_report(base, new_envelope(game="basel"))
    assert status == 400, body
    assert list(storage.iterdir()) == []


def test_report_rejects_a_missing_kind_or_id(receiver):
    base, storage = receiver
    for over in ({"kind": None}, {"kind": ""}, {"id": None}):
        status, _, body = post_report(base, new_envelope(**over))
        assert status == 400, body
    assert list(storage.iterdir()) == []


def test_report_rejects_a_nonfinite_pose(receiver):
    base, storage = receiver
    for bad in ({"x": float("nan")}, {"z": float("inf")}, {"x": None, "z": None}):
        pose = {**new_envelope()["pose"], **bad}
        status, _, body = post_report(base, new_envelope(pose=pose))
        assert status == 400, body
    assert list(storage.iterdir()) == []


def test_report_old_envelope_still_works_and_maps_to_a_manual_record(receiver):
    base, storage = receiver
    status, _, body = post_report(base, envelope())
    assert status == 201, body
    assert json.loads(body) == {"stem": STEM}                       # the old answer, unchanged
    assert (storage / f"{STEM}.png").exists() and (storage / f"{STEM}.json").exists()   # the old pair
    fingerprint = f"zuerich:manual:{STEM}"
    record = read_record(storage, fingerprint)
    assert record["kind"] == "manual" and record["id"] == STEM and record["status"] == "open"
    assert record["source"] == "manual" and record["pose"]["x"] == 10.0 and record["pose"]["y"] == 400.0
    assert record["repro"].startswith("https://") and record["version"] == "0.2.0"
    assert record["png"] is not None
    # the old contract keeps its 409 for the same stem, and the record keeps its first sighting
    status, _, body = post_report(base, envelope())
    assert status == 409, body
    assert read_record(storage, fingerprint)["seen"] == 1


# --- #2631 Task 2: the status machine, the GET endpoints and the resolution ---


RESOLUTION = {"cause": "Der Kachel-Mesh liess die Ecke weg.", "fix": "Die Ecke ist Teil des Mesh.",
              "link": "https://github.freaxnx01.ch/game-rhyflitzer/pull/1234", "status": "in-progress"}


def test_reports_list_filters_by_status_and_game(receiver):
    base, _ = receiver
    post_report(base, new_envelope())                                   # zuerich:floating:42, open
    post_report(base, new_envelope(kind="buried", id=7))                # zuerich:buried:7, open
    post_report(base, new_envelope(game="hochrhein", kind="house", id="h1"))
    resolve(base, "zuerich:buried:7", {**RESOLUTION, "status": "fixed"})
    status, _, body = get(base, "/reports")
    assert status == 200, body
    assert sorted(r["fingerprint"] for r in json.loads(body)) == \
        ["hochrhein:house:h1", "zuerich:buried:7", "zuerich:floating:42"]
    status, _, body = get(base, "/reports?status=open&game=zuerich")
    assert [r["fingerprint"] for r in json.loads(body)] == ["zuerich:floating:42"]
    status, _, body = get(base, "/reports?status=fixed")
    assert [r["fingerprint"] for r in json.loads(body)] == ["zuerich:buried:7"]
    status, _, body = get(base, "/reports?game=basel")                  # an unknown game is just no records
    assert status == 200 and json.loads(body) == []


def test_reports_one_record_and_a_404_for_the_unknown(receiver):
    base, _ = receiver
    post_report(base, new_envelope())
    status, _, body = get(base, "/reports/" + quote("zuerich:floating:42"))
    assert status == 200, body
    assert json.loads(body)["fingerprint"] == "zuerich:floating:42"
    status, _, body = get(base, "/reports/" + quote("zuerich:unknown:1"))
    assert status == 404, body


def test_reports_png_is_the_stored_screenshot(receiver):
    base, _ = receiver
    png = base64.b64encode(png_bytes(64)).decode()
    post_report(base, new_envelope(png=png))
    status, headers, body = get(base, "/reports/" + quote("zuerich:floating:42") + "/png")
    assert status == 200, body
    assert headers["Content-Type"] == "image/png"
    assert body == base64.b64decode(png)
    post_report(base, new_envelope(kind="buried", id=7))               # a record without a png
    status, _, body = get(base, "/reports/" + quote("zuerich:buried:7") + "/png")
    assert status == 404, body


def test_resolution_stores_cause_fix_link_and_status(receiver):
    base, storage = receiver
    post_report(base, new_envelope())
    status, _, body = resolve(base, "zuerich:floating:42", RESOLUTION)
    assert status == 200, body
    record = read_record(storage, "zuerich:floating:42")
    assert record["status"] == "in-progress"
    assert record["resolution"]["cause"] == RESOLUTION["cause"]
    assert record["resolution"]["fix"] == RESOLUTION["fix"]
    assert record["resolution"]["link"] == RESOLUTION["link"]
    assert record["resolution"]["status"] == "in-progress"
    assert record["resolution"]["at"]                                      # stored with a timestamp
    # a status outside the five is refused, so is a missing key and a non-string cause
    for bad in ({**RESOLUTION, "status": "regressed"}, {**RESOLUTION, "status": "closed"},
                {"cause": "x", "fix": "y", "link": "z"}, {**RESOLUTION, "cause": 42}):
        status, _, body = resolve(base, "zuerich:floating:42", bad)
        assert status == 400, body
    assert read_record(storage, "zuerich:floating:42")["status"] == "in-progress"   # untouched by the refusals
    status, _, body = resolve(base, "zuerich:nocturne:1", RESOLUTION)
    assert status == 404, body


def test_a_report_for_a_fixed_fingerprint_regresses(receiver):
    base, storage = receiver
    post_report(base, new_envelope())
    resolve(base, "zuerich:floating:42", {**RESOLUTION, "status": "fixed"})
    status, _, body = post_report(base, new_envelope(run="run-2"))
    assert status == 200, body
    assert json.loads(body) == {"fingerprint": "zuerich:floating:42", "new": False, "status": "regressed"}
    record = read_record(storage, "zuerich:floating:42")
    assert record["status"] == "regressed" and record["seen"] == 2    # and it counts as open for the fix agent
    status, _, body = get(base, "/reports?status=regressed")
    assert [r["fingerprint"] for r in json.loads(body)] == ["zuerich:floating:42"]
    status, _, body = get(base, "/reports?status=open")
    assert json.loads(body) == []


def test_wontfix_and_duplicate_only_count_the_sighting(receiver):
    base, storage = receiver
    post_report(base, new_envelope(kind="lamp", id=5))
    resolve(base, "zuerich:lamp:5", {**RESOLUTION, "status": "wontfix"})
    status, _, body = post_report(base, new_envelope(kind="lamp", id=5, run="run-2"))
    assert status == 200, body
    assert json.loads(body)["status"] == "wontfix"
    record = read_record(storage, "zuerich:lamp:5")
    assert record["status"] == "wontfix" and record["seen"] == 2 and record["runs"] == ["run-1", "run-2"]


def test_everything_but_health_needs_the_token(receiver, monkeypatch):
    base, _ = receiver
    monkeypatch.setenv("ANOMALY_TOKEN", "secret")
    auth = "Bearer secret"
    status, _, body = post_report(base, new_envelope())
    assert status == 401, body
    for path in ("/reports", "/reports/" + quote("zuerich:floating:42"),
                 "/reports/" + quote("zuerich:floating:42") + "/png"):
        status, _, body = get(base, path)
        assert status == 401, (path, body)
    status, _, body = resolve(base, "zuerich:floating:42", RESOLUTION)
    assert status == 401, body
    status, _, body = get(base, "/health")                             # health stays open
    assert status == 200 and json.loads(body) == {"ok": True}
    status, _, body = post_report(base, new_envelope(), authorization=auth)
    assert status == 201, body
    status, _, body = get(base, "/reports", authorization=auth)
    assert status == 200 and len(json.loads(body)) == 1, body
    status, _, body = resolve(base, "zuerich:floating:42", RESOLUTION, authorization=auth)
    assert status == 200, body


def test_options_preflight_allows_get_and_post_on_the_reports_paths(receiver):
    base, _ = receiver
    for path in ("/reports", "/reports/" + quote("zuerich:floating:42")):
        status, headers, _ = request(base + path, method="OPTIONS",
                                     headers={"Origin": "https://rhyflitzer.ch", "Access-Control-Request-Method": "GET"})
        assert status == 204, (path, status)
        assert headers["Access-Control-Allow-Origin"] == "https://rhyflitzer.ch"
        assert headers["Access-Control-Allow-Methods"] == "POST, GET, OPTIONS"


def test_make_server_queues_a_burst_of_connections():
    """A patrol reports in bursts: the default listen backlog of 5 resets connections beyond it (seen in CI with 24
    concurrent posts), so the server must queue at least a burst of 64 pending connections."""
    srv = server.make_server("127.0.0.1", 0)
    try:
        assert srv.request_queue_size >= 64
    finally:
        srv.server_close()


def test_report_concurrent_posts_of_one_fingerprint_all_count_as_sightings(receiver):
    base, storage = receiver
    assert post_report(base, new_envelope())[0] == 201
    posts = 24
    statuses = []

    def post(index):
        statuses.append(post_report(base, new_envelope(run=f"run-{index}"))[0])

    threads = [threading.Thread(target=post, args=(index,)) for index in range(posts)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert statuses == [200] * posts
    assert read_record(storage, "zuerich:floating:42")["seen"] == posts + 1


def test_a_report_for_a_verifying_fingerprint_regresses(receiver):
    base, storage = receiver
    post_report(base, new_envelope())
    status, _, body = resolve(base, "zuerich:floating:42", {**RESOLUTION, "status": "verifying"})
    assert status == 200, body
    assert read_record(storage, "zuerich:floating:42")["status"] == "verifying"
    status, _, body = post_report(base, new_envelope(run="run-2"))
    assert json.loads(body) == {"fingerprint": "zuerich:floating:42", "new": False, "status": "regressed"}
    assert read_record(storage, "zuerich:floating:42")["status"] == "regressed"


# the patrol overview: static files under <storage>/overview/, open to the home LAN without a token

DAY = "2026-12-30"


def place(storage, relative, data=b"x"):
    """One file under the storage dir, as the nightly job (or a bait for the traversal cases) puts it there."""
    path = storage / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def raw_get(base, path):
    """(status, headers, body) of a GET whose path goes on the wire exactly as written (no client-side normalizing)."""
    connection = http.client.HTTPConnection(urlsplit(base).netloc, timeout=10)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        return response.status, response.headers, response.read()
    finally:
        connection.close()


@pytest.mark.parametrize("name, content_type", [
    (f"{DAY}/index.html", "text/html; charset=utf-8"),
    (f"{DAY}/preview.jpg", "image/jpeg"),
    (f"{DAY}/0a1b-2c.jpg", "image/jpeg"),
    ("latest.html", "text/html; charset=utf-8"),
    ("nights.js", "text/javascript; charset=utf-8"),
])
def test_overview_file_is_served_without_a_token(receiver, monkeypatch, name, content_type):
    base, storage = receiver
    monkeypatch.setenv("ANOMALY_TOKEN", "secret")
    place(storage, f"overview/{name}", b"content of " + name.encode())
    status, headers, body = raw_get(base, f"/overview/{name}")
    assert (status, headers["Content-Type"], body) == (200, content_type, b"content of " + name.encode())


def test_overview_leaves_the_report_endpoints_behind_the_token(receiver, monkeypatch):
    base, _ = receiver
    monkeypatch.setenv("ANOMALY_TOKEN", "secret")
    assert get(base, "/reports")[0] == 401
    assert get(base, "/reports/zuerich%3Afloating%3A42")[0] == 401


@pytest.mark.parametrize("path", [
    "/overview/../zuerich/x.json",
    f"/overview/{DAY}/%2e%2e/%2e%2e/x.jpg",
    f"/overview/{DAY}/../../x.jpg",
    f"/overview/{DAY}/x.json",
    f"/overview/{DAY}/",
    f"/overview/{DAY}/missing.jpg",
    f"/overview/{DAY}/X.jpg",
    f"/overview/{DAY}/index%2ehtml",
    f"/overview/{DAY}/sub/x.jpg",
    "/overview/x.jpg",
    "/overview/",
    "/overview",
])
def test_overview_answers_404_outside_the_whitelist(receiver, monkeypatch, path):
    base, storage = receiver
    monkeypatch.setenv("ANOMALY_TOKEN", "secret")
    for bait in ["x.jpg", "zuerich/x.json", "overview/x.jpg", f"overview/{DAY}/x.json", f"overview/{DAY}/X.jpg",
                 f"overview/{DAY}/index.html", f"overview/{DAY}/sub/x.jpg"]:
        place(storage, bait, b"bait")
    status, _, body = raw_get(base, path)
    assert status == 404 and b"bait" not in body


def test_overview_never_follows_a_symlink_out_of_the_overview_folder(receiver):
    base, storage = receiver
    secret = place(storage, "zuerich/secret.json", b"bait")
    place(storage, f"overview/{DAY}/index.html")
    (storage / "overview" / DAY / "leak.jpg").symlink_to(secret)
    (storage / "overview" / "latest.html").symlink_to(secret)
    (storage / "overview" / "2026-12-29").symlink_to(secret.parent, target_is_directory=True)
    place(storage, "zuerich/index.html", b"bait")
    (storage / "overview" / DAY / "loop.jpg").symlink_to("loop.jpg")
    for path in [f"/overview/{DAY}/leak.jpg", "/overview/latest.html", "/overview/2026-12-29/index.html",
                 f"/overview/{DAY}/loop.jpg"]:
        status, _, body = raw_get(base, path)
        assert status == 404 and b"bait" not in body, path


def test_overview_folder_that_is_a_symlink_is_not_served(receiver):
    base, storage = receiver
    place(storage, "zuerich/latest.html", b"bait")
    (storage / "overview").symlink_to(storage / "zuerich", target_is_directory=True)
    assert raw_get(base, "/overview/latest.html")[0] == 404
