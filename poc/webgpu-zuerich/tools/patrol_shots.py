"""#1535: run the Zürich PoC's patrol (?patrol=1) in a browser and photograph what it finds.

The page's car drives its loops around a centre, once per facade mode (--modes, #1547: a house can lose its walls in one mode
only); at every new finding the script beams the car to the finding's viewpoint
(window.__poc.patrol.show), takes a 1920x1080 screenshot and lets the patrol go on; every --every metres of route it takes one
more of the chase view for a visual review. Per mode it writes findings.json, the shots and ffmpeg contact sheets into
--out/<mode>/, and --out/summary.json has the counts of every mode.

    direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out <dir> [--r 400] [--cx X --cz Z]
        [--modes derived,procedural,photo]
    direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out <dir> --from-list funde.txt

--from-list replays a pasted "Funde kopieren" text (#1547) instead of patrolling: the page parses it
(window.__poc.patrol.parseReport), and for every finding the script sets its facade mode, beams the car to the viewpoint Hin
uses (patrol.showAt), marks it with the red column and takes a shot; replay.json and a contact sheet go into --out.

PW_CDP_ENDPOINT (tests/gpu_browser.py) selects the GPU browser; without it a local Chromium under SwiftShader is far too slow
for a whole patrol, so the script refuses a software renderer unless PW_ALLOW_SOFTWARE_GL=1. The page takes the WebGL2 path
(?webgl=1) on a LAN http origin; --webgpu (#1708) opens it on the routed https origin of tests/poc_backends.py instead and refuses a
fallback or software WebGPU adapter, or a page that rendered through WebGL2, whatever PW_ALLOW_SOFTWARE_GL says. ffmpeg must be on the PATH. Run it in the foreground. --budget caps the wall time per mode (the patrol stops there
and findings.json says how far it got); --warp runs the car's simulation that many times faster than real time.
"""
import argparse
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tests"))
import gpu_browser  # noqa: E402  (tests/gpu_browser.py: the GPU browser endpoint and the LAN address to serve on)
import poc_backends  # noqa: E402  (tests/poc_backends.py: the routed https origin for WebGPU and the software guards)
from playwright.sync_api import sync_playwright  # noqa: E402

READY = "() => window.__poc?.ready === true"
STATE = """() => { const p = window.__poc.patrol; const s = window.__poc.state();
  return { running: p.running, paused: p.paused, progress: p.progress, findings: p.findings, counts: p.counts,
           car: { ...s.position, heading: s.heading } }; }"""
SWIFTSHADER = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
POLL_MS = 400
SETTLE_MS = 700        # after a beam: the chase camera snaps on the next frame, the shadows and SSR take a few more
SHEET = "scale=480:-1,tile=4x4"
MODES = ("derived", "procedural", "photo")   # zuerich-buildings.js FACADE_MODES; the page starts on derived
START = "(o) => { window.__poc.setFacadeMode(o.mode); window.__poc.patrol.start({ cx: o.cx, cz: o.cz, r: o.r }); return window.__poc.facadeMode; }"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(endpoint):
    """The repo root over http, on the LAN address when the browser is on another machine (as tests/conftest.py's server)."""
    bind, host = gpu_browser.bind_for(endpoint)
    probe = socket.socket()
    probe.bind((bind, 0))
    port = probe.getsockname()[1]
    probe.close()
    httpd = http.server.ThreadingHTTPServer((bind, port), partial(QuietHandler, directory=str(ROOT)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://{host}:{port}"


def backend_of(args):
    return "webgpu" if args.webgpu else "webgl"


def page_url(base, args):
    """The page with the patrol's warp but not started: the facade mode is set first, then the patrol starts (START)."""
    return poc_backends.page_url(backend_of(args), base, f"r={args.r}&warp={args.warp}")


class Refused(Exception):
    """The browser would render in software (or WebGPU is not really WebGPU): the patrol's shots would say nothing."""


def open_page(browser, url, args):
    """A 1920x1080 page on `url`, ready and checked by the backend's guards; raises Refused when a guard fails."""
    backend = backend_of(args)
    context = browser.new_context(viewport={"width": 1920, "height": 1080})
    if backend == "webgpu":
        poc_backends.route_repo(context, ROOT)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(url, timeout=60000)
    problem = poc_backends.goto_problem(page, backend)
    if not problem:
        page.wait_for_function(READY, timeout=180000)
        problem = poc_backends.ready_problem(page, backend, os.environ)
    if problem:
        context.close()
        raise Refused(problem)
    return context, page, errors


def open_browser(p, endpoint):
    if endpoint:
        return p.chromium.connect_over_cdp(endpoint, timeout=gpu_browser.CONNECT_TIMEOUT_MS)
    print("PW_CDP_ENDPOINT is not set or not reachable: local SwiftShader, refused unless PW_ALLOW_SOFTWARE_GL=1", flush=True)
    return p.chromium.launch(args=SWIFTSHADER)


def shoot(page, out, name):
    page.screenshot(path=str(out / name))
    return name


def shoot_finding(page, out, finding, number):
    """Beams the car to the finding's viewpoint, photographs it and lets the patrol drive on from where it was."""
    page.evaluate("(key) => window.__poc.patrol.show(key)", finding["key"])
    page.wait_for_timeout(SETTLE_MS)
    name = shoot(page, out, f"finding-{number:03d}-{finding['kind']}.png")
    page.evaluate("() => window.__poc.patrol.resume()")
    return name


def patrol(page, out, args):
    """Polls the patrol until it ends or the budget is spent; returns the run record for findings.json."""
    started = time.time()
    shots = {}            # finding key -> file
    per_kind = {}
    route_shots = []
    next_route_shot = 0.0
    state = page.evaluate(STATE)
    total = state["progress"]["total"] if state["progress"] else 0
    centre = state["progress"]["centre"] if state["progress"] else None
    while state["running"] and time.time() - started < args.budget:
        for finding in reversed(state["findings"]):          # oldest first
            kind = finding["kind"]
            if finding["key"] in shots or per_kind.get(kind, 0) >= args.max_per_kind:
                continue
            per_kind[kind] = per_kind.get(kind, 0) + 1
            shots[finding["key"]] = shoot_finding(page, out, finding, len(shots) + 1)
        progress = state["progress"]
        if progress and progress["s"] >= next_route_shot:
            car = state["car"]
            name = shoot(page, out, f"route-{len(route_shots) + 1:03d}.png")
            route_shots.append({"file": name, "s": round(progress["s"]), "x": round(car["x"], 1), "z": round(car["z"], 1),
                                "heading": round(car["heading"], 3)})
            next_route_shot = progress["s"] + args.every
        page.wait_for_timeout(POLL_MS)
        state = page.evaluate(STATE)
    reached = state["progress"]["s"] if state["running"] and state["progress"] else total
    findings = [{**f, "shot": shots.get(f["key"])} for f in reversed(state["findings"])]
    return {
        "centre": centre, "r": args.r, "warp": args.warp, "route_m": round(total), "reached_m": round(reached),
        "completed": not state["running"], "seconds": round(time.time() - started), "counts": state["counts"],
        "findings": findings, "route_shots": route_shots,
    }


def contact_sheets(out, prefixes=("finding", "route")):
    """4x4 contact sheets of the finding shots and of the route shots (ffmpeg's tile filter over a glob of the PNGs)."""
    sheets = []
    for prefix in prefixes:
        if not list(out.glob(f"{prefix}-*.png")):
            continue
        target = f"sheet-{prefix}-%02d.jpg"
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-pattern_type", "glob", "-i", str(out / f"{prefix}-*.png"),
               "-vf", SHEET, str(out / target)]
        done = subprocess.run(cmd, check=False, capture_output=True, text=True)
        if done.returncode != 0:
            print(f"ffmpeg failed ({done.returncode}): {done.stderr.strip()}", flush=True)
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
    ap.add_argument("--cx", type=float, default=None, help="centre x (world m); default: the page's start, Limmatquai")
    ap.add_argument("--cz", type=float, default=None, help="centre z (world m)")
    ap.add_argument("--r", type=float, default=400, help="radius of the outermost loop, m (default 400)")
    ap.add_argument("--warp", type=int, default=6, help="simulation speed-up, 1 to 8 (default 6)")
    ap.add_argument("--every", type=float, default=150, help="metres of route between two review shots (default 150)")
    ap.add_argument("--max-per-kind", type=int, default=30, help="finding shots per kind (default 30); all stay in findings.json")
    ap.add_argument("--budget", type=float, default=540, help="wall-time budget per mode in seconds (default 540)")
    ap.add_argument("--from-list", type=Path, default=None,
                    help="a pasted 'Funde kopieren' text: photograph its findings instead of patrolling")
    ap.add_argument("--modes", type=parse_modes, default=list(MODES),
                    help="facade modes to patrol, comma-separated (default derived,procedural,photo)")
    ap.add_argument("--webgpu", action="store_true",
                    help="#1708: the WebGPU path on the routed https origin instead of ?webgl=1 (needs a real GPU adapter)")
    return ap.parse_args(argv)


def patrol_mode(browser, base, out, args, mode):
    """One patrol in one facade mode, in a fresh page; returns its run record."""
    out.mkdir(parents=True, exist_ok=True)
    context, page, errors = open_page(browser, page_url(base, args), args)
    page.evaluate("() => document.body.classList.add('clean-view')")   # H: no HUD, no panel over the scene
    shown = page.evaluate(START, {"mode": mode, "cx": args.cx, "cz": args.cz, "r": args.r})
    record = patrol(page, out, args)
    record["mode"] = shown
    record["console_errors"] = errors
    context.close()
    record["sheets"] = contact_sheets(out)
    (out / "findings.json").write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{out} [{shown}]: {len(record['findings'])} findings {record['counts']}, {len(record['route_shots'])} route shots, "
          f"{record['reached_m']} of {record['route_m']} m in {record['seconds']} s, sheets {record['sheets']}", flush=True)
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
    if shutil.which("ffmpeg") is None:
        print("ffmpeg is not on the PATH", file=sys.stderr)
        return 2
    args.out.mkdir(parents=True, exist_ok=True)
    endpoint, warning = gpu_browser.resolve_endpoint(os.environ)
    if warning:
        print(warning, flush=True)
    httpd, base = serve(endpoint)
    summary = {}
    try:
        with sync_playwright() as p:
            browser = open_browser(p, endpoint)
            try:
                if args.from_list:
                    replay(browser, base, args.out, args)
                    return 0
                for mode in args.modes:
                    record = patrol_mode(browser, base, args.out / mode, args, mode)
                    summary[mode] = {key: record[key] for key in ("mode", "counts", "reached_m", "route_m", "completed", "seconds")}
            except Refused as refused:
                print(f"refused: {refused}", file=sys.stderr)
                return 3
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    (args.out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
