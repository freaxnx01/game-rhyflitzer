"""#1260: by the A3 / Zürcherstrasse junction near Stein the eastbound carriageway (w969542283) ran up to 3.2 m over its
height profile west of its cut under the A3 deck w4988444, and stood a grass step over the westbound one beside it.
West of x -660 the road yields to the mesh as everywhere near a 1 m patch (#1152): not this. Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
pytestmark = pytest.mark.skipif(not (ROOT / "data" / "world_hochrhein.json").exists(), reason="no world file")
EAST, WEST = 969542283, 1382329661

# per axis point of the way between x0 and x1: [x, drawn road height, profile height]
ALONG = """([id, x0, x1]) => {
  const r = window.__mm.profiled().find((o) => o.id === id), out = [], step = 4;
  const at = (t) => { const s = r.zpFrom + t, n = r.zp.length; if (s >= r.zpLen) return r.zp[n - 1];
    const k = Math.min(Math.floor(s / step), n - 2), s0 = k * step, s1 = k === n - 2 ? r.zpLen : s0 + step; return r.zp[k] + (r.zp[k + 1] - r.zp[k]) * (s - s0) / (s1 - s0); };
  let t = 0;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], l = Math.hypot(bx - ax, bz - az);
    for (let u = 0; u < l; u += 1) { const x = ax + (bx - ax) * u / l, z = az + (bz - az) * u / l;
      if (x >= Math.min(x0, x1) && x <= Math.max(x0, x1)) out.push([x, Math.max(...window.__mm.surfsAt(x, z).map((s) => s.h)), at(t + u)]); }
    t += l;
  }
  return out;
}"""


def test_eastbound_zuercherstrasse_stays_on_its_profile_beside_the_a3(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=600000)
        page.wait_for_function("() => window.__mm && window.__mm.surfsAt && window.__mm.profiled", timeout=600000)
        east = page.evaluate(ALONG, [EAST, -660, -642]); west = page.evaluate(ALONG, [WEST, -660, -642]); b.close()
    assert errors == [], errors
    over = max(h - y for _, h, y in east)
    print("\n#1260 eastbound over its profile", round(over, 2), "westbound", round(max(h - y for _, h, y in west), 2))
    assert len(east) > 12 and len(west) > 12
    assert over <= 0.5                                       # was 3.2 at x -657: the cut's ramp and tail climbed to the A3's embankment
    assert max(h - y for _, h, y in west) <= 0.5


# per axis point of the way between x0 and x1, both sides: the highest ground in the band from the road edge to the wall face
# (offsets past the edge) over the road there
FOOT = """([id, x0, x1, offs]) => {
  const r = window.__mm.profiled().find((o) => o.id === id), hw = r.w / 2, out = [];
  for (let i = 0; i < r.pts.length - 1; i++) {
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l;
    for (let u = 0; u < l; u += 0.5) { const x = ax + (bx - ax) * u / l, z = az + (bz - az) * u / l; if (x < Math.min(x0, x1) || x > Math.max(x0, x1)) continue;
      const road = Math.max(...window.__mm.surfsAt(x, z).map((s) => s.h));
      for (const side of [-1, 1]) out.push([x, side, Math.max(...offs.map((o) => window.__mm.terrainAt(x + nx * side * (hw + o), z + nz * side * (hw + o)))) - road]); }
  }
  return out;
}"""


def test_no_grass_stands_up_at_the_foot_of_the_trough_walls(server):
    """#1265: along the Zürcherstrasse's trough under the A3 (w969542283 under w4985551) the 1 m terrain triangles sloped the
    bank inward over the margin between the road edge and the wall face, up to 0.6 m: grass spikes along both walls. Each
    sub-cell now takes the diagonal that reaches less across the wall, and the lowering ends mid-wall."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=600000)
        page.wait_for_function("() => window.__mm && window.__mm.surfsAt && window.__mm.profiled", timeout=600000)
        foot = page.evaluate(FOOT, [EAST, -640, -615, [0.25, 0.5, 0.75, 0.95]]); b.close()
    assert errors == [], errors
    worst = max(foot, key=lambda f: f[2])
    print("\n#1265 highest ground at the wall foot over the road", [round(v, 2) for v in worst])
    assert len(foot) > 60
    assert worst[2] <= 0.3


def test_zuercherstrasse_stays_on_its_profile_up_to_the_junction(server):
    """#1265: between the junction (x -696) and the cut under the A3 both carriageways yielded to the 16 m mesh beside the 1 m
    patches and rode it up to 1.2 m over their profiles: a kink in the drone view. A road a cut runs on keeps its fit there."""
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=600000)
        page.wait_for_function("() => window.__mm && window.__mm.surfsAt && window.__mm.profiled", timeout=600000)
        east = page.evaluate(ALONG, [EAST, -696, -660]); west = page.evaluate(ALONG, [WEST, -696, -660]); b.close()
    assert errors == [], errors
    over = [max(h - y for _, h, y in s) for s in (east, west)]
    print("\n#1265 over the profile up to the junction (east, west)", [round(o, 2) for o in over])
    assert len(east) > 25 and len(west) > 25
    assert max(over) <= 0.3                                  # was 1.24 (east) and 0.46 (west)
