"""Throwaway measurement for #1292, never merged."""
import json
from pathlib import Path
import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
OLD = "const q = FIT_CELLS.get(key); if (q) return patchH("
NEW = "const q = FIT_CELLS.get(key); if (q && fitCutRoads(x, z, meshH(x, z))) return patchH("
JS = """async () => {
  const { sampled } = await import('./world.js');
  const w = await (await fetch('./data/world_hochrhein.json')).json();
  const SP = [[-2978.85, 610.72], [-2231.9, 705.4], [-4684.35, 3153.85], [1075.85, 1181.1], [1599.56, 962.82], [2632.99, -1038.57], [-1500.65, 5151.7],
    [-1219.25, 536.25], [-2944.65, 1608.5], [-456.7, 3812.45], [-1483.85, 450.2], [-3385.5, 686.3], [4207.95, -495.3], [1559.75, 1974],
    [271, 417.74], [274, 417.89], [277, 418.05], [280, 418.2], [283, 418.35], [286, 418.5],
    [1558.5, 715.5], [1558.5, 709.5], [1549.4, 469.2], [1514.3, 375.7], [1556.7, 715.4], [1546.9, 467.8]];
  const pts = [];
  for (const r of w.roads) if (!r.bridge) for (let i = 0; i < r.pts.length - 1; i++) { if (!sampled(r.pts[i][0], r.pts[i][1], 10)) continue;
    const [x0, z0] = r.pts[i], [x1, z1] = r.pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
    for (const [t, o] of [[0.5, 0], [0.3, 0.8], [0.7, -0.8]]) pts.push({ n: r.n, id: r.id, cls: r.cls, w: r.w, i, modern: !!r.modern, side: o, x: x0 + (x1 - x0) * t + nx * o * (r.w / 2 - 0.3), z: z0 + (z1 - z0) * t + nz * o * (r.w / 2 - 0.3) }); }
  for (const [x, z] of SP) pts.push({ n: 'GRASS_SPOT', x, z });
  const xy = pts.map((p) => [p.x, p.z]), one = (r) => window.__mm.indexTop([r], xy);
  const T = {}; for (const r of ['road', 'roadOsm', 'motorway', 'grass', 'field', 'meadow']) T[r] = one(r);
  const top = (rs, k) => rs.map((r) => [r, T[r][k]]).filter(([, y]) => y !== null).sort((a, b) => b[1] - a[1])[0] ?? null;
  const rows = pts.map((p, k) => { const a = top(['road', 'roadOsm', 'motorway'], k), g = top(['grass', 'field', 'meadow'], k); return a && g ? { ...p, road: a, green: g, d: g[1] - a[1], pw: window.__mm.profileW(p.x, p.z) } : null; }).filter(Boolean);
  rows.sort((a, b) => b.d - a.d);
  const scan = window.__mm.roadScan(4);
  const hook = window.__mm.grassOverRoad(10);
  return { hook: { ...hook, spots: hook.spots.filter((s) => s.d > 0 || s.marksBelow) }, nspots: hook.spots.length, all: { done: rows.length, bad: rows.filter((r) => r.d > 0.005).length }, top: rows.slice(0, 10),
    scan: scan.spots.map((s) => [s.x, s.z, s.n, s.d]), rb: window.__mm.roadBake?.(), gfx: document.documentElement.dataset.gfx ?? null };
}"""

@pytest.mark.parametrize("name,query,guard", [("auto", "", False), ("full", "?gfx=full", False), ("light", "?gfx=light", False),
                                              ("full-live", "?gfx=full&nobake=1", False), ("full-live-guard", "?gfx=full&nobake=1", True)])
def test_probe(server, name, query, guard):
    src = (ROOT / "hochrhein-patchprep.js").read_text(encoding="utf-8")
    assert src.count(OLD) == 1
    with sync_playwright() as p:
        br = p.chromium.launch(); page = br.new_page(viewport={"width": 320, "height": 180})
        if guard:
            page.route("**/hochrhein-patchprep.js*", lambda r: r.fulfill(status=200, content_type="text/javascript", body=src.replace(OLD, NEW)))
        page.goto(f"{server}/index.html{query}")
        page.wait_for_function("() => window.__mm && window.__mm.indexTop && window.__mm.roadScan && window.__mm.grassOverRoad && document.querySelector('#worldstatus')?.textContent", timeout=240000)
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        res = page.evaluate(JS)
        br.close()
    print("PROBE1292 " + name + " " + json.dumps(res, ensure_ascii=False))
    pytest.fail("measurement only")
