#!/usr/bin/env python3
"""#238: first-frame boot measurements, the numbers behind the gpu loading stage.

Boots the game like a player would and reports what __mm.boot() saw: per-stage ms, the shader
pre-compile, the warm-up frame and the first real loop frame, plus the program counts. One JSON
line per run, then one "median" line. Against a checkout without __mm.boot (main before this
change) it falls back to the game's per-stage console lines and __mm.frameMs(1), the rAF gap the
first frame leaves.

    python3 scripts/first_frame.py --runs 3                      # the real world, local SwiftShader
    python3 scripts/first_frame.py --runs 3 --block-terrain     # the .mmh 404ed, like the test helpers
    python3 scripts/first_frame.py --url http://localhost:8000  # an already-served checkout (e.g. a main worktree)
    PW_CDP_ENDPOINT=http://…:9222 python3 scripts/first_frame.py # a real GPU browser over CDP (#304)

No tokens, no CI, files nothing. Exit 0 with valid JSON on stdout.
"""
from __future__ import annotations

import argparse
import http.server
import json
import os
import re
import socket
import statistics
import sys
from functools import partial
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))   # gpu_browser.py: the opt-in GPU browser, resolved like conftest does

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
START_READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"
FIRST_FRAME = "() => window.__mm.boot().programsFirst !== null"
STAGE_RE = re.compile(r"^Building the world: the (\w+) stage took (\d+) ms\.$")   # game.js logStageDone
DONE_RE = re.compile(r"^Building the world: done after (\d+) ms\.$")   # game.js endLoading
# Against a checkout without __mm.boot (main before #238) the first frame is measured in the page, not from the test
# side: an in-page timer watches __mm.renderInfo().calls (zero until the loop's first renderer.render finishes; the
# loading screen paints no frame). __mm.frameMs(1) from the test side cannot work there: the module's last task ends
# with requestAnimationFrame(loop), so the first frame has always rendered by the time a poll resolves, and an
# in-page timer loses the race to that same frame about as often as it wins it.
FIRST_FRAME_PROBE = """
window.__firstFrameDone = null;
const iv = setInterval(() => {
  if (window.__mm && window.__mm.renderInfo && window.__firstFrameDone === null) {
    const r = window.__mm.renderInfo();
    if (r.calls > 0) { window.__firstFrameDone = Math.round(performance.now()); clearInterval(iv); }
  }
}, 2);
"""


def parse_stage_times(lines: list[str]) -> dict[str, int]:
    """Stage -> ms from the game's own console lines, in the order they were logged."""
    times = {}
    for line in lines:
        found = STAGE_RE.match(line)
        if found:
            times[found.group(1)] = int(found.group(2))
    return times


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    """No per-request log lines -- stdout carries one JSON line per run and nothing else."""

    def log_message(self, *args):
        pass


def start_server(directory: Path, bind: str) -> tuple[str, http.server.ThreadingHTTPServer]:
    """Serve `directory` on a free port; the caller shuts the server down."""
    s = socket.socket(); s.bind((bind, 0)); port = s.getsockname()[1]; s.close()
    handler = partial(_QuietHandler, directory=str(directory))
    httpd = http.server.ThreadingHTTPServer((bind, port), handler)
    import threading
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://{'127.0.0.1' if bind == '127.0.0.1' else bind}:{port}", httpd


def open_browser(p, endpoint):
    """The GPU browser over CDP when PW_CDP_ENDPOINT names a reachable one, else local SwiftShader."""
    if endpoint is None:
        return p.chromium.launch(args=ARGS)
    return p.chromium.connect_over_cdp(endpoint, timeout=30000)


def one_run(browser, url: str, block_terrain: bool) -> dict:
    page = browser.new_page(viewport={"width": 480, "height": 270})
    if block_terrain:
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    lines = []
    page.on("console", lambda m: lines.append(m.text))
    page.add_init_script(FIRST_FRAME_PROBE)   # only read on checkouts without __mm.boot; it retires at the first render
    page.goto(f"{url}/index.html")
    page.wait_for_function(START_READY, timeout=240000)
    has_boot = page.evaluate("() => typeof window.__mm.boot === 'function'")
    result: dict = {"loadavg": [round(v, 2) for v in os.getloadavg()]}
    if has_boot:   # this change: the timings the warm-up recorded
        page.wait_for_function(FIRST_FRAME, timeout=180000)
        boot = page.evaluate("() => window.__mm.boot()")
        result.update(boot)
        result["loadTotalMs"] = round(sum(boot["stages"].values()))
    else:   # main: the console lines, and endLoading -> the first frame as the in-page probe saw it
        result["stages"] = parse_stage_times(lines)
        result["loadTotalMs"] = round(sum(result["stages"].values()))
        done = [int(m.group(1)) for m in map(DONE_RE.match, lines) if m]
        result["endLoadingMs"] = done[-1] if done else None
        page.wait_for_function("() => window.__firstFrameDone !== null", timeout=180000)
        first_done = page.evaluate("() => window.__firstFrameDone")
        result["firstFrameMs"] = first_done - result["endLoadingMs"] if result["endLoadingMs"] is not None else None
    page.close()
    return result


def medians(runs: list[dict]) -> dict:
    """Per-key medians; `loadavg` per column, nested `stages` per stage; non-numeric keys and the run number are dropped."""
    out: dict = {}
    for key in runs[0]:
        if key in ("run", "stages"):
            continue
        values = [r[key] for r in runs if r.get(key) is not None]
        if not values:
            continue
        if key == "loadavg":
            out[key] = [round(statistics.median(v[i] for v in values), 2) for i in range(3)]
        elif all(isinstance(v, (int, float)) for v in values):
            out[key] = round(statistics.median(values))
    if all("stages" in r for r in runs):
        out["stages"] = {k: round(statistics.median(r["stages"][k] for r in runs if k in r["stages"])) for k in runs[0]["stages"]}
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", type=int, default=3, help="boots per invocation (default 3)")
    ap.add_argument("--block-terrain", action="store_true", help="404 the terrain .mmh, like the test helpers")
    ap.add_argument("--url", default=None, help="an already-served checkout; default: serve this repo")
    args = ap.parse_args()

    import gpu_browser
    endpoint, warning = gpu_browser.resolve_endpoint(os.environ)
    if warning:
        print(warning, file=sys.stderr)

    httpd = None
    url = args.url
    if url is None:
        bind, _ = gpu_browser.bind_for(endpoint)
        url, httpd = start_server(ROOT, bind)
    try:
        with sync_playwright() as p:
            browser = open_browser(p, endpoint)
            runs = []
            for i in range(args.runs):
                result = one_run(browser, url.rstrip("/"), args.block_terrain)
                result["run"] = i + 1
                runs.append(result)
                print(json.dumps(result))
            if endpoint is None:
                browser.close()
        print(json.dumps({"median": medians(runs)}))
    finally:
        if httpd is not None:
            httpd.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
