"""#2419: the Zürich anomaly report receiver (tools/anomaly-receiver/, Python stdlib only, dev only). The pure validators
and the CORS/token rules are unit-tested; the HTTP contract (one JSON envelope -> two stored files) runs against a real
ThreadingHTTPServer on port 0 with a temporary storage dir. No browser, no network beyond loopback."""
import base64
import json
import os
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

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


@pytest.fixture
def receiver(tmp_path, monkeypatch):
    monkeypatch.setenv("ANOMALY_STORAGE", str(tmp_path))
    monkeypatch.delenv("ANOMALY_TOKEN", raising=False)
    monkeypatch.delenv("ANOMALY_ORIGINS", raising=False)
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
    except (BrokenPipeError, ConnectionResetError, urllib.error.URLError):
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
