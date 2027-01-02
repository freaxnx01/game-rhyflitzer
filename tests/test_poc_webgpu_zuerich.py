"""WebGPU Zürich PoC page (poc/webgpu-zuerich/, #1485): the gate, the render path, the facade and spot keys.

Slow (Playwright): run in the foreground. With PW_CDP_ENDPOINT set, tests/conftest.py makes `chromium.launch` connect to the GPU
browser (#304; the launch args below do not apply there), so the suite runs at real frame rates. Without it the page runs under
local SwiftShader (about one frame a second at the tiled page's load). The tests take the WebGL2 path (?webgl=1) on the LAN http origin; the
ones marked BOTH_BACKENDS also run on the WebGPU path (#1708): on https://poc.test, answered from the repo files by Playwright's routing
(tests/poc_backends.py), a secure context. The WebGPU runs need the GPU browser and PW_GPU_LOCAL_CHECKS=1 (skipped otherwise, so
the CI GPU runners leave them out) and fail at once on a
fallback or software adapter or on a page that rendered through WebGL2.

A software renderer (SwiftShader, llvmpipe) fails every rendering test at once, so a run never falls back to it silently:
set PW_CDP_ENDPOINT (GPU browser); there is no software opt-out.
"""
import base64
import io
import json
import math
import os
import re
import struct
import time
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

import poc_backends
import poc_shared_page

# local SwiftShader fallback only (ignored by the GPU browser)
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => { const m = document.getElementById('no-webgpu'); return (m && !m.hidden) || window.__poc?.ready === true; }"
# SwiftShader draws about one frame a second at this resolution, so anything that waits for frames waits in seconds.
READY_TIMEOUT = 180000
SETTLE_MS = 2500
TIMES = ["golden", "midday", "twilight", "midnight"]  # TIME_ORDER in poc/webgpu-zuerich/js/poc-look.js


# #1708: a test marked so runs on both renderer backends; plain `poc_page` stays the WebGL2 path
BOTH_BACKENDS = pytest.mark.parametrize("poc_page", poc_backends.BACKENDS, indirect=True)
ROOT = Path(__file__).resolve().parents[1]


# #1551 final review I3: the WebGPU path and the fps checks depend on the GPU browser's hardware (a real adapter, the Vega 11 the
# baseline was measured on), not on the code; the CI GPU runners differ. They run only where this is set (the local direnv).
LOCAL_GPU_CHECKS = "PW_GPU_LOCAL_CHECKS"
LOCAL_GPU_CHECKS_REASON = f"hardware-bound check: runs only with {LOCAL_GPU_CHECKS}=1 (local GPU browser), not on CI runners"
local_gpu_checks_only = pytest.mark.skipif(os.environ.get(LOCAL_GPU_CHECKS) != "1", reason=LOCAL_GPU_CHECKS_REASON)


def skip_webgpu_without_gpu_browser():
    if not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("the WebGPU path needs the GPU browser (set PW_CDP_ENDPOINT)")
    if os.environ.get(LOCAL_GPU_CHECKS) != "1":
        pytest.skip(f"the WebGPU path is a {LOCAL_GPU_CHECKS_REASON}")


def fresh_page(test):
    """#1763: the test gets a page of its own, loaded afresh: it checks the loading itself (the gate, the init path, the first tiles), or
    changes what a reset cannot undo (routes that fail a file, init scripts, a custom URL, a reload, screenshots)."""
    test.poc_fresh_page = True
    return test


def collection_order(item):
    """#1763 (tests/conftest.py): the tests that share a page run together, the WebGL2 page first, then the WebGPU one, and the tests
    with a page of their own last. Only one world is alive on the GPU browser at a time: a second one slows every test, even frozen."""
    if getattr(item.function, "poc_fresh_page", False):
        return 2
    params = item.callspec.params if hasattr(item, "callspec") else {}
    return 1 if params.get("poc_page") == "webgpu" else 0


class PocBrowser:
    """One browser connection per test module; the shared pages (one per backend) and the fresh pages are contexts of it."""

    def __init__(self, browser, server):
        self.browser, self.server = browser, server
        self.shared = {}       # backend -> (context, SharedPage): the one live shared page
        self.reloads = 0       # reloads the fingerprint caused, over every shared page this module had
        self.loads = 0

    def new_page(self, backend):
        context = self.browser.new_context(viewport=poc_shared_page.VIEWPORT)
        if backend == "webgpu":
            poc_backends.route_repo(context, ROOT)
        page = context.new_page()
        page.poc_url = f"{self.server}/poc/webgpu-zuerich/"
        page.poc_server, page.backend = self.server, backend
        return context, page

    def shared_page(self, backend):
        self.close_shared(except_backend=backend)
        if backend not in self.shared:
            context, page = self.new_page(backend)
            page.shared = poc_shared_page.SharedPage(page, backend)
            self.shared[backend] = (context, page.shared)
        return self.shared[backend][1]

    def close_shared(self, except_backend=None):
        """One world at a time: a resident one (frozen or not) slows every page loaded beside it."""
        for backend in [b for b in self.shared if b != except_backend]:
            context, shared = self.shared.pop(backend)
            self.reloads += len(shared.reloads)
            context.close()

    def close(self):
        self.close_shared()
        poc_shared_page.log_line(f"{self.reloads} reload(s) caused by the fingerprint")
        self.browser.close()


@pytest.fixture(scope="module")
def poc_browser(server):
    with sync_playwright() as p:
        poc = PocBrowser(p.chromium.launch(args=ARGS), server)
        yield poc
        poc.close()


@pytest.fixture
def poc_page(request, server, poc_browser):
    backend = getattr(request, "param", "webgl")
    if backend == "webgpu":
        skip_webgpu_without_gpu_browser()
    if getattr(request.function, "poc_fresh_page", False):
        poc_browser.close_shared()
        context, page = poc_browser.new_page(backend)
        yield page
        context.close()
        return
    shared = poc_browser.shared_page(backend)
    yield shared.page
    shared.drop_listeners()


def watch_console_errors(page):
    errors = []
    on_error = lambda e: errors.append(f"pageerror: {e}")
    on_console = lambda m: errors.append(m.text) if m.type == "error" else None
    shared = getattr(page, "shared", None)   # #1763: a shared page forgets the test's listeners when the test is over
    watch = shared.watch if shared else page.on
    watch("pageerror", on_error)
    watch("console", on_console)
    return errors


def open_gate_page(page):
    """No WebGPU adapter is assumed away explicitly, so the gate path is deterministic everywhere."""
    page.add_init_script("delete Navigator.prototype.gpu; delete navigator.gpu;")
    page.goto(page.poc_url)
    page.wait_for_selector("#no-webgpu", state="visible", timeout=30000)


def require_hardware_gl(page):
    """Fails at once on a software renderer (see the module docstring)."""
    problem = poc_backends.software_gl_problem(poc_backends.gl_renderer(page), os.environ)
    if problem:
        pytest.fail(problem, pytrace=False)


def require_webgpu_adapter(page):
    """#1708: right after the goto, before the page builds anything: a real, non-fallback adapter in a secure context."""
    info = poc_backends.adapter_info(page)
    problem = poc_backends.adapter_problem(info)
    if problem:
        pytest.fail(f"WebGPU run refused: {problem}", pytrace=False)
    print(f"\nWEBGPU_ADAPTER {info}")


def require_webgpu_backend(page):
    """#1708: once the page is ready: its renderer runs the WebGPU backend, not three's WebGL2 fallback."""
    problem = poc_backends.backend_problem(poc_backends.page_backend(page))
    if problem:
        pytest.fail(f"WebGPU run refused: {problem}", pytrace=False)


def require_backend(page, backend):
    """The guard of `backend` once the page is ready (the WebGPU adapter is checked earlier, right after the goto)."""
    if backend == "webgpu":
        require_webgpu_backend(page)
    else:
        require_hardware_gl(page)


def load_rendered_page(page, extra=""):
    # #1551: SwiftShader page tests load the tiles within 1000 m (19 at the start), buildings layers alike
    backend = getattr(page, "backend", "webgl")
    # #2685: no trams unless the test asks for them (their time of day would change what the other tests see)
    trams_off = "" if "trams=" in extra else "&trams=0"
    # #2787: no traffic unless the test asks for it (a driving crowd would change what the other tests see; a GPU browser is no webdriver)
    traffic_off = "" if "traffic=" in extra else "&traffic=0"
    page.goto(poc_backends.page_url(backend, page.poc_server, "rt=1000&rb=1000" + extra + trams_off + traffic_off))
    if backend == "webgpu":
        require_webgpu_adapter(page)
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    require_backend(page, backend)
    # the main thread can stay busy building tiles for ~30 s after ready on a loaded host: wait longer than a plain is_hidden
    page.wait_for_selector("#no-webgpu", state="hidden", timeout=120000)
    return page.evaluate("window.__poc.state()")


def open_rendered_page(page, extra=""):
    """The rendered page, ready. A shared page (#1763) is reset to the state of a fresh load, and loaded afresh when the reset's
    fingerprint differs; a fresh page is loaded."""
    shared = getattr(page, "shared", None)
    if shared is None:
        return load_rendered_page(page, extra)
    return shared.open(extra, load_rendered_page)


def open_jump_page(page):
    """The rendered page with the jump directory fetched (jump.json is lazy: the first J loads it)."""
    state = open_rendered_page(page)
    page.evaluate("window.__poc.jump.load()")
    return state


@fresh_page
def test_no_webgpu_shows_message(poc_page):
    open_gate_page(poc_page)
    assert poc_page.locator("#canvas-container canvas").count() == 0


@fresh_page
def test_no_webgpu_path_has_no_console_errors(poc_page):
    errors = watch_console_errors(poc_page)
    open_gate_page(poc_page)
    assert errors == []


@BOTH_BACKENDS
@fresh_page
def test_init_path_has_no_console_errors(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    assert poc_page.locator("#canvas-container canvas").count() == 1
    assert errors == []


def test_shared_page_state_a_reset_misses_is_caught_by_the_fingerprint_and_reloads(poc_page):
    """#1763: the safety net. A reset that leaves the car where a test put it (here: the page's reset made a no-op, as a bug in it
    would) is caught by the state fingerprint: the page is loaded afresh, the differing field is logged, the next test starts clean."""
    shared = poc_page.shared
    start = open_rendered_page(poc_page)["position"]
    reloads = len(shared.reloads)
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": 212.5, "z": -475.2, "th": -2.016})   # the leak: the car moved
    poc_page.evaluate("() => { window.__resetPatched = true; window.__poc.reset = async () => window.__poc.stateFingerprint(); }")      # the reset that misses it
    state = open_rendered_page(poc_page)
    assert len(shared.reloads) == reloads + 1
    assert any(line.startswith("pose.") for line in shared.reloads[-1]), shared.reloads[-1]
    assert state["position"] == pytest.approx(start, abs=0.2)
    assert poc_page.evaluate("window.__resetPatched") is None   # a fresh load, not the patched page


TILES = "window.__poc.tiles"
DATA_DIR = Path(__file__).resolve().parents[1] / "poc/webgpu-zuerich/data"


def tile_index():
    return json.loads((DATA_DIR / "index.json").read_text(encoding="utf-8"))


def tiles_within(index, x, z, r):
    """The ids of the tiles whose box lies within r metres of (x, z), sorted (zuerich-tile-grid.js boxDistance)."""
    grid = index["tile"]
    out = []
    for j in range(grid["rows"]):
        for i in range(grid["cols"]):
            x0, z0 = grid["x0"] + i * grid["size"], grid["z0"] + j * grid["size"]
            dx = max(x0 - x, 0, x - (x0 + grid["size"]))
            dz = max(z0 - z, 0, z - (z0 + grid["size"]))
            if math.hypot(dx, dz) <= r:
                out.append(f"{i}_{j}")
    return sorted(out)


def tile_of(index, x, z):
    grid = index["tile"]
    return f"{math.floor((x - grid['x0']) / grid['size'])}_{math.floor((z - grid['z0']) / grid['size'])}"


def jump_pose(label):
    """The pose data/jump.json gives the entry called `label` (index.json lists the four spots only)."""
    entries = json.loads((DATA_DIR / "jump.json").read_text(encoding="utf-8"))["entries"]
    pose = next(e["pose"] for e in entries if e["label"] == label)
    return {"x": pose["x"], "z": pose["z"], "th": pose["th"]}


def loaded_sum(page, key):
    """What index.json says the loaded tiles hold of `key` (buildings, parks, parkTrees, railDrawn, railBridges, derived ...)."""
    tiles = tile_index()["tiles"]
    return sum(tiles[t][key] for t in page.evaluate(f"{TILES}.loaded"))


_TILE_FILES = {}


def tile_file(tile):
    """data/tiles/<id>.json, parsed once."""
    if tile not in _TILE_FILES:
        _TILE_FILES[tile] = json.loads((DATA_DIR / "tiles" / f"{tile}.json").read_text(encoding="utf-8"))
    return _TILE_FILES[tile]


def loaded_building_ids(page):
    return {b["id"] for t in page.evaluate(f"{TILES}.loaded") for b in tile_file(t)["buildings"]}


@BOTH_BACKENDS
@fresh_page
def test_tiles_hook_reports_loaded_tiles(poc_page):
    index = tile_index()
    start = index["start"]
    state = open_rendered_page(poc_page)
    expected = tiles_within(index, start["x"], start["z"], 1000)
    assert len(expected) == 19, expected
    assert sorted(poc_page.evaluate(f"{TILES}.loaded")) == expected
    assert (round(start["x"], 1), round(start["z"], 1)) == (16.0, -125.5)
    assert state["tile"] == tile_of(index, start["x"], start["z"]) == "14_7", state["tile"]


@BOTH_BACKENDS
def test_teleport_waitsForTiles(poc_page):
    index = tile_index()
    zoo = jump_pose("Zoo Zürich")
    near = tiles_within(index, zoo["x"], zoo["z"], 500)
    open_rendered_page(poc_page)
    assert not set(near) & set(poc_page.evaluate(f"{TILES}.loaded")), near   # the Zoo is out of the start ring
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", zoo)
    assert set(near) <= set(poc_page.evaluate(f"{TILES}.loaded")), near
    state = poc_page.evaluate("window.__poc.state()")
    p = state["position"]
    assert abs(p["x"] - zoo["x"]) < 0.5 and abs(p["z"] - zoo["z"]) < 0.5, (p, zoo)
    ground = poc_page.evaluate("([x, z]) => window.__poc.heightAt(x, z)", [p["x"], p["z"]])
    assert abs(p["y"] - ground) < 1, (p, ground)
    assert state["tile"] == tile_of(index, zoo["x"], zoo["z"]), state["tile"]


@BOTH_BACKENDS
def test_real_street_lamps_per_tile(poc_page):
    """#1903: window.__poc.tiles.lamps(id) reports { real, posts, hanging } against a tile's own `lamps` key (Stadt
    Zürich street lights, tools/street-lamps.mjs); a tile without the key keeps the procedural lamps and reports
    real: False."""
    open_rendered_page(poc_page)
    loaded = poc_page.evaluate(f"{TILES}.loaded")
    real = [t for t in loaded if "lamps" in tile_file(t)]
    for t in loaded:
        info = poc_page.evaluate(f"(id) => {TILES}.lamps(id)", t)
        rows = tile_file(t).get("lamps")
        if rows is None:
            assert info["real"] is False, (t, info)
            continue
        assert info["real"] is True, (t, info)
        # #2853: a light point under a free-standing roof is a ceiling light, not a post through the slab
        rows = poc_page.evaluate("""async ([id, rows]) => {
            const from = (name) => import(new URL(`js/${name}`, location.href).href);
            const { lampsClearOfRoofs } = await from('zuerich-open-roofs.js');
            const { openRoofsOfTile } = await from('zuerich-open-roof-data.js');
            return lampsClearOfRoofs(rows, openRoofsOfTile(id));
        }""", [t, rows])
        assert info["posts"] + info["hanging"] == len(rows), (t, info)
        assert info["hanging"] == sum(1 for r in rows if r[2] == 1), (t, info)
    if not real:
        pytest.skip("no loaded tile carries real street lamps yet (data/street-lamps.json not applied, #1903 Task 3)")


SIGNALS = "window.__poc.signals"


def lamp_snapshot(page, at):
    """The lit lamps of every car head of the loaded tiles at signal time `at` (seconds), as { 'tile:index': state }."""
    page.evaluate(f"(t) => {SIGNALS}.freeze(t)", at)
    page.wait_for_timeout(1500)
    return page.evaluate(
        f"""() => {{
          const out = {{}};
          for (const id of {TILES}.loaded) {{
            const heads = {SIGNALS}.heads(id) ?? [];
            heads.forEach((h, i) => {{ if (!h.ped) out[id + ':' + i] = {SIGNALS}.lampAt(i, id); }});
          }}
          return out;
        }}"""
    )


def test_signals_drawn_at_limmatquai(poc_page):
    """#1578: the tiles around the start carry traffic-light heads and stop lines from data/traffic.json."""
    open_rendered_page(poc_page)
    count = poc_page.evaluate(f"{SIGNALS}.count()")
    assert count["heads"] > 0 and count["stopLines"] > 0 and count["sets"] > 0, count


def test_signals_switch_when_the_clock_moves(poc_page):
    """#1578: with the clock pinned, the lamps follow the invented phase table: within one 70 s cycle the lit lamps of the
    loaded heads change, and one pinned time reads the same twice."""
    open_rendered_page(poc_page)
    first = lamp_snapshot(poc_page, 10)
    later = lamp_snapshot(poc_page, 40)
    again = lamp_snapshot(poc_page, 10)
    assert first and first == again
    assert first != later
    assert {"red", "green"} <= set(first.values()) | set(later.values())


@fresh_page
def test_page_without_traffic_data_still_loads(poc_page):
    """#1578: without data/traffic.json the page loads and draws no signals (like crossings.json)."""
    poc_page.route(re.compile(r".*/data/traffic\.json$"), lambda route: route.fulfill(status=404, body=""))
    open_rendered_page(poc_page)
    count = poc_page.evaluate(f"{SIGNALS}.count()")
    assert count["heads"] == 0 and count["stopLines"] == 0, count


@fresh_page
def test_teleport_settles_on_a_tile_that_fails_to_load(poc_page):
    # #1551 fix round 1: a tile whose file does not load stays coarse (the streamer does not retry it in range); a teleport into
    # its ring is put down anyway instead of showing "Lädt …" for good, and the page keeps drawing
    index = tile_index()
    zoo = jump_pose("Zoo Zürich")
    home = tile_of(index, zoo["x"], zoo["z"])
    broken = next(t for t in tiles_within(index, zoo["x"], zoo["z"], 500) if t != home)
    poc_page.route(f"**/data/tiles/{broken}.zth", lambda route: route.fulfill(status=404, body=""))
    open_rendered_page(poc_page)
    placed = poc_page.evaluate("(pose) => window.__poc.setPose(pose)", zoo)
    assert placed is not None, placed
    loaded = set(poc_page.evaluate(f"{TILES}.loaded"))
    assert broken not in loaded and set(tiles_within(index, zoo["x"], zoo["z"], 500)) - {broken} <= loaded, loaded
    p = poc_page.evaluate("window.__poc.state().position")
    assert abs(p["x"] - zoo["x"]) < 0.5 and abs(p["z"] - zoo["z"]) < 0.5, p
    frames = poc_page.evaluate("window.__poc.frames")
    poc_page.wait_for_function("(n) => window.__poc.frames > n + 2", arg=frames, timeout=60000)


@fresh_page
def test_far_city_leaves_out_the_boxes_of_landmark_buildings(poc_page):
    # #1551 fix round 1 (carry 4b): the grey far box of a building a landmark model stands in for is not drawn under the model;
    # a model that does not load (Prime Tower here) keeps its box
    slots = json.loads((LANDMARK_DIR / "far-slots.json").read_text(encoding="utf-8"))
    poc_page.route("**/assets/landmarks/prime-tower.glb", lambda route: route.fulfill(status=404, body=""))
    open_rendered_page(poc_page)
    poc_page.wait_for_function(LANDMARKS_SETTLED, timeout=READY_TIMEOUT)
    box = lambda tile, k: poc_page.evaluate(f"([t, k]) => {TILES}.farBox(t, k)", [tile, k])
    (mobimo_tile, mobimo_k), = slots["mobimo-tower"]
    assert box(mobimo_tile, mobimo_k) is False
    assert box(mobimo_tile, mobimo_k + 1 if mobimo_k == 0 else mobimo_k - 1) is True   # its neighbour stands
    for tile, k in slots["grossmuenster"]:
        assert box(tile, k) is False
    (prime_tile, prime_k), = slots["prime-tower"]
    assert box(prime_tile, prime_k) is True


def draw_calls_after(page, frames=3):
    """The renderer's draw calls in one frame, read after `frames` new ones."""
    seen = page.evaluate("window.__poc.frames")
    page.wait_for_function("(n) => window.__poc.frames >= n", arg=seen + frames, timeout=60000)
    return page.evaluate(f"{TILES}.render().drawCalls")


def test_far_city_out_of_view_is_not_drawn(poc_page):
    # #2593: about 290 far tiles are shown around the start, about 50 of them in view. #2845: they are drawn in blocks of
    # 3 x 3 tiles, about 40 meshes for the whole city, so the difference is counted in blocks now, not in tiles
    open_rendered_page(poc_page)
    culled = draw_calls_after(poc_page)
    poc_page.evaluate(f"{TILES}.cullFar(false)")
    try:
        everything = draw_calls_after(poc_page)
    finally:
        poc_page.evaluate(f"{TILES}.cullFar(true)")
    assert culled > 0
    assert everything - culled >= 15, (culled, everything)


def test_facade_mode_reaches_tiles_loaded_after_the_switch(poc_page):
    # #1551 (Task 17 ruling): the page registers every finished buildings layer with the facade switch, so a tile that
    # loads after Shift+F draws the mode in force (photo: its photo walls group shows)
    index = tile_index()
    zoo = jump_pose("Zoo Zürich")
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    before = set(poc_page.evaluate(f"{TILES}.loaded"))
    poc_page.evaluate("() => window.__poc.setFacadeMode('photo')")
    assert poc_page.evaluate("window.__poc.facadeMode") == "photo"
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", zoo)
    poc_page.evaluate("() => window.__poc.waitTiles()")
    fresh = [t for t in tiles_within(index, zoo["x"], zoo["z"], 500) if t not in before]
    assert fresh
    for tile in fresh:
        assert poc_page.evaluate(f"(id) => {TILES}.facade(id)", tile) == {"photo": True, "derived": None}, tile
    poc_page.evaluate("() => window.__poc.setFacadeMode('derived')")
    assert all(poc_page.evaluate(f"(id) => {TILES}.facade(id)", tile)["photo"] is False for tile in fresh)
    assert errors == []


@BOTH_BACKENDS
def test_world_is_built(poc_page):
    index = tile_index()
    state = open_rendered_page(poc_page)
    loaded = poc_page.evaluate(f"{TILES}.loaded")
    assert state["buildings"] == sum(index["tiles"][t]["buildings"] for t in loaded), state["buildings"]
    assert state["buildings"] >= 1000, state
    # #2803: the page ends a road at the facade it runs into, so a tile holds what clearRoads leaves of its file's roads
    in_files, left = poc_page.evaluate("""async (loaded) => {
        const { clearRoads } = await import(new URL('js/zuerich-road-facade.js', location.href).href);
        const tiles = await Promise.all(loaded.map((id) => fetch(`data/tiles/${id}.json`).then((answer) => answer.json())));
        const sum = (count) => tiles.reduce((total, tile) => total + count(tile), 0);
        return [sum((tile) => tile.roads.length), sum((tile) => clearRoads(tile.roads, tile.buildings).length)];
    }""", loaded)
    assert in_files == sum(index["tiles"][t]["roads"] for t in loaded), in_files
    assert state["roads"] == left, (state["roads"], left)
    assert state["roads"] >= 300, state
    assert state["car"] == "bulldog", state
    assert isinstance(state["gwrMatchRate"], (int, float)) and 0 <= state["gwrMatchRate"] <= 1, state
    assert state["gwrMatchRate"] > 0.5, state


def test_roofs_take_a_colour_per_building_in_one_mesh(poc_page):
    """The roof palette (zuerich-roof-colours.js): clay is the largest kind but not the only one, and all roofs stay one mesh."""
    errors = watch_console_errors(poc_page)
    state = open_rendered_page(poc_page)
    kinds = state["roofKinds"]
    total = sum(kinds.values())
    assert total >= 1000, kinds
    assert set(kinds) >= {"clay", "eternit", "sheet", "gravel", "green", "bitumen"}, kinds
    assert 0.35 <= kinds["clay"] / total <= 0.7, kinds
    # one mesh per roof kind and layer; the union over the loaded tiles has the village roof and, where there is industry, its own
    assert "villageRoof" in state["roofMeshes"] and set(state["roofMeshes"]) <= {"villageRoof", "industrialRoof"}, state["roofMeshes"]
    assert errors == []


@fresh_page
@BOTH_BACKENDS
def test_baked_roof_meshes_are_drawn_on_level_eaves(poc_page):
    """#1661 part 2: a building with a baked roof mesh (`rm`) draws that roof on level eaves, its gable walls rising to it
    (js/zuerich-roof-mesh.js). Hand-made pyramid meshes, one per four-point house of the Zoo tile, routed into the page."""
    zoo = jump_pose("Zoo Zürich")
    home = tile_of(tile_index(), zoo["x"], zoo["z"])
    tile = json.loads(json.dumps(tile_file(home)))            # a copy: tile_file caches
    meshed = [b for b in tile["buildings"] if len(b["ring"]) == 4]
    for b in meshed:
        cx = sum(p[0] for p in b["ring"]) / 4 - b["ring"][0][0]
        cz = sum(p[1] for p in b["ring"]) / 4 - b["ring"][0][1]
        b.update(roof="hipped", rr=3.0, rs="sb3d", rm={"n": [round(cx * 10), round(cz * 10), 30], "t": [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]})
    assert len(meshed) >= 5, len(meshed)
    poc_page.route(f"**/data/tiles/{home}.json", lambda route: route.fulfill(json=tile))
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    assert poc_page.evaluate("(pose) => window.__poc.setPose(pose)", zoo) is not None
    state = poc_page.evaluate("window.__poc.state()")
    assert state["roofShapes"].get("hipped", 0) >= len(meshed) - 2, state["roofShapes"]   # a landmark may replace a house
    assert state["roofMeshGap"] < 0.01, state["roofMeshGap"]
    assert set(state["roofMeshes"]) <= {"villageRoof", "industrialRoof"}, state["roofMeshes"]
    if poc_page.backend == "webgpu":
        assert poc_page.evaluate(f"{TILES}.stats().maxStepMs") <= 25
    assert errors == []


LANDMARKS = "window.__poc.landmarks"
LANDMARK_DIR = Path(__file__).resolve().parents[1] / "poc/webgpu-zuerich/assets/landmarks"
LANDMARKS_SETTLED = f"() => Object.values({LANDMARKS}.state()).every((s) => s.status !== 'loading')"


def test_landmark_models_stand_in_the_world_and_their_osm_buildings_are_not_drawn(poc_page):
    """The swissBUILDINGS3D models (assets/landmarks/) all load beside the page (#1551: the whole frame, not the slice), sit where
    index.json says lifted onto the frame's ground, reach under the ground and well over it, and the OSM buildings of
    replaces.json are left out of the city."""
    listing = json.loads((LANDMARK_DIR / "index.json").read_text(encoding="utf-8"))
    index = listing["landmarks"]
    lift = listing["origin"]["h"] - tile_index()["base"]
    replaces = json.loads((LANDMARK_DIR / "replaces.json").read_text(encoding="utf-8"))
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.wait_for_function(LANDMARKS_SETTLED, timeout=READY_TIMEOUT)
    models = poc_page.evaluate(f"{LANDMARKS}.state()")
    drawn = set(poc_page.evaluate(f"{LANDMARKS}.drawnBuildings()"))
    loaded = set(poc_page.evaluate(f"{TILES}.loaded"))
    # what remainders.json leaves beside a model (the station hall's wing, the museum's 2016 wing) is drawn under the replaced id
    wings = poc_page.evaluate(f"{LANDMARKS}.wings()")
    assert set(wings) == {"hauptbahnhof", "landesmuseum"}, wings
    assert len(index) == 19 and set(models) == set(index), models
    # swissBUILDINGS3D has the Kunsthaus extension as a plain box (four walls); the small Wasserkirche has few windows
    # the two towers of Zürich West are simple prisms (measured 193 and 188 triangles) with many windows
    least = {"kunsthaus-erweiterung": (12, 4, 20), "wasserkirche": (500, 10, 8), "prime-tower": (150, 11, 20), "mobimo-tower": (150, 11, 20)}
    grounded = 0
    for name, landmark in index.items():
        model = models[name]
        triangles, panels, openings = least.get(name, (500, 11, 20))
        assert model["status"] == "loaded" and model["triangles"] >= triangles, (name, model)
        for corner in ("min", "max"):
            for axis in range(3):
                expected = landmark["bounds"][corner][axis] + (lift if axis == 1 else 0)
                assert abs(model["bounds"][corner][axis] - expected) < 0.05, (name, corner, axis, model["bounds"])
        assert poc_page.evaluate(f"{LANDMARKS}.replaced[{json.dumps(name)}]") == replaces[name], name
        assert replaces[name] and not (set(replaces[name]) & drawn) - set(wings.get(name, [])), (name, set(replaces[name]) & drawn)
        # round 2: the walls carry openings through the houses' facade material, in a vertex layout WebGPU takes
        assert model["panels"] >= panels and model["openings"] >= openings, (name, model)
        assert model["wallSet"]["buffers"] <= 8 and model["wallSet"]["attributes"] <= 16, (name, model)
        # the terrain under a model is known where its tile is loaded; the walls go down to its lowest cellar: under the ground
        # everywhere, so nothing floats
        centre = [(landmark["bounds"]["min"][a] + landmark["bounds"]["max"][a]) / 2 for a in (0, 2)]
        if tile_of(tile_index(), *centre) not in loaded:
            continue
        ground = poc_page.evaluate(f"{LANDMARKS}.groundUnder({json.dumps(name)})")
        assert ground is not None, (name, "its tile is loaded but no replaced building is")
        grounded += 1
        assert ground["min"] - 20 < model["bounds"]["min"][1] <= ground["min"], (name, model["bounds"], ground)
        assert model["bounds"]["max"][1] > ground["max"] + 15, (name, model["bounds"], ground)
    assert grounded >= 10, grounded
    # every building of the loaded tiles is drawn, except the ones a model stands in for
    # (a hand landmark, or a church of #1717's set, whose models come with their tile)
    churches = json.loads((LANDMARK_DIR / "churches" / "replaces.json").read_text(encoding="utf-8"))
    church_ids = {i for ids in churches.values() for i in ids}
    assert loaded_building_ids(poc_page) & church_ids, "no church stands in the loaded tiles"
    replaced = ({i for ids in replaces.values() for i in ids} - {i for ids in wings.values() for i in ids}) | church_ids
    expected = loaded_building_ids(poc_page) - replaced
    assert drawn == expected, len(drawn ^ expected)
    # the museum's 2016 wing: the rest of outline 4281153 beside the castle model is a building again
    assert wings["landesmuseum"] == [4281153]
    assert errors == []


def test_landmark_stands_on_the_frame_ground(poc_page):
    """#1551: the models are built on assets/landmarks/index.json origin.h (399), the frame on meta base 392; the page lifts
    them by the difference. The Rathaus stands in the Limmat on its quay: its lowest wall foot lies under the river's surface
    (405.71 m since #1865 levels the Altstadt Limmat like the lake), and the carved bed under it lies between that foot and
    the surface (#1938: the bed is a shore shelf, shallower than the real 2.8 m to the foot)."""
    listed = json.loads((LANDMARK_DIR / "index.json").read_text(encoding="utf-8"))
    lift = listed["origin"]["h"] - tile_index()["base"]
    open_rendered_page(poc_page)
    poc_page.wait_for_function(LANDMARKS_SETTLED, timeout=READY_TIMEOUT)
    model = poc_page.evaluate(f"{LANDMARKS}.state()")["rathaus"]
    assert model["status"] == "loaded", model
    for corner in ("min", "max"):
        assert abs(model["bounds"][corner][1] - (listed["landmarks"]["rathaus"]["bounds"][corner][1] + lift)) < 0.05, model["bounds"]
    ground = poc_page.evaluate(f"{LANDMARKS}.groundUnder('rathaus')")
    lo, hi = model["bounds"]["min"], model["bounds"]["max"]
    footprint = [[lo[0] + (hi[0] - lo[0]) * i / 4, lo[2] + (hi[2] - lo[2]) * j / 4] for i in range(5) for j in range(5)]
    samples = poc_page.evaluate("(pts) => pts.map(([x, z]) => window.__poc.waterAt(x, z))", footprint)
    levels = [s["water"] for s in samples if s["water"] is not None]
    assert levels, samples                                   # the Rathaus stands in the Limmat
    surface = max(levels)
    foot = lo[1]
    assert foot < surface - 1, (foot, surface)               # the wall foot is under the river's surface
    assert foot <= ground["min"] < surface, (foot, ground, surface)  # the bed lies between the foot and the surface


@fresh_page
def test_landmark_model_that_does_not_load_leaves_its_osm_building_standing(poc_page):
    replaces = json.loads((LANDMARK_DIR / "replaces.json").read_text(encoding="utf-8"))
    poc_page.route("**/assets/landmarks/grossmuenster.glb", lambda route: route.fulfill(status=404, body=""))
    poc_page.route("**/assets/landmarks/landesmuseum.glb", lambda route: route.fulfill(status=404, body=""))
    open_rendered_page(poc_page)
    poc_page.wait_for_function(LANDMARKS_SETTLED, timeout=READY_TIMEOUT)
    models = poc_page.evaluate(f"{LANDMARKS}.state()")
    drawn = set(poc_page.evaluate(f"{LANDMARKS}.drawnBuildings()"))
    assert models["grossmuenster"]["status"] == "missing", models["grossmuenster"]
    assert set(replaces["grossmuenster"]) <= drawn
    assert models["fraumuenster"]["status"] == "loaded" and not set(replaces["fraumuenster"]) & drawn
    # without the castle the whole museum outline stands, so its wing is not drawn a second time
    assert set(replaces["landesmuseum"]) <= drawn and "landesmuseum" not in poc_page.evaluate(f"{LANDMARKS}.wings()")


# --- churches (#1717): a separate set beside the 19 hand landmarks, loaded with their 500 m tile --------------------------------

CHURCHES = "window.__poc.churches"


def route_church_set(page, source="liebfrauenkirche", tile=None, missing=False, replaces=None, hide_hand=None):
    """Routes a one-church `assets/landmarks/churches/` set: its model is the bytes of a real hand landmark's GLB
    (`source`), so it is a real swissBUILDINGS3D model with real triangles; its declared bounds are that landmark's own
    (`index.json`), so `tile` defaults to wherever that model actually stands (`missing`: the GLB 404s instead).
    `hide_hand` also 404s a hand landmark's own GLB, for a test that must not have it shadow the church's result."""
    hand_index = json.loads((LANDMARK_DIR / "index.json").read_text(encoding="utf-8"))
    bounds = hand_index["landmarks"][source]["bounds"]
    centre = ((bounds["min"][0] + bounds["max"][0]) / 2, (bounds["min"][2] + bounds["max"][2]) / 2)
    home = tile or tile_of(tile_index(), *centre)
    church_index = {
        "origin": hand_index["origin"],
        "landmarks": {"church-test": {"file": "church-test.glb", "bounds": bounds, "tile": home, "osm": 5937142, "year": 1850, "triangles": 1000}}
    }
    page.route("**/assets/landmarks/churches/index.json", lambda route: route.fulfill(json=church_index))
    page.route("**/assets/landmarks/churches/replaces.json", lambda route: route.fulfill(json=replaces or {}))
    if missing:
        page.route("**/assets/landmarks/churches/church-test.glb", lambda route: route.fulfill(status=404, body=""))
    else:
        glb = (LANDMARK_DIR / f"{source}.glb").read_bytes()
        page.route("**/assets/landmarks/churches/church-test.glb", lambda route: route.fulfill(status=200, body=glb, content_type="model/gltf-binary"))
    if hide_hand:
        page.route(f"**/assets/landmarks/{hide_hand}.glb", lambda route: route.fulfill(status=404, body=""))


@fresh_page
def test_church_model_loads_with_its_tile_and_not_before(poc_page):
    route_church_set(poc_page)   # Liebfrauenkirche's tile is within 1000 m of the car's start at Limmatquai
    open_rendered_page(poc_page)
    poc_page.wait_for_function(f"() => {CHURCHES}.state()['church-test'].status === 'loaded'", timeout=READY_TIMEOUT)
    assert poc_page.evaluate(f"{CHURCHES}.state()['church-test'].triangles") > 0


@fresh_page
def test_church_far_away_stays_idle(poc_page):
    route_church_set(poc_page, tile="0_0")
    open_rendered_page(poc_page)
    assert poc_page.evaluate(f"{CHURCHES}.state()['church-test'].status") == "idle"


@fresh_page
def test_church_glb_404_leaves_its_osm_building_standing(poc_page):
    replaced = json.loads((LANDMARK_DIR / "replaces.json").read_text(encoding="utf-8"))["liebfrauenkirche"]
    # the hand Liebfrauenkirche is hidden too, so only the church's own `missing` handling is under test here
    route_church_set(poc_page, missing=True, replaces={"church-test": replaced}, hide_hand="liebfrauenkirche")
    open_rendered_page(poc_page)
    poc_page.wait_for_function(f"() => {CHURCHES}.state()['church-test'].status === 'missing'", timeout=READY_TIMEOUT)
    assert set(replaced) <= set(poc_page.evaluate(f"{LANDMARKS}.drawnBuildings()"))


@fresh_page
def test_no_church_set_page_loads_clean(poc_page):
    errors = watch_console_errors(poc_page)
    # an empty church set (the state before the operator export) must load clean, with every OSM church standing
    poc_page.route("**/assets/landmarks/churches/index.json", lambda route: route.fulfill(json={"landmarks": {}}))
    poc_page.route("**/assets/landmarks/churches/replaces.json", lambda route: route.fulfill(json={}))
    open_rendered_page(poc_page)
    assert poc_page.evaluate(f"{CHURCHES}.state()") == {}
    assert errors == []


def test_parks_and_their_trees_are_drawn(poc_page):
    """#1555: the OSM parks and squares (data/parks.json) and their trees, the Lindenhof's limes among them."""
    state = open_rendered_page(poc_page)
    assert state["parks"] == loaded_sum(poc_page, "parks") > 0, state
    assert state["parkTrees"] == loaded_sum(poc_page, "parkTrees") > 0, state


def test_rail_tracks_are_drawn_behind_the_hauptbahnhof(poc_page):
    """#1553: the rail of the loaded tiles is drawn (bed, sleepers, rails); the tunnels under the station and the Altstadt are not
    (they are not in the tiles)."""
    errors = watch_console_errors(poc_page)
    rail = open_rendered_page(poc_page)["rail"]
    loaded = poc_page.evaluate(f"{TILES}.loaded")
    # index.json's railDrawn counts a ground track once, in the tile of its midpoint; a tile's data holds a piece of every track that
    # reaches it (clipped to the box and the bed's reach), so the drawn pieces are counted from the tiles' own data
    pieces = sum(1 for t in loaded for track in tile_file(t)["rail"]["tracks"] if track["kind"] == "ground")
    assert rail["drawn"] == pieces >= loaded_sum(poc_page, "railDrawn") > 0, rail
    assert rail["bridges"] == loaded_sum(poc_page, "railBridges"), rail
    assert {"rail-bed", "rail-sleepers", "rail-rails", "rail-slabs"} <= set(rail["meshes"]), rail
    per_tile = [poc_page.evaluate(f"(id) => {TILES}.rail(id)", t) for t in loaded]
    assert rail["sleepers"] == sum(r["sleepers"] for r in per_tile if r) > 0, rail
    assert rail["drawCalls"] == sum(r["draws"] for r in per_tile if r), rail
    # the track field 330 m west of the station hall: sixteen tracks side by side
    assert "13_5" in loaded, loaded
    assert poc_page.evaluate("window.__poc.railNear(-600, -810, 60)") >= 1000
    # Bahnhofplatz: the SZU and Löwenstrasse stations lie under it, nothing is drawn on it
    assert poc_page.evaluate("window.__poc.railNear(-150, -570, 40)") == 0
    # PR#1560: only the sleepers within 300 m of the camera are drawn (the car starts at Limmatquai)
    assert poc_page.evaluate("window.__poc.railShown()") < rail["sleepers"] / 2
    poc_page.evaluate("window.__poc.setPose({ x: -600, z: -810, th: -2.74 })")
    poc_page.wait_for_function("window.__poc.railShown() >= window.__poc.railNear(-600, -810, 250)", timeout=60000)
    # in the middle of the field: everything within 300 m, nothing beyond 300 m plus one chunk (its sphere is 145 m across at most)
    shown = poc_page.evaluate("window.__poc.railShown()")
    assert poc_page.evaluate("window.__poc.railNear(-600, -810, 290)") <= shown <= poc_page.evaluate("window.__poc.railNear(-600, -810, 450)")
    assert shown < poc_page.evaluate("window.__poc.state().rail.sleepers")
    assert errors == []


@BOTH_BACKENDS
def test_fountains_drawn_per_tile(poc_page):
    """#1720: a tile whose data carries fountains draws exactly that many, split trough/column/figure and with the
    water flag count the data gives. Skipped until data/fountains.json has been fetched and applied (Task 4 of the
    implementation plan): the WFS is unreachable from this runner, see the PR description."""
    open_rendered_page(poc_page)
    loaded = poc_page.evaluate(f"{TILES}.loaded")
    with_fountains = [t for t in loaded if tile_file(t).get("fountains")]
    if not with_fountains:
        pytest.skip("no tile carries fountains: data/fountains.json has not been fetched yet (#1720 Task 4)")
    for t in with_fountains:
        info = poc_page.evaluate(f"(id) => {TILES}.fountains(id)", t)
        rows = tile_file(t)["fountains"]
        assert info["count"] == len(rows), (t, info)
        assert sum(info["byKind"]) == info["count"], info
        assert info["water"] == sum(1 for r in rows if r[5] == 1), info
    for t in loaded:
        if not tile_file(t).get("fountains"):
            assert poc_page.evaluate(f"(id) => {TILES}.fountains(id)", t) is None, t


def test_look_keys_switch_time_and_wetness(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyT")
    assert poc_page.evaluate("window.__poc.state().time") == "midday"
    poc_page.keyboard.press("Shift+KeyR")   # #1547: wet roads moved to Shift+R, R resets the car
    state = poc_page.evaluate("window.__poc.state()")
    assert state["wet"] is True and state["roadWetness"] == 0.9
    # a time change keeps the wet roads wet
    poc_page.keyboard.press("KeyT")
    state = poc_page.evaluate("window.__poc.state()")
    assert state["time"] == "twilight" and state["wet"] is True and state["roadWetness"] == 0.9
    assert errors == []


def test_dry_roads_have_no_standing_water_at_golden_hour(poc_page):
    # #1983: "trocken" caps the preset's wetness at Mittag's own 0.08 (no puddles); Shift+R still makes it 0.9
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    state = poc_page.evaluate("window.__poc.state()")
    assert state["time"] == "golden" and state["wet"] is False and state["roadWetness"] == 0.08
    poc_page.keyboard.press("Shift+KeyR")
    assert poc_page.evaluate("window.__poc.state().roadWetness") == 0.9
    poc_page.keyboard.press("Shift+KeyR")   # #2769: the second step is Regen (still wet), the third is trocken again
    assert poc_page.evaluate("window.__poc.state().roadWetness") == 0.9
    poc_page.keyboard.press("Shift+KeyR")
    assert poc_page.evaluate("window.__poc.state().roadWetness") == 0.08
    assert errors == []


RAIN_STATS = "window.__poc.rain.stats()"
HUD_WEATHER = "document.getElementById('hud-wet').textContent"
LOOK_STATE = "({ lighting: window.__poc.lightingState(), fog: window.__poc.fog(), wetness: window.__poc.state().roadWetness })"


@BOTH_BACKENDS
def test_shift_r_steps_dry_wet_rain_and_leaves_nothing_behind(poc_page):
    """#2769: Shift+R steps trocken -> nass -> Regen -> trocken and the HUD names the state. Rain closes the sky and puts its
    meshes into the scene; back on trocken the lighting, the fog and the road's wetness are exactly what they were, the
    meshes are out of the scene again and the rain does no more work per frame -- also after three rounds."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    before = poc_page.evaluate(LOOK_STATE)
    assert before["lighting"]["overcast"] is False and poc_page.evaluate(RAIN_STATS)["inScene"] == 0
    for _ in range(3):
        assert poc_page.evaluate(HUD_WEATHER) == "trocken"
        poc_page.keyboard.press("Shift+KeyR")
        state = poc_page.evaluate("window.__poc.state()")
        assert poc_page.evaluate(HUD_WEATHER) == "nass" and state["wet"] is True and state["rain"] is False
        assert poc_page.evaluate(RAIN_STATS)["inScene"] == 0, "wet roads alone draw no rain"
        poc_page.keyboard.press("Shift+KeyR")
        state = poc_page.evaluate("window.__poc.state()")
        assert poc_page.evaluate(HUD_WEATHER) == "Regen" and state["wet"] is True and state["rain"] is True
        assert state["roadWetness"] == 0.9
        poc_page.wait_for_function(f"() => {RAIN_STATS}.amount > 0 && {RAIN_STATS}.inScene === 3", timeout=60000)
        raining = poc_page.evaluate(LOOK_STATE)["lighting"]
        assert raining["overcast"] is True and raining["cloudCoverage"] > 0.9
        assert raining["sunIntensity"] < before["lighting"]["sunIntensity"] * 0.4
        assert poc_page.evaluate("window.__poc.fog().density") > before["fog"]["density"]
        poc_page.keyboard.press("Shift+KeyR")
        state = poc_page.evaluate("window.__poc.state()")
        assert state["wet"] is False and state["rain"] is False
        # the streaks fade out over a second and a half, then the meshes leave the scene
        poc_page.wait_for_function(f"() => {RAIN_STATS}.inScene === 0 && {RAIN_STATS}.amount === 0", timeout=60000)
        assert poc_page.evaluate(LOOK_STATE) == before
    worked = poc_page.evaluate(RAIN_STATS)["updates"]
    wait_frames_after(poc_page, 10)
    assert poc_page.evaluate(RAIN_STATS)["updates"] == worked, "no rain, no work per frame"
    assert errors == []


def test_weather_button_steps_like_shift_r(poc_page):
    """#2769: the HUD's weather word is a button -- the touch way to Shift+R; it does not keep the focus (Space is gas)."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    for label in ["nass", "Regen", "trocken"]:
        poc_page.click("#hud-wet")
        assert poc_page.evaluate(HUD_WEATHER) == label
        assert poc_page.evaluate("document.activeElement.id") != "hud-wet"
    assert poc_page.evaluate("window.__poc.state().rain") is False
    assert errors == []


def test_set_rain_hook_implies_wet_and_set_wet_stops_the_rain(poc_page):
    """#2769: `__poc.setRain(true)` rains on wet roads; `setWet` (the older hook, used by the shot tests) ends the rain."""
    open_rendered_page(poc_page)
    poc_page.evaluate("window.__poc.setRain(true)")
    state = poc_page.evaluate("window.__poc.state()")
    assert state["rain"] is True and state["wet"] is True and state["roadWetness"] == 0.9
    poc_page.evaluate("window.__poc.setWet(true)")
    state = poc_page.evaluate("window.__poc.state()")
    assert state["rain"] is False and state["wet"] is True
    poc_page.evaluate("window.__poc.setWet(false)")
    assert poc_page.evaluate("window.__poc.state().roadWetness") == 0.08


@fresh_page
def test_rain_link_starts_raining_on_wet_roads(poc_page):
    """#2769: `&rain=1` in the repro link starts the page in the rain, which implies wet roads; nothing fails to compile."""
    errors = watch_console_errors(poc_page)
    pose = AT_LINK_POSE
    poc_page.goto(poc_page.poc_url + f"?webgl=1&rt=1000&rb=1000&at={pose['x']},{pose['z']},{pose['th']}&time=midnight&rain=1&trams=0")
    poc_page.wait_for_function(READY, timeout=READY_TIMEOUT)
    require_hardware_gl(poc_page)
    poc_page.wait_for_function(f"() => {RAIN_STATS}.amount === 1", timeout=60000)
    state = poc_page.evaluate("window.__poc.state()")
    assert state["time"] == "midnight" and state["wet"] is True and state["rain"] is True
    assert poc_page.evaluate(HUD_WEATHER) == "Regen"
    assert poc_page.evaluate(RAIN_STATS)["inScene"] == 3
    assert errors == []


# #2419: a repro pose the car stands on: the Niederdorfstrasse spot of data/index.json, rounded as reproLink rounds it
# (x and z one decimal, th two -- 106.4,-446.7,-1.59 round-trips through poseFromSearch). An arbitrary point can lie
# inside a building footprint (100,200 is inside 36916418); a road point nothing pushes the car off stays where ?at= put it.
AT_LINK_POSE = {"x": 106.4, "z": -446.7, "th": -1.59}


@fresh_page
def test_at_link_restores_pose_and_look(poc_page):
    """#2419: ?at=<x>,<z>,<th> puts the car at that pose with its heading, and &time / &wet go with it -- the repro link
    every anomaly report carries."""
    errors = watch_console_errors(poc_page)
    pose = AT_LINK_POSE
    poc_page.goto(poc_page.poc_url + f"?webgl=1&rt=1000&rb=1000&at={pose['x']},{pose['z']},{pose['th']}&time=midnight&wet=1&trams=0")
    poc_page.wait_for_function(READY, timeout=READY_TIMEOUT)
    require_hardware_gl(poc_page)
    state = poc_page.evaluate("window.__poc.state()")
    position = state["position"]
    assert abs(position["x"] - pose["x"]) < 2 and abs(position["z"] - pose["z"]) < 2, position
    assert abs(state["heading"] - pose["th"]) < 0.1, state["heading"]
    assert state["time"] == "midnight" and state["wet"] is True
    assert errors == []


@pytest.mark.parametrize("key", ["KeyW", "Space"])
def test_drive_keys_move_the_car(poc_page, key):
    # Wait for the car to arrive, not for a stretch of wall time: the loop clamps dt to 0.05 s and SwiftShader draws
    # about a frame a second, so a fixed wait only ever simulates a fraction of the driving.
    errors = watch_console_errors(poc_page)
    start = open_rendered_page(poc_page)["position"]
    poc_page.evaluate("(p) => { window.__drivenFrom = p; }", start)
    poc_page.keyboard.down(key)
    poc_page.wait_for_function(
        "() => { const p = window.__poc.state().position, s = window.__drivenFrom;"
        " return Math.hypot(p.x - s.x, p.z - s.z) > 5; }",
        timeout=300000)
    state = poc_page.evaluate("window.__poc.state()")
    poc_page.keyboard.up(key)
    assert state["speed"] > 0 and state["speedKmh"] > 0, state
    assert errors == []


# #2780: where a car driven straight at a prop (found by a node run of the same car simulation on the committed tiles) stops at it:
# a lamp post and a street tree beside the Bahnhofstrasse, a signal mast at the Limmatquai, a bridge pier at the Limmat. [pose, (prop x, prop z)]
PROP_STOPS = {
    "lamp post": ({"x": -271.29, "z": -289.999, "th": 2.6562}, (-281.9, -284.4)),
    "street tree": ({"x": -296.586, "z": -285.499, "th": 2.6562}, (-307.2, -279.9)),
    "signal mast": ({"x": 38.999, "z": -244.386, "th": 4.227}, (33.4, -255.0)),
    "bridge pier": ({"x": -91.419, "z": -259.831, "th": 1.8708}, (-94.966, -248.367)),
}


@pytest.mark.parametrize("name", sorted(PROP_STOPS))
def test_car_is_stopped_by_a_solid_prop(poc_page, name):
    """#2780: lamp posts, tree trunks, signal masts and pier columns are car obstacles: held at the gas, the car comes to the prop
    and stays in front of it (the capsule's 1 m plus the prop's radius), while the prop is listed by `__poc.propsNear`."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    pose, (px, pz) = PROP_STOPS[name]
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", pose)
    poc_page.wait_for_function(f"() => window.__poc.propsNear({px}, {pz}, 1, window.__poc.heightAt({px}, {pz})).length > 0", timeout=120000)
    poc_page.keyboard.down("KeyW")
    poc_page.wait_for_function(f"() => {{ const p = window.__poc.carPose(); return Math.hypot(p.x - {px}, p.z - {pz}) < 3.6; }}", timeout=120000)
    poc_page.wait_for_timeout(3000)
    poc_page.keyboard.up("KeyW")
    car = poc_page.evaluate("window.__poc.carPose()")
    assert math.hypot(car["x"] - px, car["z"] - pz) > 1.3, (name, car)
    assert errors == []


# #1590: the two carriageways of the Ulmbergtunnel, driven from 15 m before one portal to 15 m past the other.
TUNNEL_LEAD = 15
TUNNEL_DRIVE_TIMEOUT = 300   # s: the drive is 290 m at eight times real time, a few seconds on the GPU browser


def ulmberg_carriageways():
    """The Ulmbergtunnel's two tubes from data/tunnels.json (its short ramp pieces left out), as [[x, z], ...] routes."""
    tunnels = json.loads((DATA_DIR / "tunnels.json").read_text(encoding="utf-8"))["tunnels"]
    tubes = [t for t in tunnels if t["name"] == "Ulmbergtunnel" and len(t["pts"]) >= 10]
    assert len(tubes) == 2, [len(t["pts"]) for t in tubes]
    return [lead_in_out([[x, z] for x, z, _ in tube["pts"]]) for tube in tubes]


def lead_in_out(points):
    """`points` with TUNNEL_LEAD metres of straight added at either end, along the direction there."""
    def out(tip, inner):
        dx, dz = tip[0] - inner[0], tip[1] - inner[1]
        length = math.hypot(dx, dz) or 1
        return [tip[0] + dx / length * TUNNEL_LEAD, tip[1] + dz / length * TUNNEL_LEAD]
    return [out(points[0], points[1])] + points + [out(points[-1], points[-2])]


def test_car_drives_through_ulmbergtunnel_both_ways(poc_page):
    # The autopilot (__poc.drive, the hook the patrol and the shot checks use) drives the page's own car simulation along the
    # tunnel axis at eight times real time: steering from here cannot hold a car in a 7 m wide tube at the page's frame rate.
    # A car that falls through the floor or sticks in a wall does not get 1.5 m further in 3 s and is reported as a snap.
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    for route in ulmberg_carriageways():
        start, target = route[0], route[-1]
        heading = math.atan2(route[1][1] - start[1], route[1][0] - start[0])
        poc_page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": start[0], "z": start[1], "th": heading})
        poc_page.evaluate("() => window.__poc.waitTiles()")
        snaps_before = len(poc_page.evaluate("() => window.__poc.driveSnaps()"))
        poc_page.evaluate("([pts, warp]) => window.__poc.drive(pts, warp)", [route, 8])
        in_tunnel = False
        deadline = time.time() + TUNNEL_DRIVE_TIMEOUT
        while time.time() < deadline:
            state = poc_page.evaluate("window.__poc.state()")
            in_tunnel = in_tunnel or state["inTunnel"]
            if not state["driving"]:
                break
            time.sleep(1)
        assert in_tunnel, f"never inside the tube, last at {state['position']}"
        assert not state["driving"], f"still driving after {TUNNEL_DRIVE_TIMEOUT} s, at {state['position']}"
        # the autopilot is done 3 m before the route's end and the car rolls on a little: it stands past the far portal
        gap = math.hypot(state["position"]["x"] - target[0], state["position"]["z"] - target[1])
        assert gap <= 8, f"stopped {gap} m short of the end of the route, {TUNNEL_LEAD} m past the far portal"
        snaps = poc_page.evaluate("() => window.__poc.driveSnaps()")[snaps_before:]
        assert [snap for snap in snaps if snap["reason"] in ("stuck", "lost")] == [], snaps
    assert errors == []


# #1989: Tunnelstrasse (Enge) and every street like it runs in a cutting between retaining walls, not in a trench of earth
# mounds: in the corridor the car's ground is the cutting floor, three metres behind the wall line the ground stands level at the
# top of the wall, and the tile draws the concrete wall itself. Before the fix the mounds reached up to the facades, the lamps
# stood on the bank and the car could drive up it.
TUNNELSTRASSE_WAYS = {24150702, 188708015, 24043178, 4708285, 24150727, 24701204, 28675037, 609220454, 1163566968}
CUTTING_KERB = 1.5         # m past the carriageway edge the wall stands (CUTTING.kerb in js/zuerich-cuttings.js)
CUTTING_FLOOR_SLACK = 0.15  # m the ground in the corridor may differ from the baked floor
CUTTING_BENCH_RISE = 4     # m the ground behind the wall has to stand over the floor


def deepest_tunnelstrasse_cutting():
    """The Tunnelstrasse cutting with the highest wall and the index of its highest sample, from data/cuttings.json. #2834: between
    its ends, for the walls of the underpass's ramps take over at an end sample that meets them."""
    cuttings = json.loads((DATA_DIR / "cuttings.json").read_text(encoding="utf-8"))["cuttings"]
    found = [c for c in cuttings if c["road"] in TUNNELSTRASSE_WAYS]
    assert found, "Tunnelstrasse has no cutting in data/cuttings.json"
    height = lambda cutting: max((top - floor for _, _, floor, top in cutting["pts"][1:-1]), default=0)
    cutting = max(found, key=height)
    k = max(range(1, len(cutting["pts"]) - 1), key=lambda i: cutting["pts"][i][3] - cutting["pts"][i][2])
    return cutting, k


def across_cutting(cutting, k, lateral):
    """The world point `lateral` metres off the centre line at sample k, towards the cutting's wall."""
    pts = cutting["pts"]
    before, after = pts[max(0, k - 1)], pts[min(len(pts) - 1, k + 1)]
    dx, dz = after[0] - before[0], after[1] - before[1]
    length = math.hypot(dx, dz) or 1
    nx, nz = -dz / length * cutting["side"], dx / length * cutting["side"]
    return [pts[k][0] + nx * lateral, pts[k][1] + nz * lateral]


def test_tunnelstrasse_runs_between_retaining_walls(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    cutting, k = deepest_tunnelstrasse_cutting()
    x, z, floor, top = cutting["pts"][k]
    assert top - floor >= CUTTING_BENCH_RISE, f"the deepest Tunnelstrasse cutting is only {top - floor} m deep"
    pts = cutting["pts"]
    ahead = pts[min(len(pts) - 1, k + 1)]
    heading = math.atan2(ahead[1] - z, ahead[0] - x)
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": x, "z": z, "th": heading})
    poc_page.evaluate("() => window.__poc.waitTiles()")
    wall_line = cutting["hw"] + cutting.get("kerbs", {k: CUTTING_KERB})[k]
    ground = lambda point: poc_page.evaluate("([px, pz]) => window.__poc.groundAt(px, pz)", point)
    inside = ground(across_cutting(cutting, k, wall_line - 1))
    behind = ground(across_cutting(cutting, k, wall_line + 3))
    assert abs(inside - floor) <= CUTTING_FLOOR_SLACK, f"the ground a metre inside the wall is {inside}, the floor {floor}"
    assert behind >= floor + CUTTING_BENCH_RISE, f"the ground 3 m behind the wall is {behind}, the floor {floor}"
    assert "cutting-walls" in poc_page.evaluate("() => window.__poc.meshNames()"), "no cutting wall was drawn"
    assert errors == []


# #1940: the Ulmbergtunnel's west portal, seen from the road in front of it at midday. A tunnel mouth has to read as an opening
# in a concrete wall let into the hill -- before the fix, two head walls 11 m wide stood free in front of the slope, each with a
# pier in the other carriageway, and the whole thing read as a white block. #2858: the tube is lit and lined with pale yellow panels, so the
# opening is no longer a dark arch: it is warm where the head wall is grey, less bright than that wall in the sun, and no black hole.
PORTAL_PATCH = 24          # px: the side of the square the mean colour is taken over
PORTAL_OPENING_LUM = 60    # the opening's mean luminance has to stay over this: darker is a black hole (126 measured)
PORTAL_OPENING_SHARE = 0.85   # and under this share of the head wall's (0.70 measured)
PORTAL_WARMTH = 15         # red minus blue: how much more the lamp-lit opening has than the head wall (33 measured)
PORTAL_WALL_LUM = 200      # the head wall's own luminance: concrete in the sun, not white
PORTAL_EYE = 20            # m in front of the face the camera stands
PORTAL_EYE_HEIGHT = 2.2    # m over the tunnel floor
PORTAL_STAND = 25          # m in front of the face the car is put, so the tiles around the portal load


def ulmberg_west_portal():
    """The baked portal of the Ulmbergtunnel's west mouths (tunnel ends 64/0 and 66/1), from data/portals.json."""
    portals = json.loads((DATA_DIR / "portals.json").read_text(encoding="utf-8"))["portals"]
    wanted = {(64, 0), (66, 1)}
    found = [p for p in portals if wanted <= {(e["tunnel"], e["end"]) for e in p["ends"]}]
    assert len(found) == 1, [p["ends"] for p in portals if p["cls"] == "hill"]
    assert found[0]["cls"] == "hill", found[0]["cls"]
    return found[0]


def portal_point(portal, depth, lateral, y):
    """The world point of the portal frame's (depth into the hill, lateral offset) at height `y` -- toWorld in zuerich-portals.js."""
    (ox, oz), (ux, uz) = portal["origin"], portal["out"]
    return [ox - ux * depth - uz * lateral, y, oz - uz * depth + ux * lateral]


def patch_colour(page, image, point, what):
    """The mean colour (r, g, b) of a PORTAL_PATCH square around where the world point falls on the screen."""
    at = page.evaluate("([x, y, z]) => window.__poc.project(x, y, z)", point)
    assert at["ahead"], f"{what} at {point} is behind the camera: {at}"
    left, top = round(at["x"]) - PORTAL_PATCH // 2, round(at["y"]) - PORTAL_PATCH // 2
    assert 0 <= left and left + PORTAL_PATCH <= image.width, f"{what} is off screen at {at}"
    assert 0 <= top and top + PORTAL_PATCH <= image.height, f"{what} is off screen at {at}"
    pixels = list(image.crop((left, top, left + PORTAL_PATCH, top + PORTAL_PATCH)).getdata())
    return tuple(sum(p[c] for p in pixels) / len(pixels) for c in range(3))


def luminance(rgb):
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


PAVING_EYE = (280, 9, 660)               # x, metres over the ground, z: on the Sechseläutenplatz, looking at the opera house
PAVING_SPOTS = ((292, 685), (306, 714))    # 28 m and 60 m off
PAVING_HUE = 8   # blue over red: the stone measures 1, the terrain under it 16 to 18


@fresh_page
def test_square_paving_reaches_as_far_as_the_square(poc_page):
    """The terrain 4 cm under a square's paving covered it from about 35 m on, and that edge ran ahead of the car."""
    if not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("needs the GPU browser (set PW_CDP_ENDPOINT): SwiftShader needs minutes per frame at this resolution")
    from PIL import Image

    open_rendered_page(poc_page)
    poc_page.evaluate("() => window.__poc.setTime('midday')")
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": 262, "z": 650, "th": 0})
    poc_page.evaluate("() => window.__poc.waitTiles()")

    def ground(x, z):
        return [x, poc_page.evaluate("([x, z]) => window.__poc.groundAt(x, z)", [x, z]), z]

    eye, target = ground(PAVING_EYE[0], PAVING_EYE[2]), ground(*PAVING_SPOTS[1])
    eye[1] += PAVING_EYE[1]
    poc_page.evaluate("([e, t]) => window.__poc.lookFrom({x: e[0], y: e[1], z: e[2]}, {x: t[0], y: t[1], z: t[2]})", [eye, target])
    poc_page.wait_for_timeout(SETTLE_MS)
    image = Image.open(io.BytesIO(poc_page.screenshot())).convert("RGB")
    colours = [patch_colour(poc_page, image, ground(*spot), f"the paving at {spot}") for spot in PAVING_SPOTS]
    poc_page.evaluate("() => window.__poc.lookFrom(null, null)")
    print(f"\nSQUARE PAVING: {colours}")
    for red, _, blue in colours:
        assert blue - red < PAVING_HUE, f"the paving reads at {colours}: the terrain covers it"


@fresh_page
def test_ulmberg_portal_reads_as_a_lit_opening(poc_page):
    if not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("needs the GPU browser (set PW_CDP_ENDPOINT): SwiftShader needs minutes per frame at this resolution")
    from PIL import Image

    errors = watch_console_errors(poc_page)
    portal = ulmberg_west_portal()
    floor = max(end["floor"] for end in portal["ends"])
    open_rendered_page(poc_page)
    poc_page.evaluate("() => window.__poc.setTime('midday')")
    stand = portal_point(portal, portal["face"] - PORTAL_STAND, 0, 0)
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": stand[0], "z": stand[2], "th": 0})
    poc_page.evaluate("() => window.__poc.waitTiles()")
    # the camera on the approach road, looking 10 m into the tube: the opening fills the middle of the frame
    eye = portal_point(portal, portal["face"] - PORTAL_EYE, 0, floor + PORTAL_EYE_HEIGHT)
    target = portal_point(portal, portal["face"] + 10, 0, floor + PORTAL_EYE_HEIGHT)
    poc_page.evaluate("([e, t]) => window.__poc.lookFrom({x: e[0], y: e[1], z: e[2]}, {x: t[0], y: t[1], z: t[2]})", [eye, target])
    poc_page.wait_for_timeout(SETTLE_MS)
    image = Image.open(io.BytesIO(poc_page.screenshot())).convert("RGB")

    opening = patch_colour(poc_page, image, portal_point(portal, portal["face"], 0, floor + 2.5), "the opening")
    wall = patch_colour(poc_page, image, portal_point(portal, portal["face"], 0, portal["crown"] + 0.8), "the head wall")
    poc_page.evaluate("() => window.__poc.lookFrom(null, null)")
    print(f"\nULMBERG PORTAL: opening {opening}, head wall {wall}")
    warmth = (opening[0] - opening[2]) - (wall[0] - wall[2])
    assert warmth > PORTAL_WARMTH, f"the opening {opening} is no warmer than the head wall {wall}: not a lit tube"
    assert luminance(opening) > PORTAL_OPENING_LUM, f"the opening reads at {opening}: a black hole"
    assert luminance(opening) < PORTAL_OPENING_SHARE * luminance(wall), f"opening {opening} against head wall {wall}"
    assert luminance(wall) < PORTAL_WALL_LUM, f"the head wall reads at {wall}: white, not concrete"
    assert errors == []


def test_r_puts_the_car_back_on_the_road_upright_and_stopped(poc_page):
    # #1547: the car driving off the road on the slope above 39514468 (beamed there); R puts it on the nearest drivable road
    # point, stopped and level, heading along the road. Shift+R is the wet roads key now, so the roads stay dry.
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.evaluate("window.__poc.setPose({x: 212.5, z: -475.2, th: -2.016})")
    poc_page.keyboard.down("KeyW")
    poc_page.wait_for_function("() => window.__poc.state().speed > 2", timeout=300000)
    assert poc_page.evaluate("window.__poc.roadGap()") > 1   # off the road
    poc_page.keyboard.up("KeyW")
    poc_page.keyboard.press("KeyR")
    state = poc_page.evaluate("window.__poc.state()")
    assert state["speed"] == 0, state["speed"]
    assert poc_page.evaluate("window.__poc.roadGap()") < 0.01
    tilt = poc_page.evaluate("window.__poc.tilt()")
    assert abs(tilt["roll"]) < 1e-9 and abs(tilt["pitch"]) < 0.3, tilt
    assert poc_page.text_content("#spot-label") == "Zurückgesetzt"
    assert state["wet"] is False
    assert errors == []


def test_camera_key_cycles_the_view(poc_page):
    first = open_rendered_page(poc_page)["camera"]
    seen = [first]
    for _ in range(3):
        poc_page.keyboard.press("KeyV")
        seen.append(poc_page.evaluate("window.__poc.state().camera"))
    assert len(set(seen[:3])) == 3, seen
    assert seen[3] == first, seen
    assert poc_page.text_content("#hud-camera") == first


def test_hud_key_toggles_the_overlay(poc_page):
    open_rendered_page(poc_page)
    assert poc_page.evaluate("document.body.classList.contains('clean-view')") is False
    poc_page.keyboard.press("KeyH")
    assert poc_page.evaluate("document.body.classList.contains('clean-view')") is True


def test_facade_key_cycles_three_modes(poc_page):
    errors = watch_console_errors(poc_page)
    state = open_rendered_page(poc_page)
    if not (state["photoCount"] > 0 and state["derivedCount"] > 0):
        pytest.skip("no facade photos or derived values loaded: the cycle is shortened")
    # #1504: starts on the derived facades; F goes Abgeleitet -> Prozedural -> Foto -> Abgeleitet
    assert state["facadeMode"] == "derived"
    assert "Abgeleitet" in poc_page.text_content("#hud-state")
    poc_page.keyboard.press("Shift+KeyF")
    assert poc_page.evaluate("window.__poc.facadeMode") == "procedural"
    assert "Prozedural" in poc_page.text_content("#hud-state")
    assert poc_page.text_content("#spot-label") == "Fassaden: Prozedural"
    poc_page.keyboard.press("Shift+KeyF")
    assert poc_page.evaluate("window.__poc.facadeMode") == "photo"
    assert "Foto" in poc_page.text_content("#hud-state")
    assert poc_page.text_content("#spot-label").startswith("Fassaden: Foto (")
    poc_page.keyboard.press("Shift+KeyF")
    assert poc_page.evaluate("window.__poc.facadeMode") == "derived"
    assert "Abgeleitet" in poc_page.text_content("#hud-state")
    assert poc_page.text_content("#spot-label").startswith("Fassaden: Abgeleitet (")
    poc_page.evaluate("() => window.__poc.setFacadeMode('photo')")
    assert poc_page.evaluate("window.__poc.facadeMode") == "photo"
    assert errors == []


def test_fly_key_lifts_off_and_lands_back_at_the_parked_car(poc_page):
    errors = watch_console_errors(poc_page)
    state = open_rendered_page(poc_page)
    parked = state["position"]
    assert state["fly"] is False
    poc_page.keyboard.press("KeyF")
    assert poc_page.evaluate("window.__poc.state().fly") is True
    assert poc_page.text_content("#hud-camera") == "Flug"
    poc_page.wait_for_function("window.__poc.state().eye.agl > 8", timeout=60000)
    low = poc_page.evaluate("window.__poc.state().eye.y")
    poc_page.keyboard.down("Space")
    poc_page.wait_for_function("(low) => window.__poc.state().eye.y > low + 5", arg=low, timeout=60000)
    poc_page.keyboard.up("Space")
    after = poc_page.evaluate("window.__poc.state().position")
    assert abs(after["x"] - parked["x"]) < 0.5 and abs(after["z"] - parked["z"]) < 0.5   # the car stayed parked
    # Shift+F is still the facade switch and does not land
    mode = poc_page.evaluate("window.__poc.facadeMode")
    poc_page.keyboard.press("Shift+KeyF")
    assert poc_page.evaluate("window.__poc.facadeMode") != mode
    assert poc_page.evaluate("window.__poc.state().fly") is True
    poc_page.keyboard.press("KeyF")
    assert poc_page.evaluate("window.__poc.state().fly") is False
    assert poc_page.text_content("#hud-camera") == "Verfolgung"
    assert errors == []


def test_record_key_records_the_canvas_and_downloads_a_file(poc_page):
    """#1537: the key left of 1 starts a MediaRecorder over the canvas, the same key stops it and downloads the file.
    The WebGL2 path; the test browser has no WebGPU (the page is served over plain http on the LAN)."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    assert poc_page.evaluate("window.__poc.state().recording") is False
    assert poc_page.is_hidden("#rec")
    poc_page.keyboard.press("Backquote")
    assert poc_page.evaluate("window.__poc.state().recording") is True
    assert poc_page.is_visible("#rec")
    poc_page.wait_for_timeout(2500)
    assert re.fullmatch(r"[0-2]:\d\d", poc_page.text_content("#rec-out").strip())
    with poc_page.expect_download(timeout=30000) as download:
        poc_page.keyboard.press("Backquote")
    assert re.fullmatch(r"rhyflitzer-zuerich-\d{8}-\d{6}\.(mp4|webm)", download.value.suggested_filename), download.value.suggested_filename
    # the browser is remote: the file itself stays there, so its size is read in the page
    poc_page.wait_for_function("window.__poc.state().recordSavedBytes > 1000", timeout=10000)
    assert poc_page.evaluate("window.__poc.state().recording") is False
    assert poc_page.evaluate("window.__poc.state().recordingsSaved") == 1
    assert poc_page.is_hidden("#rec")
    assert errors == []


# #2419: key X reports an anomaly -- a canvas snapshot and a JSON fact sheet -- to the receiver service; the routes below
# answer it, nothing real is called. A dev receiver on this machine: http on localhost is a service URL the page accepts.
ANOMALY_SERVICE = "http://localhost:8788"
ANOMALY_STEM = r"anomalie-zuerich-\d{8}-\d{6}"
# the label as a plain expression: the waits below wrap it in ONE arrow (`() => (...)`). With a function value here the
# wait would be `() => () => ...`, which wait_for_function CALLS and -- the inner arrow being truthy -- returns at once.
ANOMALY_LABEL = "document.querySelector('#spot-label').textContent"


@fresh_page
def test_anomaly_key_posts_to_service(poc_page):
    """#2419: X POSTs one JSON envelope -- stem, base64 PNG, report -- to <service>/report; the fading label names the
    stem. Nothing is downloaded."""
    errors = watch_console_errors(poc_page)
    posted = []

    def answer(route):
        posted.append(route.request)
        route.fulfill(status=201, content_type="application/json", body="{}")

    poc_page.route("**/report", answer)
    downloads = []
    poc_page.on("download", lambda d: downloads.append(d.suggested_filename))
    open_rendered_page(poc_page)
    poc_page.evaluate("(s) => localStorage.setItem('zuerich-report-service', s)", ANOMALY_SERVICE)
    poc_page.keyboard.press("KeyX")
    poc_page.wait_for_function(f"() => ({ANOMALY_LABEL}).includes('Anomalie gemeldet')", timeout=60000)
    assert len(posted) == 1, len(posted)
    request = posted[0]
    assert request.url == f"{ANOMALY_SERVICE}/report", request.url
    assert request.headers["content-type"] == "application/json"
    body = json.loads(request.post_data)
    assert re.fullmatch(ANOMALY_STEM, body["stem"]), body["stem"]
    from PIL import Image   # as the screenshot test: the PNG must be a drawn frame, not a blank canvas
    png = base64.b64decode(body["png"])
    assert png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) > 2048
    image = Image.open(io.BytesIO(png)).convert("RGB")
    assert image.getcolors(maxcolors=2) is None   # more than one colour: the canvas was drawn
    report = body["report"]
    assert report["kind"] == "zuerich-anomaly" and report["schema"] == 1
    assert "?at=" in report["repro"], report["repro"]
    assert report["build"]["backend"] in ("webgpu", "webgl2")
    assert re.search(rf"Anomalie gemeldet: {ANOMALY_STEM}$", poc_page.evaluate(ANOMALY_LABEL))
    assert downloads == []   # sent, not saved
    assert errors == []


@fresh_page
def test_anomaly_key_unreachable_falls_back_to_download(poc_page):
    """#2419: the service unreachable (outside the LAN), the same press saves the pair as two downloads instead and the
    label says so."""
    errors = watch_console_errors(poc_page)
    poc_page.route("**/report", lambda route: route.abort())
    downloads = []
    poc_page.on("download", lambda d: downloads.append(d.suggested_filename))
    open_rendered_page(poc_page)
    poc_page.evaluate("(s) => localStorage.setItem('zuerich-report-service', s)", ANOMALY_SERVICE)
    poc_page.keyboard.press("KeyX")
    poc_page.wait_for_function(f"() => ({ANOMALY_LABEL}).includes('nicht erreichbar')", timeout=60000)
    assert len(downloads) == 2, downloads
    names = [n for n in downloads if n.endswith(".png")], [n for n in downloads if n.endswith(".json")]
    assert len(names[0]) == 1 and len(names[1]) == 1, downloads
    assert re.fullmatch(ANOMALY_STEM, names[0][0][: -len(".png")]), names[0][0]
    assert names[1][0][: -len(".json")] == names[0][0][: -len(".png")], downloads   # one set, two files
    label = poc_page.evaluate(ANOMALY_LABEL)
    assert "Meldedienst nicht erreichbar, als Download gespeichert: " in label, label
    assert [e for e in errors if "net::ERR_FAILED" not in e] == [], errors   # the aborted POST is the premise


@fresh_page
def test_anomaly_key_401_asks_token_once(poc_page):
    """#2419: a 401 asks for the token once (prompt; kept in localStorage, never in the repo), the one retry carries it
    and is answered with a 201."""
    errors = watch_console_errors(poc_page)
    posted = []

    def answer(route):
        posted.append(route.request)
        route.fulfill(status=401 if len(posted) == 1 else 201, content_type="application/json", body="{}")

    poc_page.route("**/report", answer)
    poc_page.on("dialog", lambda dialog: dialog.accept("secret") if dialog.type == "prompt" else dialog.dismiss())
    open_rendered_page(poc_page)
    poc_page.evaluate("(s) => localStorage.setItem('zuerich-report-service', s)", ANOMALY_SERVICE)
    poc_page.keyboard.press("KeyX")
    poc_page.wait_for_function(f"() => ({ANOMALY_LABEL}).includes('Anomalie gemeldet')", timeout=60000)
    assert len(posted) == 2, len(posted)   # the one retry, not a loop
    assert "authorization" not in posted[0].headers   # the first press had no token
    assert posted[1].headers["authorization"] == "Bearer secret"
    assert poc_page.evaluate("localStorage.getItem('zuerich-report-token')") == "secret"
    assert re.search(rf"Anomalie gemeldet: {ANOMALY_STEM}$", poc_page.evaluate(ANOMALY_LABEL))
    assert [e for e in errors if "401 (Unauthorized)" not in e] == [], errors   # the asking 401 is the premise


@fresh_page
def test_debug_window_sets_report_service_and_token(poc_page):
    """The debug window's Meldedienst block: URL + token saved there (no ?reportservice=, no prompt), the status line checks
    /health and the token, X then posts with the bearer token at once, and typing in the inputs drives nothing."""
    errors = watch_console_errors(poc_page)
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type"}
    seen = {"health": 0, "check": [], "posted": []}

    def answer(route):
        request = route.request
        if request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        path = request.url.removeprefix(ANOMALY_SERVICE)
        if path == "/health":
            seen["health"] += 1
            return route.fulfill(status=200, headers=cors, content_type="application/json", body='{"ok": true}')
        if path.startswith("/reports/check"):
            seen["check"].append(request.headers.get("authorization"))
            ok = request.headers.get("authorization") == "Bearer secret"
            return route.fulfill(status=404 if ok else 401, headers=cors, content_type="application/json", body="{}")
        seen["posted"].append(request)
        return route.fulfill(status=201, headers=cors, content_type="application/json", body="{}")

    poc_page.route(f"{ANOMALY_SERVICE}/**", answer)
    poc_page.on("dialog", lambda dialog: dialog.dismiss())   # the prompt fallback must not be needed
    open_rendered_page(poc_page)
    poc_page.keyboard.press("F3")
    poc_page.wait_for_selector("#debug-report-url", state="visible")
    assert poc_page.text_content("#debug-report-status") == "aus"
    # typing is not driving: W held, X F P typed in the URL field move nothing and file nothing
    before = poc_page.evaluate("window.__poc.state().position")
    poc_page.click("#debug-report-url")
    poc_page.keyboard.down("KeyW")
    poc_page.keyboard.type("xfp§")
    poc_page.wait_for_timeout(1500)
    poc_page.keyboard.up("KeyW")
    after = poc_page.evaluate("window.__poc.state().position")
    assert (before["x"], before["z"]) == (after["x"], after["z"]), (before, after)
    assert seen["posted"] == [] and poc_page.evaluate("window.__poc.state().recording") is False
    # a foreign address is refused and nothing is stored
    poc_page.fill("#debug-report-url", "https://evil.example")
    poc_page.fill("#debug-report-token", "secret")
    poc_page.click("#debug-report-save")
    assert poc_page.text_content("#debug-report-status") == "Adresse nicht erlaubt"
    assert poc_page.evaluate("localStorage.getItem('zuerich-report-service')") is None
    assert poc_page.evaluate("localStorage.getItem('zuerich-report-token')") is None
    # a wrong token: the service is reached, the token is not
    poc_page.fill("#debug-report-url", ANOMALY_SERVICE)
    poc_page.fill("#debug-report-token", "wrong")
    poc_page.click("#debug-report-save")
    poc_page.wait_for_function("() => document.getElementById('debug-report-status').textContent === 'Token falsch'", timeout=15000)
    # the right one
    poc_page.fill("#debug-report-token", "secret")
    poc_page.click("#debug-report-save")
    poc_page.wait_for_function("() => document.getElementById('debug-report-status').textContent === 'verbunden'", timeout=15000)
    assert poc_page.evaluate("localStorage.getItem('zuerich-report-service')") == ANOMALY_SERVICE
    assert poc_page.evaluate("localStorage.getItem('zuerich-report-token')") == "secret"
    assert seen["check"][-1] == "Bearer secret" and seen["health"] >= 2
    # reopened: the token is never shown, the placeholder says one is stored; an empty token keeps it
    poc_page.keyboard.press("F3")
    poc_page.keyboard.press("F3")
    assert poc_page.input_value("#debug-report-token") == ""
    assert "gespeichert" in poc_page.get_attribute("#debug-report-token", "placeholder")
    assert poc_page.input_value("#debug-report-url") == ANOMALY_SERVICE
    poc_page.click("#debug-report-save")
    assert poc_page.evaluate("localStorage.getItem('zuerich-report-token')") == "secret"
    # X files with the saved token, without a reload and without a prompt
    poc_page.evaluate("document.activeElement.blur()")
    poc_page.keyboard.press("KeyX")
    poc_page.wait_for_function(f"() => ({ANOMALY_LABEL}).includes('Anomalie gemeldet')", timeout=60000)
    assert len(seen["posted"]) == 1 and seen["posted"][0].headers["authorization"] == "Bearer secret"
    # an empty URL switches the service off again
    poc_page.fill("#debug-report-url", "")
    poc_page.click("#debug-report-save")
    assert poc_page.evaluate("localStorage.getItem('zuerich-report-service')") is None
    assert poc_page.text_content("#debug-report-status") == "aus"
    # the token probe's 401 / 404 are the premise (the browser logs every non-2xx fetch)
    assert [e for e in errors if "(Unauthorized)" not in e and "(Not Found)" not in e] == [], errors


def test_every_wall_mesh_fits_the_webgpu_vertex_buffer_limit(poc_page):
    # #1547: WebGPU binds at most 8 vertex buffers unless asked for more; the derived walls needed 9, so WebGPU drew none of them
    # and their roofs floated. The WebGL2 path drew them, which is why no test saw it: the geometry is checked here instead.
    open_rendered_page(poc_page)
    sizes = poc_page.evaluate("window.__poc.wallSets")
    # #1551: wall sets are named "<tile> <mesh>" over the loaded buildings layers
    assert any(name.endswith(" walls derived") for name in sizes), sorted(sizes)
    too_big = {name: size for name, size in sizes.items() if size["buffers"] > 8 or size["attributes"] > 16}
    assert too_big == {}, too_big


def test_every_house_in_facade_params_is_drawn_derived(poc_page):
    # #1547: Limmatquai 76 (285611275) looked the same in Abgeleitet and Prozedural; every house with values gets its derived walls
    # A house a landmark model stands in for (assets/landmarks/replaces.json, e.g. the Rathaus 30067765) is not drawn at all.
    # #1551: the houses are the ones whose tile is loaded; their number is what the loaded tiles' index entries count.
    ids = json.loads((DATA_DIR / "facade-params.json").read_text(encoding="utf-8"))["buildings"]
    replaced = {i for ids_ in json.loads((LANDMARK_DIR / "replaces.json").read_text(encoding="utf-8")).values() for i in ids_}
    state = open_rendered_page(poc_page)
    houses = (set(map(int, ids)) & loaded_building_ids(poc_page)) - replaced
    drawn = poc_page.evaluate("window.__poc.derivedDrawn")
    missing = sorted(houses - set(drawn))
    assert missing == [], f"not drawn derived: {missing}"
    assert houses, "no house of facade-params.json lies in a loaded tile"
    assert len(drawn) == len(set(drawn)) == state["derivedCount"] == len(houses), (len(drawn), state["derivedCount"], len(houses))
    # the index counts every house with facade values in the tile; the ones a model replaces are not drawn
    standing_in_models = {int(i) for i in ids} & loaded_building_ids(poc_page) & replaced
    assert state["derivedCount"] == loaded_sum(poc_page, "derived") - len(standing_in_models), state["derivedCount"]


def test_photo_mode_draws_the_derived_walls_under_the_fading_photo_band(poc_page):
    """#1572: a crop blurs within some 25 m, so the photo wall fades out there and the derived wall under it shows: photo mode
    draws the derived walls, not the era ones, and the photo walls on top."""
    state = open_rendered_page(poc_page)
    if state["photoCount"] == 0 or state["derivedCount"] == 0:
        pytest.skip("no facade photos or derived values loaded")
    shown = {}
    for mode in ["derived", "procedural", "photo"]:
        poc_page.evaluate(f"window.__poc.setFacadeMode('{mode}')")
        shown[mode] = poc_page.evaluate("window.__poc.shownWalls()")
    era_walls_of_derived = [name for name in shown["procedural"] if name.endswith("/derived")]
    assert era_walls_of_derived, shown["procedural"]
    assert "walls derived" not in shown["procedural"]
    for mode in ["derived", "photo"]:
        assert "walls derived" in shown[mode], (mode, shown[mode])
        assert not [name for name in shown[mode] if name.endswith("/derived")], (mode, shown[mode])
    assert len([name for name in shown["photo"] if name.startswith("photo ")]) == state["photoCount"], shown["photo"]
    assert not [name for name in shown["derived"] if name.startswith("photo ")], shown["derived"]


def test_spot_keys_move_the_car(poc_page):
    errors = watch_console_errors(poc_page)
    start = open_rendered_page(poc_page)["position"]
    assert poc_page.evaluate("window.__poc.spot") == "Limmatquai"
    poc_page.keyboard.press("Digit2")
    assert poc_page.evaluate("window.__poc.spot") == "Niederdorfstrasse"
    moved = poc_page.evaluate("window.__poc.state().position")
    assert abs(moved["x"] - start["x"]) + abs(moved["z"] - start["z"]) > 5, (start, moved)
    assert poc_page.evaluate("window.__poc.state().speed") == 0
    poc_page.keyboard.press("Digit4")
    assert poc_page.evaluate("window.__poc.spot") == "Bahnhofplatz"
    station = poc_page.evaluate("window.__poc.state().position")
    assert abs(station["x"] - moved["x"]) + abs(station["z"] - moved["z"]) > 5, (moved, station)
    poc_page.evaluate("window.__poc.goToSpot('Limmatquai')")
    assert poc_page.evaluate("window.__poc.spot") == "Limmatquai"
    assert errors == []


def jump_pose_for(page, label, street=None):
    """The pose the jump directory computes for the entry called `label` (and the entry's group); `street`: a house number of it."""
    return page.evaluate(
        """({ label, street }) => { const entries = street ? window.__poc.jump.numbersFor(street) : window.__poc.jump.index.entries;
        const e = entries.find((x) => x.label === label);
        return { group: e.group, pose: window.__poc.jump.poseFor(e) }; }""",
        {"label": label, "street": street},
    )


def test_j_street_row_with_kreis_then_numbers_step_then_jump_to_the_house(poc_page):
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    assert poc_page.is_hidden("#jump")
    poc_page.keyboard.press("KeyJ")
    assert poc_page.is_visible("#jump")
    assert poc_page.input_value("#jump-q") == ""   # the J itself is not typed
    assert poc_page.locator("#jump-list li").count() == 50
    poc_page.keyboard.type("limmatquai")
    streets = poc_page.locator("#jump-list li", has_text="Strassen")
    assert streets.count() == 1   # one row per street, no address rows
    assert "Kreis 1" in streets.first.text_content()
    assert poc_page.locator("#jump-list li", has_text="Adressen").count() == 0
    # typed letters (W, A, S, D, T, M ...) drive nothing while the dialog is open
    assert poc_page.evaluate("window.__poc.state().time") == "golden"
    poc_page.keyboard.press("ArrowDown")   # the spot row comes first, the street second
    poc_page.keyboard.press("Enter")
    assert poc_page.is_visible("#jump")   # the second step: the street's house numbers
    assert poc_page.locator("#jump-list.numbers").count() == 1
    assert "Limmatquai" in poc_page.text_content("#jump-title")
    assert poc_page.locator("#jump-list li").first.text_content() == "Strasse (Mitte)"
    poc_page.keyboard.type("76")
    assert poc_page.locator("#jump-list li").first.text_content() == "76"
    poc_page.keyboard.press("Enter")
    assert poc_page.is_hidden("#jump")
    poc_page.wait_for_function("document.getElementById('spot-label').textContent === 'Limmatquai 76'", timeout=300000)
    expected = jump_pose_for(poc_page, "76", "Limmatquai")["pose"]   # a house's pose needs its tiles: they are loaded now
    moved = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(moved["x"] - expected["x"], moved["z"] - expected["z"]) < 30, (moved, expected)
    assert poc_page.text_content("#spot-label") == "Limmatquai 76"
    assert errors == []


def test_j_farbhofstrasse_jumps_into_the_new_west_and_streams_it(poc_page):
    """#1775: Farbhof lies west of the old frame edge (x -4376); J finds it, jumps, and the tile it lands on is drawn."""
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("farbhofstrasse")
    streets = poc_page.locator("#jump-list li", has_text="Strassen")
    assert streets.count() == 1
    poc_page.keyboard.press("ArrowDown")
    poc_page.keyboard.press("Enter")
    assert poc_page.locator("#jump-list.numbers").count() == 1
    poc_page.keyboard.press("Enter")   # "Strasse (Mitte)" is the first row
    assert poc_page.is_hidden("#jump")
    poc_page.evaluate("() => window.__poc.waitTiles()")
    state = poc_page.evaluate("window.__poc.state()")
    loaded = poc_page.evaluate("window.__poc.tiles.loaded")
    position = poc_page.evaluate("window.__poc.state().position")
    assert state["tile"] in loaded, (state["tile"], loaded)
    assert int(state["tile"].split("_")[0]) < 6, state["tile"]   # a column of the new west strip
    assert position["x"] < -4376, position
    assert errors == []


def test_j_lists_every_model_landmark_and_jumps_to_one_that_was_missing(poc_page):
    """#1782: the landmarks the page draws as models are all in the J directory (data/jump.json); a newly listed one can be picked."""
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    replaces = json.loads((ROOT / "poc/webgpu-zuerich/assets/landmarks/replaces.json").read_text(encoding="utf-8"))
    listed = poc_page.evaluate("window.__poc.jump.index.entries.filter((e) => e.group === 'Wahrzeichen').map((e) => e.ref.id)")
    assert [key for key, ids in replaces.items() if ids[0] not in listed] == []
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("Wasserkirche")
    assert "Wasserkirche" in poc_page.locator("#jump-list li").first.text_content()
    poc_page.keyboard.press("Enter")
    poc_page.wait_for_function("document.getElementById('spot-label').textContent === 'Wasserkirche'", timeout=300000)
    pose = jump_pose("Wasserkirche")
    moved = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(moved["x"] - pose["x"], moved["z"] - pose["z"]) < 30, (moved, pose)
    assert errors == []


def test_j_street_and_number_in_one_go_jumps_straight_to_the_house(poc_page):
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("limmatquai 76")
    assert poc_page.locator("#jump-list li").first.text_content().startswith("Limmatquai")
    assert poc_page.locator("#jump-list li", has_text="76").count() == 0   # the list shows the street only
    poc_page.keyboard.press("Enter")
    assert poc_page.is_hidden("#jump")
    poc_page.wait_for_function("document.getElementById('spot-label').textContent === 'Limmatquai 76'", timeout=300000)
    expected = jump_pose_for(poc_page, "76", "Limmatquai")["pose"]   # a house's pose needs its tiles: they are loaded now
    moved = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(moved["x"] - expected["x"], moved["z"] - expected["z"]) < 30, (moved, expected)
    assert poc_page.text_content("#spot-label") == "Limmatquai 76"
    assert errors == []


def test_j_escape_in_the_numbers_step_goes_back_to_the_streets(poc_page):
    open_jump_page(poc_page)
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("bahnhofstrasse")
    poc_page.keyboard.press("ArrowDown")
    poc_page.keyboard.press("Enter")
    assert poc_page.locator("#jump-list.numbers").count() == 1
    poc_page.keyboard.press("Escape")
    assert poc_page.is_visible("#jump") and poc_page.locator("#jump-list.numbers").count() == 0
    assert poc_page.input_value("#jump-q") == "bahnhofstrasse"
    poc_page.keyboard.press("ArrowDown")
    poc_page.keyboard.press("Enter")
    poc_page.keyboard.press("Backspace")   # empty field: back as well
    assert poc_page.locator("#jump-list.numbers").count() == 0
    poc_page.keyboard.press("Escape")
    assert poc_page.is_hidden("#jump")


def test_j_filter_k1_hides_a_kreis_4_street_and_the_chips_filter_too(poc_page):
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    street = poc_page.evaluate(
        """() => window.__poc.jump.index.entries.find((e) => e.group === 'Strassen' && e.kreise.length === 1 && e.kreise[0] === 4).label"""
    )
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type(f"{street}")
    assert poc_page.locator("#jump-list li", has_text="Kreis 4").count() >= 1
    poc_page.fill("#jump-q", f"k1 {street}")
    assert poc_page.locator("#jump-list li.none").count() == 1
    assert "Kreis 1" in poc_page.text_content("#jump-filter")
    poc_page.fill("#jump-q", "")
    poc_page.keyboard.press("Tab")   # into the Kreis chips, Enter toggles the focused one
    assert poc_page.evaluate("document.activeElement.dataset.kreis") == "1"
    poc_page.keyboard.press("Enter")
    assert poc_page.get_attribute("#jump-chips button[data-kreis='1']", "aria-pressed") == "true"
    texts = poc_page.locator("#jump-list li span").all_text_contents()
    assert texts and all("Kreis" in t and "1" in t.split("Kreis")[1].split("·")[0] for t in texts), texts[:5]
    poc_page.keyboard.press("Escape")   # back into the field, the dialog stays open
    assert poc_page.is_visible("#jump") and poc_page.evaluate("document.activeElement.id") == "jump-q"
    assert errors == []


def test_j_escape_closes_and_a_landmark_can_be_picked_by_arrow_keys(poc_page):
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("wasd")   # drive and look keys typed into the field
    assert poc_page.input_value("#jump-q") == "wasd"
    assert poc_page.evaluate("window.__poc.state().speed") == 0
    poc_page.keyboard.press("Escape")
    assert poc_page.is_hidden("#jump")
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("gross")
    poc_page.keyboard.press("ArrowDown")
    selected = poc_page.text_content("#jump-list li.sel b")
    poc_page.keyboard.press("ArrowUp")
    poc_page.keyboard.press("ArrowUp")   # wraps to the last row
    poc_page.keyboard.press("ArrowDown")
    poc_page.fill("#jump-q", "grossmuenster")
    assert poc_page.locator("#jump-list li").first.text_content().startswith("Grossmünster")
    poc_page.locator("#jump-list li").first.click()   # the mouse works too
    assert poc_page.is_hidden("#jump")
    expected = jump_pose_for(poc_page, "Grossmünster")["pose"]
    moved = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(moved["x"] - expected["x"], moved["z"] - expected["z"]) < 30, (moved, expected, selected)
    assert errors == []


def test_j_stadelhofen_jumps_to_the_road_point_at_the_station(poc_page):
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("stadelhofen")
    first = poc_page.locator("#jump-list li").first.text_content()
    assert first.startswith("Zürich Stadelhofen") and "Bahnhöfe" in first, first
    expected = jump_pose_for(poc_page, "Zürich Stadelhofen")
    assert expected["group"] == "Bahnhöfe"
    poc_page.keyboard.press("Enter")
    assert poc_page.is_hidden("#jump")
    poc_page.wait_for_function("document.getElementById('spot-label').textContent === 'Zürich Stadelhofen'", timeout=300000)   # the tiles load first
    moved = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(moved["x"] - expected["pose"]["x"], moved["z"] - expected["pose"]["z"]) < 30, (moved, expected)
    assert poc_page.text_content("#spot-label") == "Zürich Stadelhofen"
    assert errors == []


def test_j_tunnel_jumps_to_a_point_before_the_portal(poc_page):
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("milchbuck")
    first = poc_page.locator("#jump-list li").first
    assert "Tunnels" in first.text_content(), first.text_content()
    label = first.locator("b").text_content()
    expected = jump_pose_for(poc_page, label)
    assert expected["group"] == "Tunnels"
    poc_page.keyboard.press("Enter")
    assert poc_page.is_hidden("#jump")
    poc_page.wait_for_function(
        "(label) => document.getElementById('spot-label').textContent === label", arg=label, timeout=300000
    )   # the tiles load first
    state = poc_page.evaluate("window.__poc.state()")
    moved = state["position"]
    assert math.hypot(moved["x"] - expected["pose"]["x"], moved["z"] - expected["pose"]["z"]) < 20, (moved, expected)
    assert state["inTunnel"] is False
    assert errors == []


def test_j_prime_tower_is_reached_across_the_frame(poc_page):
    errors = watch_console_errors(poc_page)
    open_jump_page(poc_page)
    poc_page.keyboard.press("KeyJ")
    poc_page.keyboard.type("prime tower")
    assert poc_page.locator("#jump-list li").first.text_content().startswith("Prime Tower")
    expected = jump_pose_for(poc_page, "Prime Tower")["pose"]
    poc_page.keyboard.press("Enter")
    poc_page.wait_for_function("document.getElementById('spot-label').textContent === 'Prime Tower'", timeout=300000)
    moved = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(moved["x"] - expected["x"], moved["z"] - expected["z"]) < 30, (moved, expected)
    assert errors == []


def test_j_is_in_the_key_bar_within_1280px(poc_page):
    open_rendered_page(poc_page)
    poc_page.set_viewport_size({"width": 1280, "height": 720})
    assert "Suchen" in poc_page.text_content("#poc-hint")
    box = poc_page.locator("#poc-hint").bounding_box()
    assert box["x"] >= 0 and box["x"] + box["width"] <= 1280, box
    kbd = poc_page.locator("#poc-hint kbd", has_text="J").bounding_box()
    assert kbd["x"] + kbd["width"] <= 1280


def test_spot_key_shows_the_spot_name(poc_page):
    open_rendered_page(poc_page)
    assert poc_page.text_content("#spot-label") == ""
    poc_page.keyboard.press("Digit4")
    assert poc_page.text_content("#spot-label") == "Zürich HB"
    assert "show" in poc_page.get_attribute("#spot-label", "class")
    hint = poc_page.text_content("#poc-hint")
    for name in ("Limmatquai", "Niederdorf", "Bahnhofstrasse", "HB"):
        assert name in hint, hint


@BOTH_BACKENDS
def test_map_key_toggles_big_map(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    assert poc_page.evaluate("window.__poc.state().map") == "mini"
    assert poc_page.is_visible("#map-mini") and not poc_page.is_visible("#map-big")
    poc_page.keyboard.press("KeyM")
    assert poc_page.evaluate("window.__poc.state().map") == "big"
    assert poc_page.is_visible("#map-big")
    poc_page.keyboard.press("KeyM")
    assert poc_page.evaluate("window.__poc.state().map") == "mini"
    assert not poc_page.is_visible("#map-big")
    assert errors == []


@BOTH_BACKENDS
def test_held_tab_shows_the_full_screen_map(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    size = poc_page.viewport_size
    poc_page.keyboard.down("Tab")
    poc_page.keyboard.down("Tab")   # an auto-repeat changes nothing
    assert poc_page.evaluate("window.__poc.state().mapFull") is True
    poc_page.wait_for_function("() => document.getElementById('map-big').offsetWidth > 0", timeout=60000)
    box = poc_page.eval_on_selector("#map-big", "e => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }")
    assert abs(box[0] - size["width"]) <= 2 and abs(box[1] - size["height"]) <= 2, box
    assert poc_page.evaluate("document.activeElement === document.body")   # Tab did not move the focus
    poc_page.keyboard.up("Tab")
    assert poc_page.evaluate("window.__poc.state().mapFull") is False
    assert not poc_page.is_visible("#map-big") and poc_page.is_visible("#map-mini")
    poc_page.keyboard.press("KeyM")   # back to the M map: Tab returns to it, not to the minimap
    poc_page.keyboard.down("Tab")
    poc_page.keyboard.up("Tab")
    assert poc_page.evaluate("window.__poc.state().map") == "big" and poc_page.is_visible("#map-big")
    assert errors == []


def beam_by_double_click(page, street, hold_tab=False):
    """Opens the map and double-clicks the pose of the spot `street` (index.json) on it; returns that pose."""
    index = page.evaluate("fetch('./data/index.json').then((r) => r.json())")
    frame, target = index["frame"], index["spots"][street]
    if hold_tab:
        page.keyboard.down("Tab")
    else:
        page.keyboard.press("KeyM")
    page.wait_for_function("() => document.getElementById('map-big').offsetWidth > 0", timeout=60000)
    # #1551: the map is the whole frame (11500 x 7500 m), fitted into the canvas by its aspect; the held-Tab canvas is the viewport
    aspect = (frame["x1"] - frame["x0"]) / (frame["z1"] - frame["z0"])
    box = page.eval_on_selector("#map-big", "e => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }")
    map_h = min(box[1], box[0] / aspect)
    map_w = map_h * aspect
    ox, oy = (box[0] - map_w) / 2, (box[1] - map_h) / 2
    px = ox + (target["x"] - frame["x0"]) / (frame["x1"] - frame["x0"]) * map_w
    py = oy + (target["z"] - frame["z0"]) / (frame["z1"] - frame["z0"]) * map_h
    page.dblclick("#map-big", position={"x": px, "y": py})
    # the beam waits for the tiles at the target (SwiftShader: slow)
    page.wait_for_function("() => document.querySelector('.spot-label').textContent.includes('Gebeamt')", timeout=300000)
    return target


def test_double_click_on_the_big_map_beams_the_car(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    target = beam_by_double_click(poc_page, "Bahnhofstrasse")
    state = poc_page.evaluate("window.__poc.state()")
    assert math.hypot(state["position"]["x"] - target["x"], state["position"]["z"] - target["z"]) < 45, (state["position"], target)
    assert state["map"] == "mini"   # the M map closes after beaming
    assert errors == []


def test_double_click_on_the_held_tab_map_beams_the_car(poc_page):
    open_rendered_page(poc_page)
    target = beam_by_double_click(poc_page, "Niederdorfstrasse", hold_tab=True)
    state = poc_page.evaluate("window.__poc.state()")
    assert math.hypot(state["position"]["x"] - target["x"], state["position"]["z"] - target["z"]) < 45, (state["position"], target)
    assert state["mapFull"] is True   # Tab is still held
    poc_page.keyboard.up("Tab")


def test_clean_view_hides_the_minimap(poc_page):
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyH")
    # the overlay fades over 0.2 s, and SwiftShader draws the transition late: wait for it to end
    poc_page.wait_for_function(
        "() => getComputedStyle(document.getElementById('map-mini').parentElement).opacity === '0'", timeout=60000)


def test_debug_window_shows_street_kreis_plz_area_and_landmark_labels(poc_page):
    """#1783: street, Kreis/Quartier, PLZ (no data: said so) and the frame area in the lines; landmark names hang over the near landmarks."""
    errors = watch_console_errors(poc_page)
    state = open_rendered_page(poc_page)
    frame = tile_index()["frame"]
    poc_page.keyboard.press("Control+KeyD")
    poc_page.wait_for_function("() => /Kreis \\d/.test(document.getElementById('debugtext').textContent)", timeout=120000)
    text = poc_page.text_content("#debugtext")
    assert re.search(r"Strasse: \S", text) and "Strasse: -" not in text, text   # the start is on the Limmatquai
    assert "Limmatquai" in text
    assert "PLZ: nicht in den Daten" in text
    width, height = (frame["x1"] - frame["x0"]) / 1000, (frame["z1"] - frame["z0"]) / 1000
    assert f"Fläche {width:.1f} × {height:.1f} km = {width * height:.2f} km²" in text
    poc_page.wait_for_function("() => (window.__poc.state().debugLandmarks?.near ?? []).includes('Rathaus')", timeout=60000)
    labels = poc_page.evaluate("window.__poc.state().debugLandmarks")
    assert set(labels["visible"]) <= set(labels["near"])
    poc_page.keyboard.press("Control+KeyD")
    assert poc_page.evaluate("window.__poc.state().debugLandmarks") is None
    assert poc_page.locator(".debug-landmark-label:visible").count() == 0
    assert errors == []


def test_debug_ground_grid_draws_lattice_and_posts_only_while_on_and_open(poc_page):
    """#2735: the Bodengitter -- off at a first visit; on, with the debug window open, it draws the lattice and the road-edge
    posts and the window shows its gap line; shut window or switch off: nothing drawn, and the choice is remembered."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    try:
        assert poc_page.evaluate("window.__poc.groundGrid.on") is False
        assert poc_page.evaluate("window.__poc.groundGrid.segments") == 0
        poc_page.keyboard.press("F3")
        poc_page.check("#debug-ground-grid")   # the checkbox beside the K grid's, not the K grid itself
        poc_page.wait_for_function("() => window.__poc.groundGrid.posts > 0", timeout=120000)
        grid = poc_page.evaluate("({ on: window.__poc.groundGrid.on, segments: window.__poc.groundGrid.segments, posts: window.__poc.groundGrid.posts, n: window.__poc.groundGrid.stats.n })")
        assert grid["on"] is True and grid["segments"] > 0 and grid["n"] == grid["posts"], grid
        assert poc_page.evaluate("window.__poc.grid") is False   # the K grid is untouched
        assert poc_page.evaluate("localStorage.getItem('zh-ground-grid')") == "1"
        poc_page.wait_for_function("() => /Bodengitter gap near/.test(document.getElementById('debugtext').textContent)", timeout=60000)
        poc_page.keyboard.press("F3")   # the window shut: nothing drawn, nothing computed
        wait_frames_after(poc_page, 3)
        assert poc_page.evaluate("window.__poc.groundGrid.segments") == 0 and poc_page.evaluate("window.__poc.groundGrid.posts") == 0
        poc_page.keyboard.press("F3")
        poc_page.wait_for_function("() => window.__poc.groundGrid.posts > 0", timeout=120000)
        poc_page.uncheck("#debug-ground-grid")
        wait_frames_after(poc_page, 3)
        assert poc_page.evaluate("window.__poc.groundGrid.segments") == 0
        assert poc_page.evaluate("localStorage.getItem('zh-ground-grid')") == "0"
    finally:
        poc_page.evaluate("window.__poc.groundGrid.on = false")
        if poc_page.evaluate("window.__poc.state().debug"):
            poc_page.keyboard.press("F3")
    assert errors == []


def wait_frames_after(page, count):
    frames = page.evaluate("window.__poc.frames")
    page.wait_for_function(f"(n) => window.__poc.frames > n + {count}", arg=frames, timeout=60000)


def test_debug_key_toggles_the_panel(poc_page):
    errors = watch_console_errors(poc_page)
    assert open_rendered_page(poc_page)["debug"] is False
    assert poc_page.is_hidden("#debug")
    poc_page.keyboard.press("F3")
    assert poc_page.evaluate("window.__poc.state().debug") is True
    poc_page.wait_for_function("() => /LV95 26\\d{5} \\/ 12\\d{5}/.test(document.getElementById('debugtext').textContent)",
                               timeout=120000)
    text = poc_page.text_content("#debugtext")
    assert "bldg" in text and "WGS84 47." in text, text
    assert text.index("Baujahr") < text.index("bldg"), text   # #1503: the GWR line comes first, in German
    assert "GWR)" in text, text
    assert re.search(r"Kachel \d+_\d+ · \d+ geladen, \d+ wartend · Bau \d+ ms · \d+ k Eckpunkte", text) or "Mio. Eckpunkte" in text, text
    assert poc_page.is_visible("#debug")
    # #1511: the building the panel describes is marked in the scene, and its label carries the same year
    poc_page.wait_for_function("() => window.__poc.state().debugBuilding !== null", timeout=120000)
    state = poc_page.evaluate("window.__poc.state()")
    building_id = state["debugBuilding"]
    assert f"bldg {building_id} · " in text, (building_id, text)
    assert re.search(r"bldg \d+ · (innen|(vorne|hinten|links|rechts)[a-z ]*, [\d.]+ m)", text), text
    assert state["debugMark"]["outline"] is True, state
    year = re.search(r"Baujahr (\d{4}|unbekannt)", text).group(1)
    label = state["debugMark"]["label"]
    assert label == (f"{year} · bldg {building_id}" if year != "unbekannt" else f"Baujahr ? · bldg {building_id}"), (label, text)
    # #1531: a building out of view gets an arrow in front of the label, and the label never covers the panel
    shown = poc_page.text_content("#debug-mark-label")
    assert re.sub(r"^[←↑→↓↖↗↘↙] ", "", shown) == label, shown
    rects = poc_page.evaluate("""() => ['debug', 'debug-mark-label'].map((id) => {
        const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; })""")
    (pl, pr, pt, pb), (ll, lr, lt, lb) = rects
    assert not (ll < pr and lr > pl and lt < pb and lb > pt), rects
    poc_page.keyboard.press("F3")
    assert poc_page.evaluate("window.__poc.state().debug") is False
    assert poc_page.evaluate("window.__poc.state().debugBuilding") is None
    assert poc_page.evaluate("window.__poc.state().debugMark.outline") is False
    assert poc_page.is_hidden("#debug") and poc_page.is_hidden("#debug-mark-label")
    # Ctrl+D is the same key and never reaches the drive keys
    poc_page.keyboard.press("Control+KeyD")
    assert poc_page.evaluate("window.__poc.state().debug") is True
    assert errors == []


def baked_roads():
    """Every road of data/tiles/*.json that is a bridge with its TLM deck heights (`tlm`: [along, height] over the frame's base)."""
    return [r for f in sorted((DATA_DIR / "tiles").glob("*.json")) for r in tile_file(f.stem)["roads"] if r.get("bridge") and r.get("tlm")]


def bridge_pose(name):
    """The middle of the longest road piece of a named bridge, with the heading along it, and the deck height there."""
    piece = max((r for r in baked_roads() if r.get("n") == name), key=lambda r: r["tlm"][-1][0])
    (ax, az), (bx, bz) = piece["pts"][0], piece["pts"][-1]
    length = math.hypot(bx - ax, bz - az)
    middle = min(piece["tlm"], key=lambda sample: abs(sample[0] - length / 2))
    return {"x": (ax + bx) / 2, "z": (az + bz) / 2, "th": math.atan2(bz - az, bx - ax)}, middle[1]


def test_car_on_the_quaibruecke_stands_on_the_deck_not_in_the_river(poc_page):
    # #1511: bridges used to be draped on the terrain, which is the river bed under the Limmat bridges
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    pose, deck = bridge_pose("Quaibrücke")
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", pose)
    y = poc_page.evaluate("window.__poc.state().position.y")
    assert deck - 0.5 < y < deck + 0.5, (y, deck)
    assert y > 16.5, y   # the Limmat is at about 14 m over the frame's base
    # a few frames later the car is still up there, and the parapets have kept it on the deck
    poc_page.wait_for_timeout(8000)
    moved = poc_page.evaluate("window.__poc.state().position")
    assert deck - 0.5 < moved["y"] < deck + 0.5, (moved, deck)
    assert errors == []


BRIDGE_APPROACH = 20   # m of bank road before the deck end the car starts on
ONTO_DECK = 15         # m past the deck end that count as on the bridge


def bridge_end_drive(road_id, end_index):
    """Start pose on the bank before one end of a bridge piece, heading along it, and the deck height ONTO_DECK in."""
    piece = next(r for r in baked_roads() if r.get("id") == road_id)
    pts = piece["pts"] if end_index == 0 else piece["pts"][::-1]
    (ax, az), (bx, bz) = pts[0], pts[-1]
    length = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / length, (bz - az) / length
    t = ONTO_DECK if end_index == 0 else length - ONTO_DECK
    deck = min(piece["tlm"], key=lambda sample: abs(sample[0] - t))[1]
    start = {"x": ax - ux * BRIDGE_APPROACH, "z": az - uz * BRIDGE_APPROACH, "th": math.atan2(uz, ux)}
    return start, (ax, az, ux, uz), deck


@pytest.mark.parametrize("road_id,end_index", [
    (332455406, 0), (332455406, 1),   # Rudolf-Brun-Brücke: Limmatquai (east) and Uraniastrasse (west)
    (147692714, 0), (147692714, 1),   # Münsterbrücke: Münsterhof (west) and Limmatquai (east)
])
def test_car_drives_from_the_bank_onto_the_bridge(poc_page, road_id, end_index):
    # #1511: the water outline reaches under the deck ends, and every Limmat bridge stopped the car about 2 m before its deck
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    start, (ax, az, ux, uz), deck = bridge_end_drive(road_id, end_index)
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", start)
    along = f"(() => {{ const p = window.__poc.state().position; return (p.x - {ax}) * {ux} + (p.z - {az}) * {uz}; }})()"
    poc_page.keyboard.down("KeyW")
    try:
        poc_page.wait_for_function(f"() => {along} > {ONTO_DECK}", timeout=300000, polling=500)
    finally:
        poc_page.keyboard.up("KeyW")
    y = poc_page.evaluate("window.__poc.state().position.y")
    assert deck - 0.6 < y < deck + 0.6, (y, deck)
    assert errors == []


RATHAUS_BANK_ROADS = (60708573, 15506601)   # #1545: the bank roads ending on the Rathausbrücke square: east (start), west (end)


def rathaus_banks():
    """The two bank road ends on the Rathausbrücke square (OSM has it untagged, the PoC makes it a deck), east then west,
    each as (end, unit vector along its road away from the square)."""
    roads = {r["id"]: r for f in sorted((DATA_DIR / "tiles").glob("*.json")) for r in tile_file(f.stem)["roads"] if r.get("id") in RATHAUS_BANK_ROADS}
    east = roads[RATHAUS_BANK_ROADS[0]]["pts"]
    west = roads[RATHAUS_BANK_ROADS[1]]["pts"][::-1]

    def bank(pts):
        (ax, az), (bx, bz) = pts[0], pts[1]
        length = math.hypot(bx - ax, bz - az)
        return (ax, az), ((bx - ax) / length, (bz - az) / length)
    return bank(east), bank(west)


@pytest.mark.parametrize("from_east", [True, False])
def test_car_drives_across_the_rathausbruecke_bridge_on_its_deck(poc_page, from_east):
    # #1545: the Rathausbrücke is a square over the Limmat without bridge=yes; its outline lay on the carved river bed
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    east, west = rathaus_banks()
    ((ax, az), (ox, oz)), ((bx, bz), _) = (east, west) if from_east else (west, east)
    ux, uz = -ox, -oz   # along the bank road onto the square
    half = math.hypot(bx - ax, bz - az) / 2
    start = {"x": ax + ox * BRIDGE_APPROACH, "z": az + oz * BRIDGE_APPROACH, "th": math.atan2(uz, ux)}
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", start)
    along = f"(() => {{ const p = window.__poc.state().position; return (p.x - {ax}) * {ux} + (p.z - {az}) * {uz}; }})()"
    poc_page.keyboard.down("KeyW")
    try:
        poc_page.wait_for_function(f"() => {along} > {half}", timeout=300000, polling=250)
    finally:
        poc_page.keyboard.up("KeyW")
    p = poc_page.evaluate("window.__poc.state().position")
    here = poc_page.evaluate("([x, z]) => window.__poc.waterAt(x, z)", [p["x"], p["z"]])
    assert here["water"] is not None, (p, here)            # over the Limmat
    assert here["ground"] < here["water"] - 0.3, here      # the bed under the deck is carved, no slab in the river
    assert p["y"] > here["water"] + 2, (p, here)            # the car is on the deck, at bank height
    assert errors == []


def test_the_limmat_west_of_the_rudolf_brun_bank_lies_above_its_bed(poc_page):
    # #1511 report 2: at x 14.9 z -191.9 looking west the river stopped; the ground stood over the water surface
    open_rendered_page(poc_page)
    points = [[x, -191.9] for x in (5, -5, -15, -25, -35)]
    samples = poc_page.evaluate("(pts) => pts.map(([x, z]) => window.__poc.waterAt(x, z))", points)
    wet = [s for s in samples if s["water"] is not None]
    assert len(wet) >= 4, samples
    assert all(s["ground"] < s["water"] - 0.2 for s in wet), samples


def test_b_looks_back_while_held(poc_page):
    # The flag follows the key Set once per frame, and a frame takes seconds under SwiftShader: poll, don't assert at once.
    errors = watch_console_errors(poc_page)
    assert open_rendered_page(poc_page)["lookBack"] is False
    look_back = "window.__poc.state().lookBack"
    poc_page.keyboard.down("KeyB")
    poc_page.wait_for_function(f"() => {look_back} === true", timeout=120000)
    poc_page.keyboard.up("KeyB")
    poc_page.wait_for_function(f"() => {look_back} === false", timeout=120000)
    # the top view ignores B
    poc_page.keyboard.press("KeyV")
    poc_page.keyboard.press("KeyV")
    assert poc_page.evaluate("window.__poc.state().camera") == "Vogelschau"
    poc_page.keyboard.down("KeyB")
    poc_page.wait_for_timeout(15000)
    assert poc_page.evaluate(look_back) is False
    poc_page.keyboard.up("KeyB")
    assert errors == []


def grass_park_points(count=60):
    """#1778: points inside the biggest grass parks of the tile files (data the page draws green), spread over a handful of parks."""
    parks = []
    for path in sorted((DATA_DIR / "tiles").glob("*.json")):
        parks += [p for p in json.loads(path.read_text(encoding="utf-8"))["parks"] if p.get("ground") == "grass"]

    def inside(x, z, ring):
        hit = False
        for k in range(len(ring)):
            (ax, az), (bx, bz) = ring[k - 1], ring[k]
            if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
                hit = not hit
        return hit

    def span(park):
        xs, zs = [q[0] for q in park["ring"]], [q[1] for q in park["ring"]]
        return (max(xs) - min(xs)) * (max(zs) - min(zs))

    points = []
    for park in sorted(parks, key=span, reverse=True)[:6]:
        xs, zs = [q[0] for q in park["ring"]], [q[1] for q in park["ring"]]
        for a in range(8):
            for b in range(8):
                x, z = min(xs) + (max(xs) - min(xs)) * (a + 0.5) / 8, min(zs) + (max(zs) - min(zs)) * (b + 0.5) / 8
                if inside(x, z, park["ring"]) and not any(inside(x, z, hole) for hole in park.get("holes", [])):
                    points.append([x, z])
    return points[:count]


def test_big_map_draws_parks_green(poc_page):
    """#1778: the grass parks of the tile data show green on the big map (map.json carries them for the whole frame)."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    frame = tile_index()["frame"]
    points = grass_park_points()
    assert points, "the tile data has grass parks"
    poc_page.keyboard.press("KeyM")
    poc_page.wait_for_function("() => document.getElementById('map-big').offsetWidth > 0", timeout=60000)
    count = """({ frame, points }) => {
        const canvas = document.getElementById('map-big');
        const ctx = canvas.getContext('2d');
        let green = 0;
        for (const [x, z] of points) {
            const px = Math.round((x - frame.x0) / (frame.x1 - frame.x0) * canvas.width);
            const py = Math.round((z - frame.z0) / (frame.z1 - frame.z0) * canvas.height);
            const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
            if (g > r + 15 && g > b + 15) green++;
        }
        return green;
    }"""
    poc_page.wait_for_function(f"(arg) => ({count})(arg) > 0", arg={"frame": frame, "points": points}, timeout=60000)
    assert poc_page.evaluate(count, {"frame": frame, "points": points}) >= len(points) // 3
    poc_page.keyboard.press("KeyM")
    assert errors == []


def test_big_map_zooms_with_the_wheel_and_resets_when_closed(poc_page):
    """#1797: the wheel zooms the M map around the pointer; the minimap ignores it; closing resets the zoom."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyM")
    poc_page.wait_for_function("() => document.getElementById('map-big').offsetWidth > 0", timeout=60000)
    width = "() => { const s = window.__poc.state().mapShown; return s.x1 - s.x0; }"
    whole = poc_page.evaluate(width)
    box = poc_page.eval_on_selector("#map-big", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
    centre = (box[0] + box[2] / 2, box[1] + box[3] / 2)
    poc_page.mouse.move(*centre)
    poc_page.mouse.wheel(0, -400)
    poc_page.wait_for_function(f"(whole) => ({width})() < whole * 0.7", arg=whole, timeout=60000)
    poc_page.mouse.wheel(0, 100000)
    poc_page.wait_for_function(f"(whole) => Math.abs(({width})() - whole) < 1", arg=whole, timeout=60000)
    poc_page.mouse.wheel(0, -400)
    poc_page.wait_for_function(f"(whole) => ({width})() < whole * 0.7", arg=whole, timeout=60000)
    poc_page.keyboard.press("KeyM")
    poc_page.keyboard.press("KeyM")
    assert abs(poc_page.evaluate(width) - whole) < 1
    assert errors == []


def test_big_map_pans_by_left_drag_and_is_repainted_sharp(poc_page):
    """#1987: zoomed in, a left-drag pans the M map, a short press does not, and the map is repainted at screen resolution."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyM")
    poc_page.wait_for_function("() => document.getElementById('map-big').offsetWidth > 0", timeout=60000)
    shown = "() => window.__poc.state().mapShown"
    whole = poc_page.evaluate(shown)
    whole_w = whole["x1"] - whole["x0"]
    box = poc_page.eval_on_selector("#map-big", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
    centre = (box[0] + box[2] / 2, box[1] + box[3] / 2)
    poc_page.mouse.move(*centre)
    poc_page.mouse.wheel(0, -400)
    poc_page.wait_for_function(f"(w) => {{ const s = ({shown})(); return s.x1 - s.x0 < w * 0.7; }}", arg=whole_w, timeout=60000)
    before = poc_page.evaluate(shown)

    poc_page.mouse.down()
    poc_page.mouse.move(centre[0] + 2, centre[1] + 1)
    poc_page.mouse.up()
    assert poc_page.evaluate(shown) == before   # under the threshold: a click, not a drag

    poc_page.mouse.move(*centre)
    poc_page.mouse.down()
    poc_page.mouse.move(centre[0] + 120, centre[1] + 60, steps=6)
    poc_page.mouse.up()
    after = poc_page.evaluate(shown)
    assert after["x0"] < before["x0"] and after["z0"] < before["z0"]   # dragged right and down: west and north come in
    assert abs((after["x1"] - after["x0"]) - (before["x1"] - before["x0"])) < 1e-6

    sharp_fits = """() => {
      const st = window.__poc.state(), s = st.mapShown, sh = st.mapSharp, c = document.getElementById('map-big');
      return !!sh && sh.box.x0 <= s.x0 + 1e-6 && sh.box.x1 >= s.x1 - 1e-6 && sh.box.z0 <= s.z0 + 1e-6 && sh.box.z1 >= s.z1 - 1e-6
        && Math.abs(sh.pxPerMetre - c.width / (s.x1 - s.x0)) < 0.01 * sh.pxPerMetre;
    }"""
    poc_page.wait_for_function(sharp_fits, timeout=120000)
    assert errors == []


def test_j_jumps_the_flying_camera_and_leaves_the_car_parked(poc_page):
    """#1781: J while flying moves the flying camera to the chosen entry; the parked car stays where it was."""
    errors = watch_console_errors(poc_page)
    zoo = jump_pose("Zoo Zürich")
    state = open_jump_page(poc_page)
    parked = state["position"]
    poc_page.keyboard.press("KeyF")
    poc_page.wait_for_function("window.__poc.state().fly === true", timeout=30000)
    poc_page.keyboard.press("KeyJ")
    assert poc_page.is_visible("#jump")
    poc_page.keyboard.type("Zoo Zürich")
    poc_page.keyboard.press("Enter")
    poc_page.wait_for_function("document.getElementById('spot-label').textContent.startsWith('Zoo')", timeout=300000)
    eye = poc_page.evaluate("window.__poc.state().eye")
    assert math.hypot(eye["x"] - zoo["x"], eye["z"] - zoo["z"]) < 60, (eye, zoo)
    state = poc_page.evaluate("window.__poc.state()")
    assert state["fly"] is True
    assert abs(state["position"]["x"] - parked["x"]) < 0.5 and abs(state["position"]["z"] - parked["z"]) < 0.5   # the car stayed parked
    poc_page.keyboard.press("KeyF")
    assert errors == []


def test_b_looks_back_while_flying(poc_page):
    """#1780: holding B turns the flying camera round; releasing returns it. The car does not look back."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyF")
    poc_page.wait_for_function("window.__poc.state().fly === true", timeout=30000)
    look_back = "window.__poc.state().lookBack"
    poc_page.keyboard.down("KeyB")
    poc_page.wait_for_function(f"() => {look_back} === true", timeout=120000)
    poc_page.keyboard.up("KeyB")
    poc_page.wait_for_function(f"() => {look_back} === false", timeout=120000)
    poc_page.keyboard.press("KeyF")
    assert errors == []


def test_engine_is_silent_while_flying_and_back_after_landing(poc_page):
    """#1779: the parked car's engine is switched off for the flight and on again after the landing."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyW")   # starts the audio on the first key
    poc_page.keyboard.up("KeyW")
    assert poc_page.evaluate("window.__poc.state().engineMuted") is False
    poc_page.keyboard.press("KeyF")
    poc_page.wait_for_function("window.__poc.state().engineMuted === true", timeout=30000)
    assert poc_page.evaluate("window.__poc.state().audio") == "running"
    poc_page.keyboard.press("KeyF")
    poc_page.wait_for_function("window.__poc.state().engineMuted === false", timeout=30000)
    assert errors == []


def test_audio_starts_on_the_first_key(poc_page):
    errors = watch_console_errors(poc_page)
    assert open_rendered_page(poc_page)["audio"] == "off"
    poc_page.keyboard.press("KeyW")
    assert poc_page.evaluate("window.__poc.state().audio") == "running"
    poc_page.keyboard.up("KeyW")
    assert errors == []




PATROL = "window.__poc.patrol"
FLOATING_HOUSE = 4799468   # its wall foot stands 0.6 m over the drawn ground west of the Sihl (#1541: 171055156 floated only over the old 8 m mesh)


@fresh_page
def test_patrol_drives_the_route_and_flags_the_floating_house(poc_page):
    # #1535: ?patrol=1 starts the patrol around the given centre: the car drives itself, the panel shows, and the house whose
    # walls float over the drawn ground is flagged as soon as the car comes within 60 m of it
    errors = watch_console_errors(poc_page)
    poc_page.goto(poc_page.poc_url + "?webgl=1&rt=1000&rb=1000&patrol=1&cx=-781.2&cz=57.2&r=150&warp=8")   # warp: the tiles slow SwiftShader to ~1 frame a second
    poc_page.wait_for_function(READY, timeout=READY_TIMEOUT)
    require_hardware_gl(poc_page)
    # #1551: the patrol waits for the tiles around its centre, then builds the route from them
    poc_page.wait_for_function(f"() => {PATROL}.running", timeout=300000, polling=500)
    assert poc_page.is_visible("#patrol")
    start = poc_page.evaluate(f"{PATROL}.progress")
    assert start["rings"] == 2 and start["total"] > 500, start
    poc_page.wait_for_function(f"() => {PATROL}.progress.s > 30", timeout=300000, polling=500)
    moved = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(moved["x"] - start["start"]["x"], moved["z"] - start["start"]["z"]) > 10, (moved, start)   # left the route's first node
    poc_page.wait_for_function(
        f"() => {PATROL}.findings.some((f) => f.kind === 'floating' && f.id === {FLOATING_HOUSE})", timeout=300000, polling=500)
    # pause first: a running patrol keeps adding findings between reading the list and counting its rows
    poc_page.locator("#patrol [data-act=pause]").click()
    poc_page.wait_for_function(   # the list is drawn on the next frame
        f"() => document.querySelectorAll('#patrol .patrol-list li').length === {PATROL}.findings.length", timeout=30000, polling=200)
    findings = poc_page.evaluate(f"{PATROL}.findings")
    assert isinstance(findings, list) and all({"kind", "text", "x", "z", "view"} <= set(f) for f in findings), findings[:3]
    assert poc_page.locator("#patrol .patrol-list li").count() == len(findings)
    assert errors == []


def test_patrol_key_toggles_and_hin_beams_and_pauses(poc_page):
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page, "&warp=8&r=150")
    assert poc_page.evaluate(f"{PATROL}.running") is False
    assert poc_page.is_hidden("#patrol")
    poc_page.evaluate("window.__poc.setPose({x: -781.2, z: 57.2, th: 0})")
    poc_page.keyboard.press("KeyP")
    poc_page.wait_for_function(f"() => {PATROL}.running", timeout=300000, polling=500)
    poc_page.wait_for_function(f"() => {PATROL}.findings.length > 0", timeout=300000, polling=500)
    first = poc_page.evaluate(f"{PATROL}.findings[0]")
    poc_page.locator(f'#patrol button[data-show="{first["key"]}"]').click()
    assert poc_page.evaluate(f"{PATROL}.paused") is True
    # #1551: Hin goes through teleport: the car is put down once the tiles at the finding are loaded
    poc_page.wait_for_function(
        "(v) => { const p = window.__poc.state().position; return Math.hypot(p.x - v.x, p.z - v.z) < 1; }",
        arg=first["view"], timeout=300000, polling=500)
    at = poc_page.evaluate("window.__poc.state().position")
    assert math.hypot(at["x"] - first["view"]["x"], at["z"] - first["view"]["z"]) < 1, (at, first["view"])
    poc_page.locator("#patrol [data-act=pause]").click()
    assert poc_page.evaluate(f"{PATROL}.paused") is False
    poc_page.keyboard.press("KeyP")
    assert poc_page.evaluate(f"{PATROL}.running") is False
    assert errors == []


@fresh_page
def test_patrol_findings_copy_as_text_and_survive_a_reload(poc_page):
    # #1547: "Funde kopieren" puts a header and one line per finding on the clipboard; the list is kept in localStorage. The test
    # page is served over plain http on the LAN, where navigator.clipboard is missing, so the copy takes the execCommand fallback
    # and the text is read through patrol.report(), which the button copies.
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page, "&warp=8&r=150")
    poc_page.evaluate("window.__poc.setPose({x: -781.2, z: 57.2, th: 0})")
    poc_page.keyboard.press("KeyP")
    poc_page.wait_for_function(f"() => {PATROL}.running", timeout=300000, polling=500)
    poc_page.wait_for_function(f"() => {PATROL}.findings.length > 0", timeout=300000, polling=500)
    poc_page.keyboard.press("KeyP")   # stop: the list stays
    findings = poc_page.evaluate(f"{PATROL}.findings")
    poc_page.locator("#patrol [data-act=copy]").click()
    poc_page.wait_for_selector("#patrol .patrol-copied", state="visible", timeout=10000)
    assert poc_page.inner_text("#patrol .patrol-copied") == "kopiert"
    text = poc_page.evaluate(f"{PATROL}.report()")
    lines = text.split("\n")
    assert lines[0].startswith("Zürich-Patrouille v"), lines[0]
    assert f"{len(findings)} Funde" in lines[0] and "r 150 m" in lines[0], lines[0]
    assert len(lines) == 1 + len(findings), text
    assert all(re.search(r" @-?\d+\.\d,-?\d+\.\d id=\S+ mode=\w+ kind=\w+$", line) for line in lines[1:]), text
    poc_page.reload()
    poc_page.wait_for_function(READY, timeout=READY_TIMEOUT)
    poc_page.wait_for_selector("#patrol", state="visible", timeout=120000)   # the main thread is busy with the tiles for a while
    assert poc_page.evaluate(f"{PATROL}.findings.length") == len(findings)
    assert poc_page.locator("#patrol .patrol-list li").count() == len(findings)
    poc_page.locator("#patrol [data-act=clear]").click()
    assert poc_page.evaluate(f"{PATROL}.findings.length") == 0
    assert poc_page.evaluate("localStorage.getItem('zh-patrol-findings')") is None
    assert errors == []


REGRESSION_KINDS = ["pierTilt", "waterOverRail", "terrainOverRail", "waterSliver", "landmarkFloat", "landmarkBuried"]


@fresh_page
def test_patrol_reports_no_regression_kinds_on_main(poc_page):
    """#1941: two short patrols, one at the Münsterbrücke and one on the HB track field, report none of the defects
    fixed by hand on 2026-12-12: tilted piers (#1791 / PR#1916) and water over the rails (#1589 / PR#1886). The panel also
    carries a counter for the other two new kinds (waterSliver, landmarkFloat/Buried), even where the slice stays clean."""
    errors = watch_console_errors(poc_page)
    poc_page.goto(poc_page.poc_url + "?webgl=1&rt=1000&rb=1000&warp=8")
    poc_page.wait_for_function(READY, timeout=READY_TIMEOUT)
    require_hardware_gl(poc_page)
    # two short patrols one after the other, not one 35 km patrol over the whole slice (~20 min on the GPU browser, over the
    # 10 min wait on a CI runner): the track field and the Limmatquai bridges lie 700 m apart. The findings add up across runs.
    bridge = next(r for r in baked_roads() if r["id"] == 147692714)   # Münsterbrücke
    ((ax, az), (bx, bz)) = (bridge["pts"][0], bridge["pts"][-1])
    for cx, cz in [(-600, -810), ((ax + bx) / 2, (az + bz) / 2)]:   # the HB track field, the Münsterbrücke
        poc_page.evaluate(f"(o) => {PATROL}.start(o)", {"cx": cx, "cz": cz, "r": 150})
        poc_page.wait_for_function(f"() => {PATROL}.running", timeout=300000, polling=500)
        assert poc_page.is_visible("#patrol")
        for kind in REGRESSION_KINDS:
            assert poc_page.locator(f'.patrol-count[data-kind="{kind}"]').count() == 1, kind
        poc_page.wait_for_function(f"() => {PATROL}.running === false", timeout=300000, polling=1000)
    counts = poc_page.evaluate(f"{PATROL}.counts")
    assert counts["pierTilt"] == 0, counts
    assert counts["waterOverRail"] == 0, counts
    assert errors == []


@fresh_page
def test_patrol_has_lamp_counter(poc_page):
    """#1870: the patrol panel carries a counter for lamps standing on the road. Three of the city's lamps stand on the open ramp of
    the Giesshübelstrasse (-1542, 1586); the findings at (-600, -75) this patrolled before were lamps the page never draws (#2870)."""
    errors = watch_console_errors(poc_page)
    poc_page.goto(poc_page.poc_url + "?webgl=1&rt=1000&rb=1000&warp=8&at=-1541.8,1570,1.57")
    poc_page.wait_for_function(READY, timeout=READY_TIMEOUT)
    require_hardware_gl(poc_page)
    poc_page.evaluate(f"(o) => {PATROL}.start(o)", {"cx": -1542, "cz": 1565, "r": 100})
    poc_page.wait_for_function(f"() => {PATROL}.running", timeout=300000, polling=500)
    assert poc_page.is_visible("#patrol")
    counter = poc_page.locator('.patrol-count[data-kind="lamp"]')
    assert counter.count() == 1
    assert "Laterne auf der Strasse" in counter.inner_text()
    poc_page.wait_for_function(f"() => {PATROL}.running === false", timeout=300000, polling=1000)
    counts = poc_page.evaluate(f"{PATROL}.counts")
    assert counts["lamp"] > 0, counts
    assert errors == []


@fresh_page
def test_poc_shots(poc_page, tmp_path):
    """Look screenshots: 4 times of day dry and wet, and photo vs procedural on Limmatquai. GPU browser only; the PNGs
    are never committed."""
    if not os.environ.get("PW_CDP_ENDPOINT"):
        pytest.skip("needs the GPU browser (set PW_CDP_ENDPOINT); SwiftShader needs minutes per frame at 1080p")
    started = time.time()
    out_dir = Path(os.environ.get("POC_SHOTS_DIR") or tmp_path)
    out_dir.mkdir(parents=True, exist_ok=True)
    poc_page.set_viewport_size({"width": 1920, "height": 1080})
    open_rendered_page(poc_page)
    poc_page.wait_for_timeout(SETTLE_MS)

    shots = []
    for wet in (False, True):
        for time_id in TIMES:
            poc_page.evaluate("([t, w]) => { window.__poc.setTime(t); window.__poc.setWet(w); }", [time_id, wet])
            poc_page.wait_for_timeout(SETTLE_MS)
            shot = out_dir / f"zuerich-{time_id}-{'wet' if wet else 'dry'}.png"
            poc_page.screenshot(path=str(shot))
            shots.append(shot)
    poc_page.evaluate("() => { window.__poc.setTime('golden'); window.__poc.setWet(false); }")
    for mode in ("procedural", "photo", "derived"):
        poc_page.evaluate("(m) => window.__poc.setFacadeMode(m)", mode)
        poc_page.wait_for_timeout(SETTLE_MS)
        shot = out_dir / f"zuerich-limmatquai-{mode}.png"
        poc_page.screenshot(path=str(shot))
        shots.append(shot)

    # #1493: the spot label right after `4`, the minimap during a drive, and the big map
    poc_page.keyboard.press("Digit4")
    poc_page.wait_for_timeout(600)
    shot = out_dir / "zuerich-spot-label.png"
    poc_page.screenshot(path=str(shot))
    shots.append(shot)
    poc_page.keyboard.press("Digit1")   # Limmatquai is a long straight: a few seconds of driving stay on the road
    poc_page.keyboard.down("KeyW")
    poc_page.wait_for_timeout(2500)
    shot = out_dir / "zuerich-minimap-drive.png"
    poc_page.screenshot(path=str(shot))
    shots.append(shot)
    poc_page.keyboard.up("KeyW")
    poc_page.keyboard.press("KeyM")
    poc_page.wait_for_timeout(SETTLE_MS)
    shot = out_dir / "zuerich-map-big.png"
    poc_page.screenshot(path=str(shot))
    shots.append(shot)
    poc_page.keyboard.press("KeyM")
    # #1536 / #1537: a flight over the Limmat at about 80 m, and the REC light
    poc_page.keyboard.press("Digit1")
    poc_page.keyboard.press("KeyF")
    poc_page.keyboard.down("Space")   # the take-off alone stops at 30 m
    poc_page.wait_for_function("window.__poc.state().eye.agl >= 80", timeout=60000)
    poc_page.keyboard.up("Space")
    shot = out_dir / "zuerich-fly-80m.png"
    poc_page.screenshot(path=str(shot))
    shots.append(shot)
    poc_page.keyboard.press("Backquote")
    poc_page.wait_for_timeout(1500)
    shot = out_dir / "zuerich-rec-indicator.png"
    poc_page.screenshot(path=str(shot))
    shots.append(shot)
    poc_page.keyboard.press("Backquote")
    poc_page.keyboard.press("KeyF")
    # the key bar must fit 1280 px, and the debug window must read
    poc_page.set_viewport_size({"width": 1280, "height": 720})
    poc_page.keyboard.press("F3")
    poc_page.wait_for_timeout(SETTLE_MS)
    shot = out_dir / "zuerich-1280-hint-and-debug.png"
    poc_page.screenshot(path=str(shot))
    shots.append(shot)

    assert len(shots) == 17   # 8 time/wet + 3 facade modes + 4 HUD shots + the flight and the REC light
    for shot in shots:
        assert shot.stat().st_size > 0, shot
        assert shot.stat().st_mtime >= started - 1, f"{shot} was not written by this run"


def test_fullscreen_button_maximises_the_page_and_back(poc_page):
    """The button top right puts the whole page into fullscreen, a second click leaves it."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    button = poc_page.locator("#fs-toggle")
    assert button.is_visible()
    assert button.get_attribute("aria-pressed") == "false"
    button.click()
    poc_page.wait_for_function("document.fullscreenElement === document.documentElement", timeout=5000)
    # the label follows the fullscreenchange event, which fires after the state flips
    poc_page.wait_for_function("document.getElementById('fs-toggle').getAttribute('aria-pressed') === 'true'", timeout=5000)
    assert button.evaluate("b => b !== document.activeElement"), "the button keeps focus, Space/Enter would toggle it again"
    button.click()
    poc_page.wait_for_function("document.fullscreenElement === null", timeout=5000)
    poc_page.wait_for_function("document.getElementById('fs-toggle').getAttribute('aria-pressed') === 'false'", timeout=5000)
    assert errors == []



# ---------------------------------------------------------------- #1657: the horizon ring

def zhr_band(x0, z0, w, h, step, off, height, q=0.1, cls=0):
    """One band of a synthetic ZHR1 (js/zuerich-horizon-data.js's format): flat `height`, one class, no hole."""
    geometry = {"x0": x0, "z0": z0, "w": w, "h": h, "step": step, "off": off, "hole": [1, 1, 0, 0]}
    block = struct.pack("<%dH" % (w * h), *([int(round((height - off) / q))] * (w * h))) + bytes([cls] * (w * h))
    return geometry, block + (b"\0" if (w * h) % 2 else b"")


def zhr_bytes(bands, ridges, base=392.0, q=0.1):
    """A whole ZHR1 from zhr_band shapes and ridges = (layers, az, flat float points)."""
    header = {"base": base, "q": q, "hole": [1, 1, 0, 0], "bands": [b[0] for b in bands],
              "ridges": {"layers": ridges[0], "az": ridges[1], "from": 25000, "to": 120000}}
    text = json.dumps(header, separators=(",", ":"))
    text += " " * ((4 - len(text) % 4) % 4)
    out = bytearray(b"ZHR1" + struct.pack("<I", len(text)) + text.encode())
    for _, block in bands:
        out += block
    out += struct.pack("<%df" % (len(ridges[2])), *ridges[2])
    return bytes(out)


def synthetic_horizon(frame):
    """A flat, fully valid ZHR1 over the real frame: both bands, one ridge ring at 30 km -- enough triangles that
    the load check sees the ring draw (~367k band-0 triangles alone)."""
    pad = 6000
    b0 = zhr_band(frame["x0"] - pad, frame["z0"] - pad,
                  int((frame["x1"] - frame["x0"] + 2 * pad) // 50) + 1,
                  int((frame["z1"] - frame["z0"] + 2 * pad) // 50) + 1, 50, 0.0, 20.0)
    cx, cz = (frame["x0"] + frame["x1"]) / 2, (frame["z0"] + frame["z1"]) / 2
    b1 = zhr_band(cx - 25000, cz - 25000, 251, 251, 200, 0.0, 15.0)
    az = 360
    points = []
    for a in range(az):
        points += [cx + math.sin(math.radians(a * 360.0 / az)) * 30000, 500.0,
                   cz - math.cos(math.radians(a * 360.0 / az)) * 30000]
    return zhr_bytes([b0, b1], (1, az, points))


HORIZON_READY = "() => window.__poc.horizon().loaded === true"


@fresh_page
def test_horizon_loads_after_first_frame(poc_page):
    """#1657: a routed-in horizon.zhr loads after the first frame and draws its bands and curtains."""
    errors = watch_console_errors(poc_page)
    frame = json.loads((ROOT / "poc/webgpu-zuerich/data/index.json").read_text())["frame"]
    body = synthetic_horizon(frame)
    poc_page.route("**/data/horizon.zhr",
                   lambda route: route.fulfill(status=200, body=body, content_type="application/octet-stream"))
    assert load_rendered_page(poc_page), "the page is up"
    poc_page.wait_for_function(HORIZON_READY, timeout=30000)
    horizon = poc_page.evaluate("() => window.__poc.horizon()")
    assert horizon["visible"] is True, horizon
    assert horizon["tris"] > 100_000, horizon
    assert horizon["bytes"] == len(body), horizon
    assert errors == []


@fresh_page
def test_horizon_never_blocks_the_overlay(poc_page):
    """The horizon fetch starts after the first rendered frame: with the request hanging, the overlay still goes."""
    poc_page.route("**/data/horizon.zhr", lambda route: None)   # never answered
    assert load_rendered_page(poc_page), "ready and the overlay gone without the horizon"
    assert poc_page.evaluate("() => window.__poc.horizon().loaded") is False


@fresh_page
def test_horizon_fetchFails_pageRuns(poc_page):
    """A missing horizon.zhr (a 404) leaves the page running: the car drives, one console warning, no error."""
    errors = watch_console_errors(poc_page)
    warnings, routed_404 = [], []
    poc_page.on("console", lambda m: warnings.append(m.text) if m.type == "warning" else None)
    # Chromium itself logs "Failed to load resource ... 404" for the routed fetch, whatever the page does with it; only
    # that one message (located at horizon.zhr) is the expected 404, any other error still fails the test
    poc_page.on("console", lambda m: routed_404.append(m.text)
                if m.type == "error" and (m.location or {}).get("url", "").endswith("/data/horizon.zhr") else None)
    poc_page.route("**/data/horizon.zhr", lambda route: route.fulfill(status=404, body=""))
    state = load_rendered_page(poc_page)
    start = state["position"]
    poc_page.keyboard.down("ArrowUp")
    poc_page.wait_for_function(
        "p => Math.hypot(window.__poc.state().position.x - p.x, window.__poc.state().position.z - p.z) > 5",
        arg=start, timeout=300000)
    poc_page.keyboard.up("ArrowUp")
    assert poc_page.evaluate("() => window.__poc.horizon().loaded") is False
    horizon_warnings = [w for w in warnings if "horizon" in w.lower()]
    assert len(horizon_warnings) == 1, warnings
    assert len(routed_404) <= 1, routed_404
    assert [e for e in errors if e not in routed_404] == [], errors


def test_scene_fog_unchanged(poc_page):
    """#1657: the ring brings its own haze -- every preset's scene fog is exactly TIME_PRESETS' value (thinned for the owner on 2026-12-27)."""
    open_rendered_page(poc_page)
    for preset, density, colour in [("golden", 0.0004, "#dcc5ae"), ("midday", 0.0003, "#c6dcf2"),
                                    ("twilight", 0.00053, "#353c58"), ("midnight", 0.0006, "#0c1424")]:
        poc_page.evaluate("id => window.__poc.setTime(id)", preset)
        fog = poc_page.evaluate("() => window.__poc.fog()")
        assert fog["density"] == density, (preset, fog)
        assert fog["color"] == colour, (preset, fog)


def tram_lines_near_start():
    """A TRL1 file of one line: the tram way (data/tram.json) passing nearest to the start, one stop in its middle, no spans."""
    ways = json.loads((DATA_DIR / "tram.json").read_text(encoding="utf-8"))["ways"]
    start = json.loads((DATA_DIR / "index.json").read_text(encoding="utf-8"))["start"]
    nearest = min(ways, key=lambda pts: min(math.hypot(x - start["x"], z - start["z"]) for x, z in pts))
    pts = [pt for i, pt in enumerate(nearest) if i == 0 or pt != nearest[i - 1]]
    length = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:]))
    return {"format": "TRL1", "lines": [{
        "id": "test-1", "ref": "T", "colour": "#1c9e4a", "from": "A", "to": "B", "pts": pts,
        "stops": [{"node": 1, "uic": "1", "name": "Mitte", "s": round(length / 2, 1)}], "spans": []}]}


@BOTH_BACKENDS
@fresh_page
def test_trams_drive_and_stop_the_car(poc_page):
    """#2685: a tram line (answered by the test, so no data file is needed) puts trams on the road, they move with the clock, and
    a car set onto one is pushed out and counted as a hit."""
    lines = tram_lines_near_start()
    poc_page.route("**/data/tram-lines.json", lambda route: route.fulfill(json=lines))
    requested = []
    poc_page.on("request", lambda request: requested.append(request.url))
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page, "&trams=1&t=08:00")
    frames = "() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))"

    def modules_at(seconds):
        poc_page.evaluate("(t) => window.__poc.trams.freeze(t)", seconds)
        poc_page.evaluate(frames)
        poc_page.evaluate(frames)
        return poc_page.evaluate("() => window.__poc.trams.modules()")

    seen = {}
    for seconds in range(28800, 28800 + 450, 15):   # one headway
        modules = modules_at(seconds)
        if modules:
            seen[seconds] = modules
    assert seen, "no tram was drawn over a whole headway"

    def tram_moved(seconds):
        before, after = modules_at(seconds), modules_at(seconds + 5)
        return bool(before and after) and (before[0]["x"], before[0]["z"]) != (after[0]["x"], after[0]["z"])

    assert any(tram_moved(seconds) for seconds in seen), "a tram stood still over 5 s each time"
    seconds = next(iter(seen))
    module = modules_at(seconds)[0]
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", {"x": module["x"], "z": module["z"], "th": module["th"]})
    poc_page.wait_for_function("() => window.__poc.trams.hits >= 1", timeout=60000)
    assert not any(url.endswith("tram-timetable.json") for url in requested), "its lines file names no timetable (#2723)"
    assert poc_page.evaluate("() => window.__poc.trams.timetable") is False
    assert errors == [], errors


@BOTH_BACKENDS
@fresh_page
def test_trams_follow_the_timetable(poc_page):
    """#2723: a lines file that names a timetable makes the page ask for it, and only the timetable's trips are drawn -- one trip
    on a Tuesday at 08:05 shows then, not on a Saturday and not at 09:00."""
    lines = tram_lines_near_start()
    line = lines["lines"][0]
    length = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(line["pts"], line["pts"][1:]))
    line["stops"] = [{"node": 1, "uic": "1", "name": "A", "s": 1.0}, {"node": 2, "uic": "2", "name": "B", "s": round(length - 1, 1)}]
    lines["timetable"] = "tram-timetable.json"
    timetable = {"format": "TTT1", "days": [{"iso": [1, 2, 3, 4]}, {"iso": [5]}, {"iso": [6]}, {"iso": [7]}],
                 "lines": [{"id": "test-1", "uics": ["1", "2"],
                            "patterns": [{"stops": [0, 1], "in": 0, "out": 0, "gaps": [2], "starts": [[485], [], [], []]}]}]}
    poc_page.route("**/data/tram-lines.json", lambda route: route.fulfill(json=lines))
    poc_page.route("**/data/tram-timetable.json", lambda route: route.fulfill(json=timetable))
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page, "&trams=1&t=08:00&day=2")
    frames = "() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))"
    assert poc_page.evaluate("() => window.__poc.trams.timetable") is True

    def drawn_during(first, day):
        for seconds in range(first, first + 140, 10):    # the tram is on its way for about two minutes
            poc_page.evaluate("([t, d]) => window.__poc.trams.freeze(t, d)", [seconds, day])
            poc_page.evaluate(frames)
            poc_page.evaluate(frames)
            if poc_page.evaluate("() => window.__poc.trams.visible") > 0:
                return True
        return False

    assert drawn_during(29100, 2), "the 08:05 trip on a Tuesday was not drawn"
    assert not drawn_during(29100, 6), "a Tuesday trip ran on a Saturday"
    assert not drawn_during(32400, 2), "the trip ran at 09:00"
    assert errors == [], errors


BELLEVUE = {"x": 164, "z": 533, "th": 2.9}


def traffic_stats(page):
    return page.evaluate("() => window.__poc.traffic.stats()")


def wait_for_cars(page, minimum, timeout=90000):
    page.wait_for_function(f"() => window.__poc.traffic.stats().cars >= {minimum}", timeout=timeout)


@fresh_page
def test_traffic_off_by_default_in_tests_loads_and_computes_nothing(poc_page):
    """#2787: a page without traffic does not even fetch the lane network."""
    requests = []
    poc_page.on("request", lambda request: requests.append(request.url))
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page)
    poc_page.evaluate("() => new Promise((done) => setTimeout(done, 2000))")
    stats = traffic_stats(poc_page)
    assert poc_page.evaluate("() => window.__poc.traffic.on") is False
    assert stats["loaded"] is False and stats["cars"] == 0 and stats["steps"] == 0, stats
    assert not [url for url in requests if url.endswith("lanes.json")], "the lane network was fetched with traffic off"
    assert errors == [], errors


@fresh_page
def test_traffic_switch_key_o_turns_cars_on_and_off_and_is_remembered(poc_page):
    """#2787: O switches the traffic; the choice is kept in localStorage; the link parameter wins."""
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page)
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", BELLEVUE)
    poc_page.keyboard.press("KeyO")
    wait_for_cars(poc_page, 8)
    assert poc_page.evaluate("() => localStorage.getItem('zh-traffic')") == "1"
    poc_page.keyboard.press("KeyO")
    poc_page.wait_for_function("() => window.__poc.traffic.stats().cars === 0", timeout=20000)
    assert poc_page.evaluate("() => localStorage.getItem('zh-traffic')") == "0"
    poc_page.evaluate("() => localStorage.removeItem('zh-traffic')")
    assert errors == [], errors


@fresh_page
def test_traffic_cars_appear_away_from_the_player_and_stand_on_the_ground(poc_page):
    """#2787: cars spawn out of the player's way (45 m and more), on lanes, on the drawn ground."""
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page, "&traffic=1")
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", BELLEVUE)
    poc_page.evaluate("() => window.__poc.settle()")
    wait_for_cars(poc_page, 10)
    cars = poc_page.evaluate("() => window.__poc.traffic.snapshot()")
    # where they appeared, not where they are by now: a car that appeared at 45 m may have driven up to the player since
    assert traffic_stats(poc_page)["nearestSpawn"] >= 45, "a car appeared right beside the player"
    for car in cars:
        ground = poc_page.evaluate("([x, z, y]) => window.__poc.groundAt(x, z)", [car["x"], car["z"], car["y"]])
        if car["level"] == 0:
            assert abs(car["y"] - ground) < 0.5, f"car {car['id']} floats {car['y'] - ground:.2f} m off the ground"
    assert errors == [], errors


@fresh_page
def test_traffic_car_brakes_for_the_standing_player_and_never_pushes_it(poc_page):
    """#2787: a car put on a lane behind the standing player stops before the player's car; the player stays where it is."""
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page, "&traffic=1&cars=1")
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", BELLEVUE)
    poc_page.evaluate("() => window.__poc.settle()")
    poc_page.wait_for_function("() => window.__poc.traffic.stats().loaded", timeout=60000)
    placed = poc_page.evaluate("""(s) => {
      const net = window.__poc.traffic.net();
      for (const hit of net.lanesNear(s.x, s.z, 40, 0)) {
        const lane = net.lane(hit.lane);
        if (lane.length < 60 || net.nextMovements(hit.lane).length === 0 || hit.s < 22 || lane.length - hit.s < 10) continue;
        const p = net.posAt(hit.lane, hit.s);
        window.__poc.setPose({ x: p.x, z: p.z, th: p.th });
        return { id: hit.lane, at: hit.s - 18, x: p.x, z: p.z };
      }
      return null;
    }""", BELLEVUE)
    assert placed is not None, "no lane passes near the pose at Bellevue"
    car = poc_page.evaluate("([id, at]) => { const c = window.__poc.traffic.sim().spawn(id, at, 8); return c ? c.id : null; }", [placed["id"], placed["at"]])
    assert car is not None
    poc_page.wait_for_function("(id) => window.__poc.traffic.snapshot().some((c) => c.id === id && c.v < 0.3)", arg=car, timeout=60000)
    poc_page.evaluate("() => new Promise((done) => setTimeout(done, 3000))")
    after = poc_page.evaluate("() => ({ p: window.__poc.carPose(), cars: window.__poc.traffic.snapshot() })")
    assert abs(after["p"]["x"] - placed["x"]) < 0.5 and abs(after["p"]["z"] - placed["z"]) < 0.5, "the player was pushed"
    ours = [c for c in after["cars"] if c["id"] == car]
    assert ours and ours[0]["v"] < 0.3, "the car does not stand behind the player"
    gap = math.hypot(ours[0]["x"] - after["p"]["x"], ours[0]["z"] - after["p"]["z"]) - ours[0]["len"] / 2 - 2.75
    assert gap > 0.2, f"the car touches the player's car ({gap:.2f} m)"
    assert errors == [], errors


@fresh_page
def test_traffic_car_waits_before_a_standing_tram_and_drives_on_when_it_is_gone(poc_page):
    """#2787: a tram's modules are boxes on a car's path (a tram on the car's lane, Bellevue): the car stops before them and
    drives on when the timetable has moved the tram away."""
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page, "&traffic=1&cars=1&trams=1&t=08:00&day=2")
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", BELLEVUE)
    poc_page.evaluate("() => window.__poc.settle()")
    poc_page.wait_for_function("() => window.__poc.traffic.stats().loaded", timeout=60000)
    found = None
    for seconds in range(28800, 28800 + 3600, 60):
        poc_page.evaluate("(t) => window.__poc.trams.freeze(t, 2)", seconds)
        poc_page.evaluate("() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))")
        found = poc_page.evaluate("""(at) => {
          const net = window.__poc.traffic.net();
          for (const m of window.__poc.trams.modules()) {
            if (Math.hypot(m.x - at.x, m.z - at.z) > 200) continue;
            for (const hit of net.lanesNear(m.x, m.z, 2.5, 0)) {
              if (hit.d < 1.2 && hit.s > 30 && net.lane(hit.lane).length - hit.s > 8 && net.nextMovements(hit.lane).length > 0) return { lane: hit.lane, s: hit.s, x: m.x, z: m.z, th: m.th, seconds: m.seconds ?? null };
            }
          }
          return null;
        }""", BELLEVUE)
        if found:
            found["at"] = seconds
            break
    if found is None:
        pytest.skip("no tram stands on a lane near Bellevue in the first hour")
    car = poc_page.evaluate("([lane, s]) => { const c = window.__poc.traffic.sim().spawn(lane, s - 26, 8); return c ? c.id : null; }", [found["lane"], found["s"]])
    assert car is not None
    poc_page.wait_for_function("(id) => window.__poc.traffic.snapshot().some((c) => c.id === id && c.v < 0.3 && c.why === 6)", arg=car, timeout=60000)
    # the gap to the tram's boxes, not the place along the lane: the car may have changed to the lane beside (#2791)
    stopped = poc_page.evaluate("""async (id) => {
      const { boxGap } = await import(new URL('js/zuerich-traffic-sim.js', document.baseURI).href);
      const c = window.__poc.traffic.sim().cars.find((car) => car.id === id);
      const gaps = window.__poc.trams.modules().map((m) => boxGap(c, { x: m.x, z: m.z, th: m.th, len: m.length, wid: 2.4 }));
      return { lane: c.lane, gap: Math.min(...gaps) };
    }""", car)
    assert 0.5 < stopped["gap"] < 4, f"the car stands {stopped['gap']:.2f} m from the tram"
    poc_page.evaluate("(t) => window.__poc.trams.freeze(t, 6)", 3 * 3600)   # the middle of the night: no tram
    poc_page.wait_for_function("(id) => window.__poc.traffic.snapshot().some((c) => c.id === id && (c.v > 1 || c.lane !== %d))" % stopped["lane"], arg=car, timeout=60000)
    assert errors == [], errors


@fresh_page
def test_traffic_follows_a_beam_and_a_flight_and_never_spawns_on_the_car(poc_page):
    """#2787: a beam far away clears the cars and new ones appear round the new place, none on the car; in flight the traffic
    stays round the car."""
    errors = watch_console_errors(poc_page)
    load_rendered_page(poc_page, "&traffic=1")
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", BELLEVUE)
    wait_for_cars(poc_page, 10)
    before = traffic_stats(poc_page)
    target = {"x": -69, "z": -636, "th": 0.0}   # the Hauptbahnhof, a kilometre from Bellevue
    poc_page.evaluate("(pose) => window.__poc.setPose(pose)", target)
    poc_page.wait_for_function("(n) => window.__poc.traffic.stats().jumps > n", arg=before["jumps"], timeout=60000)
    wait_for_cars(poc_page, 10)
    cars = poc_page.evaluate("() => window.__poc.traffic.snapshot()")
    assert traffic_stats(poc_page)["nearestSpawn"] >= 45, "a car appeared on top of the beamed car"
    assert sum(1 for c in cars if math.hypot(c["x"] - target["x"], c["z"] - target["z"]) < 400) >= 5, "no traffic round the new place"
    poc_page.keyboard.press("KeyF")
    poc_page.wait_for_function("() => window.__poc.state().fly === true", timeout=30000)
    poc_page.evaluate("() => new Promise((done) => setTimeout(done, 6000))")
    flying = poc_page.evaluate("() => ({ cars: window.__poc.traffic.snapshot(), stats: window.__poc.traffic.stats() })")
    assert flying["stats"]["cars"] >= 10 and flying["stats"]["drawn"] > 0, flying["stats"]
    assert errors == [], errors
