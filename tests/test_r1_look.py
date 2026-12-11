"""#1803: the R1 look gate -- Rhyflitzer 1 must look the same through the world refactor (#1802) and the R2 port (phase 2).

The default Hochrhein page (pinned to ?season=green&advent=0, the date would change the world), the camera held at fixed
views by a two-point camera path (window.__mm.campath), frames drawn in stepped capture mode (window.__mm.tick) after the
tree wind and the water's flow are set back to zero (window.__mm.lookStill). Each view is compared per pixel with its
baseline in tests/r1_look/<view>.png; the baselines are never re-recorded inside phases 1 and 2 of #1802.

Re-recording: RECORD_R1_LOOK=1 python -m pytest tests/test_r1_look.py -q (GPU browser, PW_CDP_ENDPOINT). Record twice and
compare the two sets before committing: two recordings on the local GPU browser (2026-12-11) were identical to the bit, so
the tolerance below only absorbs driver noise. The frames are drawn by the GPU, so the baselines belong to the GPU browser
they were recorded on: like the Zürich PoC's hardware-bound checks (AGENT-NOTES, #1551) the test runs only with
PW_GPU_LOCAL_CHECKS=1 (the local direnv) and is skipped on the CI runners, whose GPUs differ.
Slow (Playwright, one page load and ten views): run in the foreground."""
import base64
import io
import math
import os
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
BASE = Path(__file__).parent / "r1_look"
WORLD = ROOT / "data" / "world_hochrhein.json"
PIN = "season=green&advent=0"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
SIZE = {"width": 800, "height": 450}
T = 300000
RECORD = os.environ.get("RECORD_R1_LOOK") == "1"
# a pixel counts as changed when one channel is off by more than PIXEL_TOL; a view fails when more than SHARE_TOL of its
# pixels changed (two recordings differed in no pixel at all, see the module docstring)
PIXEL_TOL = 8
SHARE_TOL = 0.001
SETTLE_TICKS = 20

# name, target (x, z), eye offset from the target (dx, dz), eye and target height over the ground, the state to switch on
VIEWS = [
    ("start", (1882.9, -292.2), (28, 10), 7, 1.5, None),
    ("rhine-bridge", (-1399.9, 480.7), (-90, -60), 30, 6, None),
    ("holzbruecke", (-1182.4, -83.4), (-40, -45), 14, 4, None),
    ("roundabout", (1270.0, -148.0), (45, 40), 32, 0, None),
    ("village-street", (-1331.0, -172.7), (-110, 70), 22, 8, None),
    ("water-edge", (1379.3, -486.0), (60, 80), 10, 0, None),
    ("hillside", (491.3, 5300.0), (-150, -400), 60, 0, None),
    ("landi-silo", (1832.7, 627.7), (-70, -90), 12, 20, None),
    ("era-1952", (1968.0, -374.2), (60, 70), 18, 3, "era"),
    ("future", (785.0, 612.0), (-60, -180), 40, 6, "future"),
]
LOCAL_GPU_CHECKS = "PW_GPU_LOCAL_CHECKS"
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
needs_local_gpu = pytest.mark.skipif(os.environ.get(LOCAL_GPU_CHECKS) != "1",
                                     reason=f"the baselines are the local GPU browser's frames: set {LOCAL_GPU_CHECKS}=1 (local direnv)")


def open_page(p, server):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport=SIZE, device_scale_factor=1, locale="en-US").new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?{PIN}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    page.wait_for_load_state("networkidle", timeout=T)
    return b, page


def pose(page, target, offset, eye_h, target_h):
    """The camera path point for a view: the eye over the ground, looking at the target."""
    tx, tz = target
    ex, ez = tx + offset[0], tz + offset[1]
    ey = page.evaluate("([x, z]) => window.__mm.skyGround(x, z)", [ex, ez]) + eye_h
    ty = page.evaluate("([x, z]) => window.__mm.skyGround(x, z)", [tx, tz]) + target_h
    dx, dy, dz = tx - ex, ty - ey, tz - ez
    return {"x": ex, "y": ey, "z": ez, "yaw": math.degrees(math.atan2(dz, dx)), "pitch": math.degrees(math.atan2(dy, math.hypot(dx, dz)))}


def switch(page, state):
    if state == "era":
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
    elif state == "future":
        if page.evaluate("() => window.__mm.era().on"):
            page.keyboard.press("Control+y")
            page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.setFuture(true)")


def shoot(page, point):
    """Hold the camera at point, let LOD and shadows settle, then grab one frame with the animation clocks at zero."""
    page.evaluate("""(pt) => { const m = window.__mm.campath; m.stop();
        m.load({ format: 'rhyflitzer-campath', version: 1, speed: 8, ease: 0, points: [{ ...pt, dt: 120 }, { ...pt, dt: 120 }] }); m.play(); }""", point)
    page.evaluate(f"() => {{ for (let i = 0; i < {SETTLE_TICKS}; i++) window.__mm.tick(0.05); }}")
    page.wait_for_load_state("networkidle", timeout=T)
    page.wait_for_timeout(1000)
    page.evaluate(f"() => {{ for (let i = 0; i < {SETTLE_TICKS}; i++) window.__mm.tick(0.05); }}")
    url = page.evaluate("() => { window.__mm.lookStill(); return window.__mm.tick(0.05, { grab: 'png' }); }")
    page.evaluate("() => window.__mm.campath.stop()")
    return base64.b64decode(url.split(",", 1)[1])


def changed_share(a_png, b_png):
    from PIL import Image, ImageChops
    a, b = Image.open(io.BytesIO(a_png)).convert("RGB"), Image.open(io.BytesIO(b_png)).convert("RGB")
    if a.size != b.size:
        return 1.0
    diff = ImageChops.difference(a, b)
    worst = Image.eval(diff, lambda v: 255 if v > PIXEL_TOL else 0).convert("L")
    worst = Image.eval(worst, lambda v: 255 if v else 0)
    return sum(1 for v in worst.getdata() if v) / (a.size[0] * a.size[1])


def shots(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate("() => window.__mm.stepped(true)")
        out = {}
        for name, target, offset, eye_h, target_h, state in VIEWS:
            if state:
                switch(page, state)
            out[name] = shoot(page, pose(page, target, offset, eye_h, target_h))
        errors = page.errors
        b.close()
    assert errors == []
    return out


@needs_world
@needs_local_gpu
def test_r1_looks_as_recorded(server, tmp_path):
    got = shots(server)
    if RECORD:
        BASE.mkdir(exist_ok=True)
        for name, png in got.items():
            (BASE / f"{name}.png").write_bytes(png)
        return
    bad = []
    for name, png in got.items():
        share = changed_share(png, (BASE / f"{name}.png").read_bytes())
        if share > SHARE_TOL:
            (tmp_path / f"{name}.png").write_bytes(png)
            bad.append(f"{name}: {share:.2%} of the pixels changed")
    assert not bad, "R1 look differs from the baseline (frames in " + str(tmp_path) + "):\n" + "\n".join(bad)
