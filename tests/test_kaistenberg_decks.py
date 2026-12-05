"""#1328: the two A3 carriageway decks over the Kaistenbergstrasse (w4985554, w4985555) overlap by ~2.7 m in plan and neither has
swissTLM3D samples, so they were not twinned: the strip and the concrete box of w4985554 stood up to 0.66 m over the other
carriageway's road, a raised grey slab. Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
pytestmark = pytest.mark.skipif(not (ROOT / "data" / "world_hochrhein.json").exists(), reason="no world file")
# lines across the pair (every 0.25 m): along the carriageways through the reported points, and across both through each of them
SCAN = """() => {
  const pts = [[4309.9, 4494.2], [4303.7, 4487.6], [4304.6, 4485.1], [4299.1, 4479.4], [4314.3, 4504.3]], out = [];
  const D = [-10.8, -14.8], dl = Math.hypot(...D), u = [D[0] / dl, D[1] / dl], n = [-u[1], u[0]];
  const line = (name, [x0, z0], [dx, dz], len) => { const s = []; for (let t = 0; t <= len; t += 0.25) { const x = x0 + dx * t, z = z0 + dz * t, g = window.__mm.ground(x, z, 1e4), h = window.__mm.rayHits(x, z, g + 20);
    const drawn = Math.max(...['road', 'roadOsm', 'motorway', 'retaining'].map((r) => h[r] ?? -Infinity)); s.push([t, g, drawn]); } out.push({ name, s }); };
  line('along', [4320, 4510], u.map((v) => -v), 50);
  for (const [i, [x, z]] of pts.entries()) line('across' + i, [x - n[0] * 14, z - n[1] * 14], n, 28);
  return out;
}"""


def test_kaistenberg_decks_have_no_raised_slab(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page()
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=600000)
        page.wait_for_function("() => window.__mm && window.__mm.ground && window.__mm.rayHits && window.__mm.profiled", timeout=600000)
        lines = page.evaluate(SCAN); b.close()
    assert errors == [], errors
    # only the stretch between the decks' outer edges counts, 0.5 m in: past them ground() drops to the road 5 m+ below or to the verge,
    # which is no step between the carriageways
    worst = {}
    for ln in lines:
        top = max(g for _, g, _ in ln["s"]); deck = [t for t, g, d in ln["s"] if g > top - 3 and d > -1e9]
        on = [(g, d) for t, g, d in ln["s"] if deck[0] + 0.5 <= t <= deck[-1] - 0.5 and g > top - 3]
        gs = [g for g, _ in on]
        step = max(abs(q - p) for p, q in zip(gs, gs[1:]))
        worst[ln["name"]] = (round(step, 3), round(max(d - g for g, d in on), 3), len(on))
    print("\n#1328 (ground step, drawn over ground, samples)", worst)
    for name, (step, over, _) in worst.items():
        assert step <= 0.1, (name, step)
        assert over <= 0.1, (name, over)
