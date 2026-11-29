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
