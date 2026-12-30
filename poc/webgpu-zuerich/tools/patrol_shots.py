"""#1535 / #2631: run the Zürich PoC's patrol (?patrol=1) in a browser and photograph what it finds.

The page's car drives its loops around a centre, once per facade mode (--modes, #1547: a house can lose its walls in one mode
only); at every new finding the script beams the car to the finding's viewpoint
(window.__poc.patrol.show), takes a 1920x1080 screenshot and lets the patrol go on; every --every metres of route it takes one
more of the chase view for a visual review. Per mode it writes findings.json, the shots and contact sheets into
--out/<mode>/, and --out/summary.json has the counts of every mode.

    direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out <dir> [--r 400] [--cx X --cz Z]
        [--modes derived,procedural,photo] [--loops N] [--report-service URL]
    direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out <dir> --from-list funde.txt
    direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out <dir> --game hochrhein
        [--cx X --cz Z --r 200] [--report-service URL]

--game hochrhein (#2633) drives the game itself instead of the PoC: the page is the game's index.html (full graphics, green
season), the free drive starts, then window.__mm.patrol drives its loops in real time -- no warp, and no facade modes, so the
one mode is called "drive". Findings are photographed as plain screenshots (the game's patrol has no viewpoint to beam to),
and the report fallback reads window.__mm.patrol.reportable, so it never posts a roadGap warning. --webgpu and --from-list
are PoC options and are refused with this game.

--report-service (#2631) makes the run report its findings to the anomaly service: `reportservice=<url>` joins the page URL, so
the page's own reporter (anomalyreporter.js) sends each finding with a screenshot of the moment it was detected; the
ANOMALY_TOKEN env reaches the page as a localStorage init script -- never the URL. After each loop the runner also reads
the page's patrol findings and POSTs what the service does not list yet (GET /reports?game=...) itself, in the same
envelope, without a PNG -- the fallback for whatever the page could not send. --loops N repeats the patrol, a fresh page each
time (the pages land in --out/<mode>-<loop>/ from the second loop on).

--from-list replays a pasted "Funde kopieren" text (#1547) instead of patrolling: the page parses it
(window.__poc.patrol.parseReport), and for every finding the script sets its facade mode, beams the car to the viewpoint Hin
uses (patrol.showAt), marks it with the red column and takes a shot; replay.json and a contact sheet go into --out.

PW_CDP_ENDPOINT (tests/gpu_browser.py) selects the GPU browser; without it a local Chromium under SwiftShader is far too slow
for a whole patrol, so the script refuses a software renderer, always. The page takes the WebGL2 path
(?webgl=1) on a LAN http origin; --webgpu (#1708) opens it on the routed https origin of tests/poc_backends.py instead and refuses a
fallback or software WebGPU adapter, or a page that rendered through WebGL2, always. Contact sheets use ffmpeg when it is on the PATH, else Pillow (#2645). Run it in the foreground. --budget caps the wall time per mode (the patrol stops there
and findings.json says how far it got); --warp runs the car's simulation that many times faster than real time.
"""
import argparse
import http.client
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
from functools import partial
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib import error as urlerror
from urllib import request as urlrequest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts"))   # shots.py: the game page's READY/LOADED waits (#2633)
sys.path.insert(0, str(ROOT / "tests"))
import gpu_browser  # noqa: E402  (tests/gpu_browser.py: the GPU browser endpoint and the LAN address to serve on)
import poc_backends  # noqa: E402  (tests/poc_backends.py: the routed https origin for WebGPU and the software guards)
from playwright.sync_api import sync_playwright  # noqa: E402

READY = "() => window.__poc?.ready === true"
STATE = """() => { const p = window.__poc.patrol; const s = window.__poc.state();
  return { running: p.running, paused: p.paused, progress: p.progress, findings: p.findings, counts: p.counts,
           car: { ...s.position, heading: s.heading } }; }"""
POLL_MS = 400
SETTLE_MS = 700        # after a beam: the chase camera snaps on the next frame, the shadows and SSR take a few more
SHEET = "scale=480:-1,tile=4x4"
MODES = ("derived", "procedural", "photo")   # zuerich-buildings.js FACADE_MODES; the page starts on derived
# #2645: patrol.start is async (it moves the car to a given centre and waits for the tiles there); without awaiting it the first
# state read came before the route existed and a patrol at any centre but the page's start ended at once with 0 of 0 m.
# `false` (no route from the centre) makes the script refuse, exit 3, instead of a green run that drove nothing.
START = """async (o) => { window.__poc.setFacadeMode(o.mode);
  await window.__poc.patrol.start({ cx: o.cx, cz: o.cz, r: o.r });
  return window.__poc.patrol.running ? window.__poc.facadeMode : false; }"""

# #2633: the game's own page. The patrol plans around the given centre but does not move the car, so --cx/--cz place it
# first; the state is mapped onto the script's shape (span and the total are lower bounds, so reached_m may exceed
# route_m; span is 0 once the patrol has ended, and the script read the total at the start). Findings come from
# patrol.reportable, so the fallback cannot post a roadGap warning. __hyRun carries the run's centre to the state.
HY_START = """(o) => { if (o.cx != null) window.__mm.place(o.cx, o.cz);
  const ok = window.__mm.patrol.start({ cx: o.cx ?? null, cz: o.cz ?? null, r: o.r });
  window.__hyRun = { cx: o.cx ?? null, cz: o.cz ?? null };
  return ok ? 'drive' : false; }"""
HY_STATE = """() => { const p = window.__mm.patrol, run = window.__hyRun || {};
  const pos = window.__mm.debug().pos;
  return { running: p.running, paused: false, findings: p.reportable, counts: p.counts,
           progress: { s: p.progress, total: p.span, centre: run.cx == null ? null : [run.cx, run.cz] },
           car: { x: pos.x, z: pos.z, heading: null } }; }"""

# the driven trace: patrol_trace.js gets the car's position every frame while the patrol runs; a null position (the PoC is
# paused, the car beamed to a finding) cuts the segment
TRACE_SCRIPT = Path(__file__).with_name("patrol_trace.js")
TRACE_LOOP = """() => { const position = %s, running = %s, trace = window.__trace = window.patrolTrace.create();
  const tick = () => {
    try { if (running()) { const p = position(); if (p) trace.add(p.x, p.z); else trace.cut(); } }
    catch (error) { trace.cut(); }   // a getter that cannot answer this frame: a gap, and the loop goes on
    requestAnimationFrame(tick); };
  tick(); }"""
TRACE = "() => window.__trace ? window.__trace.segments() : []"


def _zuerich_ready(page):
    """The PoC's own ready flag."""
    page.wait_for_function(READY, timeout=180000)


def _hochrhein_ready(page):
    """The game page: shots.py's READY (the world and the start car), the free drive, then the measured terrain (LOADED)."""
    import shots
    page.wait_for_function(shots.READY, timeout=shots.T)
    page.click("#cruisebtn", timeout=shots.T)
    page.wait_for_function(shots.LOADED, arg=True, timeout=shots.T)


# #2633: what differs per game. `beam`: the page can photograph a finding by beaming the car to a viewpoint (the PoC's
# patrol.show); the game's patrol runs in real time and a finding shot is a plain screenshot of the chase view.
GAMES = {
    "zuerich": {
        "modes": list(MODES),
        "token_key": "zuerich-report-token",
        "ready": _zuerich_ready,
        "state": STATE,
        "start": START,
        "position": "() => { if (window.__poc.patrol.paused) return null; return window.__poc.state().position; }",
        "running": "() => window.__poc.patrol.running",
        "beam": True,
    },
    "hochrhein": {
        "modes": ["drive"],
        "token_key": "anomaly-token",
        "ready": _hochrhein_ready,
        "state": HY_STATE,
        "start": HY_START,
        "position": "() => window.__mm.debug().pos",
        "running": "() => window.__mm.patrol.running",
        "beam": False,
    },
}


# --- #2660: resolve the PoC version from the release tag and serve it in version.js --

SEMVER = re.compile(r"^\d+\.\d+\.\d+$")
VERSION_PATH = "/poc/webgpu-zuerich/version.js"


def latest_zuerich_version(run=subprocess.run):
    """The highest `zuerich-vX.Y.Z` tag without the prefix, or None when there is no such tag or git fails. A shallow
    CI checkout may not carry the tags: one `git fetch --tags --quiet origin` is tried before giving up."""
    def list_tags():
        done = run(["git", "tag", "--list", "zuerich-v*"], cwd=str(ROOT),
                   capture_output=True, text=True, timeout=30)
        return [tag for tag in done.stdout.split() if tag.startswith("zuerich-v")]
    try:
        tags = list_tags()
        if not tags:
            run(["git", "fetch", "--tags", "--quiet", "origin"], cwd=str(ROOT),
                capture_output=True, text=True, timeout=60)
            tags = list_tags()
    except (OSError, subprocess.SubprocessError):
        return None
    versions = [tag[len("zuerich-v"):] for tag in tags if SEMVER.match(tag[len("zuerich-v"):])]
    if not versions:
        return None
    return max(versions, key=lambda v: tuple(int(part) for part in v.split(".")))


def version_js(version):
    """The `version.js` text for a semver value, or None when the value is not `X.Y.Z` (never inject a tag into the page)."""
    if not isinstance(version, str) or not SEMVER.match(version):
        return None
    return f'window.GAME_VERSION = "{version}";\n'


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def make_handler(directory, version):
    """A QuietHandler that serves the resolved `version.js` (when `version` is not None) and falls back to the checkout
    file for every other path -- including `version.js` itself when no tag was found."""
    served = version_js(version) if version is not None else None

    class Handler(QuietHandler):
        def do_GET(self):
            if served is not None and urlsplit(self.path).path == VERSION_PATH:
                self.send_response(200)
                self.send_header("Content-Type", "text/javascript")
                self.send_header("Content-Length", str(len(served.encode("utf-8"))))
                self.end_headers()
                self.wfile.write(served.encode("utf-8"))
                return
            super().do_GET()

    return partial(Handler, directory=str(directory))


def serve(endpoint):
    """The repo root over http, on the LAN address when the browser is on another machine (as tests/conftest.py's server).
    #2660: the resolved PoC version is served in place of the checkout's `version.js` placeholder."""
    version = latest_zuerich_version()
    print(f"PoC version for reports: {version if version is not None else 'checkout placeholder'}", flush=True)
    bind, host = gpu_browser.bind_for(endpoint)
    probe = socket.socket()
    probe.bind((bind, 0))
    port = probe.getsockname()[1]
    probe.close()
    httpd = http.server.ThreadingHTTPServer((bind, port), make_handler(ROOT, version))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://{host}:{port}"


def backend_of(args):
    return "webgpu" if args.webgpu else "webgl"


def report_query(args):
    """#2631: --report-service joins as `reportservice=<url>`; the token never does (it travels as a localStorage
    init script, open_page)."""
    return f"&reportservice={quote(args.report_service, safe='')}" if args.report_service else ""


def page_url(base, args):
    """The page with the patrol's warp but not started: the facade mode is set first, then the patrol starts (START).
    #2631: --report-service joins as `reportservice=<url>`, so the page's own reporter sends what it finds; the token
    never does (it travels as a localStorage init script, open_page). #2633: --game hochrhein opens the game's own
    index.html (full graphics, green season) instead of the PoC."""
    if args.game == "hochrhein":
        return f"{base}/index.html?gfx=full&season=green&advent=0" + report_query(args)
    return poc_backends.page_url(backend_of(args), base, f"r={args.r}&warp={args.warp}" + report_query(args))


# --- #2631: the report-service fallback -- pure parts, tested without a browser (tests/test_patrol_shots_report.py) --


def fingerprint(game, kind, identifier):
    """`game:kind:id` -- the service's dedup key, identical to tools/anomaly-receiver/server.py's."""
    return f"{game}:{kind}:{identifier}"


def envelope_from_finding(game, finding, run, version, base="", source="patrol"):
    """One patrol finding as the multi-game envelope the service takes ({game, kind, id, ...}, see its README):
    the pose describes the finding's spot (heading from the viewpoint `Hin` beams the car to), the repro link beams
    a reproducer there -- the view's x/z/th rounded as the page's reproLink does. No PNG: the runner's fallback
    posts what the page could not send, and a screenshot of the moment is the page's job."""
    view = finding.get("view") or {}

    def link_value(value, decimals):
        rounded = round(value, decimals)
        return str(int(rounded)) if float(rounded).is_integer() else str(rounded)

    repro = None
    if view:
        repro = (f"{base}?at={link_value(view.get('x', finding['x']), 1)},"
                 f"{link_value(view.get('z', finding['z']), 1)},{link_value(view.get('th', 0), 2)}")
    return {
        "game": game, "kind": finding["kind"], "id": finding["id"],
        "value": finding.get("value"), "text": finding.get("text"),
        "pose": {"x": finding["x"], "z": finding["z"], "y": None, "heading": view.get("th"),
                 "lv95": None, "wgs84": None},
        "repro": repro,
        "version": version, "run": run, "source": source,
    }


def diff_known(findings, listed, game="zuerich"):
    """(new, known): the findings whose fingerprint the service does not list yet, and the ones it does."""
    listed_fingerprints = {record.get("fingerprint") for record in listed}
    new, known = [], []
    for finding in findings:
        fp = fingerprint(game, finding["kind"], finding["id"])
        (known if fp in listed_fingerprints else new).append(finding)
    return new, known


def summary_line(counts, new, known, reached_m, route_m, completed):
    """One line per loop: the findings per kind, new vs known fingerprints, how far the route got and whether it
    arrived -- a loop cut by the wall-time budget says `incomplete` (the dt clamp makes the route advance slower
    than wall time, so an `incomplete` is a budget statement, not a patrol failure)."""
    per_kind = ", ".join(f"{kind} {number}" for kind, number in sorted(counts.items())) if counts else "no findings"
    return (f"{per_kind} · {new} new, {known} known · {reached_m} of {route_m} m · "
            f"{'complete' if completed else 'incomplete'}")


def run_id(now=None):
    """The run id the runner's fallback envelopes carry: run-<YYYYMMDD-HHMMSS> in local time."""
    return "run-" + time.strftime("%Y%m%d-%H%M%S", time.localtime(now))


def service_get_reports(service, token, game, timeout=15):
    """The service's records (GET /reports?game=...), or None when it cannot be reached -- the run goes on."""
    request = urlrequest.Request(f"{service}/reports?game={quote(game)}",
                                 headers={"Authorization": f"Bearer {token}"} if token else {})
    try:
        with urlrequest.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except (OSError, http.client.HTTPException, ValueError):
        return None


def service_post_report(service, token, envelope, timeout=15):
    """One envelope to POST /report; whether the service took it (200 or 201)."""
    request = urlrequest.Request(f"{service}/report", data=json.dumps(envelope).encode("utf-8"), method="POST",
                                 headers={"Content-Type": "application/json",
                                          **({"Authorization": f"Bearer {token}"} if token else {})})
    try:
        with urlrequest.urlopen(request, timeout=timeout) as response:
            return response.status in (200, 201)
    except (OSError, http.client.HTTPException):
        return False


def report_findings(service, token, findings, game, run, version, base=""):
    """The loop's fallback: POST the findings the service does not list yet, in the same envelope, without a PNG.
    Answers (new, known, sent), or None when the service cannot be reached at all."""
    listed = service_get_reports(service, token, game)
    if listed is None:
        return None
    new, known = diff_known(findings, listed, game)
    sent = sum(service_post_report(service, token, envelope_from_finding(game, finding, run, version, base))
               for finding in new)
    return len(new), len(known), sent


# exit codes the workflow and tools/nightly-patrol/nightly_patrol.py read from areas.json (#2794): 3 is a refusal (no GPU renderer, the
# page never got ready), 4 an area the router found no road in (a fact about the area list, not a fault of the run), 5 a session whose
# pictures are black (the page ran, the renderer did not draw)
EXIT_REFUSED, EXIT_NO_ROUTE, EXIT_BLACK = 3, 4, 5
BLACK_MEAN = 6      # a shot whose mean brightness (0 to 255, on a 64x36 thumbnail) is below this is black
BLACK_SHARE = 0.5   # a mode with at least this share of black shots is a black session


class Refused(Exception):
    """The browser would render in software (or WebGPU is not really WebGPU): the patrol's shots would say nothing."""


class NoRoute(Exception):
    """The game's patrol found no road to drive from the centre: the area is unusable, the run itself is fine (#2794)."""


def png_is_black(path):
    """True for a (nearly) black picture; False for a scene, an unreadable file or without Pillow (it cannot tell)."""
    try:
        from PIL import Image, ImageStat
        with Image.open(path) as shot:
            return ImageStat.Stat(shot.convert("L").resize((64, 36))).mean[0] < BLACK_MEAN
    except Exception:   # noqa: BLE001 - a picture that cannot be read is not called black
        return False


def count_black(out, names):
    """How many of the named pictures in `out` are black."""
    return sum(1 for name in names if png_is_black(Path(out) / name))


def black_session(record):
    """True when a mode's record says most of its shots are black."""
    return bool(record.get("shots")) and record.get("black_shots", 0) / record["shots"] >= BLACK_SHARE


def open_page(browser, url, args):
    """A 1920x1080 page on `url`, ready and checked by the backend's guards; raises Refused when a guard fails.
    #2631: with --report-service the ANOMALY_TOKEN env reaches the page as a localStorage init script (the page's
    reporter and the X key read it there, under the game's own key) -- never as part of the URL.
    #2633: the game's page is refused on a software renderer before the goto, as scripts/patrol.py refuses it."""
    game = GAMES[args.game]
    context = browser.new_context(viewport={"width": 1920, "height": 1080})
    if args.report_service and os.environ.get("ANOMALY_TOKEN"):
        context.add_init_script(
            "try { localStorage.setItem(%s, %s); } catch (e) {}" % (json.dumps(game["token_key"]), json.dumps(os.environ["ANOMALY_TOKEN"])))
    if backend_of(args) == "webgpu":
        poc_backends.route_repo(context, ROOT)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    # #2794: warnings too (a failed shader compile or a GL error is only a warning in the page's console), prefixed, at most 40
    page.on("console", lambda m: errors.append(m.text) if m.type == "error"
            else errors.append("warning: " + m.text[:300]) if m.type == "warning" and len(errors) < 40 else None)
    problem = None
    if args.game == "hochrhein":
        problem = poc_backends.software_gl_problem(poc_backends.gl_renderer(page), os.environ)   # the blank page: before minutes of loading
        if not problem:
            page.goto(url, timeout=60000)
            game["ready"](page)
    else:
        page.goto(url, timeout=60000)
        problem = poc_backends.goto_problem(page, backend_of(args))
        if not problem:
            page.wait_for_function(READY, timeout=180000)
            problem = poc_backends.ready_problem(page, backend_of(args), os.environ)
    if problem:
        context.close()
        raise Refused(problem)
    return context, page, errors


def open_browser(p, endpoint):
    if endpoint:
        return gpu_browser.connect(p.chromium, endpoint, os.environ)   # #2458: leased, with the tests' fallbacks
    raise Refused("PW_CDP_ENDPOINT is not set or not reachable: a local SwiftShader Chromium is never started")


def probe_render(page):
    """The canvases' state (RENDER_PROBE), or the error text when the page cannot answer (it may be gone)."""
    try:
        return page.evaluate(RENDER_PROBE)
    except Exception as error:   # noqa: BLE001 - the probe is evidence, never a reason to end the patrol
        return f"probe failed: {type(error).__name__}"


def shoot(page, out, name):
    page.screenshot(path=str(out / name))
    return name


HY_SHOT = """(f) => window.__mm.anomalyShot(f)"""

# #2794: what the page's canvases say about the renderer -- a lost WebGL context draws black from then on (the page keeps simulating).
# Recorded at the start and the end of a session in findings.json, so a black session carries its evidence.
RENDER_PROBE = """() => ({
  canvases: [...document.querySelectorAll('canvas')].map((canvas) => {
    let lost = null;
    try { const gl = canvas.getContext('webgl2'); lost = gl ? gl.isContextLost() : null; } catch (e) { lost = null; }
    return { width: canvas.width, height: canvas.height, glLost: lost };
  }),
  frames: window.__poc?.frames ?? null,
  drawn: window.__poc?.tiles?.render ? window.__poc.tiles.render() : null,
  visibility: document.visibilityState
})"""


def shoot_report(page, out, finding, number):
    """The game's finding shot: the very picture, pose and repro link the page would send to the report service (the camera
    aimed at the finding with the ground grid around it), saved without posting anything. The patrol goes on from where it was."""
    import base64
    report = page.evaluate(HY_SHOT, {k: finding[k] for k in ("kind", "id", "x", "z", "value") if k in finding})
    name = f"finding-{number:03d}-{finding['kind']}.png"
    if report.get("png"):
        (out / name).write_bytes(base64.b64decode(report["png"]))
    else:
        shoot(page, out, name)
    print(f"finding {number} {finding['kind']} {finding['id']} aimed={report.get('aimed')} repro={report.get('repro')}", flush=True)
    return name


def shoot_finding(page, out, finding, number, beam=True):
    """A shot of the finding: beamed to its viewpoint where the page can beam (the PoC), a plain chase-view
    screenshot where it cannot (#2633: the game). The patrol goes on from where it was."""
    if not beam:
        return shoot_report(page, out, finding, number)
    if beam:
        page.evaluate("(key) => window.__poc.patrol.show(key)", finding["key"])
        page.wait_for_timeout(SETTLE_MS)
    name = shoot(page, out, f"finding-{number:03d}-{finding['kind']}.png")
    if beam:
        page.evaluate("() => window.__poc.patrol.resume()")
    return name


def start_trace(page, game):
    """Injects patrol_trace.js and records the car's position from now on; a page that refuses it patrols without a trace."""
    try:
        page.add_script_tag(path=str(TRACE_SCRIPT))
        page.evaluate(TRACE_LOOP % (game["position"], game["running"]))
    except Exception as error:   # noqa: BLE001 - the findings are worth more than the trace
        print(f"trace not started: {type(error).__name__}", flush=True)


def driven_trace(page):
    """The segments driven so far, or [] when the page cannot answer: the trace never ends the run."""
    try:
        return page.evaluate(TRACE) or []
    except Exception as error:   # noqa: BLE001 - the findings are worth more than the trace
        print(f"trace lost: {type(error).__name__}", flush=True)
        return []


def patrol(page, out, args):
    """Polls the patrol until it ends or the budget is spent; returns the run record for findings.json."""
    game = GAMES[args.game]
    started = time.time()
    shots = {}            # finding key -> file
    per_kind = {}
    route_shots = []
    next_route_shot = 0.0
    state = page.evaluate(game["state"])
    render_start = probe_render(page)
    total = state["progress"]["total"] if state["progress"] else 0
    centre = state["progress"]["centre"] if state["progress"] else None
    while state["running"] and time.time() - started < args.budget:
        for finding in reversed(state["findings"]):          # oldest first
            kind = finding["kind"]
            if finding["key"] in shots or per_kind.get(kind, 0) >= args.max_per_kind:
                continue
            per_kind[kind] = per_kind.get(kind, 0) + 1
            shots[finding["key"]] = shoot_finding(page, out, finding, len(shots) + 1, beam=game["beam"])
        progress = state["progress"]
        if progress and progress["s"] >= next_route_shot:
            car = state["car"]
            name = shoot(page, out, f"route-{len(route_shots) + 1:03d}.png")
            route_shots.append({"file": name, "s": round(progress["s"]), "x": round(car["x"], 1), "z": round(car["z"], 1),
                                "t": round(time.time() - started, 1), "probe": probe_render(page),
                                "heading": None if car.get("heading") is None else round(car["heading"], 3)})
            next_route_shot = progress["s"] + args.every
        page.wait_for_timeout(POLL_MS)
        state = page.evaluate(game["state"])
    reached = state["progress"]["s"] if state["running"] and state["progress"] else total
    findings = [{**f, "shot": shots.get(f["key"])} for f in reversed(state["findings"])]
    taken = [*shots.values(), *(shot["file"] for shot in route_shots)]
    return {
        "shots": len(taken), "black_shots": count_black(out, taken),
        "centre": centre, "r": args.r, "warp": args.warp, "route_m": round(total), "reached_m": round(reached),
        "completed": not state["running"], "seconds": round(time.time() - started), "counts": state["counts"], "render_start": render_start, "render_end": probe_render(page),
        "findings": findings, "route_shots": route_shots, "trace": driven_trace(page),
    }


def sheets_with_ffmpeg(out, prefix):
    """ffmpeg's tile filter over a glob of the PNGs; False when ffmpeg failed."""
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-pattern_type", "glob", "-i", str(out / f"{prefix}-*.png"),
           "-vf", SHEET, str(out / f"sheet-{prefix}-%02d.jpg")]
    done = subprocess.run(cmd, check=False, capture_output=True, text=True)
    if done.returncode != 0:
        print(f"ffmpeg failed ({done.returncode}): {done.stderr.strip()}", flush=True)
    return done.returncode == 0


def sheets_with_pillow(out, prefix):
    """#2645: the same 4x4 sheets of 480x270 tiles without ffmpeg (the Windows runners have none); the last is padded black."""
    from PIL import Image
    shots = sorted(out.glob(f"{prefix}-*.png"))
    for number, start in enumerate(range(0, len(shots), 16), 1):
        sheet = Image.new("RGB", (1920, 1080))
        for index, shot in enumerate(shots[start:start + 16]):
            with Image.open(shot) as image:
                tile = image.convert("RGB").resize((480, 270))
            sheet.paste(tile, ((index % 4) * 480, (index // 4) * 270))
        sheet.save(out / f"sheet-{prefix}-{number:02d}.jpg", quality=85)
    return True


def contact_sheets(out, prefixes=("finding", "route")):
    """4x4 contact sheets of the finding shots and of the route shots: ffmpeg when it is on the PATH, else Pillow."""
    make = sheets_with_ffmpeg if shutil.which("ffmpeg") else sheets_with_pillow
    sheets = []
    for prefix in prefixes:
        if not list(out.glob(f"{prefix}-*.png")):
            continue
        if not make(out, prefix):
            continue
        sheets += sorted(p.name for p in out.glob(f"sheet-{prefix}-*.jpg"))
    return sheets


def parse_modes(text):
    modes = [mode.strip() for mode in text.split(",") if mode.strip()]
    unknown = [mode for mode in modes if mode not in MODES]
    if not modes or unknown:
        raise argparse.ArgumentTypeError(f"modes must be some of {', '.join(MODES)}, got {text!r}")
    return modes


def parse_args(argv):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, required=True, help="output directory (shots, findings.json, contact sheets)")
    ap.add_argument("--game", choices=sorted(GAMES), default="zuerich",
                    help="#2633: which page to patrol -- the Zürich PoC (default) or the game itself (hochrhein,"
                         " one 'drive' mode, real time, no beaming)")
    ap.add_argument("--cx", type=float, default=None, help="centre x (world m); default: the page's start, Limmatquai")
    ap.add_argument("--cz", type=float, default=None, help="centre z (world m)")
    ap.add_argument("--r", type=float, default=400, help="radius of the outermost loop, m (default 400)")
    ap.add_argument("--warp", type=int, default=6, help="simulation speed-up, 1 to 8 (default 6); the game runs in real time")
    ap.add_argument("--every", type=float, default=150, help="metres of route between two review shots (default 150)")
    ap.add_argument("--max-per-kind", type=int, default=30, help="finding shots per kind (default 30); all stay in findings.json")
    ap.add_argument("--budget", type=float, default=540, help="wall-time budget per mode in seconds (default 540)")
    ap.add_argument("--loops", type=int, default=1,
                    help="#2631: repeat the patrol, a fresh page each time (default 1); from the second loop on the"
                         " pages land in --out/<mode>-<loop>/")
    ap.add_argument("--report-service", default=None,
                    help="#2631: the anomaly service's base URL -- the page reports its findings to it (the token"
                         " comes from the ANOMALY_TOKEN env, via a localStorage init script, never the URL), and the"
                         " runner POSTs what the service does not list yet")
    ap.add_argument("--from-list", type=Path, default=None,
                    help="a pasted 'Funde kopieren' text: photograph its findings instead of patrolling")
    ap.add_argument("--modes", type=parse_modes, default=list(MODES),
                    help="facade modes to patrol, comma-separated (default derived,procedural,photo)")
    ap.add_argument("--webgpu", action="store_true",
                    help="#1708: the WebGPU path on the routed https origin instead of ?webgl=1 (needs a real GPU adapter)")
    ap.add_argument("--grid", action="store_true",
                    help="hochrhein: the debug ground grid on every shot, with the debug panel closed")
    args = ap.parse_args(argv)
    if args.grid and args.game != "hochrhein":
        ap.error("--grid is the game's debug ground grid; the PoC has none")
    if args.loops < 1:
        ap.error("--loops must be at least 1")
    if args.game == "hochrhein":
        if args.webgpu:
            ap.error("--webgpu is the PoC's WebGPU path; the game renders WebGL2 on the GPU browser")
        if args.from_list:
            ap.error("--from-list replays the PoC's facade findings; the game has no facade modes")
        args.modes = list(GAMES["hochrhein"]["modes"])
    return args


def report_to_service(page, record, args):
    """#2631: the loop's fallback -- the page's reporter has sent what it could (its URL carried `reportservice=`);
    whatever the service still does not list, the runner POSTs itself, in the same envelope, without a PNG. Answers
    (new, known, sent) for the summary, or None when the service is unreachable (the run still ends 0). The
    envelopes carry the game being patrolled (#2633)."""
    version = page.evaluate("() => window.GAME_VERSION ?? ''")
    parts = urlsplit(page.url)
    base = f"{parts.scheme}://{parts.netloc}{parts.path}"
    result = report_findings(args.report_service, os.environ.get("ANOMALY_TOKEN") or None,
                             record["findings"], args.game, run_id(), version, base)
    if result is None:
        print(f"report service {args.report_service} unreachable; the runner posted nothing", flush=True)
    return result


def patrol_mode(browser, base, out, args, mode):
    """One patrol in one facade mode, in a fresh page; returns its run record."""
    game = GAMES[args.game]
    out.mkdir(parents=True, exist_ok=True)
    context, page, errors = open_page(browser, page_url(base, args), args)
    try:
        page.evaluate("() => document.body.classList.add('clean-view')")   # H: no HUD, no panel over the scene
        if args.grid:
            page.evaluate("() => window.__mm.patrolGrid(true)")
        shown = page.evaluate(game["start"], {"mode": mode, "cx": args.cx, "cz": args.cz, "r": args.r})
        if shown is False:   # the game's patrol says outright when it has no route from the centre
            raise NoRoute(f"the {args.game} patrol found no route from ({args.cx}, {args.cz})")
        start_trace(page, game)
        record = patrol(page, out, args)
        record["mode"] = shown
        record["console_errors"] = errors
        if args.report_service:   # the page is still open: the fallback reads its version for the envelopes
            record["reported"] = report_to_service(page, record, args)
    finally:
        context.close()
    record["sheets"] = contact_sheets(out)
    (out / "findings.json").write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{out} [{shown}]: {len(record['findings'])} findings {record['counts']}, {len(record['route_shots'])} route shots, "
          f"{record['reached_m']} of {record['route_m']} m in {record['seconds']} s, sheets {record['sheets']}", flush=True)
    print(f"{out}: {record['black_shots']} of {record['shots']} shots black, canvases at start {record['render_start']}, at end {record['render_end']}", flush=True)
    if args.report_service and record.get("reported") is not None:
        new, known, sent = record["reported"]
        print(summary_line(record["counts"], new, known, record["reached_m"], record["route_m"], record["completed"]),
              flush=True)
    return record


REPLAY = """(o) => { window.__poc.setFacadeMode(o.mode); const view = window.__poc.patrol.showAt(o);
  return { mode: window.__poc.facadeMode, view: { x: view.x, z: view.z, th: view.th } }; }"""


def replay(browser, base, out, args):
    """#1547: one shot per finding of a pasted findings list, from the viewpoint Hin uses, in the finding's facade mode."""
    out.mkdir(parents=True, exist_ok=True)
    context, page, errors = open_page(browser, poc_backends.page_url(backend_of(args), base), args)
    page.evaluate("() => document.body.classList.add('clean-view')")
    findings = page.evaluate("(text) => window.__poc.patrol.parseReport(text)", args.from_list.read_text(encoding="utf-8"))
    shots = []
    for number, finding in enumerate(findings, 1):
        mode = finding["mode"] if finding["mode"] in MODES else "derived"
        placed = page.evaluate(REPLAY, {**finding, "mode": mode})
        page.wait_for_timeout(SETTLE_MS)
        name = shoot(page, out, f"replay-{number:03d}-{finding['kind']}.png")
        shots.append({**finding, **placed, "shot": name})
        print(f"{name}: {finding['line']}", flush=True)
    context.close()
    record = {"list": str(args.from_list), "findings": shots, "console_errors": errors, "sheets": contact_sheets(out, ("replay",))}
    (out / "replay.json").write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{out}: {len(shots)} findings replayed, sheets {record['sheets']}", flush=True)
    return record


def main(argv=None):
    args = parse_args(argv)
    args.out.mkdir(parents=True, exist_ok=True)
    endpoint, warning = gpu_browser.resolve_endpoint(os.environ)
    if warning:
        print(warning, flush=True)
    httpd, base = serve(endpoint)
    summary = {}
    try:
        with sync_playwright() as p:
            browser = None
            try:
                browser = open_browser(p, endpoint)
                if args.from_list:
                    replay(browser, base, args.out, args)
                    return 0
                for mode in args.modes:
                    for loop in range(args.loops):   # #2631: each loop a fresh page; --out/<mode> stays the first
                        out = args.out / mode if (args.loops == 1 and loop == 0) else args.out / f"{mode}-{loop + 1}"
                        record = patrol_mode(browser, base, out, args, mode)
                        summary[out.name] = {key: record[key] for key in
                                             ("mode", "counts", "reached_m", "route_m", "completed", "seconds", "shots", "black_shots")}
            except NoRoute as no_route:
                print(f"refused: {no_route}", file=sys.stderr)
                return EXIT_NO_ROUTE
            except Refused as refused:
                print(f"refused: {refused}", file=sys.stderr)
                return EXIT_REFUSED
            finally:
                if browser:
                    browser.close()
    finally:
        httpd.shutdown()
    (args.out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    black = [name for name, record in summary.items() if black_session(record)]
    if black:
        print(f"black: {', '.join(black)} drew black pictures (mostly black shots); the findings say nothing visual", file=sys.stderr)
        return EXIT_BLACK
    return 0


if __name__ == "__main__":
    sys.exit(main())
