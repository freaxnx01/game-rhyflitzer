#!/usr/bin/env python3
"""tools/load_peak.py (#2150): per-stage memory during the world build, on the GPU browser the #2146 measurement
used. Confirms how far roleseal.js (merging and freeing a role as soon as its parts are complete, instead of
holding every role's parts until the very end) lowers the load peak.

    PW_CDP_ENDPOINT=http://192.168.1.120:9223 python3 tools/load_peak.py [--query gfx=full]

Needs the GPU browser (PW_CDP_ENDPOINT, tests/gpu_browser.py) -- this tool never launches a local browser;
SwiftShader's numbers are not the ones iOS cares about. Two fresh-context page loads:

  plain   the browser's own memory while nothing holds the build back, for the overall sampled peak: CDP's
          Runtime.getHeapUsage polled every 0.1 s (a lower bound -- it undercounts whatever V8 has not paid
          out yet, and the real peak can fall between two samples).
  hooked  game.js awaits window.__loadStageHook(stage) as the first line of loadStage() when the hook is set.
          This tool's hook logs "LOADPEAK <stage>", this script reads the heap, forces a GC
          (HeapProfiler.collectGarbage), reads the heap again, then resolves the hook's promise. That pins the
          live size at every stage boundary, which the sampled peak alone cannot (V8 collects on its own
          schedule, not at a stage line).

Never a CDP breakpoint: collectGarbage hangs while the page is paused (tested).
"""
from __future__ import annotations

import argparse
import asyncio
import http.server
import os
import socket
import sys
import threading
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))   # gpu_browser.py: stdlib only

import gpu_browser  # noqa: E402

PIN = "season=green&advent=0"
SETTLE_S = 15
POLL_S = 0.1
READY_TIMEOUT_MS = 900000


def start_ready(hook="sim"):
    """Copied from tests/conftest.py: the world is loaded and the start car is ready."""
    return ("() => window.__mm && window.__mm." + hook + " && document.querySelector('#worldstatus')?.textContent"
            " && (() => { const id = window.__mm.carsel?.().id, d = id && window.__mm.vehicles?.()[id];"
            " return !!d && (!d.gltf || ['ready', 'failed'].includes(window.__mm.gltfVehicle(d.gltf.id).state)); })()")


def serve(endpoint):
    """A static server for the repo root, on the LAN when the GPU browser is remote (tests/conftest.py's server fixture)."""
    bind, host = gpu_browser.bind_for(endpoint)
    sock = socket.socket(); sock.bind((bind, 0)); port = sock.getsockname()[1]; sock.close()
    handler = partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer((bind, port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://{host}:{port}"


def fmt_mb(n):
    return f"{n / 1_048_576:.1f}"


async def heap_bytes(cdp):
    usage = await cdp.send("Runtime.getHeapUsage")
    return usage["usedSize"] + usage["backingStorageSize"]


async def sample_peak(cdp, state):
    while state["on"]:
        size = await heap_bytes(cdp)
        state["peak"] = max(state["peak"], size)
        await asyncio.sleep(POLL_S)


async def plain_load(browser, base_url, query):
    """The overall sampled peak and the settled size, with nothing holding the build back."""
    context = await browser.new_context(viewport={"width": 960, "height": 540}, locale="en-US")
    page = await context.new_page()
    cdp = await context.new_cdp_session(page)
    await cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
    state = {"on": True, "peak": 0}
    sampler = asyncio.create_task(sample_peak(cdp, state))
    await page.goto(f"{base_url}/index.html?{PIN}&{query}")
    await page.wait_for_function(start_ready(), timeout=READY_TIMEOUT_MS)
    await page.wait_for_timeout(SETTLE_S * 1000)
    state["on"] = False
    await sampler
    await cdp.send("HeapProfiler.collectGarbage")
    settled = await heap_bytes(cdp)
    await context.close()
    return state["peak"], settled


async def hooked_load(browser, base_url, query):
    """Before-GC and live heap size at every loadStage() boundary, via window.__loadStageHook."""
    context = await browser.new_context(viewport={"width": 960, "height": 540}, locale="en-US")
    page = await context.new_page()
    cdp = await context.new_cdp_session(page)
    await cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
    rows = []

    async def on_console(msg):
        if not msg.text.startswith("LOADPEAK "):
            return
        stage = msg.text[len("LOADPEAK "):]
        before = await heap_bytes(cdp)
        await cdp.send("HeapProfiler.collectGarbage")
        live = await heap_bytes(cdp)
        rows.append((stage, before, live))
        await page.evaluate("window.__lpGo()")

    page.on("console", lambda msg: asyncio.ensure_future(on_console(msg)))
    await page.add_init_script(
        "window.__loadStageHook = (s) => new Promise((r) => { window.__lpGo = r; console.info('LOADPEAK ' + s); });"
    )
    await page.goto(f"{base_url}/index.html?{PIN}&{query}")
    await page.wait_for_function(start_ready(), timeout=READY_TIMEOUT_MS)
    await page.wait_for_timeout(SETTLE_S * 1000)
    await cdp.send("HeapProfiler.collectGarbage")
    settled = await heap_bytes(cdp)
    await context.close()
    return rows, settled


async def run(query, endpoint):
    from playwright.async_api import async_playwright
    httpd, base_url = serve(endpoint)
    try:
        async with async_playwright() as p:
            browser = await p.chromium.connect_over_cdp(endpoint)   # #2458: inside main's gpu_browser.leased_endpoint
            peak, plain_settled = await plain_load(browser, base_url, query)
            rows, hooked_settled = await hooked_load(browser, base_url, query)
            await browser.close()
    finally:
        httpd.shutdown()
    print(f"{'stage':<12} {'before GC':>10} {'live':>10}  (MB)")
    for stage, before, live in rows:
        print(f"{stage:<12} {fmt_mb(before):>10} {fmt_mb(live):>10}")
    print(f"\nsampled peak (plain load):  {fmt_mb(peak)} MB")
    print(f"settled size (plain load):  {fmt_mb(plain_settled)} MB")
    print(f"settled size (hooked load): {fmt_mb(hooked_settled)} MB")


def parse_args(argv):
    ap = argparse.ArgumentParser(description="Per-stage world-build memory, before/after each roleseal.js seal point (#2150).")
    ap.add_argument("--query", default="gfx=full", help="query string appended to the page URL (default gfx=full)")
    return ap.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    with gpu_browser.leased_endpoint(os.environ) as endpoint:   # #2458: waits for a free GPU browser before anything
        asyncio.run(run(args.query, endpoint))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
