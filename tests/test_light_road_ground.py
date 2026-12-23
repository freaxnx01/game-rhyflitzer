"""Light road gap fix: on the light graphics profile (?gfx=light) the drawn ground meets the road edges as it does on full.

Light fits the ground to the road profiles on an 8 m lattice (fitN 2) where full uses 4 m. Its band under the road was cut
one of light's own 11.3 m sub-cell diagonals of fall under the profile (full: 5.7 m), so on a grade the ground lay 0.3-0.6 m
under the roads (Sisseln: the Smile-Kreisel, the Hauptstrasse bend by the speed display), the road floating over a gap.
world.js fitReach keeps full's reach on the coarse lattice.

Per spot, over a square of road edges: an edge is a point on a road ribbon (roadSurf finite) next to one off it, 0.5 m
apart; its gap is the road top there minus the drawn terrain beside it. Light's worst gap per spot may exceed full's by
at most 5 cm, or reach ON_GROUND (12 cm) whatever full does. Slow (Playwright, two page loads, up to 15 min): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import needs_world

T = 300000
SLACK = 0.05
# #2488: a light edge up to ON_GROUND m over the ground passes whatever full does -- since full's band lies at the profile
# (#2447) full reaches 0.06 m where light's 8 m lattice cannot follow a bend (station Sisseln, light 0.116 before and after)
ON_GROUND = 0.12
# (name, x, z, half side in m): the two the maintainer saw on the Galaxy Tab A8, and a few elsewhere on the map
SPOTS = [
    ("smile-kreisel", 1270, -148, 30),
    ("hauptstrasse-bend", 1460, -158, 60),
    ("hallenbad-sisseln", 1968, -374, 40),
    ("station-sisseln", 1940, 539, 40),
    ("muenster-bad-saeckingen", -1331, -173, 40),
    ("station-stein", -1369, 1000, 40),
]

EDGE_GAPS = """(spots) => spots.map(([name, cx, cz, r]) => {
  const mm = window.__mm, s = 0.5, gaps = [];
  for (let x = cx - r; x <= cx + r; x += s) for (let z = cz - r; z <= cz + r; z += s) {
    const top = mm.roadSurf(x, z); if (!Number.isFinite(top)) continue;
    for (const [dx, dz] of [[s, 0], [-s, 0], [0, s], [0, -s]]) {
      if (Number.isFinite(mm.roadSurf(x + dx, z + dz))) continue;
      gaps.push(mm.roadTop(x, z) - mm.terrainAt(x + dx, z + dz));
    }
  }
  gaps.sort((a, b) => a - b);
  const q = (f) => gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(f * gaps.length))] : null;
  return { name, n: gaps.length, max: q(1), p95: q(0.95), mean: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null };
})"""


def edge_gaps(p, server, profile):
    b = p.chromium.launch()
    page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
    page.goto(f"{server}/index.html?season=green&advent=0&gfx={profile}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    assert page.evaluate("() => window.__mm.gfx().profile") == profile
    got = {g["name"]: g for g in page.evaluate(EDGE_GAPS, [list(s) for s in SPOTS])}
    b.close()
    return got


@needs_world
def test_light_road_edges_meet_the_ground_as_on_full(server):
    with sync_playwright() as p:
        light = edge_gaps(p, server, "light")
        full = edge_gaps(p, server, "full")
    report = "\n".join(f"  {k}: light max {light[k]['max']:.3f} p95 {light[k]['p95']:.3f} | full max {full[k]['max']:.3f} p95 {full[k]['p95']:.3f} (n {light[k]['n']})" for k in light)
    print(report)
    for name, *_ in SPOTS:
        assert light[name]["n"] > 50, f"{name}: no road edges found -- the spot moved off the roads"
    bad = [k for k in light if light[k]["max"] > max(full[k]["max"] + SLACK, ON_GROUND)]
    assert not bad, f"light's road edges float over the ground more than full's + {SLACK} m at {bad}:\n{report}"
