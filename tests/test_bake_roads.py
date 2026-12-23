"""#2240 + #2327 (A2): the baked road ribbon heights, markings and discs load in the browser and match the live
build (road bake step 2, step 3).

A normal load (either profile) uses the bake (window.__mm.roadBake().source === 'baked', ribbons.live === 0,
discs.live === 0); &nobake=1 forces the live build (source === 'live'). Both must agree on the mark/disc counts and
the sampled positions (every 50th mark record's first 6 vertices, every 500th disc's tris), within 0.01 m.

Every marking vertex of the baked load is also compared, in order, against the live build (&nobake=1): within
0.01 m (#2246 -- before, the bake was built on the rounded terrain and differed from the live build by up to
0.49 m). The drawn road geometry (position sums, per role) is compared the same way, against &nobake=1, within
0.01 m in x/z and 0.01 m of mean height, not exact equality: Node and Chromium take the same height formula to
very slightly different float64 results (tests/roadbuild.test.mjs documents ~8e-7 m, sub-micrometre), which on
rare occasion lands a value on opposite sides of a float32 rounding boundary -- confirmed once in 3667 roads'
worth of vertices (a 0.001 digest-sum difference, i.e. a single float32 ULP on one vertex). A real road-stage bug
would move a sum by orders of magnitude more than that.

Slow (Playwright, several page loads): run in the foreground.
"""
import base64
import json
import subprocess
from array import array
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
TERRAIN_BAKES = [ROOT / "data" / f"bake_hochrhein_{p}_terrain.bin" for p in ("full", "light")]
ROAD_BAKES = [ROOT / "data" / f"bake_hochrhein_{p}_roads.bin" for p in ("full", "light")]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
PIN = "season=green&advent=0"
needs_world = pytest.mark.skipif(
    not WORLD.exists() or not all(b.exists() for b in TERRAIN_BAKES) or not all(b.exists() for b in ROAD_BAKES),
    reason="run pipeline/osm.py build, pipeline/bake_terrain.mjs and pipeline/bake_roads.mjs first",
)


def open_page(p, server, query, block_road_bake=False, road_bake_body=None):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
    if block_road_bake:
        page.route("**/data/bake_hochrhein_*_roads.bin", lambda r: r.fulfill(status=404, body=""))
    elif road_bake_body is not None:
        page.route("**/data/bake_hochrhein_*_roads.bin", lambda r: r.fulfill(status=200, body=road_bake_body))
    page.goto(f"{server}/index.html?{PIN}&{query}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    page.wait_for_function("() => typeof window.__mm.roadBake === 'function'", timeout=T)
    return b, page


ROAD_ROLES = ["motorway", "gravel", "roadOsm", "road"]


def load_road_bake(p, server, query, block_road_bake=False, road_bake_body=None):
    br, page = open_page(p, server, query, block_road_bake, road_bake_body)
    out = page.evaluate("() => window.__mm.roadBake()")
    out["lines"] = page.evaluate("() => ({ rail: window.__mm.railBake(), bound: window.__mm.boundBake() })")   # #2200
    out["markPos"] = array("f", base64.b64decode(page.evaluate("() => window.__mm.roadMarkPositions()")))
    out["roadGeomDigest"] = page.evaluate(
        "(roles) => { const keys = window.__mm.roleDigestKeys(roles); const all = window.__mm.geometryDigest();"
        " const out = {}; for (const k of keys) out[k] = all[k]; return out; }",
        ROAD_ROLES,
    )
    errors = list(page.errors)
    br.close()
    return out, errors


def max_diff(a, b):
    """The largest coordinate difference between two equally long vertex lists, and the first vertex reaching it."""
    assert len(a) == len(b), (len(a), len(b))
    worst, at = 0.0, None
    for i, (x, y) in enumerate(zip(a, b)):
        d = abs(x - y)
        if d > worst:
            worst, at = d, i // 3
    return worst, at


def corrupt_ribbon_bake(profile, tmp_path):
    """Round-trips the committed `<profile>` road bake through roadbake.js, lengthening by one sample the ribbon
    record with the most samples. The result still decodes cleanly (same terrain key, same marks/discs, every
    other ribbon untouched), but that one road's baked `n` no longer matches its live frame's sample count --
    #2327's OSM-drift guard (game.js's `ribbonHeightsFor`) must fall back to live for that road alone, the path no
    other test here exercises (every other load has `ribbons.live == 0`).
    """
    script = tmp_path / "corrupt_ribbon_bake.mjs"
    out = tmp_path / f"corrupt_{profile}_roads.bin"
    roadbake_path = json.dumps((ROOT / "roadbake.js").resolve().as_uri())   # an import takes a URL: a bare C:\ path fails on Windows
    bake_path = json.dumps(str(ROOT / f"data/bake_hochrhein_{profile}_roads.bin"))
    out_path = json.dumps(str(out))
    script.write_text(f"""
import {{ decodeRoadBake, encodeRoadBake }} from {roadbake_path};
import {{ readFileSync, writeFileSync }} from 'node:fs';
const d = decodeRoadBake(new Uint8Array(readFileSync({bake_path})));
let maxI = 0;
for (let i = 1; i < d.ribbons.length; i++) if (d.ribbons[i].n > d.ribbons[maxI].n) maxI = i;
const r = d.ribbons[maxI];
d.ribbons[maxI] = {{ n: r.n + 1, hl: Float32Array.from([...r.hl, r.hl[r.hl.length - 1]]), hr: Float32Array.from([...r.hr, r.hr[r.hr.length - 1]]) }};
const encoded = encodeRoadBake({{ terrainKey: d.header.terrainKey, profile: d.header.profile, keys: d.header.keys, marks: d.marks, discs: d.discs, ribbons: d.ribbons }});
writeFileSync({out_path}, Buffer.from(encoded));
""")
    result = subprocess.run(["node", str(script)], capture_output=True, text=True, cwd=ROOT)
    assert result.returncode == 0, result.stderr
    return out.read_bytes()


@needs_world
def test_ribbon_sample_count_mismatch_falls_back_to_live(server, tmp_path):
    """#2327 (A2): a road whose baked ribbon sample count no longer matches its live frame (OSM drift since the
    bake was last regenerated) must build live for that one road, counted in `ribbons.live` -- not crash, not
    misalign, and the rest of the baked roads stay baked.
    """
    corrupted = corrupt_ribbon_bake("light", tmp_path)
    with sync_playwright() as p:
        baked, errors = load_road_bake(p, server, "gfx=light", road_bake_body=corrupted)
        assert errors == [], errors
        intact, errors = load_road_bake(p, server, "gfx=light")
        assert errors == [], errors

    assert baked["source"] == "baked", baked
    assert baked["ribbons"]["live"] == 1, baked
    assert baked["discs"]["live"] == 0, baked
    assert intact["ribbons"]["live"] == 0, intact

    # the mismatched road falls back to the exact live heights (not the corrupted record, not misaligned geometry),
    # and every other baked road is untouched -- so the drawn geometry still matches a fully baked load: the road
    # the helper picks (the longest, 629 samples) has the same heights on both terrains, and the rest decode the
    # same records, within the same 0.01 m tolerance the matching-count path is held to (module docstring).
    baked_digest, intact_digest = baked["roadGeomDigest"], intact["roadGeomDigest"]
    assert baked_digest, "no road role geometry found"
    assert set(baked_digest) == set(intact_digest), (sorted(baked_digest), sorted(intact_digest))
    for key in baked_digest:
        a, b = baked_digest[key], intact_digest[key]
        assert a[0] == b[0], f"{key}: vertex count differs ({a[0]} vs {b[0]})"
        for x, y in zip(a[1:], b[1:]):
            assert abs(x - y) <= 0.01, f"{key}: digest sum differs by {abs(x - y):.4f} (baked={x}, intact={y})"


@needs_world
@pytest.mark.parametrize("gfx", ["light", "full"])
def test_baked_roads_match_live(server, gfx):
    """A normal load uses the bake with no live disc fallback; ?nobake=1 forces the live build; both agree."""
    with sync_playwright() as p:
        baked, errors = load_road_bake(p, server, f"gfx={gfx}")
        assert errors == [], errors
        live, errors = load_road_bake(p, server, f"gfx={gfx}&nobake=1")
        assert errors == [], errors
        same_terrain, errors = load_road_bake(p, server, f"gfx={gfx}", block_road_bake=True)
        assert errors == [], errors

    assert baked["source"] == "baked", baked
    assert baked["ribbons"]["live"] == 0, baked
    assert baked["discs"]["live"] == 0, baked
    assert live["source"] == "live", live
    assert same_terrain["source"] == "live" and same_terrain["reason"] == "fetch failed", same_terrain
    # #2200: the rail and Gemeinde boundary lines take their baked heights, every one of them; the live builds none
    for kind in ("rail", "bound"):
        assert baked["lines"][kind]["baked"] and baked["lines"][kind]["live"] == 0 and baked["lines"][kind]["n"] > 0, baked["lines"]
        assert not live["lines"][kind]["baked"] and not same_terrain["lines"][kind]["baked"], (live["lines"], same_terrain["lines"])

    # #2246: the bake is computed on the live terrain, so the drawn road geometry matches &nobake=1 -- see the
    # module docstring for the bounds and why this is not exact equality.
    baked_digest, live_digest = baked["roadGeomDigest"], live["roadGeomDigest"]
    assert baked_digest, "no road role geometry found"
    assert set(baked_digest) == set(live_digest), (sorted(baked_digest), sorted(live_digest))
    for key in baked_digest:
        (n, x, y, z), (ln, lx, ly, lz) = baked_digest[key][:4], live_digest[key][:4]
        assert n == ln, f"{key}: vertex count differs ({n} vs {ln})"
        assert abs(x - lx) <= 0.01 and abs(z - lz) <= 0.01, (key, baked_digest[key], live_digest[key])
        # the road roles also hold deck pads and a gravel yard laid on the terrain itself, rounded to 1 cm in the bake: the
        # mean height is bounded here, every single road height in tests/roadbake-drift.test.mjs
        assert abs(y - ly) <= 0.01 * n, f"{key}: mean height differs by {abs(y - ly) / n:.4f} m"

    assert baked["marks"]["runs"] == live["marks"]["runs"], (baked, live)
    assert baked["marks"]["verts"] == live["marks"]["verts"], (baked, live)
    assert baked["discs"]["n"] == live["discs"]["n"], (baked, live)

    for kind in ("marks", "discs"):
        for a, b in zip(baked["sample"][kind], live["sample"][kind]):
            assert len(a) == len(b), (kind, a, b)
            for x, y in zip(a, b):
                assert abs(x - y) <= 0.01, (kind, x, y)

    assert len(baked["markPos"]) > 0, "no marking vertices read"
    worst, at = max_diff(baked["markPos"], live["markPos"])
    assert worst <= 0.01, f"baked marking vertex {at} is {worst:.3f} m off the live build (?nobake=1)"
