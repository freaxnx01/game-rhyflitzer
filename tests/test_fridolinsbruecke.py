"""#78: the Fridolinsbrücke deck meets the roads on both banks and the car crosses without a jump. Measured terrain only: the
bug lives in the swissALTI3D bank shape (bridge removed, OSM bridge ends at the foot of the bank). Slow (Playwright): run in the foreground."""
import json
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

DATA = Path(__file__).parents[1] / "data"
pytestmark = pytest.mark.skipif(not ((DATA / "world_hochrhein.json").exists() and (DATA / "terrain_hochrhein.mmh").exists()),
                                reason="run pipeline/osm.py build and terrain.py first")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
# crossing centre line (starts 14 m into Fricktalstraße: a pre-existing 0.7 m road-drape step sits at (-1494, 450)): Fricktalstraße (DE) -> w28495792 -> w319324523 -> w175815130 (reversed) -> w1382560045 -> w175815139 (reversed) (CH)
LINE = [(-1488.0, 452.4), (-1474.0, 456.8), (-1462.6, 459.1), (-1337.2, 502.4), (-1272.3, 524.1), (-1254.5, 527.5), (-1233.5, 533.5),
        (-1222.9, 536.1), (-1215.6, 536.4), (-1207.9, 534.3), (-1196.2, 526.9)]
BESIDE = (-1330.9, 483.4)                     # the Rhine 20 m beside the deck (2026-10-03: level -1.62)
CHAIN = {28495792, 319324523, 175815130, 175815131}
# The step bound runs from just inside the Bad Säckingen abutment. West of it the Fricktalstraße ribbon is draped up to 0.4 m over the
# bare terrain and falls 0.19 m per metre; measured 2026-10-05, those samples are bit-identical on main. #78 lifts the bank, it cannot
# flatten the road drape, and every step there is a drop, so it never launches the car - the two drive tests cover that stretch.
DECK = [(-1471.9, 457.2)] + LINE[2:]
BANK_HEAD = LINE[:3]                          # the pre-existing drape, kept as a regression bound


def resample(pts, step=1.0):
    out = []
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(x1 - x0, z1 - z0) / step))
        out += [(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n) for i in range(n)]
    return out + [pts[-1]]


@pytest.fixture(scope="module")
def page(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        pg = b.new_page(viewport={"width": 320, "height": 180})
        pg.goto(f"{server}/index.html")
        pg.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        pg.wait_for_selector("#mmhstatus.real", timeout=240000)
        yield pg
        b.close()


def test_every_pier_is_sunk_into_the_riverbed(page):
    """Same rule as the Holzbrücke's piers (test_holzbruecke.assert_piers_reach_the_bed): the three stone piers start under the bed."""
    from test_holzbruecke import assert_piers_reach_the_bed
    feet = page.evaluate("() => (window.__mm.counts.stonePiers || []).map(f => ({ ...f, bed: window.__mm.bed(f.x, f.z) }))")
    assert_piers_reach_the_bed(feet, 3)


def test_the_riverbed_is_carved_under_each_pier(page):
    """#336: the drawn bed under the deck is the carved Rhine bed (bedDepth under the water level), not the DEM. Measured
    2026-12-06 before the fix: drawn -1.68 under every pier, the bed beside the deck -7.62."""
    feet = page.evaluate("() => (window.__mm.counts.stonePiers || []).map(f => window.__mm.bed(f.x, f.z))")
    assert len(feet) == 3, feet
    for b in feet:
        assert b["carved"] is not None and b["drawn"] is not None and abs(b["drawn"] - b["carved"]) < 1.0, b


def test_no_ridge_runs_under_the_deck(page):
    """#336: across the deck at the middle pier (+-20 m, 2 m steps) the drawn bed is continuous. Before the fix it rose from
    -7.68 to -1.72 under the deck and fell back to -7.62 (a 6 m ridge)."""
    js = """() => { const p = window.__mm.counts.stonePiers || []; if (p.length < 3) return null;
      const dx = p[2].x - p[0].x, dz = p[2].z - p[0].z, l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l, out = [];
      for (let s = -20; s <= 20; s += 2) out.push(window.__mm.bed(p[1].x + nx * s, p[1].z + nz * s).drawn);
      return out; }"""
    drawn = page.evaluate(js)
    assert drawn is not None and None not in drawn, drawn
    assert max(drawn) - min(drawn) < 1.5, drawn


def profile(page, pts):
    return page.evaluate(f"() => {json.dumps(pts)}.map(([x, z]) => window.__mm.ground(x, z, 1e4))")


def drive(page, x, z, th, secs, v=20):
    """deterministic trace: sim re-run from the same start for 0.1, 0.2, ... secs; air = y - ground at the end of each run"""
    js = (f"() => [...Array({round(secs * 10)}).keys()].map(k => {{ const r = window.__mm.sim({x}, {z}, {th}, {v}, (k + 1) / 10); "
          f"const c = window.__mm.car(); return {{ ...r, ground: c.ground, water: c.water }}; }})")
    return page.evaluate(js)


def test_chain_and_banks(page):
    c = page.evaluate("() => window.__mm.stoneChain()")
    assert set(c["ids"]) == CHAIN, c
    assert c["approaches"] >= 3, c                                  # Fricktalstraße (2 ways) on the DE bank, the CH junction
    de, ch = c["banks"]
    assert de["x"] < ch["x"], c
    assert 6.5 < de["h"] < 8.5 and 14.5 < ch["h"] < 16.5, c          # dry run 2026-10-03: about 7.34 and 15.43


def test_the_stone_chain_is_no_twin_deck_pair(page):
    """#1353: #1328 paired the two one-way stone pieces at the Swiss fork (w175815130/131) as twin decks; matchTwinDecks and
    shareTwinEnds then re-seated the Stein junction (ground at (-1202.5, 530.9) 14.76 -> 13.38). Only generic road decks pair."""
    pairs = page.evaluate("() => window.__mm.deckTwins()")
    assert not [p for p in pairs if {p["a"], p["b"]} & CHAIN], pairs


def test_deck_profile_has_no_steps(page):
    g = profile(page, resample(DECK))
    steps = [abs(b - a) for a, b in zip(g, g[1:])]
    worst = max(range(len(steps)), key=steps.__getitem__)
    assert steps[worst] <= 0.15, (worst, g[max(0, worst - 5):worst + 6])          # 2026-10-03: +2.79 at the CH end, -1.86 at the DE end
    f = profile(page, resample(LINE))
    grades = [abs(f[i + 10] - f[i]) / 10 for i in range(len(f) - 10)]
    assert max(grades) <= 0.10, max(grades)                                        # 2026-10-03: 0.5-0.7 per metre up the Stein bank


def test_the_bank_road_west_of_the_abutment_is_no_worse_than_before(page):
    """Fricktalstraße carries a pre-existing road-drape step of 0.194 m, the same on main and here (2026-10-05). #78 must not add to it."""
    g = profile(page, resample(BANK_HEAD))
    assert max(abs(b - a) for a, b in zip(g, g[1:])) <= 0.20, g


def test_deck_stands_above_the_rhine(page):
    water = page.evaluate(f"() => window.__mm.probe({BESIDE[0]}, {BESIDE[1]}).water")
    assert water is not None
    river = [p for p in resample(LINE) if -1430 < p[0] < -1280]
    assert min(profile(page, river)) >= water + 5, water                          # 2026-10-03: deck -1.66, water -1.62


def test_drive_de_to_ch_without_a_jump(page):
    trace = drive(page, -1490.0, 450.0, 0.321, 6.5)
    air = [r["y"] - r["ground"] for r in trace]
    assert max(air) <= 0.3, max(zip(air, trace), key=lambda a: a[0])             # 2026-10-03: 1.77 at the DE end, 1.94 mid-river
    assert trace[-1]["bridge"] and all(r["water"] is None for r in trace), trace[-1]


def test_drive_ch_to_de_without_a_jump(page):
    x, z = -1215.6, 536.4
    trace = drive(page, x, z, math.atan2(527.5 - z, -1254.5 - x), 2.0)
    air = [r["y"] - r["ground"] for r in trace]
    assert max(air) <= 0.3, max(zip(air, trace), key=lambda a: a[0])             # 2026-10-03: launched off the Stein bank road
    assert all(r["water"] is None for r in trace), trace[-1]


@pytest.mark.parametrize("side", [1, -1])
def test_parapets_hold_on_the_mid_piece(page, side):
    """the former generic piece w319324523 had no walls: a car steered into its side drove off into the Rhine"""
    x, z, th = -1304.75, 513.25, math.atan2(21.7, 64.9)
    r = page.evaluate(f"() => window.__mm.sim({x}, {z}, {th + side * math.radians(8)}, 15, 3)")
    c = page.evaluate("() => window.__mm.car()")
    assert r["bridge"] and c["water"] is None, (r, c)


def test_jump_spot_lands_on_the_abutment(page):
    """#79's J spot on the Swiss approach: on the abutment deck, not on the bank road buried under it, and not reported as a bridge"""
    ch = page.evaluate("() => window.__mm.stoneChain()")["banks"][1]
    page.evaluate("() => window.__mm.place(-1211.0, 535.5)")
    c = page.evaluate("() => window.__mm.car()")
    assert c["y"] >= ch["h"] - 0.5 and not c["bridge"] and c["water"] is None, (c, ch)   # 2026-10-03: y 14.23 on the bank road


# #1283: the Schaffhauserstrasse (OSM way 632437673) runs under the north parapet of the Swiss ramp (way 175815139)
SCHAFF = [(-1196.2, 526.9), (-1203.9, 538.9), (-1209.7, 546.3)]


def test_no_wall_across_the_schaffhauserstrasse(page):
    """The ramp parapets used to stand across the road at deck height (invisible wall: 17.5 -> 11.1 m/s northbound)."""
    for x, z in resample(SCHAFF, 0.5):
        g = page.evaluate(f"() => window.__mm.ground({x}, {z}, 1e4)")
        d = page.evaluate(f"() => window.__mm.pushAt({x}, {z}, {g + 0.3})")
        assert math.hypot(d["dx"], d["dz"]) < 0.05, (x, z, d)
    for (x, z), (tx, tz) in [(SCHAFF[0], SCHAFF[-1]), (SCHAFF[-1], SCHAFF[0])]:
        trace = drive(page, x, z, math.atan2(tz - z, tx - x), 1.5, v=12)
        speed = [r["speed"] for r in trace]
        assert min(speed) >= 10, (x, z, trace[-1])


# #1283: the Swiss ramp (OSM way 175815139, the tail of LINE) ends where the bare terrain reaches the bank top; it must meet the road the car drives on there
RAMP_TIP = LINE[-1]
_RX, _RZ = RAMP_TIP[0] - LINE[-2][0], RAMP_TIP[1] - LINE[-2][1]
RAMP_DIR = (_RX / math.hypot(_RX, _RZ), _RZ / math.hypot(_RX, _RZ))   # unit vector along the ramp, towards its open end


def test_no_dip_where_the_ramp_meets_the_junction(page):
    """Crossing the T-junction the ground ran 14.95 -> 14.58 -> 14.89 (a 0.37 m dip), with 0.5-0.65 m steps at the ramp edges."""
    ux, uz = RAMP_DIR
    tx, tz = RAMP_TIP
    g = profile(page, resample([LINE[-3], LINE[-2], RAMP_TIP, (tx + ux * 10, tz + uz * 10)], 0.5))
    steps = [abs(b - a) for a, b in zip(g, g[1:])]
    assert max(steps) <= 0.15, (max(range(len(steps)), key=steps.__getitem__), g)
    dip = max(min(max(g[:i + 1]) - g[i], max(g[i:]) - g[i]) for i in range(len(g)))     # how far a sample sits below the higher ground on both sides
    assert dip <= 0.15, dip                                                              # 2026-12-01: 0.23 at (-1202.5, 530.9), 0.13 with the end seated
    for x, z in [(-1203.5, 527.5), (-1209.0, 540.0)]:                  # across the ramp edge, perpendicular to the last segment of way 175815139
        across = profile(page, [(x - uz * d / 2, z + ux * d / 2) for d in range(-2, 3)])
        # the edge of a deck stands DECK_OFFSET (0.3 m) over the road beside it; 2026-12-01: 0.37 and 0.53 before, 0 and 0.42 after; #1288 blends the road beside the deck (0.03 lower), 0 and 0.52 after; the flat ramp pieces there are #1332
        assert max(abs(b - a) for a, b in zip(across, across[1:])) <= 0.57, ((x, z), across)


# #1283: the Stein T-junction, OSM centre lines (Schaffhauserstrasse 632437673) and two runs across its middle.
# On be38769e all four stopped dead on buried abutment parapets (damage 0.018-0.099).
JUNCTION_RUNS = {
    "n_to_s": ((-1209.7, 546.3), (-1196.2, 526.9)),
    "s_to_n": ((-1196.2, 526.9), (-1209.7, 546.3)),
    "w_to_e": ((-1214.0, 540.0), (-1196.0, 536.0)),
    "e_to_w": ((-1196.0, 536.0), (-1216.0, 540.0)),
}


@pytest.mark.parametrize("run", JUNCTION_RUNS, ids=list(JUNCTION_RUNS))
def test_stein_junction_drives_through_without_a_wall(page, run):
    (ax, az), (bx, bz) = JUNCTION_RUNS[run]
    th, length, v = math.atan2(bz - az, bx - ax), math.hypot(bx - ax, bz - az), 12
    js = (f"() => [...Array({round((length / v) * 20)}).keys()].map(k => {{ window.__mm.setDamage(0); "
          f"const r = window.__mm.sim({ax}, {az}, {th}, {v}, (k + 1) / 20, []); const c = window.__mm.car(); "
          f"return {{ ...r, air: r.y - c.ground, dmg: window.__mm.damage().dmg }}; }})")
    trace = page.evaluate(js)
    worst = max(trace, key=lambda r: r["dmg"])
    assert worst["dmg"] == 0, worst                                          # be38769e: 0.018-0.099, car stopped
    assert min(r["speed"] for r in trace) >= v / 2, min(trace, key=lambda r: r["speed"])
    assert max(r["air"] for r in trace) <= 0.3, max(trace, key=lambda r: r["air"])
    end = trace[-1]
    assert math.hypot(end["x"] - ax, end["z"] - az) >= 0.8 * length, end


def test_stein_junction_has_no_collider_on_the_carriageway_but_the_bank_edge_keeps_its_parapet(page):
    line = resample([(-1209.7, 546.3), (-1203.9, 538.9), (-1196.2, 526.9)], 0.5)
    pushes = page.evaluate(f"() => {json.dumps(line)}.map(([x, z]) => {{ const p = window.__mm.pushAt(x, z, window.__mm.ground(x, z, 1e4)); return [x, z, Math.hypot(p.dx, p.dz)]; }})")
    assert max(p[2] for p in pushes) < 0.01, max(pushes, key=lambda p: p[2])
    edge = page.evaluate("() => window.__mm.pushAt(-1218.133, 531.292, 14.95)")  # a bank-edge wall over a >4 m drop
    assert math.hypot(edge["dx"], edge["dz"]) > 0.01, edge


def _steps(page, pts):
    """(step, point) between neighbouring samples, skipping those next to a ramp-deck edge: the deck stands DECK_OFFSET and more over
    the road beside it (ground over the road surface by > 0.05 m), a deliberate step that is not a surface ridge (#1332: drop the skip once the ramp meets the road flush)"""
    g = profile(page, pts)
    road = page.evaluate(f"() => {json.dumps(pts)}.map(([x, z]) => window.__mm.roadSurf(x, z))")
    return [(abs(b - a), pts[i]) for i, (a, b) in enumerate(zip(g, g[1:])) if max(g[i] - road[i], b - road[i + 1]) <= 0.05]


def test_the_junction_has_no_ridges(page):
    """2026-12-03 the CH junction rows showed 0.16-0.25 m drops where one tilted ribbon ends over another (e.g. -0.24 at (-1201.6, 536)): #1288."""
    xs = [-1208 + k / 10 for k in range(111)]
    zs = [532 + k / 10 for k in range(121)]
    rows = [[(x, z) for x in xs] for z in (534, 536, 538, 540, 542)]
    cols = [[(x, z) for z in zs] for x in (-1207, -1205, -1203, -1201, -1199)]
    worst = max((s for line in rows + cols for s in _steps(page, line)), key=lambda s: s[0])
    print("max junction step", worst)
    assert worst[0] <= 0.06, worst
