#!/usr/bin/env python3
"""#550: the weak-hardware probe. Loads the real game in the GPU browser under CDP-throttled
"old laptop" and "old phone" profiles and measures what a reader on weak hardware feels: ms to the start
screen and to the world, the per-stage build times (the game's own console lines), transferred bytes, JS
heap, and the fps over 10 s per heavy scene (Sisseln, the Hideout, the prop yard) -- plus what a reader
without WebGL sees.

    python scripts/perfprobe.py --out /tmp/perf-xyz                  # all three profiles + the WebGL-off run
    python scripts/perfprobe.py --out /tmp/perf-xyz --profile phone   # one profile only

Needs the GPU browser (PW_CDP_ENDPOINT, tests/gpu_browser.py); without it the script exits (#2381). The CPU and the
network are throttled, the GPU is not: the fps is the GPU browser's, never a weak device's. Real-device numbers come
from the checklist in the report (open the game with ?debug). Raw <profile>.json, webgl-off.json and summary.md go to
--out; profiles already measured in --out are kept, so a rerun can refresh a single one. Use a new --out directory
when older results in it were measured before #2381 (SwiftShader). No tokens, no CI, files nothing.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))   # shots.py: the static server and the READY/LOADED waits
sys.path.insert(0, str(ROOT / "tests"))     # hermetic_api.py: the gallery stub, like shots.py

# "old laptop" and "old phone" as CDP can fake them (the issue allows throttled profiles; Chrome's named
# presets change between versions, so the numbers are ours). cpu: Emulation.setCPUThrottlingRate rate;
# net: Mbit/s-class down/up and RTT for Network.emulateNetworkConditions; phone adds a Pixel-class viewport.
PROFILES = {
    "baseline": {"cpu": 1, "net": None, "viewport": None, "dpr": None, "touch": False},
    "laptop": {"cpu": 4, "net": {"down_kbps": 10000, "up_kbps": 2000, "rtt_ms": 40}, "viewport": None, "dpr": None, "touch": False},
    "phone": {"cpu": 6, "net": {"down_kbps": 4000, "up_kbps": 1000, "rtt_ms": 150},
              "viewport": {"width": 412, "height": 915}, "dpr": 2.625, "touch": True},
}
SCENES = ("sisseln", "hideout", "props")   # the issue's three heavy places; SISSLEN_* is the Hinterdorfstrasse drive
STAGE_RE = re.compile(r"^Building the world: the (\w+) stage took (\d+) ms\.$")   # game.js logStageDone


def network_conditions(net: dict | None) -> dict:
    """CDP Network.emulateNetworkConditions params; throughput is bytes/second, -1 = not throttled."""
    if net is None:
        return {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1}
    return {"offline": False, "latency": net["rtt_ms"],
            "downloadThroughput": net["down_kbps"] * 1000 / 8, "uploadThroughput": net["up_kbps"] * 1000 / 8}


def parse_stage_times(lines: list[str]) -> dict[str, int]:
    """Stage -> ms, in the order the game logged the lines; stages that never appear are simply absent."""
    times = {}
    for line in lines:
        found = STAGE_RE.match(line)
        if found:
            times[found.group(1)] = int(found.group(2))
    return times


def top_requests(requests: list[dict], n: int = 5) -> list[dict]:
    """The n largest requests; a missing or null byte count reads as 0 (failed or unmeasured)."""
    filled = [{**r, "bytes": r.get("bytes") or 0} for r in requests]
    return sorted(filled, key=lambda r: r["bytes"], reverse=True)[:n]


def secs(ms) -> str:
    return "-" if ms is None else f"{ms / 1000:.1f} s"


def megabytes(b) -> str:
    return "-" if b is None else f"{b / 1e6:.1f} MB"   # 1 MB = 1 000 000 bytes, like the plan


def count(n) -> str:
    return f"{n / 1e6:.1f} M" if n >= 1e6 else f"{n / 1e3:.1f} k" if n >= 1e3 else f"{n}"


def scene_cell(scene: dict) -> str:
    if "skipped" in scene:
        return f"skipped ({scene['skipped']})"
    return f"{scene['fps']:.1f} fps · {scene['calls']} calls · {count(scene['triangles'])} tris · {scene['phys_ms']:.1f} ms sim"


def heap_cell(result: dict) -> str:
    if result.get("heap_mb") is None:
        return "-"
    after = result.get("heap_after_mb")
    base = f"{result['heap_mb']:.0f}"
    return f"{base} / {after:.0f} MB" if after is not None else f"{base} MB"


def summary_table(results: dict[str, dict]) -> str:
    """The one Markdown table for the report; the fps columns name the GPU browser so nobody reads them as a device's fps."""
    header = ["Profile", "Start screen", "World loaded", "Transferred", "Heap"]
    header += [f"{s}: fps (GPU browser) / calls / tris / sim ms" for s in SCENES]
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    for name, result in results.items():
        row = [name, secs(result.get("ready_ms")), secs(result.get("loaded_ms")),
               megabytes(result.get("bytes")), heap_cell(result)]
        row += [scene_cell(result.get("scenes", {}).get(s, {"skipped": "not measured"})) for s in SCENES]
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


# ---------- the browser run (Playwright sync API; the unit tests never get here) ----------

SISSLEN = (1620, -468, 0)   # the plan's Hinterdorfstrasse spot (docs/gallery/shots.json parks there), th 0 = heading east
FPS_WINDOW = """() => new Promise(r => { let n = 0; const t0 = performance.now(); (function f() { n++; if (performance.now() - t0 < 10000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); })(); })"""
OVERLAY_VISIBLE = """() => { const e = document.querySelector('#overlay'); if (!e || e.hidden) return false;
  const c = getComputedStyle(e); return c.display !== 'none' && c.visibility !== 'hidden' && e.getClientRects().length > 0; }"""
# a CDP connection takes no launch flags, so WebGL goes missing inside the page: getContext answers null, as with --disable-webgl
WEBGL_OFF = """(() => { for (const Canvas of [window.HTMLCanvasElement, window.OffscreenCanvas]) { if (!Canvas) continue;
  const original = Canvas.prototype.getContext;
  Canvas.prototype.getContext = function (type, ...rest) { return /webgl/i.test(type) ? null : original.call(this, type, ...rest); }; } })()"""
KEEP_METRICS = ("JSHeapUsedSize", "Nodes")   # CDP Performance.getMetrics
WAIT_MS = 600_000   # shots.T (240 s) is the unthrottled budget; at 6x CPU the build alone runs ~200 s, so the probe waits 10 min
QUIET_CAP_S = 40.0   # the wait_for_quiet budget: a lazy model still downloading when the scenes end gets this long to land


def parse_args(argv):
    ap = argparse.ArgumentParser(description="Measure the real game under throttled weak-device profiles (#550).")
    ap.add_argument("--out", type=Path, required=True,
                    help="output directory: <profile>.json, webgl-off.json, summary.md (earlier JSONs are kept)")
    ap.add_argument("--profile", action="append", choices=list(PROFILES), metavar="NAME",
                    help="measure only this profile (repeatable; default: all three)")
    args = ap.parse_args(argv)
    args.profile = args.profile or list(PROFILES)
    return args


def context_options(profile: dict) -> dict:
    """The profile's device shape: a phone viewport with its DPR and touch; None keeps the desktop defaults."""
    options = {}
    if profile["viewport"]:
        options["viewport"] = profile["viewport"]
    if profile["dpr"]:
        options["device_scale_factor"] = profile["dpr"]
    if profile["touch"]:
        options["has_touch"] = True
    return options


def place_scene(page, scene: str) -> None:
    """Teleport the car to the scene's spot; a world without the hook raises, and the scene is recorded as skipped."""
    place = "([x, z, th]) => window.__mm.place(x, z, th)"
    if scene == "sisseln":
        page.evaluate(place, list(SISSLEN))
    elif scene == "hideout":
        mouth = page.evaluate("() => window.__mm.hideout() && window.__mm.hideout().mouth")
        if not mouth:
            raise RuntimeError("hideout() is null")
        page.evaluate(place, [*mouth, 0])
    else:
        start = page.evaluate("() => window.__mm.yard() && window.__mm.yard().start")
        if not start:
            raise RuntimeError("yard() is null")
        page.evaluate(place, [start["x"], start["z"], start["th"]])


def measure_scene(page, scene: str) -> dict:
    """The fps over a 10 s real-time window (rAF callbacks per second), then the scene's render and sim cost."""
    drive = scene == "sisseln"   # the drive through Sisseln: W held, east along the Hinterdorfstrasse
    place_scene(page, scene)
    if drive:
        page.keyboard.down("KeyW")
    try:
        fps = page.evaluate(FPS_WINDOW)
    finally:
        if drive:
            page.keyboard.up("KeyW")
    info = page.evaluate("() => window.__mm.renderInfo()")
    phys_ms = page.evaluate("() => window.__mm.physMs")
    return {"fps": round(fps, 2), "calls": info["calls"], "triangles": info["triangles"], "phys_ms": round(phys_ms, 2)}


def wire_cdp(context, page, profile: dict):
    """Cache off, the profile's network and CPU throttles on; returns (cdp, urls, sizes, activity) for the byte
    accounting. activity["outstanding"] holds the ids of the started-but-not-finished requests, so wait_for_quiet
    can wait the lazy downloads out (a redirect reuses the requestId, so a set, not a counter)."""
    urls, sizes = {}, {}
    activity = {"outstanding": set()}

    def noted(request_id, encoded):
        sizes[request_id] = encoded or 0
        activity["outstanding"].discard(request_id)

    cdp = context.new_cdp_session(page)
    cdp.on("Network.responseReceived", lambda p: urls.__setitem__(p["requestId"], p["response"]["url"]))
    cdp.on("Network.requestWillBeSent", lambda p: activity["outstanding"].add(p["requestId"]))
    cdp.on("Network.loadingFinished", lambda p: noted(p["requestId"], p.get("encodedDataLength")))
    cdp.on("Network.loadingFailed", lambda p: activity["outstanding"].discard(p["requestId"]))
    cdp.send("Network.enable", {})
    cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
    cdp.send("Network.emulateNetworkConditions", network_conditions(profile["net"]))
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": profile["cpu"]})
    cdp.send("Performance.enable", {})
    return cdp, urls, sizes, activity


def used_heap_mb(cdp) -> float:
    """The JS heap in MiB from CDP; the headless shell's performance.memory reports a bogus constant, CDP does not."""
    for metric in cdp.send("Performance.getMetrics")["metrics"]:
        if metric["name"] == "JSHeapUsedSize":
            return round(metric["value"] / 2 ** 20, 1)
    return 0.0


def wait_for_quiet(page, activity: dict) -> None:
    """Let the requests still in flight (the hideout's lazy Eiffel tower, 3.1 MB) land before the byte count is
    final: only ids gone from activity["outstanding"] are safely past context.close()."""
    start = time.monotonic()
    while activity["outstanding"] and time.monotonic() - start < QUIET_CAP_S:
        page.wait_for_timeout(500)   # pumps the event loop, so the loadingFinished/loadingFailed handlers drain the set


def measure_profile(browser, base_url: str, name: str) -> dict:
    """One cold visit under the profile's throttles: load times, stage ms, bytes, heap, then the three scenes."""
    import shots
    import hermetic_api
    profile = PROFILES[name]
    context = browser.new_context(locale="en-US", **context_options(profile))
    hermetic_api.route_gallery(context)
    page = context.new_page()
    console, errors, crashed = [], [], []
    page.on("console", lambda msg: (errors if msg.type == "error" else console).append(msg.text))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("crash", lambda: crashed.append(True))
    cdp, urls, sizes, activity = wire_cdp(context, page, profile)
    try:
        t0 = time.monotonic()
        page.goto(f"{base_url}/index.html?region=hochrhein", timeout=WAIT_MS)
        page.wait_for_function(shots.READY, timeout=WAIT_MS)
        ready_ms = round((time.monotonic() - t0) * 1000)
        page.click("#startbtn", timeout=WAIT_MS)
        page.wait_for_function(shots.LOADED, arg=True, timeout=WAIT_MS)
        loaded_ms = round((time.monotonic() - t0) * 1000)
        heap_mb = used_heap_mb(cdp)
        scenes = {}
        for scene in SCENES:
            print(f"{name}: measuring the {scene} scene ...", flush=True)
            try:
                scenes[scene] = measure_scene(page, scene)
            except Exception as error:   # a scene that cannot be placed must not stop the others
                scenes[scene] = {"skipped": str(error)}
        wait_for_quiet(page, activity)
        heap_after_mb = used_heap_mb(cdp)
        raw = cdp.send("Performance.getMetrics")["metrics"]
        metrics = {m["name"]: m["value"] for m in raw if m["name"] in KEEP_METRICS}
    finally:
        context.close()
    requests = [{"url": urls.get(rid, "?"), "bytes": size} for rid, size in sizes.items()]
    return {"ready_ms": ready_ms, "loaded_ms": loaded_ms, "stages": parse_stage_times(console),
            "bytes": sum(sizes.values()), "top": top_requests(requests),
            "heap_mb": heap_mb, "heap_after_mb": heap_after_mb, "metrics": metrics,
            "scenes": scenes, "errors": errors, "crashed": bool(crashed)}


def measure_webgl_off(browser, base_url: str) -> dict:
    """A reader without WebGL: what stays on screen and the first page error; the waits are bounded so the probe never hangs."""
    import shots
    import hermetic_api
    from playwright.sync_api import TimeoutError as PlaywrightTimeout
    try:
        context = browser.new_context(locale="en-US")
        context.add_init_script(WEBGL_OFF)
        hermetic_api.route_gallery(context)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{base_url}/index.html?region=hochrhein", timeout=60000)
        ready = True
        try:
            page.wait_for_function(shots.READY, timeout=60000)
        except PlaywrightTimeout:
            ready = False
        if ready:
            page.click("#startbtn", timeout=60000)
            page.wait_for_timeout(30000)
        return {"ready": ready,
                "loadmsg": page.evaluate("() => document.querySelector('#loadmsg')?.textContent ?? null"),
                "overlay_visible": page.evaluate(OVERLAY_VISIBLE),
                "first_error": errors[0] if errors else None}
    finally:
        context.close()


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def main(argv=None) -> int:
    args = parse_args(argv)
    import os
    import gpu_browser
    endpoint = gpu_browser.require_endpoint(os.environ)
    args.out.mkdir(parents=True, exist_ok=True)
    import shots
    from playwright.sync_api import sync_playwright
    httpd, base_url = shots.serve(endpoint)
    results = {}
    try:
        with sync_playwright() as p:
            browser = gpu_browser.connect(p.chromium, endpoint, os.environ)
            try:
                for name in args.profile:
                    print(f"Measuring the {name} profile ...", flush=True)
                    try:
                        results[name] = measure_profile(browser, base_url, name)
                    except Exception as error:   # one dead profile must not stop the others or the WebGL-off run
                        results[name] = {"error": str(error)}
                        print(f"{name}: FAILED ({error})", file=sys.stderr, flush=True)
                    write_json(args.out / f"{name}.json", results[name])
                    if "error" not in results[name]:
                        print(f"{name}: world loaded in {secs(results[name]['loaded_ms'])}, "
                              f"{megabytes(results[name]['bytes'])} transferred.", flush=True)
                print("Measuring the WebGL-off run ...", flush=True)
                write_json(args.out / "webgl-off.json", measure_webgl_off(browser, base_url))
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    for name in PROFILES:   # a rerun refreshes only the selected profiles; earlier JSONs still join the summary
        path = args.out / f"{name}.json"
        if name not in results and path.exists():
            results[name] = json.loads(path.read_text(encoding="utf-8"))
    summary = args.out / "summary.md"
    summary.write_text(summary_table(results) + "\n", encoding="utf-8")
    print(f"Summary: {summary}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
