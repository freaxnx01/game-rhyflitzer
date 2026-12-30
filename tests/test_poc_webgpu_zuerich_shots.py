"""WebGPU Zürich PoC on the GPU browser (#1551): the fps baseline the tiled version is held to, and the tiles checks that need a real GPU.

GPU browser only (PW_CDP_ENDPOINT); skipped otherwise, and a software renderer fails at once. The fps checks and the WebGPU path are hardware-bound and run only with PW_GPU_LOCAL_CHECKS=1 (the local direnv), so the
CI GPU runners skip them, as does the Badenerstrasse build budget (#1853); the teleport test is an expected failure until #1748. Run in the foreground. The page is served over LAN http, so it runs the WebGL2 path (?webgl=1): every fps number here is a
WebGL2 number on the GPU browser's Vega 11. #1708: the Limmatquai fps check also runs on the WebGPU path (the routed https origin of
tests/poc_backends.py), held to the same WebGL2 baseline; a fallback or software adapter fails it at once.
"""
import io
import json
import math
import os
import statistics

import pytest
from PIL import Image
from playwright.sync_api import sync_playwright

import poc_backends
from test_poc_webgpu_zuerich import (DATA_DIR, ROOT, jump_pose, local_gpu_checks_only, require_backend, require_webgpu_adapter,
                                     skip_webgpu_without_gpu_browser, tile_index, tile_of)
from zuerich_fades import MIN_FADE_SECONDS, MIN_MEASURED_SHARE, fade_outcome

READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
SETTLE_MS = 5000
# Median fps at spot 1 (Limmatquai), chase camera, 1920x1080, ?webgl=1, measured before tiling (#1551).
# ?webgl=1 because the GPU browser has no navigator.gpu on the LAN origin; the WebGL2 path is what it can measure.
# Measured 2026-12-08 at f49fca98 (main incl. #1574) on the GPU browser 192.168.1.120:9223, as best_fps of three
# windows: 23, 25 and 24.5 fps, median 24.5. All three CI runners (gpu-cirrus, gpu-futro, gpu-odroid) read busy=true
# before each of the three runs. The earlier single-window median runs (18, 14, 8, 20.5, 13, 18.5) show the contention.
FPS_BASELINE_LIMMATQUAI = 24.5
FPS_THRESHOLD = 0.85   # share of the baseline the tiled page must hold (best-of-3 windows, GPU browser shared with CI)
FALLBACK_THRESHOLD = 0.9   # the brief's share for the rb=1000 fallback (the 0.85 ruling was for the shared-browser fps check only)
MAX_BUILD_MS = 25      # one frame's tile building at real fps (budget 4 ms, a step may overshoot it once)

pytestmark = pytest.mark.skipif(not os.environ.get("PW_CDP_ENDPOINT"), reason="needs the GPU browser (set PW_CDP_ENDPOINT)")

COUNT_FRAMES = """(seconds) => new Promise(resolve => {
  const counts = []; let frames = 0, start = performance.now(), last = start;
  const tick = (now) => {
    frames++;
    if (now - last >= 1000) { counts.push(frames); frames = 0; last = now; }
    if (counts.length >= seconds) resolve(counts); else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})"""


def measure_fps(page, seconds=10):
    """Median of the per-second frame counts, counted by requestAnimationFrame inside the page."""
    counts = page.evaluate(COUNT_FRAMES, seconds)
    return statistics.median(counts)


def best_fps(page, windows=3, seconds=10):
    """Max of `windows` measure_fps calls: the GPU browser is shared with CI jobs, which only pull fps down."""
    return max(measure_fps(page, seconds) for _ in range(windows))


def open_gpu_page(browser, query="", backend="webgl"):
    """A 1920x1080 page on the PoC, ready, its first tiles built and settled for 5 s; maxBuildMs counts from here on.

    The main thread can stay busy after `ready`, so the fps and build checks start only after waitTiles() and the settle.
    #1708: backend "webgpu" opens it on the routed https origin, after the adapter guard.
    #2685: trams are off unless the query asks for them: they follow the wall clock and drive through the shots.
    #2787: traffic too: a GPU browser is no webdriver, so the page would turn it on, and the autopilot stops behind a waiting car.
    """
    if "trams=" not in query:
        query = "&".join(part for part in (query, "trams=0") if part)
    if "traffic=" not in query:
        query = "&".join(part for part in (query, "traffic=0") if part)
    if backend == "webgpu":
        skip_webgpu_without_gpu_browser()
    context = browser.new_context(viewport={"width": 1920, "height": 1080})
    if backend == "webgpu":
        poc_backends.route_repo(context, ROOT)
    page = context.new_page()
    page.goto(poc_backends.page_url(backend, open_gpu_page.base, query))
    if backend == "webgpu":
        require_webgpu_adapter(page)
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    require_backend(page, backend)
    page.evaluate("() => window.__poc.waitTiles()")
    page.wait_for_timeout(SETTLE_MS)
    page.evaluate("() => window.__poc.tiles.resetMaxBuildMs()")
    return page


@pytest.fixture
def gpu_browser(server):
    open_gpu_page.base = server
    with sync_playwright() as p:
        browser = p.chromium.launch()
        yield browser
        browser.close()


@local_gpu_checks_only
@pytest.mark.parametrize("backend", poc_backends.BACKENDS)
def test_fps_limmatquai_holds(gpu_browser, backend):
    page = open_gpu_page(gpu_browser, backend=backend)
    page.keyboard.press("Digit1")
    page.wait_for_timeout(2000)
    fps = best_fps(page)
    print(f"\nFPS_MEDIAN {backend} {fps}")
    assert fps >= FPS_THRESHOLD * FPS_BASELINE_LIMMATQUAI, f"{fps} fps < 85% of baseline {FPS_BASELINE_LIMMATQUAI}"


MAX_DRAW_CALLS_LIMMATQUAI = 849   # #2593: the level before the frame grew to 345 tiles (#1775)


@local_gpu_checks_only
def test_draw_calls_limmatquai_hold(gpu_browser):
    page = open_gpu_page(gpu_browser)
    page.keyboard.press("Digit1")
    page.wait_for_timeout(2000)
    calls = page.evaluate("() => window.__poc.tiles.render().drawCalls")
    print(f"\nDRAW_CALLS {calls}")
    assert 0 < calls <= MAX_DRAW_CALLS_LIMMATQUAI, calls


def max_build_ms(page):
    return page.evaluate("() => window.__poc.tiles.stats().maxBuildMs")


def max_step_ms(page):
    """The longest single build step (what the counted work bounds); maxBuildMs is one frame's whole build call, whose budget
    is a quarter of the frame time (4 to 12 ms), so it grows when a teleport makes frames long."""
    return page.evaluate("() => window.__poc.tiles.stats().maxStepMs")


# ---- driving along a street: the paths come from the street data, the checks sample every frame inside the page ----

START_SAMPLER = """() => {
  const s = window.__sampler = { ys: [], tiles: [], queued: [], notLoaded: 0, stop: false };
  const tick = () => {
    const pose = window.__poc.carPose();
    s.ys.push(pose.y); s.tiles.push(pose.tile); s.queued.push(window.__poc.tiles.queued);
    if (pose.tile && !window.__poc.tiles.loaded.includes(pose.tile)) s.notLoaded++;
    if (!s.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}"""
STOP_SAMPLER = "() => { window.__sampler.stop = true; return window.__sampler; }"
DRIVE_DONE = "() => window.__poc.state().driving === false"


def nearest_on(points, origin):
    """(segment index, point) of the polyline `points` nearest `origin`."""
    best = None
    for k in range(len(points) - 1):
        (ax, az), (bx, bz) = points[k], points[k + 1]
        dx, dz = bx - ax, bz - az
        t = max(0, min(1, ((origin[0] - ax) * dx + (origin[1] - az) * dz) / ((dx * dx + dz * dz) or 1)))
        at = [ax + t * dx, az + t * dz]
        gap = math.hypot(at[0] - origin[0], at[1] - origin[1])
        if best is None or gap < best[0]:
            best = (gap, k, at)
    return best[1], best[2]


def walk(points, seg, start, length, forward):
    """`length` metres along the polyline from `start` (on segment `seg`), as points."""
    out = [start]
    left = length
    for k in (range(seg + 1, len(points)) if forward else range(seg, -1, -1)):
        step = math.hypot(points[k][0] - out[-1][0], points[k][1] - out[-1][1])
        if step >= left:
            f = left / (step or 1)
            out.append([out[-1][0] + f * (points[k][0] - out[-1][0]), out[-1][1] + f * (points[k][1] - out[-1][1])])
            return out
        out.append(list(points[k]))
        left -= step
    return out


def along(points, origin, length, heads):
    """`length` metres of the street `points` from its point nearest `origin`, in the direction `heads(dx, dz)` accepts."""
    seg, start = nearest_on(points, origin)
    for forward in (True, False):
        out = walk(points, seg, start, length, forward)
        if heads(out[-1][0] - out[0][0], out[-1][1] - out[0][1]):
            return out
    raise AssertionError(f"no direction of the street leads {length} m the wanted way from {origin}")


def heading(points):
    return math.atan2(points[1][1] - points[0][1], points[1][0] - points[0][0])


def sampled_drive(page, points, warp, timeout=600000):
    """Puts the car at the start of `points`, drives them with the autopilot and returns the per-frame samples of the drive."""
    page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": points[0][0], "z": points[0][1], "th": heading(points)})
    page.evaluate("() => window.__poc.waitTiles()")
    page.evaluate("() => window.__poc.tiles.resetMaxBuildMs()")
    page.evaluate(START_SAMPLER)
    page.evaluate("([pts, warp]) => window.__poc.drive(pts, warp)", [points, warp])
    page.wait_for_function(DRIVE_DONE, polling=500, timeout=timeout)
    samples = page.evaluate(STOP_SAMPLER)
    samples["snaps"] = page.evaluate("() => window.__poc.driveSnaps()")
    samples["maxBuildMs"] = max_build_ms(page)
    return samples


def tile_changes(samples):
    """The focus tiles in the order the drive entered them (consecutive repeats collapsed)."""
    out = []
    for tile in samples["tiles"]:
        if tile and (not out or out[-1] != tile):
            out.append(tile)
    return out


def biggest_step(samples):
    ys = samples["ys"]
    return max(abs(b - a) for a, b in zip(ys, ys[1:]))


def findings(samples):
    return [snap for snap in samples["snaps"] if snap["reason"] in ("stuck", "lost")]


def street(page, name):
    return page.evaluate("(name) => window.__poc.streetPath(name)", name)


def test_drive_across_tile_edge_limmatquai_no_step(gpu_browser):
    # (a) 60 m north from the start pose, 2.5 m south of the edge z = -128
    page = open_gpu_page(gpu_browser)
    start = tile_index()["start"]
    points = along(street(page, "Limmatquai"), (start["x"], start["z"]), 60, lambda dx, dz: dz < -50)
    samples = sampled_drive(page, points, 1)
    print(f"\nEDGE_LIMMATQUAI tiles {tile_changes(samples)} frames {len(samples['ys'])} step {biggest_step(samples):.3f} maxBuildMs {samples['maxBuildMs']}")
    assert tile_changes(samples) == ["14_7", "14_6"], tile_changes(samples)
    assert biggest_step(samples) <= 0.3, biggest_step(samples)
    assert findings(samples) == [], samples["snaps"]


def test_drive_across_tile_edge_sihlstrasse_no_step(gpu_browser):
    # (b) 60 m east on Sihlstrasse from x = -406 across the edge x = -376
    page = open_gpu_page(gpu_browser)
    path = street(page, "Sihlstrasse")
    crossing = next((a[1] + (b[1] - a[1]) * (-406 - a[0]) / (b[0] - a[0]) for a, b in zip(path, path[1:]) if a[0] <= -406 < b[0] or b[0] <= -406 < a[0]), None)
    assert crossing is not None, "Sihlstrasse does not cross x = -406"
    points = along(path, (-406, crossing), 60, lambda dx, dz: dx > 50)
    index = tile_index()
    first, last = tile_of(index, *points[0]), tile_of(index, *points[-1])
    assert first != last, (first, last)
    samples = sampled_drive(page, points, 1)
    print(f"\nEDGE_SIHLSTRASSE tiles {tile_changes(samples)} frames {len(samples['ys'])} step {biggest_step(samples):.3f} maxBuildMs {samples['maxBuildMs']}")
    assert tile_changes(samples) == [first, last], tile_changes(samples)
    assert biggest_step(samples) <= 0.3, biggest_step(samples)
    assert findings(samples) == [], samples["snaps"]


BADENER_GAP = 60   # m: Badenerstrasse's pieces (dual carriageways, junctions) join at gaps up to 56 m


def westbound(chain):
    """The chain from its easternmost vertex to its west end: streetPath's chain goes up one carriageway and back down the other."""
    east = max(range(len(chain)), key=lambda k: chain[k][0])
    run = chain[:east + 1][::-1]
    return run if run[-1][0] < run[0][0] else chain[east:]


def drive_badenerstrasse(page):
    """Badenerstrasse from the east end of its longest chain (Albisriederplatz; streetPath's pieces stop 56 m short of the road to
    Stauffacher) west to Altstetten at 6x: the per-frame samples and the focus tiles of the drive."""
    route = westbound(page.evaluate("(gap) => window.__poc.streetPath('Badenerstrasse', gap)", BADENER_GAP))
    length = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(route, route[1:]))
    assert length >= 2500 and route[-1][0] < -4000, (length, route[-1])
    samples = sampled_drive(page, route, 6)
    tiles = tile_changes(samples)
    print(f"\nDRIVE_BADENER length {length:.0f} m tiles {len(set(tiles))} {tiles} frames {len(samples['ys'])} queued<= {max(samples['queued'])} "
          f"notLoaded {samples['notLoaded']} snaps {samples['snaps']} maxBuildMs {samples['maxBuildMs']}")
    return samples, tiles


def test_drive_badenerstrasse_streams(gpu_browser):
    # the streamer keeps up on every runner: the car always stands on a loaded tile, the queue stays short
    samples, tiles = drive_badenerstrasse(open_gpu_page(gpu_browser))
    assert max(samples["queued"]) <= 40, max(samples["queued"])
    assert samples["notLoaded"] == 0, samples["notLoaded"]
    assert len(set(tiles)) >= 6, tiles
    assert findings(samples) == [], findings(samples)


@local_gpu_checks_only
def test_drive_badenerstrasse_build_budget(gpu_browser):
    # #1853: a wall-clock CPU limit, calibrated on the GPU browser; a slower runner's CPU makes one build step several times longer
    # (gpu-odroid: 92.5 ms with every streaming check green). GC pauses inside steps are #1748.
    samples, _ = drive_badenerstrasse(open_gpu_page(gpu_browser))
    assert samples["maxBuildMs"] <= MAX_BUILD_MS, samples["maxBuildMs"]


# ---- teleports and fades ----

def on_a_road_on_the_ground(page, label):
    state = page.evaluate("() => window.__poc.state()")
    p = state["position"]
    ground = page.evaluate("([x, z]) => window.__poc.heightAt(x, z)", [p["x"], p["z"]])
    gap = page.evaluate("() => window.__poc.roadGap()")
    print(f"\nTELEPORT {label}: roadGap {gap:.2f} dy {p['y'] - ground:.2f} maxBuildMs {max_build_ms(page)} maxStepMs {max_step_ms(page)}")
    assert gap < 2, (label, gap)
    assert abs(p["y"] - ground) < 1, (label, p, ground)


@pytest.mark.xfail(strict=False, reason="#1748: GC pauses after a teleport")
def test_teleport_zoo_then_altstetten(gpu_browser):
    page = open_gpu_page(gpu_browser)
    worst = {}
    for label in ("Zoo Zürich", "Zürich Altstetten", "Zoo Zürich (again)", "Zürich Altstetten (again)"):
        page.evaluate("() => window.__poc.tiles.resetMaxBuildMs()")
        page.evaluate("(pose) => window.__poc.setPose(pose)", jump_pose(label.replace(" (again)", "")))
        page.evaluate("() => window.__poc.waitTiles()")
        on_a_road_on_the_ground(page, label)
        worst[label] = (max_build_ms(page), max_step_ms(page))
    assert max(step for _, step in worst.values()) <= MAX_BUILD_MS, worst
    assert max(build for build, _ in worst.values()) <= MAX_BUILD_MS, worst


FADE_SAMPLER = """() => {
  const s = window.__fades = { before: new Set(window.__poc.tiles.loaded), seen: {}, stop: false };
  let last = performance.now();
  const tick = (now) => {
    const gap = now - last;
    last = now;
    for (const id of window.__poc.tiles.loaded) {
      if (s.before.has(id)) continue;
      const f = window.__poc.tiles.fade(id);
      (s.seen[id] ??= []).push([now, f.detail, f.buildings, gap]);
    }
    if (!s.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}"""


def test_no_pop_in_after_a_teleport(gpu_browser):
    page = open_gpu_page(gpu_browser)
    page.evaluate(FADE_SAMPLER)
    page.evaluate("(pose) => window.__poc.setPose(pose)", jump_pose("Zoo Zürich"))
    page.evaluate("() => window.__poc.waitTiles()")
    seen = page.evaluate("() => { window.__fades.stop = true; return window.__fades.seen; }")
    assert seen, "the teleport added no tiles"
    for layer, name in ((1, "detail"), (2, "buildings")):
        outcomes = {t: fade_outcome(rows, layer) for t, rows in seen.items()}
        measured = {t: v for t, (kind, v) in outcomes.items() if kind == "measured"}
        popped = {t: v for t, (kind, v) in outcomes.items() if kind == "popped"}
        skipped = {t: v for t, (kind, v) in outcomes.items() if kind == "skipped"}
        print(f"\nFADE {name}: new tiles {len(seen)} measured {len(measured)} min {min(measured.values(), default=0):.3f} s "
              f"max {max(measured.values(), default=0):.3f} s popped {popped} skipped {skipped}")
        assert popped == {}, f"{name} layers that appeared without fading in: {popped}"
        assert len(measured) >= MIN_MEASURED_SHARE * len(seen), f"only {len(measured)} of {len(seen)} {name} fades measured: {skipped}"
        assert all(v >= MIN_FADE_SECONDS for v in measured.values()), f"{name} fades: {measured}"


# ---- the far city, the buildings fallback and the seams ----

def test_far_city_from_air(gpu_browser):
    page = open_gpu_page(gpu_browser)
    index = tile_index()
    page.keyboard.press("KeyF")
    page.wait_for_function("() => window.__poc.state().fly === true", timeout=30000)
    start = page.evaluate("() => window.__poc.state().eye")
    page.keyboard.down("KeyW")
    page.wait_for_function("(s) => { const e = window.__poc.state().eye; return Math.hypot(e.x - s.x, e.z - s.z) >= 300; }", arg=start, polling=500, timeout=180000)
    page.keyboard.up("KeyW")
    page.wait_for_timeout(4000)
    page.evaluate("() => window.__poc.waitTiles()")
    snapshot = page.evaluate("""() => {
      const t = window.__poc.tiles;
      const stats = t.stats();
      return { far: stats.farInstances, buildings: window.__poc.state().buildings,
               tiles: Object.fromEntries(Object.keys(%s).map((id) => [id, [t.fade(id).buildings, t.farShown(id)]])) };
    }""" % json.dumps(index["tiles"]))
    print(f"\nFAR_CITY far {snapshot['far']} + buildings {snapshot['buildings']} = {snapshot['far'] + snapshot['buildings']}, index {index['totals']['buildings']}")
    assert snapshot["far"] + snapshot["buildings"] == index["totals"]["buildings"], snapshot
    holes = [t for t, (fade, far) in snapshot["tiles"].items() if index["tiles"][t]["buildings"] and fade < 1 and not far]
    assert holes == [], holes


@local_gpu_checks_only
def test_fallback_buildings_distance_1km_keeps_fps(gpu_browser):
    medians = {}
    for label, query in (("default", ""), ("rb1000", "rb=1000")):
        page = open_gpu_page(gpu_browser, query)
        page.keyboard.press("Digit1")
        page.wait_for_timeout(2000)
        medians[label] = best_fps(page)
        page.context.close()
    print(f"\nFPS default {medians['default']} rb=1000 {medians['rb1000']} baseline {FPS_BASELINE_LIMMATQUAI}")
    assert medians["rb1000"] >= 0.95 * medians["default"], medians
    assert medians["rb1000"] >= FALLBACK_THRESHOLD * FPS_BASELINE_LIMMATQUAI, medians


SEAM_EDGES = [("limmatquai", 16, -128), ("altstetten", -3876, -1628), ("fluntern", 624, -628)]
HIDE_HUD = ".hud, #loading-overlay { visibility: hidden !important; }"
SKY_SLACK = 4         # per channel, beyond the sky's own spread in the reference shot
SKY_MAX_PIXELS = 0    # a gap between tiles shows the sky for whole rows of pixels: none is allowed


def screenshot_pixels(page, clip=None):
    return Image.open(io.BytesIO(page.screenshot(clip=clip))).convert("RGB")


def sky_range(page):
    """The sky's colour below the horizon, per channel (min, max) over the view straight down from outside the frame, where there is
    no ground. The sky is blue-grey (blue above red by about 18): pale grey ground, roofs and roads do not match its hue."""
    page.evaluate("() => window.__poc.lookFrom({ x: 6000, y: 150, z: 0 }, { x: 6000, y: 0, z: 60 })")
    page.wait_for_timeout(3000)
    image = screenshot_pixels(page, {"x": 560, "y": 340, "width": 800, "height": 400})
    page.evaluate("() => window.__poc.lookFrom(null, null)")
    bounds = [image.getdata(band=c) for c in range(3)]
    return [(min(band) - SKY_SLACK, max(band) + SKY_SLACK) for band in bounds]


def sky_pixels(image, bounds):
    """The pixels inside every channel's sky range, whose blue exceeds red as the sky's does."""
    (rlo, rhi), (glo, ghi), (blo, bhi) = bounds
    return sum(1 for r, g, b in image.getdata() if rlo <= r <= rhi and glo <= g <= ghi and blo <= b <= bhi and b > r + 6)


def seam_window(page, x, z):
    ground = page.evaluate("([x, z]) => window.__poc.heightAt(x, z)", [x, z])
    at = page.evaluate("([x, y, z]) => window.__poc.project(x, y, z)", [x, ground, z])
    assert at["ahead"], (x, z, at)
    left, top = max(0, round(at["x"]) - 200), max(0, round(at["y"]) - 100)
    return {"x": left, "y": top, "width": min(1920, left + 400) - left, "height": min(1080, top + 200) - top}


def open_vogelschau_page(browser):
    page = open_gpu_page(browser)
    page.add_style_tag(content=HIDE_HUD)
    page.keyboard.press("KeyV")
    page.keyboard.press("KeyV")
    assert page.evaluate("() => window.__poc.state().camera") == "Vogelschau"
    return page


def go_to_edge(page, x, z):
    page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": x, "z": z, "th": 0})
    page.evaluate("() => window.__poc.waitTiles()")
    page.wait_for_timeout(3000)


def test_seam_shows_no_sky_between_tiles(gpu_browser):
    page = open_vogelschau_page(gpu_browser)
    bounds = sky_range(page)
    print(f"\nSEAM sky range {bounds}")
    for name, x, z in SEAM_EDGES:
        go_to_edge(page, x, z)
        clip = seam_window(page, x, z)
        window = screenshot_pixels(page, clip)
        sky = sky_pixels(window, bounds)
        print(f"SEAM {name}: window {clip} sky pixels {sky} of {window.width * window.height} maxBuildMs {max_build_ms(page)}")
        assert window.width * window.height >= 40000, (name, clip)
        assert sky <= SKY_MAX_PIXELS, (name, sky)


def test_seam_check_fires_when_a_tile_is_missing(gpu_browser):
    # the negative control: with the detail layer of the tile south of the edge z = -128 left out, the window shows the sky
    page = open_vogelschau_page(gpu_browser)
    bounds = sky_range(page)
    name, x, z = SEAM_EDGES[0]
    go_to_edge(page, x, z)
    clip = seam_window(page, x, z)
    assert sky_pixels(screenshot_pixels(page, clip), bounds) == 0
    page.evaluate("(id) => window.__poc.tiles.hideDetail(id, true)", "14_7")
    page.wait_for_timeout(1500)
    window = screenshot_pixels(page, clip)
    window.save(os.environ.get("SEAM_CONTROL_PNG", os.devnull), format="PNG")
    sky = sky_pixels(window, bounds)
    print(f"\nSEAM control (tile 14_7 hidden): sky pixels {sky} of {window.width * window.height}")
    assert sky >= 0.05 * window.width * window.height, sky


# ---- Niederdorfstrasse road colour (#1577): the canyon-shaded carriageway must not read blue ----

# Two boxes at the start pose of spot key 2 (chase camera, 1920x1080). What each of them stands on was traced by
# casting its pixel rays against the terrain, the road ribbons and the building footprints of data/tiles:
#   CARRIAGEWAY: the 5 m Niederdorfstrasse ribbon, 5.5 to 6.6 m ahead of the camera, every pixel of it in the shade
#                of the street canyon at both times of day. This is the patch the issue is about.
#   ACROSS:      the far side of the street -- 62% the wall of the houses opposite, the rest the shaded mouth of
#                Friedrich-Glauser-Gasse. Nothing in it is sunlit either, so it is the reference the carriageway is
#                held against: the road may not be bluer than the street around it, nor brighter.
# Re-pick both (and say here what the new ones stand on) if the spot pose or the chase camera ever changes.
NIEDERDORF_CARRIAGEWAY_BOX = (600, 880, 780, 960)
NIEDERDORF_ACROSS_BOX = (1250, 560, 1500, 640)
NIEDERDORF_CARRIAGEWAY_MAX_BR = 1.6   # before the fix: 1.98 golden, 2.11 midday (CI GPU runner, run 48876263889)
NIEDERDORF_ACROSS_MAX_BR = 1.25       # before the fix: 1.16 golden, 1.28 midday


def mean_rgb(image, box):
    pixels = list(image.crop(box).getdata())
    return tuple(sum(pixel[channel] for pixel in pixels) / len(pixels) for channel in range(3))


def luminance(rgb):
    red, green, blue = rgb
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


@pytest.mark.parametrize("time_id", ["golden", "midday"])
def test_niederdorfstrasse_road_not_blue_in_shade(gpu_browser, time_id):
    page = open_gpu_page(gpu_browser)
    page.evaluate("() => window.__poc.goToSpot('Niederdorfstrasse')")
    page.evaluate("() => window.__poc.settle()")
    page.evaluate("(t) => { window.__poc.setTime(t); window.__poc.setWet(false); }", time_id)
    page.wait_for_timeout(3000)
    image = screenshot_pixels(page)
    road = mean_rgb(image, NIEDERDORF_CARRIAGEWAY_BOX)
    across = mean_rgb(image, NIEDERDORF_ACROSS_BOX)
    road_br, across_br = road[2] / road[0], across[2] / across[0]
    print(f"\nNIEDERDORF {time_id}: carriageway {road} b/r {road_br:.2f} across {across} b/r {across_br:.2f}")
    assert road_br <= NIEDERDORF_CARRIAGEWAY_MAX_BR, (time_id, road, road_br)
    assert across_br <= NIEDERDORF_ACROSS_MAX_BR, (time_id, across, across_br)
    assert luminance(road) < luminance(across), (time_id, road, across)


# ---------------------------------------------------------------- #1657: the horizon ring and the drivable Uetliberg
#
# These need the real data/horizon.zhr (Task 4 builds it on agent-jobs); until it lands they skip with that reason.
# The Uetliberg drive runs without it.

HORIZON_FILE = ROOT / "poc/webgpu-zuerich/data/horizon.zhr"
HORIZON_LOADED = "() => window.__poc.horizon().loaded === true"
UTO_KULM = (-3851, 2559)          # between the observation tower and the hotel
# Felsenegg on the Albis chain, 8 km beyond the frame edge: Uto Kulm itself is inside the frame (drawn by tiles, the
# ring has its hole there), so the ring is checked on the next summit south, at the height the ring data gives it
FELSENEGG, FELSENEGG_Y = (-3525, 8225), 315
# The OSM Uetlibergstrasse ends at the summit parking (Task 1: 400 m from Uto Kulm, the last stretch is paths), so
# the drive ends there -- within 500 m of Uto Kulm and above 750 m a.s.l. (the parking sits at 788-816 m).
UTO_REACH, UTO_MIN_ASL = 500, 750


def open_horizon_page(browser, query=""):
    """A GPU page whose horizon ring is loaded from the real file; the ?nohorizon=1 page skips the wait."""
    if not HORIZON_FILE.is_file():
        pytest.skip("data/horizon.zhr is not built yet (Task 4 builds it on agent-jobs)")
    page = open_gpu_page(browser, query)
    if "nohorizon" not in query:
        page.wait_for_function(HORIZON_LOADED, timeout=10000)
    return page


def pixel_luminances(image):
    return [(0.299 * r + 0.587 * g + 0.114 * b) / 255 for r, g, b in image.getdata()]


def look_from(page, eye, target, settle=2500):
    page.evaluate("([e, t]) => window.__poc.lookFrom(e, t)", [eye, target])
    page.wait_for_timeout(settle)


@local_gpu_checks_only
def test_horizon_albis_visible_from_quaibruecke(gpu_browser):
    """From the Quaibrücke the Albis ridge stands over the lake: hiding the ring changes the band around Felsenegg."""
    page = open_horizon_page(gpu_browser)
    page.add_style_tag(content=HIDE_HUD)
    # groundAt is the drivable surface (the bridge deck); heightAt is the lake under it
    deck = page.evaluate("([x, z]) => window.__poc.groundAt(x, z)", [52, 566])
    target = {"x": FELSENEGG[0], "y": FELSENEGG_Y, "z": FELSENEGG[1]}
    look_from(page, {"x": 52, "y": deck + 2, "z": 566}, target)
    summit = page.evaluate("([x, y, z]) => window.__poc.project(x, y, z)", [target["x"], target["y"], target["z"]])
    assert summit["ahead"], summit
    # the strip just above the horizon line, over the whole width: the lake and its waves below it are left out (they
    # move between two shots), the sky in it does not. PR#2653: 8.5 % of it changes with the ring, 0.3 % between two
    # shots without it
    band = {"x": 0, "y": max(0, round(summit["y"]) - 80), "width": 1920, "height": 80}
    with_ring = pixel_luminances(screenshot_pixels(page, band))
    page.evaluate("() => window.__poc.horizon(false)")
    page.wait_for_timeout(1500)
    without = pixel_luminances(screenshot_pixels(page, band))
    page.evaluate("() => window.__poc.horizon(true)")
    changed = sum(1 for a, b in zip(with_ring, without) if abs(a - b) >= 0.02) / len(with_ring)
    print(f"\nALBIS strip above the horizon: {changed:.3f} of the pixels change with the ring")
    assert changed >= 0.03, f"the ring barely shows over the lake ({changed:.3f} of the strip)"


@local_gpu_checks_only
def test_horizon_alps_contrast_from_uto_kulm(gpu_browser):
    """From Uto Kulm the Alps stand out of the sky: a luminance step along the row just above the horizon line."""
    page = open_horizon_page(gpu_browser)
    page.add_style_tag(content=HIDE_HUD)
    ground = page.evaluate("([x, z]) => window.__poc.heightAt(-3851, 2559)", UTO_KULM)
    eye = {"x": UTO_KULM[0], "y": ground + 40, "z": UTO_KULM[1]}
    far = math.radians(160)
    look_from(page, eye, {"x": eye["x"] + math.sin(far) * 5000, "y": eye["y"], "z": eye["z"] - math.cos(far) * 5000})
    row = round(0.49 * 1080)   # pitch 0: the horizon sits at the middle, the row a percent above it
    image = screenshot_pixels(page, {"x": 0, "y": row, "width": 1920, "height": 2})
    values = pixel_luminances(image.crop((0, 0, 1920, 1)))
    step = max(abs(b - a) for a, b in zip(values, values[1:]))
    print(f"\nALPS row {row} max luminance step {step:.3f}")
    assert step >= 0.03, f"no ridge edge against the sky (max step {step:.3f})"


@local_gpu_checks_only
def test_horizon_albis_occludes_far_ridges(gpu_browser):
    """From 300 m inside the west frame edge, along the Albis: the near ridge covers the curtains in the lower half."""
    page = open_horizon_page(gpu_browser)
    page.add_style_tag(content=HIDE_HUD)
    eye = {"x": -7376 + 300, "y": 0, "z": 122}
    eye["y"] = page.evaluate("([x, z]) => window.__poc.heightAt(x, z)", [eye["x"], eye["z"]]) + 2
    far = math.radians(190)
    look_from(page, eye, {"x": eye["x"] + math.sin(far) * 5000, "y": eye["y"], "z": eye["z"] - math.cos(far) * 5000})
    full = screenshot_pixels(page)
    page.evaluate("() => window.__poc.horizonPart('curtains', false)")
    page.wait_for_timeout(1500)
    without = screenshot_pixels(page)
    page.evaluate("() => window.__poc.horizonPart('curtains', true)")
    # the ring band's lower half: with the curtains hidden it must stay the same picture -- the Albis is in front
    lower = (0, 540, 1920, 1080)
    a, b = list(full.crop(lower).getdata()), list(without.crop(lower).getdata())
    changed = sum(1 for p, q in zip(a, b) if max(abs(p[k] - q[k]) for k in range(3)) > 10)
    print(f"\nALBIS lower half pixels changed without the curtains: {changed} of {len(a)}")
    assert changed <= 0.002 * len(a), f"the curtains show through the near ridge ({changed} of {len(a)} pixels)"


def uncovered_sky_pixels(page, clip, bounds, same=3):
    """The sky-coloured pixels in `clip` that stay the same (every channel within `same`) when the ring is hidden: sky
    nothing covers. The ring's hazed water class falls into the sky's colour range (5993 pixels at the north-west
    corner, PR#2653), but each of those changes by 11 or more without the ring; two shots in a row differ by 0."""
    with_ring = list(screenshot_pixels(page, clip).getdata())
    page.evaluate("() => window.__poc.horizon(false)")
    page.wait_for_timeout(1500)
    without = list(screenshot_pixels(page, clip).getdata())
    page.evaluate("() => window.__poc.horizon(true)")
    page.wait_for_timeout(1500)
    (rlo, rhi), (glo, ghi), (blo, bhi) = bounds
    return sum(1 for (r, g, b), q in zip(with_ring, without)
               if rlo <= r <= rhi and glo <= g <= ghi and blo <= b <= bhi and b > r + 6
               and max(abs(r - q[0]), abs(g - q[1]), abs(b - q[2])) <= same)


@local_gpu_checks_only
def test_horizon_no_gap_from_air(gpu_browser):
    """From 1500 m over each frame corner, looking outward: the ground half shows no sky between frame and ring."""
    page = open_horizon_page(gpu_browser)
    page.add_style_tag(content=HIDE_HUD)
    bounds = sky_range(page)
    index = tile_index()
    frame = index["frame"]
    for x, z, dx, dz in [(frame["x0"], frame["z0"], -1, -1), (frame["x1"], frame["z0"], 1, -1),
                          (frame["x0"], frame["z1"], -1, 1), (frame["x1"], frame["z1"], 1, 1)]:
        look_from(page, {"x": x, "y": 1500, "z": z}, {"x": x + dx * 3000, "y": -400, "z": z + dz * 3000})
        gaps = uncovered_sky_pixels(page, {"x": 0, "y": 540, "width": 1920, "height": 540}, bounds)
        print(f"\nGAP corner ({x}, {z}) sky pixels in the ground half: {gaps}")
        assert gaps <= SKY_MAX_PIXELS, f"the corner ({x}, {z}) shows {gaps} sky pixels below the horizon"


@local_gpu_checks_only
def test_horizon_fps_limmatquai_within_5pct(gpu_browser):
    """The ring adds three draw calls: the Limmatquai fps holds 95 % of the run without the horizon."""
    medians = {}
    for label, query in (("horizon", ""), ("nohorizon", "nohorizon=1")):
        page = open_horizon_page(gpu_browser, query)
        page.keyboard.press("Digit1")
        page.wait_for_timeout(2000)
        medians[label] = best_fps(page)
        page.context.close()
    print(f"\nFPS horizon {medians['horizon']} nohorizon {medians['nohorizon']}")
    assert medians["horizon"] >= 0.95 * medians["nohorizon"], medians


def uetliberg_route(gap=120):
    """The drive up from Ringlikon as map.json has it: the western Uetlibergstrasse (Uitikon) and the Gratstrasse to the
    summit parking. streetPath("Uetlibergstrasse") is the Zürich side from Binz, which ends 1 km below the summit, and the
    two named ways are 93 m apart where they meet, so the route is chained here from their segments west of the ridge."""
    roads = json.loads((DATA_DIR / "map.json").read_text())["roads"]
    segments = [list(zip(r["p"][0::2], r["p"][1::2])) for r in roads
                if r.get("n") in ("Uetlibergstrasse", "Gratstrasse") and all(x < -4000 for x in r["p"][0::2])]
    to_summit = lambda q: math.hypot(q[0] - UTO_KULM[0], q[1] - UTO_KULM[1])
    start = max((s for s in segments), key=lambda s: max(to_summit(s[0]), to_summit(s[-1])))
    route = start if to_summit(start[0]) > to_summit(start[-1]) else start[::-1]
    segments.remove(start)
    while True:
        end = route[-1]
        options = []
        for s in segments:
            for seg in (s, s[::-1]):
                d = math.hypot(seg[0][0] - end[0], seg[0][1] - end[1])
                if d <= gap:
                    options.append((round(d), to_summit(seg[-1]), s, seg))
        if not options:
            return [list(q) for q in route]
        _, _, s, seg = min(options, key=lambda o: (o[0], o[1]))
        segments.remove(s)
        route += seg[1:] if seg[0] == end else seg


@local_gpu_checks_only
def test_uetliberg_drive_ringlikon_to_uto_kulm(gpu_browser):
    """The car drives Uetlibergstrasse from its western (Ringlikon) end up to the road's end by the summit parking,
    inside the streamed tiles the whole way (Task 1: the OSM road ends 400 m from Uto Kulm; the plan's 150 m and
    850 m assumed it reaches the very top)."""
    page = open_gpu_page(gpu_browser)
    chain = uetliberg_route()
    assert len(chain) > 20, f"Ringlikon route: {len(chain)} points"
    samples = sampled_drive(page, chain, 8, timeout=900000)
    end = page.evaluate("() => window.__poc.carPose()")
    reached = math.hypot(end["x"] - UTO_KULM[0], end["z"] - UTO_KULM[1])
    print(f"\nUETLIBERG drive {len(chain)} points, ends {reached:.0f} m from Uto Kulm at {end['y'] + 392:.0f} m a.s.l.,"
          f" tiles not loaded {samples['notLoaded']}, snaps {samples['snaps']}")
    assert samples["notLoaded"] == 0, "the car left the streamed tiles"
    assert findings(samples) == [], samples["snaps"]
    assert reached <= UTO_REACH, f"the road ends {reached:.0f} m from Uto Kulm"
    assert end["y"] + 392 >= UTO_MIN_ASL, f"the car stands at {end['y'] + 392:.0f} m a.s.l."
