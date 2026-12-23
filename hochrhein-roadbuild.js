// #2239: the road stage maths, moved verbatim from game.js so Node can build and bake it
import { dropRepeats, ribbonLift, surfFolds, surfTriAt, foldedQuads, gridQuery, nearestOnPolyline, pointAtLength, polylineLength, roadProfileH, dualProfileH, dualClip, markLines, keptRuns, waterSurface, bridgeSurfaceAt } from './world.js';

function resample(pts, step) { const out = [pts[0]]; for (let i = 0; i < pts.length - 1; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[i + 1]; const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / step)); for (let k = 1; k <= n; k++) out.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]); } return out; }

export { resample };

// #2240: the mitred strip's quad expansion -- ribbonData's own last loop, pulled out so the pipeline bake (baked
// markings/discs) and the live build expand the same vertex data into geometry. No closure: pure arrays in, pos/nrm/uv out.
// #2200: written into Float64Arrays sized up front (the same numbers the old pushes made, float64 as before -- the
// pipeline reads them back exactly), not six corner arrays spread per quad
export function stripData(left, right, hl, hr, dist, tileLen) {
  const quads = Math.max(0, left.length - 1), pos = new Float64Array(quads * 18), uv = new Float64Array(quads * 12), nrm = new Float64Array(quads * 18);
  for (let i = 0; i < quads; i++) {
    const o = i * 18, l0 = left[i], r0 = right[i], r1 = right[i + 1], l1 = left[i + 1];
    const ax = l0[0], ay = hl[i], az = l0[1], bx = r0[0], by = hr[i], bz = r0[1], cx = r1[0], cy = hr[i + 1], cz = r1[1], dx = l1[0], dy = hl[i + 1], dz = l1[1];
    pos[o] = ax; pos[o + 1] = ay; pos[o + 2] = az; pos[o + 3] = bx; pos[o + 4] = by; pos[o + 5] = bz; pos[o + 6] = cx; pos[o + 7] = cy; pos[o + 8] = cz;   // A, B, C
    pos[o + 9] = ax; pos[o + 10] = ay; pos[o + 11] = az; pos[o + 12] = cx; pos[o + 13] = cy; pos[o + 14] = cz; pos[o + 15] = dx; pos[o + 16] = dy; pos[o + 17] = dz;   // A, C, D
    for (let k = 1; k < 18; k += 3) nrm[o + k] = 1;
    const u = i * 12, v0 = dist[i] / tileLen, v1 = dist[i + 1] / tileLen;
    uv[u + 1] = v0; uv[u + 2] = 1; uv[u + 3] = v0; uv[u + 4] = 1; uv[u + 5] = v1; uv[u + 7] = v0; uv[u + 8] = 1; uv[u + 9] = v1; uv[u + 11] = v1;
  }
  return { pos, nrm, uv };
}

// #2240 (A2, Task 1): ribbonData's own frame step -- resample, mitre normals, clip (#1231) -- pulled out so the
// pipeline bake can read a road's left/right/dist (and lim) without paying for the edge heights (ribbonHeights
// below), which is where nearly all of ribbonData's cost sits (roadHeightFn -> profileWeight/yieldWeight).
// hFn(p, t) below: t is the arc length of p's vertex along the centre line, undefined for a point inside a quad
// (the lift's probes). clip(p, nx, nz, t) -> { l, r } (#1231): the most the drawn strip reaches either side of p
// (t: its arc length); the surface (userData.surf) stays full width.
export function ribbonFrame(src, hw, resampled, clip = null) {
  const clean = dropRepeats(src), pts = resampled ? resample(clean, 4) : clean;
  const L = pts.length, left = [], right = [], dist = [0], ns = [], scs = []; for (let i = 1; i < L; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  // #2200: the mitre normal in scalars (the same operations in the same order as the old [x, z] pairs, without them)
  for (let i = 0; i < L; i++) {
    const p = pts[i], has0 = i > 0, has1 = i < L - 1;
    const d0x = has0 ? p[0] - pts[i - 1][0] : 0, d0z = has0 ? p[1] - pts[i - 1][1] : 0, d1x = has1 ? pts[i + 1][0] - p[0] : 0, d1z = has1 ? pts[i + 1][1] - p[1] : 0;
    let nx, nzz, sc = hw;
    if (has0 && has1) { const la = Math.hypot(d0x, d0z), ax = -d0z / la, az = d0x / la, lb = Math.hypot(d1x, d1z), bx = -d1z / lb, bz = d1x / lb, sx = ax + bx, sz = az + bz, l = Math.hypot(sx, sz) || 1; nx = sx / l; nzz = sz / l; sc = hw / Math.max(0.35, nx * ax + nzz * az); }
    else { const dx = has0 ? d0x : d1x, dz = has0 ? d0z : d1z, l = Math.hypot(dx, dz); nx = -dz / l; nzz = dx / l; }
    ns.push([nx, nzz]); scs.push(sc); left.push([p[0] - nx * sc, p[1] - nzz * sc]); right.push([p[0] + nx * sc, p[1] + nzz * sc]);
  }
  // #1231: a strip clipped at a paired carriageway is drawn only to its share of the gap (its edges move in along the
  // vertex normal); the heights and the lift below are taken on the drawn strip, so two paired strips meet at one height
  // at the seam. The surface (userData.surf) is the drawn strip extended linearly to the full width; lim is its drawn reach.
  const lim = clip ? { l: [], r: [], ext: [] } : null;
  if (clip) for (let i = 0; i < L; i++) { const p = pts[i], [nx, nz] = ns[i], sc = scs[i], c = clip(p, nx, nz, dist[i]), l = Math.min(sc, c.l * sc / hw), r = Math.min(sc, c.r * sc / hw); left[i] = [p[0] - nx * l, p[1] - nz * l]; right[i] = [p[0] + nx * r, p[1] + nz * r]; lim.l.push(Math.min(hw, c.l)); lim.r.push(Math.min(hw, c.r)); lim.ext.push([l, r, sc]); }
  return { pts, left, right, dist, lim };
}

// #2240 (A2, Task 1): the edge heights at frame's left/right points (ribbonData's own next step) -- almost all of
// ribbonData's cost (hAt -> roadHeightFn -> profileWeight/yieldWeight, and #290's ribbonLift). This is the part A2
// bakes: the frame (above) and the finish (below) stay live, cheap, and unbaked.
export function ribbonHeights(frame, hAt, onTerrain) {
  const { left, right, dist } = frame;
  const hl = left.map((p, i) => hAt(p, dist[i])), hr = right.map((p, i) => hAt(p, dist[i]));
  // on terrain, #290: lift both ends of a quad by the most the ground rises over its drawn triangles anywhere
  // across and along it (a fold between the edges, or the quad's own twist), so the strip stays on top
  if (onTerrain) { const up = ribbonLift(left, right, hl, hr, hAt, 0.5, 1, dist); for (let i = 0; i < left.length; i++) { hl[i] += up[i]; hr[i] += up[i]; } }
  return { hl, hr };
}

// #2240 (A2, Task 1): the lim extension (#1231) and the quad expansion (stripData) -- ribbonData's/markData's own
// return value, built from frame + whichever heights (live or baked) ribbonHeights would have produced.
export function ribbonFinish(frame, hl, hr, hw, tileLen) {
  const { pts, left, right, dist, lim } = frame;
  let shl = hl, shr = hr; if (lim) { shl = []; shr = []; for (let i = 0; i < left.length; i++) { const [l, r, sc] = lim.ext[i], slope = (hr[i] - hl[i]) / (l + r || 1); shl.push(hl[i] - slope * (sc - l)); shr.push(hr[i] + slope * (sc - r)); } }
  const { pos, nrm, uv } = stripData(left, right, hl, hr, dist, tileLen);
  return { pos, nrm, uv, surf: { pts, hw, hl: shl, hr: shr, ...(lim ? { lim: { l: lim.l, r: lim.r } } : {}) }, drawn: lim ? { l: left, r: right, hl, hr } : null };
}

export function makeRoadBuild({ HW, PREP, L, NO_PROFILE, REAL, segDist }) {
  const terrainH = HW.terrain.terrainH;
  const SURF_GRID = HW.surfaces.surfGrid, registerSurface = HW.surfaces.registerSurface, roadSurfH = HW.surfaces.roadSurfH, roadTopH = HW.surfaces.roadTopH;
  const onBridge = HW.bridges.onBridge;
  const ROAD_GRID = HW.roads.roadGrid;
  const { DUAL_PAIRS, DUAL_ENDS, DECK_BESIDE, TAPER_ENDS, drawnHw, ROAD_DECKS, DUAL_DRAWN, seatGenericEnds, seatApproachEnds, fillTlmDecks, profileWeight, rampWeight, yieldBaseH } = PREP;

  function ribbonData(src, hw, y, tileLen = 8, onTerrain = false, hFn = null, clip = null) { // mitred polyline strip, shared vertices at joints; hFn: lay it on another surface
    const hAt = (p, t) => hFn ? hFn(p, t) + y : onTerrain ? terrainH(p[0], p[1]) + y : y;
    const frame = ribbonFrame(src, hw, !!(onTerrain || hFn), clip);
    const { hl, hr } = ribbonHeights(frame, hAt, onTerrain);
    return ribbonFinish(frame, hl, hr, hw, tileLen);
  }
  // #290: a marking laid on the highest drawn road strip under it -- its own road's and any strip overlapping it (a parallel
  // carriageway) -- with every fold of those strips as a vertex, so it never dips under the drawn road between its points
  const MARK_EMPTY = [];
  function markData(run, spec, sf) {
    if (!sf) return ribbonData(run, spec.w / 2, 0.03, spec.dash + spec.gap, true);
    // a strip counts only where it really covers a point of the run -- a road passing a metre away carries no part of this marking
    const strips = new Set([sf]); for (const p of run) for (const { sf: o, i } of gridQuery(SURF_GRID, p[0], p[1], 1)) if (segDist(p[0], p[1], ...o.pts[i], ...o.pts[i + 1]) <= o.hw) strips.add(o);
    let line = run; for (const s of strips) line = surfFolds(s, line);
    // past the end of every strip (an outer bend's mitre reaches further than the road's half width) there is no drawn road: the terrain carries it
    // #2234: SURF_GRID already knows which segments can be nearest a point (padded by hw + 1), so surfTriAt need not scan every segment of a strip
    const h = (p) => {
      const near = new Map(); for (const { sf: o, i } of gridQuery(SURF_GRID, p[0], p[1], 1)) (near.get(o) ?? near.set(o, []).get(o)).push(i);
      let y = -Infinity; for (const s of strips) { const c = near.get(s); const v = surfTriAt(s, p[0], p[1], c ? c.sort((a, b) => a - b) : MARK_EMPTY); if (v !== null && v > y) y = v; }
      return y > -Infinity ? y : terrainH(p[0], p[1]);
    };
    return ribbonData(line, spec.w / 2, 0.03, spec.dash + spec.gap, false, h);
  }
  // #1152: a profiled road's height at p, blended to the draped terrain in yield zones. The station is ribbonGeo's own arc
  // length where it has one: a nearest-point search snaps a hairpin ramp's edge points to the branch coming back beside it
  // (8.5 m out on the A3 slip road w25015881), where the strip's station is unambiguous.
  // #1231: a paired carriageway's height is the shared crossfall (dualProfileH), off its axis by the point's distance to it
  // #1247: the yield blend goes to the ground before the fit (unfittedH): road − fitted ground = w·sag ≥ 0
  function roadHeightFn(r) { const pts = dropRepeats(r.pts), mates = DUAL_PAIRS.get(r); return (p, t) => { const n = t === undefined ? nearestOnPolyline(pts, p[0], p[1]) : null, s = n ? n.t : t, w = Math.max(profileWeight(p[0], p[1]), rampWeight(r, s)); let y = roadProfileH(r, s); if (mates) { const c = n ? null : pointAtLength(pts, s); y = dualProfileH(r, mates, p[0], p[1], s, n ? n.d : Math.hypot(p[0] - c[0], p[1] - c[1]), DUAL_ENDS); } return w >= 1 ? y : w * y + (1 - w) * yieldBaseH(p[0], p[1]); }; }
  const dualClipFn = (r) => { const mates = DUAL_PAIRS.get(r) || DECK_BESIDE.get(r) ? [...(DUAL_PAIRS.get(r) ?? []), ...(DECK_BESIDE.get(r) ?? [])] : null; return mates ? (p, nx, nz) => dualClip(r, mates, p[0], p[1], nx, nz) : null; };
  // the drawn reach: a paired carriageway's share of the gap and (#1231) a tapered way's narrowing, whichever is less
  const roadClipFn = (r) => { const dual = onProfile(r) ? dualClipFn(r) : null, taper = TAPER_ENDS.has(r); if (!dual && !taper) return null;
    return (p, nx, nz, t) => { const c = dual ? dual(p, nx, nz) : { l: Infinity, r: Infinity }, h = taper ? drawnHw(r, t) : Infinity; return { l: Math.min(c.l, h), r: Math.min(c.r, h) }; }; };
  const onProfile = (r) => !!r.zp && !!L && !NO_PROFILE;
  // #1044: no end cap or junction disc where a bank road meets a road deck over a road cut: its hw + 0.3 radius reaches back under the deck,
  // and its coarse rings, draped from the bank down into the trough, stood as road-grey spikes beside the lower road (and lifted the car)
  // #1327: the same for every generic road deck end (the A3 near Stein): half the disc dropped ~6 m to the slope as a grey slab on the hill
  const overCut = (p) => ROAD_DECKS.some((b) => [b.r.pts[0], b.r.pts[b.r.pts.length - 1]].some((e) => Math.hypot(p[0] - e[0], p[1] - e[1]) <= 0.5));
  // #1231: the pipeline sizes a junction disc on the widest way there; a way that narrows at that node counts with its end width
  function junctionR(x, z, r0) {
    let hw = -Infinity; for (const { r, i } of gridQuery(ROAD_GRID, x, z, 1)) { if (r.bridge || segDist(x, z, ...r.pts[i], ...r.pts[i + 1]) > 0.5) continue;
      const n = r.pts.length, end = Math.hypot(x - r.pts[0][0], z - r.pts[0][1]) <= 0.5 ? 0 : Math.hypot(x - r.pts[n - 1][0], z - r.pts[n - 1][1]) <= 0.5 ? polylineLength(r.pts) : null;
      hw = Math.max(hw, end === null ? r.w / 2 : drawnHw(r, end)); }
    return hw > -Infinity ? Math.min(r0, hw + 0.3) : r0;
  }
  // a node where only bridge ways meet (the Fridolinsbruecke's stone-chain piece joints, deck 7-15 m over the Rhine) has no land road
  // to size or seat a disc: it fell back to r0 and stood as a grey disc on the water. Not overCut: that only knows generic decks
  const bridgeOnlyNode = (x, z) => { let bridge = false; for (const { r, i } of gridQuery(ROAD_GRID, x, z, 1)) { if (segDist(x, z, ...r.pts[i], ...r.pts[i + 1]) > 0.5) continue; if (!r.bridge) return false; bridge = true; } return bridge; };
  // #530: a junction disc that touches no old road goes with the new roads
  const oldRoadNear = (x, z, r) => [...gridQuery(ROAD_GRID, x, z, r + 0.5)].some(({ r: o, i }) => !o.modern && segDist(x, z, ...o.pts[i], ...o.pts[i + 1]) <= o.w / 2 + r + 0.5);
  const discY = (vx, vz, y) => Math.max(terrainH(vx, vz) + y, roadSurfH(vx, vz) + 0.01);
  // #2200: the drawn lines whose edge heights the road bake carries (roadbake.js rails/bounds) -- each is
  // ribbonData(pts, hw, y, tileLen, lift, h) split so the heights can come baked. rail: a railway line (bridges stage),
  // 0.03 m over the higher of the terrain and the road surface, lifted (#290); boundary: a Gemeinde boundary (#48, river
  // stage), 0.25 m over the ground, the road or the water, not lifted
  const boundaryY = (x, z) => Math.max(terrainH(x, z), roadSurfH(x, z), waterSurface(HW.water.riverDist(x, z), L && REAL ? HW.water.index.levelAt(x, z) : 0) ?? -Infinity) + 0.25;
  const LINES = {
    rail: { hw: 2.5, y: 0.03, tileLen: 4, lift: true, h: (p) => Math.max(terrainH(p[0], p[1]), roadSurfH(p[0], p[1])) },
    boundary: { hw: 0.75, y: 0, tileLen: 4, lift: false, h: (p) => boundaryY(p[0], p[1]) },
  };
  const lineFrame = (kind, pts) => ribbonFrame(pts, LINES[kind].hw, true, null);
  function lineHeightsOf(kind, frame) { const spec = LINES[kind]; return ribbonHeights(frame, (p) => spec.h(p) + spec.y, spec.lift); }
  /** { hl, hr } of a kind's line over pts, computed live -- what the pipeline bakes */
  function lineHeights(kind, pts) { return lineHeightsOf(kind, lineFrame(kind, pts)); }
  // baked: a { n, hl, hr } record (roadbake.js) or null; one whose n is not this frame's sample count (OSM drift) builds live
  function lineData(kind, pts, baked = null) {
    const spec = LINES[kind], frame = lineFrame(kind, pts), rec = baked && baked.n === frame.left.length ? baked : null, { hl, hr } = rec ?? lineHeightsOf(kind, frame);
    return { data: ribbonFinish(frame, hl, hr, spec.hw, spec.tileLen), live: !rec };
  }

  // #2302 + #2314: emit(r, d) draws the ribbon (game.js) before the surface is registered, as ribbon() did
  // #2240 (A2, Task 1): heightsFor(r, roadIndex, frame) -> { hl, hr } | null -- the baked edge heights for this
  // road (roadIndex: this road's index among the roads buildRoadSurfaces actually emits, in iteration order), or
  // null to compute them live (ribbonHeights). A missing/stale/undecodable bake passes heightsFor = null entirely;
  // a per-road mismatch (wrong sample count) is heightsFor's own job to catch -- it returns null for that road.
  function buildRoadSurfaces(ROADS, emit, heightsFor = null) { const ROAD_SURF = new Map(); let roadIndex = 0;
    for (const r of ROADS) if (!(L && r.bridge)) {
      const hw = r.w / 2, y = 0.04, tileLen = r.tex === 'motorway' ? 12 : 8, hFn = onProfile(r) ? roadHeightFn(r) : null;
      const frame = ribbonFrame(r.pts, hw, true, roadClipFn(r));
      const baked = heightsFor ? heightsFor(r, roadIndex, frame) : null;
      const { hl, hr } = baked ?? ribbonHeights(frame, (p, t) => hFn ? hFn(p, t) + y : terrainH(p[0], p[1]) + y, true);
      const d = ribbonFinish(frame, hl, hr, hw, tileLen);
      emit(r, d);
      if (d.drawn) DUAL_DRAWN.set(r.id, d.drawn); const sf = d.surf; sf.modern = !!r.modern; sf.folds = foldedQuads(frame.pts, frame.left, frame.right, hl, hr); ROAD_SURF.set(r, registerSurface(sf));
      roadIndex++;
    }
    return ROAD_SURF; }
  // #227: the ribbons exist now, so a generic deck end can be seated on the surface the car drives on (the decks below are drawn after this)
  function seatDecks() { if (L) { seatGenericEnds(roadTopH); seatApproachEnds(roadTopH); fillTlmDecks(ROAD_DECKS, roadTopH); } }
  // #2318-2325: keys in first-seen order, also all-buried ones (same material/mesh order as today)
  function markingRuns(ROADS, ROAD_SURF) { const keys = [], seen = new Set(), runs = [];
    const buried = ([x, z]) => { const ob = onBridge(x, z, 1e4); return !!ob && !!ob.b.approach; };   // #290: an abutment (#78) buries its bank road
    for (const r of ROADS) if (!r.bridge) for (const { pts, spec } of markLines(r, roadClipFn(r))) {
      const key = spec.color + spec.dash + spec.gap; if (!seen.has(key)) { seen.add(key); keys.push({ key, spec }); }
      const sf = ROAD_SURF.get(r);
      for (const run of keptRuns(resample(dropRepeats(pts), 4), (p) => !buried(p))) runs.push({ key, modern: !!r.modern, data: markData(run, spec, sf) }); }
    return { keys, runs }; }
  // { x, z, r, modern } in build order
  function endDiscs(ROADS) { const out = []; if (L) for (const r of ROADS) if (!r.bridge) { const len = polylineLength(r.pts); for (const [p, t] of [[r.pts[0], 0], [r.pts[r.pts.length - 1], len]]) if (!overCut(p)) out.push({ x: p[0], z: p[1], r: drawnHw(r, t) + 0.3, modern: !!r.modern }); } return out; }
  function junctionDiscs() { const out = []; if (L) for (const [x, z, r0] of L.junctions) if (!overCut([x, z]) && !bridgeOnlyNode(x, z)) { const r = junctionR(x, z, r0); out.push({ x, z, r, modern: !oldRoadNear(x, z, r) }); } return out; }

  // the height a street-name decal lies at: 0.09 m over the ground, but a bridge way (the Fridolinsbruecke) over its deck surface -- on the ground it lay on the riverbed under the deck
  function nameDecalY(r, x, z) { const ob = r.bridge ? onBridge(x, z, 1e4) : null; return (ob && ob.osm && !ob.fill ? bridgeSurfaceAt(ob.b, ob.t) : terrainH(x, z)) + 0.09; }

  return { nameDecalY, ribbonData, markData, discY, boundaryY, lineHeights, lineData, roadHeightFn, dualClipFn, roadClipFn, onProfile, buildRoadSurfaces, seatDecks, markingRuns, endDiscs, junctionDiscs };
}
