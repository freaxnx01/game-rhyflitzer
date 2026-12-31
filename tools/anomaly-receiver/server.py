#!/usr/bin/env python3
"""#2419 / #2631: the anomaly report receiver -- dev only, LAN only, Python 3.12 standard library only.

Contract (see tools/anomaly-receiver/README.md and docs/superpowers/specs/2026-12-24-anomaly-service-multigame-design.md):

- ``POST /report`` with ``Content-Type: application/json``. Two envelopes:
  the old #2419 one ``{"stem": ..., "png": <base64>, "report": {...}}`` (the Zürich X key, unchanged: a set is stored
  whole or not at all, the stem's shape, the PNG and the sheet are validated, a stored stem is a 409 -- and the set is
  also recorded as the fingerprint ``zuerich:manual:<stem>``, so the fix agent sees manual reports), and the #2631
  multi-game one ``{game, kind, id, value, text, pose, repro, version, run, source, png?}``: the game must be a key of
  the games config (unknown -> 400), kind a non-empty string, id a string or finite number, pose an object with finite
  x/z, the PNG (only sent for a fingerprint the page has not sent before) base64 with the magic bytes. A new
  fingerprint (``game:kind:id``) is answered 201 ``{fingerprint, new: true, status: "open"}``, a known one 200
  ``{fingerprint, new: false, status}`` with ``seen``/``last_seen``/``runs`` bumped -- a PNG is only stored when none
  was, and a report for a ``fixed`` or ``verifying`` fingerprint flips it to ``regressed``.
- ``GET /reports?status=&game=`` lists the records (no PNG bytes), ``GET /reports/<fingerprint>`` one record,
  ``GET /reports/<fingerprint>/png`` its screenshot (the fingerprint percent-encoded),
  ``POST /reports/<fingerprint>/resolution {cause, fix, link, status}`` stores the fix agent's answer with a
  timestamp and sets the status (one of open, in-progress, verifying, fixed, wontfix, duplicate).
- ``GET /health`` answers 200 ``{"ok": true}``; ``OPTIONS`` answers the CORS preflight (the allowed origins only).
- ``GET /overview/...`` serves the nightly patrol's static pages and images from ``<storage>/overview/``, whitelisted
  names only (OVERVIEW_RE), to the home LAN without a token.
- The bearer token guards everything except ``/health`` and ``/overview/``. One log line per request on stdout, never a body (12-factor).

Configuration (env): ``ANOMALY_STORAGE`` (default ``/data``), ``ANOMALY_TOKEN`` (unset = open), ``ANOMALY_ORIGINS``
(comma list of extra allowed origins), ``ANOMALY_PORT`` (default 8788), ``ANOMALY_GAMES`` (path to a JSON file
``{name: {repo, label}}``; default: zuerich and hochrhein, both in freaxnx01/game-rhyflitzer).
"""
import base64
import binascii
import contextlib
import datetime
import hashlib
import hmac
import json
import math
import os
import re
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

STEM_RE = re.compile(r"anomalie-zuerich-[0-9]{8}-[0-9]{6}")   # ASCII digits only: \d would match other scripts' digits
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
BODY_LIMIT = 8 * 1024 * 1024       # the whole JSON envelope, base64 PNG included
PNG_LIMIT = 6 * 1024 * 1024        # the decoded PNG
REPORT_LIMIT = 64 * 1024          # the report sheet, re-serialized
# the only paths served without a token; matched against the raw (never unquoted) request path
OVERVIEW_RE = re.compile(r"^/overview/(\d{4}-\d{2}-\d{2}/(index\.html|[a-z0-9-]+\.jpg)|latest\.html|nights\.js)$", re.ASCII)
OVERVIEW_TYPES = {".html": "text/html; charset=utf-8", ".jpg": "image/jpeg", ".js": "text/javascript; charset=utf-8"}
DEFAULT_HTTPS_ORIGINS = ("rhyflitzer.ch", "github.freaxnx01.ch", "freax.games")
RUNS_MAX = 20                      # the run ids kept per fingerprint
MANUAL_GAME = "zuerich"            # the old #2419 envelope's game: the X key is a Zürich PoC key
DEFAULT_GAMES = {
    "zuerich": {"repo": "freaxnx01/game-rhyflitzer", "label": "game:zuerich"},
    "hochrhein": {"repo": "freaxnx01/game-rhyflitzer", "label": "game:hochrhein"},
}
RESOLUTION_STATUSES = ("open", "in-progress", "verifying", "fixed", "wontfix", "duplicate")


def storage_dir():
    return os.environ.get("ANOMALY_STORAGE", "/data")


def token():
    return os.environ.get("ANOMALY_TOKEN") or None


def extra_origins():
    return [entry.strip() for entry in os.environ.get("ANOMALY_ORIGINS", "").split(",") if entry.strip()]


def games():
    """The known games, ``{name: {repo, label}}``: the JSON file named by ANOMALY_GAMES, or the default (Zürich and
    Hochrhein, both in freaxnx01/game-rhyflitzer). Another game is one config entry, never a code change."""
    path = os.environ.get("ANOMALY_GAMES")
    if not path:
        return {name: dict(entry) for name, entry in DEFAULT_GAMES.items()}
    with open(path, encoding="utf-8") as source:
        data = json.load(source)
    if not isinstance(data, dict):
        raise ValueError("games config must be an object of {name: {repo, label}}")
    out = {}
    for name, entry in data.items():
        if not isinstance(name, str) or not name or not isinstance(entry, dict):
            raise ValueError("games config must be an object of {name: {repo, label}}")
        repo, label = entry.get("repo"), entry.get("label", f"game:{name}")
        if not isinstance(repo, str) or not repo or not isinstance(label, str) or not label:
            raise ValueError(f"game {name!r} needs a repo and a label")
        out[name] = {"repo": repo, "label": label}
    return out


def fingerprint(game, kind, identifier):
    """``game:kind:id`` -- the dedup key of one defect across runs, reporters and games."""
    return f"{game}:{kind}:{identifier}"


def record_paths(storage, fp):
    """(record json, png) of one fingerprint: ``<storage>/<game>/<game>--<sha1(fp)[:16]>.{json,png}``. The ids may hold
    characters unsafe in a file name, so the file name is a hash (the game, a config key, names the directory)."""
    game = fp.split(":", 1)[0]
    stem = f"{game}--{hashlib.sha1(fp.encode('utf-8')).hexdigest()[:16]}"
    return Path(storage) / game / f"{stem}.json", Path(storage) / game / f"{stem}.png"


def now_iso():
    """Local ISO 8601 with the offset (datetime#isoformat would answer the naive local time without it)."""
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def load_record(storage, fp):
    """The stored record of a fingerprint, or None when it was never reported (or unreadable)."""
    path, _ = record_paths(storage, fp)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def store_record(storage, record):
    """The record of one fingerprint, written through a temp file and a rename."""
    path, _ = record_paths(storage, record["fingerprint"])
    write_atomic(path, json.dumps(record, ensure_ascii=False, indent=2).encode("utf-8"))


def store_png(storage, fp, data):
    """The PNG of one fingerprint (only stored when none was); answers its file name for the record."""
    _, png_path = record_paths(storage, fp)
    write_atomic(png_path, data)
    return png_path.name


def new_record(envelope, now):
    """The record of a fingerprint's first sighting, straight from the envelope."""
    return {
        "fingerprint": fingerprint(envelope["game"], envelope["kind"], envelope["id"]),
        "game": envelope["game"], "kind": envelope["kind"], "id": envelope["id"],
        "status": "open", "source": envelope.get("source") or "patrol",
        "value": envelope.get("value"), "text": envelope.get("text"),
        "pose": envelope.get("pose"), "repro": envelope.get("repro"), "version": envelope.get("version"),
        "first_seen": now, "last_seen": now, "seen": 1,
        "runs": [envelope["run"]] if isinstance(envelope.get("run"), str) and envelope["run"] else [],
        "png": None, "resolution": None,
    }


# ThreadingHTTPServer handles requests in parallel: a fingerprint's JSON read-modify-write must not interleave
_RECORD_LOCK = threading.Lock()


# a repeat sighting's facts replace the stored ones: the newest run measured with the newest page (a fixed camera, link)
LATEST_FACTS = ("value", "text", "pose", "repro", "version")


def bump_sighting(record, envelope, now):
    """One more sighting of a known fingerprint: seen, last_seen and runs (the last 20) bump, and the envelope's facts
    (LATEST_FACTS) replace the stored ones. A fixed or verifying defect that comes back is regressed (it counts as open for the fix
    agent); wontfix and duplicate count the sighting the same way."""
    record["seen"] = record.get("seen", 0) + 1
    for key in LATEST_FACTS:
        if envelope.get(key) is not None:
            record[key] = envelope[key]
    record["last_seen"] = now
    run = envelope.get("run")
    runs = record.setdefault("runs", [])
    if isinstance(run, str) and run and run not in runs:
        runs.append(run)
        del runs[:-RUNS_MAX]
    if record.get("status") in ("fixed", "verifying"):
        record["status"] = "regressed"
    return record


def manual_envelope(stem, report):
    """The old #2419 envelope's facts as the multi-game envelope the record is built from: the X key is a manual
    Zürich report, so its fingerprint is ``zuerich:manual:<stem>``, one per second and press."""
    position = report.get("position") or {}
    return {
        "game": MANUAL_GAME, "kind": "manual", "id": stem, "source": "manual",
        "value": None, "text": None,
        "pose": {
            "x": position.get("x"), "z": position.get("z"), "y": position.get("y"),
            "heading": (report.get("heading") or {}).get("th"),
            "lv95": {"E": position.get("E"), "N": position.get("N")},
            "wgs84": {"lat": position.get("lat"), "lon": position.get("lon")},
        },
        "repro": report.get("repro"), "version": (report.get("build") or {}).get("gameVersion"), "run": None,
    }


def validate_envelope(envelope):
    """The one error that keeps a multi-game report out, or None: a known game, a non-empty kind, a string or finite
    number id, a pose object with finite x/z, a PNG that fits the limits, and at most 64 KiB around the PNG."""
    if not isinstance(envelope, dict):
        return "not an object"
    game = envelope.get("game")
    if not isinstance(game, str) or game not in games():
        return "unknown game"
    if not isinstance(envelope.get("kind"), str) or not envelope["kind"]:
        return "kind must be a non-empty string"
    identifier = envelope.get("id")
    if isinstance(identifier, bool) or isinstance(identifier, float) and not math.isfinite(identifier) \
            or not isinstance(identifier, (str, int, float)) or isinstance(identifier, str) and not identifier:
        return "id must be a string or a finite number"
    pose = envelope.get("pose")
    if not isinstance(pose, dict):
        return "pose must be an object"
    if not _finite_number(pose.get("x")) or not _finite_number(pose.get("z")):
        return "pose.x/z must be finite numbers"
    if envelope.get("png") is not None:
        error = validate_png(envelope["png"])
        if error:
            return error
    payload = {key: value for key, value in envelope.items() if key != "png"}
    if len(json.dumps(payload, ensure_ascii=False).encode("utf-8")) > REPORT_LIMIT:
        return "report over 64 KiB"
    return None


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
    return origin in extra_origins() or _matches_port_wildcard(parts)


def _matches_port_wildcard(parts):
    """Whether an ANOMALY_ORIGINS entry `scheme://host:*` covers this origin on any numeric port. A bare `*` or a
    wildcard host never matches (fail closed)."""
    try:
        port = parts.port
    except ValueError:
        return False
    if port is None or not parts.hostname:
        return False
    host = parts.netloc.rsplit(":", 1)[0]
    return f"{parts.scheme}://{host}:*" in extra_origins()


def check_token(header, expected):
    """Whether the Authorization header passes: open when no token is configured, else `Bearer <token>`, compared
    constant-time (the receiver is dev-only and LAN-only, but the check costs nothing to keep side-channel free)."""
    if not expected:
        return True
    return hmac.compare_digest((header or "").encode("utf-8"), f"Bearer {expected}".encode("utf-8"))


def overview_file(storage, path):
    """The file under ``<storage>/overview/`` a request path names, or None: not whitelisted, or resolving (through a
    symlink, the overview folder itself included) to somewhere outside that folder."""
    match = OVERVIEW_RE.fullmatch(path)
    if not match:
        return None
    root = os.path.join(os.path.realpath(storage), "overview")
    target = os.path.realpath(os.path.join(root, match.group(1)))   # unlike Path.resolve, never raises on a loop
    if os.path.commonpath([root, target]) != root:
        return None
    return Path(target)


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
        parts = urlsplit(self.path)
        if parts.path == "/health":
            return self._json(200, {"ok": True})
        if parts.path.startswith("/overview/"):
            return self._overview(parts.path)
        if parts.path == "/reports" or parts.path.startswith("/reports/"):
            if not check_token(self.headers.get("Authorization"), token()):
                return self._refuse(401, "unauthorized")
            query = parse_qs(parts.query)
            if parts.path == "/reports":
                return self._list_reports(query)
            tail = unquote(parts.path[len("/reports/"):])
            if tail.endswith("/png"):
                return self._report_png(tail[:-len("/png")])
            return self._report_record(tail)
        self._json(404, {"error": "not found"})

    def _overview(self, path):
        """One file of the patrol overview; no token and no CORS headers (the LAN's browsers open it directly)."""
        target = overview_file(storage_dir(), path)
        try:
            data = target.read_bytes() if target else None
        except OSError:
            data = None
        if data is None:
            return self._json(404, {"error": "not found"})
        self.send_response(200)
        self.send_header("Content-Type", OVERVIEW_TYPES[os.path.splitext(path)[1]])
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _find_record(self, fp):
        """(record, storage) of a fingerprint, or (None, storage) -- the fingerprint's game must be a config key, so
        a crafted path never reaches the file system."""
        game = fp.split(":", 1)[0]
        if game not in games():
            return None, Path(storage_dir())
        storage = Path(storage_dir())
        return load_record(storage, fp), storage

    def _list_reports(self, query):
        """The records (never a PNG byte) of every game the config knows, newest-inspected order stable by
        fingerprint, filtered by ?status= and ?game= (an unknown game is simply no records)."""
        status = (query.get("status") or [None])[0]
        game = (query.get("game") or [None])[0]
        records = []
        for name in games():
            if game is not None and name != game:
                continue
            for path in sorted((Path(storage_dir()) / name).glob(f"{name}--*.json")):
                try:
                    record = json.loads(path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                if status is None or record.get("status") == status:
                    records.append(record)
        records.sort(key=lambda record: record.get("fingerprint", ""))
        return self._json(200, records)

    def _report_record(self, fp):
        record, _ = self._find_record(fp)
        if record is None:
            return self._json(404, {"error": "unknown fingerprint"})
        return self._json(200, record)

    def _report_png(self, fp):
        record, _ = self._find_record(fp)
        if record is None:
            return self._json(404, {"error": "unknown fingerprint"})
        _, png_path = record_paths(Path(storage_dir()), fp)
        if not record.get("png") or not png_path.exists():
            return self._json(404, {"error": "no png stored"})
        data = png_path.read_bytes()
        self.send_response(200)
        self._send_cors(self.headers.get("Origin"), origin_allowed(self.headers.get("Origin")))
        self.send_header("Content-Type", "image/png")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _resolve(self, fp, body):
        """The fix agent's answer: cause, fix and link stored with a timestamp, the status set to one of the five."""
        if not isinstance(body, dict):
            return self._json(400, {"error": "not an object"})
        status = body.get("status")
        if status not in RESOLUTION_STATUSES:
            return self._json(400, {"error": "status must be one of " + ", ".join(RESOLUTION_STATUSES)})
        for key in ("cause", "fix", "link"):
            if not isinstance(body.get(key), str):
                return self._json(400, {"error": f"{key} must be a string"})
        with _RECORD_LOCK:   # a sighting posted at the same moment must not undo the resolution, nor the other way round
            record, storage = self._find_record(fp)
            if record is None:
                return self._json(404, {"error": "unknown fingerprint"})
            record["status"] = status
            record["resolution"] = {"cause": body["cause"], "fix": body["fix"], "link": body["link"],
                                    "status": status, "at": now_iso()}
            store_record(storage, record)
        return self._json(200, record)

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
        path = urlsplit(self.path).path
        resolution = path.startswith("/reports/") and path.endswith("/resolution")
        if path != "/report" and not resolution:
            return self._json(404, {"error": "not found"})
        if not check_token(self.headers.get("Authorization"), token()):
            return self._refuse(401, "unauthorized")
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
            return self._refuse(415, "content type must be application/json")
        envelope = self._read_json_body()
        if envelope is None:
            return None
        if resolution:
            return self._resolve(unquote(path[len("/reports/"):-len("/resolution")]), envelope)
        if "stem" in envelope and "report" in envelope:
            return self._store_stem_report(envelope)      # the old #2419 envelope (the X key)
        return self._store_fingerprint_report(envelope)  # the #2631 multi-game envelope

    def _read_json_body(self):
        """The parsed body, or None after the refusal was answered: the length is decided from the header alone (not
        one body byte is read on a refusal), and a body over the limit closes the connection."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            self._refuse(400, "bad Content-Length")
            return None
        if length < 0:
            self._refuse(400, "bad Content-Length")
            return None
        if length > BODY_LIMIT:
            self._refuse(413, "body too large")
            return None
        body = self.rfile.read(length) if length > 0 else b""
        try:
            envelope = json.loads(body)
        except (ValueError, RecursionError):
            self._json(400, {"error": "not JSON"})
            return None
        if not isinstance(envelope, dict):
            self._json(400, {"error": "not an object"})
            return None
        return envelope

    def _store_stem_report(self, envelope):
        """The old #2419 contract: validate the set, store the pair, answer 201 -- and map it to the fingerprint
        record ``zuerich:manual:<stem>`` so the fix agent sees manual reports like any other finding."""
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
        fp = fingerprint(MANUAL_GAME, "manual", stem)
        record = new_record(manual_envelope(stem, envelope["report"]), now_iso())
        record["png"] = store_png(storage, fp, base64.b64decode(envelope["png"], validate=True))
        store_record(storage, record)
        return self._json(201, {"stem": stem})

    def _store_fingerprint_report(self, envelope):
        """The #2631 multi-game contract: dedup on the fingerprint, a PNG only for a fingerprint's first sighting,
        a fixed defect that returns regressed, and a sighting bump for everything else."""
        error = validate_envelope(envelope)
        if error:
            return self._json(400, {"error": error})
        fp = fingerprint(envelope["game"], envelope["kind"], envelope["id"])
        storage = Path(storage_dir())
        now = now_iso()
        with _RECORD_LOCK:
            record = load_record(storage, fp)
            if record is None:
                record = new_record(envelope, now)
                new = True
            else:
                bump_sighting(record, envelope, now)
                new = False
            if envelope.get("png") is not None:   # the newest screenshot wins, as the newest facts do
                record["png"] = store_png(storage, fp, base64.b64decode(envelope["png"], validate=True))
            store_record(storage, record)
        return self._json(201 if new else 200, {"fingerprint": fp, "new": new, "status": record["status"]})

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


class AnomalyServer(ThreadingHTTPServer):
    # A patrol reports in bursts; the default backlog of 5 resets the connections beyond it
    request_queue_size = 64


def make_server(host, port):
    return AnomalyServer((host, port), AnomalyHandler)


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
