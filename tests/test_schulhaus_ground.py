"""#2620: the road edge at the Gemeindehaus Sisseln no longer floats over the slope to the Kirchgasse.

The Schulhausstrasse service road (w220028626, profile ~19.6 m) runs ~9 m north of and parallel to the Kirchgasse
(w220028623, climbing 10.8-18.6 m, 14.7 m there), their carriageway edges ~6 m apart. The #1152 road fit's
lowest-wins rule laid the ground between them at Kirchgasse's flat band right up to the higher road, so the
service road's south edge floated up to 4.19 m over the drawn ground (measured on main, edgeGaps at
(1722.2, -442.1) r 40: full near 0.05 / mean 0.33 / max 4.19 / n 1003, light 0.04 / 0.35 / 3.90; the user's panel
at the car spot read max 4.54, 169 red posts). The 1 m conflict cells (terrainpatch.js conflictCells, filled by
world.js splitFitAt) now hold each road's own ground, on both graphics profiles.

Two checks around (1700, -440), r 30: no road edge more than GAP_WARN (0.3 m) over the drawn ground, and the
Kirchgasse not buried on its axis (x 1655-1715: the ground at most 0.2 m over its ribbon, what ribbonLift covers
-- the roadTop comparison of the issue's plan is kept as well). Slow (Playwright, two page loads, up to 15 min):
run in the foreground, on a GPU browser."""
import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import needs_world

T = 300000
GAP_WARN = 0.3
ON_ROAD = 0.2
# the Kirchgasse axis (w220028623) as a polyline; the walk projects each x onto it
KIRCH_AXIS = [[1651.9, -454.8], [1696.1, -445.7], [1709.5, -440.9]]

EDGE_GAPS = """async () => {
  const mm = window.__mm, { edgeGaps, gapStats } = await import('./groundgap.js');
  const edges = edgeGaps(1700, -440, 30, 0.5, { surf: mm.roadSurf, top: mm.roadTop, ground: mm.terrainAt });
  const s = gapStats(edges, 1700, -440);
  return { ...s, over: edges.filter((e) => e.gap > %s).length };
}""" % GAP_WARN

AXIS_OVER = """(axis) => {
  const mm = window.__mm;
  const at = (x) => {
    let best = null;
    for (let k = 0; k < axis.length - 1; k++) {
      const [ax, az] = axis[k], [bx, bz] = axis[k + 1];
      const t = Math.max(0, Math.min(1, (x - ax) / (bx - ax)));
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      if (!best || Math.abs(px - x) < best.d) best = { d: Math.abs(px - x), px, pz };
    }
    return [best.px, best.pz];
  };
  let worst = -Infinity, at0 = null;
  for (let x = 1655; x <= 1715; x += 1) {
    const [px, pz] = at(x);
    for (const over of [mm.terrainAt(px, pz) - mm.roadTop(px, pz), mm.terrainAt(px, pz) - mm.roadSurf(px, pz)]) {
      if (over > worst) { worst = over; at0 = [px, pz]; }
    }
  }
  return { worst, at: at0 };
}"""


@needs_world
@pytest.mark.parametrize("profile", ["full", "light"])
def test_schulhausstrasse_edges_meet_the_ground(server, profile, record_property):
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
        page.goto(f"{server}/index.html?season=green&advent=0&gfx={profile}")
        page.wait_for_selector("#startbtn", state="attached", timeout=T)
        page.wait_for_function(start_ready(), timeout=T)
        assert page.evaluate("() => window.__mm.gfx().profile") == profile
        gaps = page.evaluate(EDGE_GAPS)
        print(f"{profile}: near {gaps['near']:.2f} mean {gaps['mean']:.2f} max {gaps['max']:.2f} n {gaps['n']} over {GAP_WARN}: {gaps['over']}")
        assert gaps["n"] > 50, "no road edges found -- the spot moved off the roads"
        assert gaps["max"] <= GAP_WARN, f"road edges still float over the drawn ground on {profile}"
        buried = page.evaluate(AXIS_OVER, KIRCH_AXIS)
        print(f"{profile}: Kirchgasse axis worst ground - road {buried['worst']:.2f} at ({buried['at'][0]:.1f}, {buried['at'][1]:.1f})")
        assert buried["worst"] <= ON_ROAD, f"the Kirchgasse is buried on its axis on {profile}"

        # #2633: the patrol's own roadGap check, measured through the same heights: no error cell near the Gemeindehaus
        found = page.evaluate("() => window.__mm.patrolRoadGaps(1700, -440, 30)")
        print(f"{profile}: roadGap {[(f['id'], round(f['value'], 2)) for f in found]}")
        assert [f for f in found if f["value"] > GAP_WARN] == [], f"roadGap still reports an error on {profile}"
        wide = page.evaluate("() => window.__mm.patrolRoadGaps(1722, -442, 600).map((f) => f.value)")
        errors, warnings = sum(v > GAP_WARN for v in wide), sum(v <= GAP_WARN for v in wide)
        print(f"{profile}: r 600: {errors} errors, {warnings} warnings")
        record_property("roadGap_r600", f"{errors} errors, {warnings} warnings")   # #2633: into the junit the PR quotes
        b.close()
