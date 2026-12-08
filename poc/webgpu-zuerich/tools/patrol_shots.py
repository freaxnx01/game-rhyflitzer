"""#1535: run the Zürich PoC's patrol (?patrol=1) in a browser and photograph what it finds.

The page's car drives its loops around a centre; at every new finding the script beams the car to the finding's viewpoint
(window.__poc.patrol.show), takes a 1920x1080 screenshot and lets the patrol go on; every --every metres of route it takes one
more of the chase view for a visual review. It writes findings.json, the shots and ffmpeg contact sheets into --out.

    direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/patrol_shots.py --out <dir> [--r 400] [--cx X --cz Z]

PW_CDP_ENDPOINT (tests/gpu_browser.py) selects the GPU browser; without it a local Chromium under SwiftShader is far too slow
for a whole patrol. ffmpeg must be on the PATH. Run it in the foreground. --budget caps the wall time (the patrol stops there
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
from playwright.sync_api import sync_playwright  # noqa: E402

READY = "() => window.__poc?.ready === true"
STATE = """() => { const p = window.__poc.patrol; const s = window.__poc.state();
  return { running: p.running, paused: p.paused, progress: p.progress, findings: p.findings, counts: p.counts,
           car: { ...s.position, heading: s.heading } }; }"""
SWIFTSHADER = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
POLL_MS = 400
SETTLE_MS = 700        # after a beam: the chase camera snaps on the next frame, the shadows and SSR take a few more
SHEET = "scale=480:-1,tile=4x4"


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


def page_url(base, args):
    query = f"webgl=1&patrol=1&r={args.r}&warp={args.warp}"
    if args.cx is not None and args.cz is not None:
        query += f"&cx={args.cx}&cz={args.cz}"
    return f"{base}/poc/webgpu-zuerich/?{query}"


def open_browser(p, endpoint):
    if endpoint:
        return p.chromium.connect_over_cdp(endpoint, timeout=gpu_browser.CONNECT_TIMEOUT_MS)
    print("PW_CDP_ENDPOINT is not set or not reachable: local SwiftShader, expect a very slow patrol", flush=True)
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


def contact_sheets(out):
    """4x4 contact sheets of the finding shots and of the route shots (ffmpeg's tile filter over a glob of the PNGs)."""
    sheets = []
    for prefix in ("finding", "route"):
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


def parse_args(argv):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, required=True, help="output directory (shots, findings.json, contact sheets)")
    ap.add_argument("--cx", type=float, default=None, help="centre x (world m); default: the page's start, Limmatquai")
    ap.add_argument("--cz", type=float, default=None, help="centre z (world m)")
    ap.add_argument("--r", type=float, default=400, help="radius of the outermost loop, m (default 400)")
    ap.add_argument("--warp", type=int, default=6, help="simulation speed-up, 1 to 8 (default 6)")
    ap.add_argument("--every", type=float, default=150, help="metres of route between two review shots (default 150)")
    ap.add_argument("--max-per-kind", type=int, default=30, help="finding shots per kind (default 30); all stay in findings.json")
    ap.add_argument("--budget", type=float, default=540, help="wall-time budget in seconds (default 540)")
    return ap.parse_args(argv)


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
    try:
        with sync_playwright() as p:
            browser = open_browser(p, endpoint)
            context = browser.new_context(viewport={"width": 1920, "height": 1080})
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.goto(page_url(base, args), timeout=60000)
            page.wait_for_function(READY, timeout=180000)
            page.evaluate("() => document.body.classList.add('clean-view')")   # H: no HUD, no panel over the scene
            record = patrol(page, args.out, args)
            record["console_errors"] = errors
            context.close()
            browser.close()
    finally:
        httpd.shutdown()
    record["sheets"] = contact_sheets(args.out)
    (args.out / "findings.json").write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{args.out}: {len(record['findings'])} findings {record['counts']}, {len(record['route_shots'])} route shots, "
          f"{record['reached_m']} of {record['route_m']} m in {record['seconds']} s, sheets {record['sheets']}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
