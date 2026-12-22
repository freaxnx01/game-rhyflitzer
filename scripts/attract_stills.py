#!/usr/bin/env python3
"""#2071: re-takes the six stills that run behind the load box (assets/attract/*.webp).

The pictures are the attract tour's own scenes: the script boots the game, asks the running tour for one scene at a
time (__mm.attractGo), waits until that scene is placed and playing, and grabs the canvas. So the stills always show
exactly what the live tour shows a second later -- re-run it after a graphics change.

    python3 scripts/attract_stills.py                 # the GPU browser when PW_CDP_ENDPOINT is set, else SwiftShader
    python3 scripts/attract_stills.py --width 1280    # the stored width (the viewport is always 16:9)

A SwiftShader capture is flat and dark compared with the real renderer. Say so in the PR when the stills were taken
without a GPU browser, so the operator can re-take them.

All six stills are skipped unless --all is given: they are hand-framed, see HAND_FRAMED.
"""
import argparse
import base64
import http.server
import os
import socket
import subprocess
import sys
import threading
from functools import partial
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
OUT = ROOT / "assets" / "attract"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent"

# the six pictures of the spec, each named after the tour scene it is taken from, and how far into that scene
SHOTS = [
    ("plane-rhine", "planes-rhine", 4.0),
    ("heli-holzbruecke", "heli-holzbruecke", 3.5),
    ("train", "train", 3.5),
    ("postauto-sisseln", "postauto-thanks", 3.0),
    ("ente-1952", "duck-1952", 3.5),
    ("cablecar-future", "cablecar-future", 3.5),
]

# Hand-framed stills (framed by hand on the GPU browser, #2308, #2326: subject in the lower third, clear of the load
# box, tour scene with a raised follow.look, see the #2326 spec) — the tour scene cannot frame their subject there, so
# a re-run would put the covered framing back. --all re-takes them too.
HAND_FRAMED = {"plane-rhine", "heli-holzbruecke", "train", "postauto-sisseln", "ente-1952", "cablecar-future"}


def serve():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    handler = partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{port}"


def grab(page, scene_id, seconds, png):
    """Forces one tour scene, steps it to `seconds` and writes the canvas to `png`.

    The picture comes from __mm.tick(dt, {grab}) (#875), not from a locator screenshot: the renderer keeps no
    drawing buffer, so the canvas has to be read in the same task that drew it -- and Playwright would never call
    an animating canvas stable anyway."""
    page.evaluate("() => window.__mm.stepped(true)")
    page.evaluate(f"() => window.__mm.attractGo({scene_id!r})")
    for _ in range(4):                                   # the dip, the placement and the lift, one frame each
        page.evaluate("() => window.__mm.tick(1/60)")
    state = page.evaluate("() => window.__mm.attract()")
    if state["scene"] != scene_id:
        raise SystemExit(f"{scene_id}: the tour placed {state['scene']} instead ({state})")
    for _ in range(int(seconds * 30) - 1):
        page.evaluate("() => window.__mm.tick(1/30)")
    url = page.evaluate("() => window.__mm.tick(1/30, { grab: 'png' })")
    png.write_bytes(base64.b64decode(url.split(",", 1)[1]))
    page.evaluate("() => window.__mm.stepped(false)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=1280, help="stored width in pixels (default 1280)")
    ap.add_argument("--all", action="store_true",
                    help="also re-take the hand-framed stills, which puts the covered framing back")
    args = ap.parse_args()
    shots = [s for s in SHOTS if args.all or s[0] not in HAND_FRAMED]
    OUT.mkdir(parents=True, exist_ok=True)
    endpoint = os.environ.get("PW_CDP_ENDPOINT")
    httpd, server = serve()
    try:
        with sync_playwright() as p:
            browser = p.chromium.connect_over_cdp(endpoint) if endpoint else p.chromium.launch(args=ARGS)
            page = browser.new_context(viewport={"width": 1920, "height": 1080}, locale="de-CH").new_page()
            page.on("console", lambda m: print(f"  [{m.type}] {m.text}") if m.type in ("error", "warning") else None)
            print(f"Opening the game on {'the GPU browser' if endpoint else 'SwiftShader'} …")
            page.goto(f"{server}/index.html")
            page.wait_for_function(READY, timeout=600000)
            page.wait_for_function("() => window.__mm.attract().on", timeout=60000)
            for name, scene_id, seconds in shots:
                print(f"Taking {name} from the {scene_id} scene …")
                grab(page, scene_id, seconds, OUT / f"{name}.png")
            browser.close()
    finally:
        httpd.shutdown()
    for name, _, _ in shots:
        png, webp = OUT / f"{name}.png", OUT / f"{name}.webp"
        subprocess.run(["cwebp", "-q", "78", "-resize", str(args.width), "0", str(png), "-o", str(webp)], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        png.unlink()
        print(f"{webp.name}: {webp.stat().st_size // 1024} KB")
    total = sum(f.stat().st_size for f in OUT.glob("*.webp"))
    print(f"total {total // 1024} KB (the budget is 1200 KB)")
    return 0 if total <= 1200 * 1024 else 1


if __name__ == "__main__":
    sys.exit(main())
