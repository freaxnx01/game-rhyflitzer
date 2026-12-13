"""#1152: roads lie on their smooth profile and the terrain is fitted to them. Slow (Playwright): run in the foreground."""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
DATA = ROOT / "data"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
pytestmark = pytest.mark.skipif(not (DATA / "world_hochrhein.json").exists(), reason="no world file")
PHONE = {"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True}

# AC 7-10 in one page evaluate (one page load per test function, so SwiftShader does not time out):
#   onProfile  the driven height on the axis minus (profile + 0.04), outside yield zones
#   wave       the 2nd difference of that driven height over 8 m along every motorway axis (AC 8)
#   covered    places across the carriageway where the terrain stands over the road surface (AC 9)
#   crack      the biggest step in terrainH across a fitted cell's border (AC 10)
# AC 7 counts a station only where the driven height can be this road's own profile at all. Two cases cannot:
#   overlap  another ribbon is drawn over the axis (a parallel carriageway, a bridge deck, a ramp, a junction disc);
#            roadTopH is the highest drawn surface there by design, so it reads that one, not this profile
#   cliff    the profile itself steps more than 1 m per 4 m station (> 25 % grade, no road does that): the German bank
#            beyond the swissALTI3D strip, where the .mmh is the no-data fill and its edge is a wall (#1152 A3)
CHECKS = """async () => {
  const W = await import('./world.js'), mm = window.__mm, out = { onProfile: [], wave: [], covered: 0, sampled: 0, crack: 0, overlap: 0, cliff: 0 };
  for (const r of mm.profiled()) {
    const len = W.polylineLength(r.pts), motorway = r.cls === 'motorway', hw = r.w / 2, ys = [];
    for (let t = 0; t <= len; t += 4) {
      const [x, z] = W.pointAtLength(r.pts, t); if (mm.profileW(x, z) < 1) { ys.push(null); continue; }
      const y = W.profileAt(r.zp, r.zpLen, r.zpFrom + t), top = mm.roadTop(x, z); ys.push(top);
      const k = Math.round((r.zpFrom + t) / 4), near = r.zp.slice(Math.max(0, k - 1), k + 2);
      const cliff = near.some((v, i, a) => i && Math.abs(v - a[i - 1]) > 1);
      if (cliff) out.cliff++;
      else if (mm.surfsAt(x, z).length > 1) out.overlap++;
      else out.onProfile.push(Math.abs(top - (y + 0.04)));
      // AC 9 across the carriageway, where the fit acts (profileW 1 at the sample too) and the profile is a road, not the no-data wall
      if (t % 20 === 0 && !cliff) { const a = W.pointAtLength(r.pts, Math.min(len, t + 0.5)), dx = a[0] - x, dz = a[1] - z, l = Math.hypot(dx, dz) || 1;
        for (let s = -hw + 0.3; s <= hw - 0.3; s += 1) { const px = x - dz / l * s, pz = z + dx / l * s, rs = mm.roadSurf(px, pz);
          // outside the terrain grid there is neither a patch nor a ground mesh -- terrainH is the clamped edge there
          const fx = (px - mm.gridX0) / 16, fz = (pz - mm.gridZ0) / 16;
          if (rs === -Infinity || mm.profileW(px, pz) < 1 || fx < 0 || fz < 0 || fx > mm.gridNx || fz > mm.gridNz) continue;
          out.sampled++; if (mm.terrainAt(px, pz) > rs + 1e-3) out.covered++; } }
    }
    if (motorway) for (let k = 2; k < ys.length; k++) if (ys[k] !== null && ys[k - 1] !== null && ys[k - 2] !== null) out.wave.push(Math.abs(ys[k] - 2 * ys[k - 1] + ys[k - 2]));
  }
  // AC 10 on every fitted cell's border, both sides evaluated from terrainH. The grid's own outer border is left out:
  // outside it there is no ground mesh at all, so the step there is the fit against nothing drawn, not a crack.
  const keys = mm.fitKeys(), G = 16, e = 1e-4;
  for (let n = 0; n < keys.length; n += 50) { const [i, j] = keys[n].split(',').map(Number);
    for (let s = 0; s <= 16; s += 1) for (const [x, z, ox, oz] of [[i, j + s / 16, 1, 0], [i + 1, j + s / 16, 1, 0], [i + s / 16, j, 0, 1], [i + s / 16, j + 1, 0, 1]]) {
      if (x <= 0 || z <= 0 || x >= mm.gridNx || z >= mm.gridNz) continue;
      const bx = mm.gridX0 + x * G, bz = mm.gridZ0 + z * G, a = mm.terrainAt(bx - ox * e, bz - oz * e), b = mm.terrainAt(bx + ox * e, bz + oz * e);
      out.crack = Math.max(out.crack, Math.abs(a - b)); } }
  return { ...out, fit: mm.roadFit() };
}"""


def load(p, server, query="", throttle=None, ctx=None):
    b = p.chromium.launch(args=ARGS); c = b.new_context(**(ctx or {})); page = c.new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
    if throttle:
        c.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": throttle})
    page.goto(f"{server}/index.html{query}")
    page.wait_for_selector("#mmhstatus.real", timeout=600000)
    page.wait_for_function("() => window.__mm && window.__mm.roadFit && window.__mm.sim", timeout=600000)
    load_ms = page.evaluate("() => performance.now()")      # navigation start to the ready predicate
    return b, page, errors, load_ms


def pct(v, q):
    v = sorted(v); return v[min(len(v) - 1, int(q * (len(v) - 1)))]


def test_roads_on_profile_smooth_uncovered_and_no_cracks(server):
    with sync_playwright() as p:
        b, page, errors, _ = load(p, server)
        r = page.evaluate(CHECKS); b.close()
    assert errors == [], errors
    print("\n#1152 measured", {"onProfile_p99": round(pct(r["onProfile"], 0.99), 4), "onProfile_n": len(r["onProfile"]),
                               "wave_p99": round(pct(r["wave"], 0.99), 4), "wave_n": len(r["wave"]),
                               "covered": r["covered"], "sampled": r["sampled"], "crack": round(r["crack"], 4),
                               "overlap": r["overlap"], "cliff": r["cliff"], "fit": r["fit"]})
    assert r["fit"]["roads"] > 3000 and r["fit"]["cells"] > 0
    assert r["fit"]["loadMs"] >= r["fit"]["ms"] > 0, r["fit"]       # #1189: loadMs holds buildFit and the other profile steps
    counted = len(r["onProfile"])
    assert counted > 0.9 * (counted + r["overlap"] + r["cliff"]), r   # the exclusions stay a small minority
    assert pct(r["onProfile"], 0.99) <= 0.05, pct(r["onProfile"], 0.99)   # AC 7
    assert pct(r["wave"], 0.99) <= 0.10                            # AC 8 (2nd difference over 8 m on the A3)
    assert r["covered"] == 0, f"{r['covered']} of {r['sampled']}"  # AC 9
    assert r["crack"] <= 0.01                                      # AC 10


def test_noprofile_is_the_old_drape(server):
    with sync_playwright() as p:
        b, page, errors, _ = load(p, server, "?noprofile=1")
        fit = page.evaluate("() => window.__mm.roadFit()"); b.close()
    assert errors == [] and fit["cells"] == 0 and fit["noProfile"] and fit["loadMs"] == 0     # AC 11; #1189


# #1247: #1152 AC 9 across the carriageway, but only where the profile yields (0 < profileW < 1): the band beside a 1 m
# patch that CHECKS leaves out. Same exclusions as CHECKS (the no-data cliff, off the terrain grid); no raycasts.
RAMP = """async () => {
  const W = await import('./world.js'), mm = window.__mm, out = { covered: 0, sampled: 0, worst: 0, at: null };
  for (const r of mm.profiled()) {
    const len = W.polylineLength(r.pts), hw = r.w / 2;
    for (let t = 0; t <= len; t += 4) {
      const k = Math.round((r.zpFrom + t) / 4), near = r.zp.slice(Math.max(0, k - 1), k + 2);
      if (near.some((v, i, a) => i && Math.abs(v - a[i - 1]) > 1)) continue;
      const [x, z] = W.pointAtLength(r.pts, t), a = W.pointAtLength(r.pts, Math.min(len, t + 0.5)), dx = a[0] - x, dz = a[1] - z, l = Math.hypot(dx, dz) || 1;
      for (let s = -hw + 0.3; s <= hw - 0.3; s += 1) {
        const px = x - dz / l * s, pz = z + dx / l * s, w = mm.profileW(px, pz);
        if (!(w > 0 && w < 1)) continue;
        const rs = mm.roadSurf(px, pz), fx = (px - mm.gridX0) / 16, fz = (pz - mm.gridZ0) / 16;
        if (rs === -Infinity || fx < 0 || fz < 0 || fx > mm.gridNx || fz > mm.gridNz) continue;
        out.sampled++; const d = mm.terrainAt(px, pz) - rs;
        if (d > 1e-3) { out.covered++; if (d > out.worst) { out.worst = d; out.at = [px, pz]; } }
      }
    }
  }
  return out;
}"""


def test_road_stays_over_the_ground_in_yield_ramps(server):
    with sync_playwright() as p:
        b, page, errors, _ = load(p, server)
        r = page.evaluate(RAMP); b.close()
    assert errors == [], errors
    print("\n#1247 ramp", r)
    assert r["sampled"] > 300, r            # 349 profile stations lie in a ramp (probe 2026-11-27), several samples each
    assert r["covered"] == 0, r


A3 = """() => {   // the midpoint of the longest motorway axis: the A3
  const W = window.__mm.profiled().filter((r) => r.cls === 'motorway');
  let best = null;
  for (const r of W) { let len = 0; for (let i = 1; i < r.pts.length; i++) len += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); if (!best || len > best.len) best = { r, len }; }
  return best ? best.r.pts[Math.floor(best.r.pts.length / 2)] : null;
}"""


def measure(p, server, query):
    b, page, errors, load_ms = load(p, server, query, throttle=4, ctx=PHONE)
    page.click("#startbtn", timeout=180000)
    start = page.evaluate("() => window.__mm.frameMs(120)")
    tris = page.evaluate("() => window.__mm.renderInfo().triangles")
    at = page.evaluate(A3)
    if at:
        page.evaluate("([x, z]) => window.__mm.place(x, z)", at)
    a3 = page.evaluate("() => window.__mm.frameMs(120)")
    fit = page.evaluate("() => window.__mm.roadFit()"); b.close()
    assert errors == [], errors
    return {"load_ms": round(load_ms), "start_ms": round(start, 2), "a3_ms": round(a3, 2), "tris": tris, **fit}


def test_cost_within_budget(server):
    with sync_playwright() as p:
        base, new = measure(p, server, "?noprofile=1"), measure(p, server, "")
    print("\n#1152 cost", {"noprofile": base, "profile": new})
    assert new["triangles"] <= 2_000_000
    # load (#1189): the profile work timed inside the page against the same page's load -- two separate loads on a shared
    # CI runner differed by +8 % .. +41 % for the same code, the fit itself stayed ~11 % (spec 2026-12-08-cost-gate-fit-time).
    # The relative budget is #1152 A10's 15 % (the maintainer dropped the +3 s cap, spec amendment d68073f).
    rest = new["load_ms"] - new["loadMs"]
    assert new["loadMs"] <= 0.15 * rest, f"profile work {round(new['loadMs'])} ms > 15 % of the rest of the load {round(rest)} ms"
    # ...and that rest against the noprofile load, because a regression in profile work loadMs does not time (buildCuts, the
    # deck twins, drawing the fitted cells -- the spec's known gap) grows rest and so *loosens* the budget above. Coarse on
    # purpose: in the two red runs the same code put rest / base at ~1.3 at worst, so this fails on a real regression only.
    assert rest <= 1.5 * base["load_ms"], f"the load outside the timed profile work {round(rest)} ms vs noprofile {round(base['load_ms'])} ms"
    assert new["start_ms"] <= 1.15 * base["start_ms"] and new["a3_ms"] <= 1.15 * base["a3_ms"]
