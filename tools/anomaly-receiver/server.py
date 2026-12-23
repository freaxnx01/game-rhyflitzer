#!/usr/bin/env python3
"""#2419: the Zürich PoC's anomaly report receiver -- dev only, LAN only, Python 3.12 standard library only.

Contract (see the PoC README and docs/superpowers/specs/2026-12-21-zuerich-anomaly-report-design.md):

- ``POST /report`` with ``Content-Type: application/json`` and one envelope ``{"stem": ..., "png": <base64>,
  "report": {...}}``: a set is stored whole or not at all. Checks in order: bearer token 401, content type 415,
  body at most 8 MiB 413 (from Content-Length, before any read), the stem's shape, the PNG (base64, magic bytes, at most 6 MiB), the report sheet
  (kind/schema, finite position, the camera/look/tile/build objects, repro and savedAt strings, at most 64 KiB)
  400 with the reason, a stem already stored 409. Success: ``<stem>.png`` and ``<stem>.json`` in the storage
  dir, written through a temp file and a rename, answered with 201 ``{"stem": ...}``.
- ``GET /health`` answers 200 ``{"ok": true}``; ``OPTIONS`` answers the CORS preflight (the allowed origins only).
- Logs one line per request to stdout, never a body (12-factor).

Configuration (env): ``ANOMALY_STORAGE`` (default ``/data``), ``ANOMALY_TOKEN`` (unset = open), ``ANOMALY_ORIGINS``
(comma list of extra allowed origins), ``ANOMALY_PORT`` (default 8788).
"""
import base64
import binascii
import contextlib
import hmac
import json
import math
import os
import re
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

STEM_RE = re.compile(r"anomalie-zuerich-[0-9]{8}-[0-9]{6}")   # ASCII digits only: \d would match other scripts' digits
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
BODY_LIMIT = 8 * 1024 * 1024       # the whole JSON envelope, base64 PNG included
PNG_LIMIT = 6 * 1024 * 1024        # the decoded PNG
REPORT_LIMIT = 64 * 1024          # the report sheet, re-serialized
DEFAULT_HTTPS_ORIGINS = ("rhyflitzer.ch", "github.freaxnx01.ch")


def storage_dir():
    return os.environ.get("ANOMALY_STORAGE", "/data")


def token():
    return os.environ.get("ANOMALY_TOKEN") or None


def extra_origins():
    return [entry.strip() for entry in os.environ.get("ANOMALY_ORIGINS", "").split(",") if entry.strip()]


def validate_stem(stem):
    """The one error that keeps a stem out, or None when it fits `anomalie-zuerich-<YYYYMMDD-HHMMSS>`."""
    if not isinstance(stem, str) or not STEM_RE.fullmatch(stem):
        return "stem must match anomalie-zuerich-<YYYYMMDD-HHMMSS>"
    return None


def validate_png(text):
    """The one error that keeps the PNG out, or None when it is base64 with the PNG magic, at most 6 MiB."""
    if not isinstance(text, str):
        return "png is not base64 text"
    try:
        data = base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        return "png is not base64"
    if len(data) > PNG_LIMIT:
        return "png over 6 MiB"
    if not data.startswith(PNG_MAGIC):
        return "png magic bytes missing"
    return None


def _finite_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def validate_report(report):
    """The one error that keeps the fact sheet out, or None: kind and schema, a finite position, the camera, look,
    tile and build objects, repro and savedAt as strings, and at most 64 KiB re-serialized."""
    if not isinstance(report, dict):
        return "report is not an object"
    if len(json.dumps(report, ensure_ascii=False).encode("utf-8")) > REPORT_LIMIT:
        return "report over 64 KiB"
    if report.get("kind") != "zuerich-anomaly":
        return "wrong kind"
    if report.get("schema") != 1:
        return "wrong schema"
    position = report.get("position")
    if not isinstance(position, dict) or not _finite_number(position.get("x")) or not _finite_number(position.get("z")):
        return "position.x/z must be finite numbers"
    for key in ("heading", "camera", "look", "tile", "build"):
        if not isinstance(report.get(key), dict):
            return f"{key} missing"
    for key in ("repro", "savedAt"):
        value = report.get(key)
        if not isinstance(value, str) or not value:
            return f"{key} must be a string"
    return None


def origin_allowed(origin):
    """Whether `origin` may POST: the PoC's HTTPS origins, any port on http localhost, plus ANOMALY_ORIGINS."""
    if not origin:
        return False
    try:
        parts = urlsplit(origin)
    except ValueError:
        return False
    if parts.scheme == "https" and parts.hostname in DEFAULT_HTTPS_ORIGINS:
        return True
    if parts.scheme == "http" and parts.hostname in ("localhost", "127.0.0.1"):
        return True
    return origin in extra_origins()


def check_token(header, expected):
    """Whether the Authorization header passes: open when no token is configured, else `Bearer <token>`, compared
    constant-time (the receiver is dev-only and LAN-only, but the check costs nothing to keep side-channel free)."""
    if not expected:
        return True
    return hmac.compare_digest((header or "").encode("utf-8"), f"Bearer {expected}".encode("utf-8"))


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=str(path.parent))
    try:
        with os.fdopen(handle, "wb") as out:
            out.write(data)
        os.replace(temporary, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(temporary)
        raise


class AnomalyHandler(BaseHTTPRequestHandler):
    server_version = "anomaly-receiver/1"

    def do_GET(self):
        if urlsplit(self.path).path == "/health":
            return self._json(200, {"ok": True})
        self._json(404, {"error": "not found"})

    def do_OPTIONS(self):
        origin = self.headers.get("Origin")
        allowed = origin_allowed(origin)
        self.send_response(204)
        self._send_cors(origin, allowed)
        if allowed:
            self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        if urlsplit(self.path).path != "/report":
            return self._json(404, {"error": "not found"})
        if not check_token(self.headers.get("Authorization"), token()):
            return self._refuse(401, "unauthorized")
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
            return self._refuse(415, "content type must be application/json")
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self._refuse(400, "bad Content-Length")
        if length < 0:
            return self._refuse(400, "bad Content-Length")
        if length > BODY_LIMIT:   # decided from the header alone: not one body byte is read
            return self._refuse(413, "body too large")
        body = self.rfile.read(length) if length > 0 else b""
        try:
            envelope = json.loads(body)
        except (ValueError, RecursionError):
            return self._json(400, {"error": "not JSON"})
        if not isinstance(envelope, dict):
            return self._json(400, {"error": "not an object"})
        for error in (validate_stem(envelope.get("stem")), validate_png(envelope.get("png")),
                      validate_report(envelope.get("report"))):
            if error:
                return self._json(400, {"error": error})
        stem = envelope["stem"]
        storage = Path(storage_dir())
        png_path, json_path = storage / f"{stem}.png", storage / f"{stem}.json"
        # dev-only, LAN-only: this check-then-write is not atomic against a same-stem race -- claim the stem with an
        # exclusive create before the writes if the tool's trust boundary ever widens
        if png_path.exists() or json_path.exists():
            return self._json(409, {"error": "stem already stored"})
        write_atomic(json_path, json.dumps(envelope["report"], ensure_ascii=False, indent=2).encode("utf-8"))
        write_atomic(png_path, base64.b64decode(envelope["png"], validate=True))
        self._json(201, {"stem": stem})

    # an answer the browser can read: the CORS headers whenever the request's origin is allowed
    def _send_cors(self, origin, allowed):
        if origin and allowed:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def _json(self, status, obj):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self._send_cors(self.headers.get("Origin"), origin_allowed(self.headers.get("Origin")))
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # an early refusal (before the body was read): the connection cannot carry a second request
    def _refuse(self, status, message):
        self.close_connection = True
        return self._json(status, {"error": message})

    # 12-factor: one line per request on stdout, never a body
    def log_message(self, format, *args):
        sys.stdout.write("%s - - [%s] %s\n" % (self.address_string(), self.log_date_time_string(), format % args))
        sys.stdout.flush()


def make_server(host, port):
    return ThreadingHTTPServer((host, port), AnomalyHandler)


def main():
    port = int(os.environ.get("ANOMALY_PORT") or "8788")
    with make_server("0.0.0.0", port) as httpd:
        print(f"anomaly receiver on port {port}, storage {storage_dir()}, token {'set' if token() else 'open'}", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
