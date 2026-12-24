// #2211: the terrain patches' inputs and run, moved verbatim from game.js (C2) so Node can bake them; every input is an argument (C1)
import { terrainPatches } from './terrainpatch.js';
import { makeGrid, gridAddSegment, gridQuery, fineCells, fineWeight, cellHeights, smoothedGround, FINE_BANK, TLM_FINE, polylineLength, nearestOnPolyline, polylineBox, outsideBox, bridgeSurfaceAt, bridgeChain, bankTop, seatEnd, END_SEAT, DECK_OFFSET, deckLine, cutPolyline, pointAtLength, cutFlat, cutFloorTarget, TLM_RAIL_TOP, tlmProfile, embankAt, EMBANK, tlmUnderAt, tlmFloorTarget, armReach, budgetRunOut, cutNetwork, roadwayGround, armTail, tlmNoCut, cutFloorAt, cutBounds, settleCut, armSpan, roadBounds, dropEdgeCaps, gradeCutAt, GRADE_BAND, dropRepeats, roadProfileH, PROFILE_STEP, dualPartners, dualEnds, deckTwins, taperEnds, taperHalfWidth, FIT, fitMargin, roadFitAt, yieldWeight, yieldIndex, patchH, splitFlip, UNDERPASS } from './world.js';
import { isBodenacker6, bodenackerLayout, bodenackerHouse } from './bodenacker6.js';
import { caveCuts, portalS } from './hideout.js';
import { terrainPads } from './stairhall.js';

// #102 / #201: the hideout's cuts (hideout.js: T1, the rooms and corridors of the cave system) ride the same patch machinery,
// from their own array: CUTS stays rail-only for __mm.crossings and the #119 walls. Built on the measured terrain only -- the
// made-up hills have no Hübel.
export function makeHide({ L, REAL, REGION, meshH, found }) {
  return L && REAL && REGION.id === 'hochrhein' ? { ...caveCuts(meshH), portal: portalS(meshH), found, walls: 0, lamps: 0, lidTris: 0, floorTris: 0, lidCells: new Set(), floor: null, ring: {}, rooms: null, lights: [] } : null;
}

// #2200: fine = { get(call, key), record(call, key, p) } (both optional): get answers a fine cell from the fine bake (terrainbake.js
// decodeFineBake) instead of drawing it, record sees every fine cell as it is set (the pipeline's bake_terrain.mjs)
export function prepareTerrainInputs({ HW, L, REAL, ROADS, NO_PROFILE, HIDE, clamp, segDist, fine = null }) {
  const HT = HW.terrain, HB = HW.bridges, HR = HW.roads;
  const TGRID = HT.grid, CUT_N = HT.CUT_N, CUT_CELLS = HT.cutCells, CUT_BASE = HT.cutBase, CUT_FLIPS = HT.cutFlips, FIT_N = HT.FIT_N, FIT_CELLS = HT.fitCells;
  const terrainH = HT.terrainH, meshH = HT.meshH, baseH = HT.baseH, unfittedH = HT.unfittedH;
  const OSM_BRIDGES = HB.osm, RAIL_DECKS = HB.railDecks, BRIDGE_GRID = HB.grid, ROAD_GRID = HR.roadGrid;

  HR.addRoads(ROADS);
  if (L) for (const r of L.bridges) {
    const len = polylineLength(r.pts), kind = L.anchors.landmarks.holzbruecke && nearestOnPolyline(r.pts, L.anchors.landmarks.holzbruecke.x, L.anchors.landmarks.holzbruecke.z).d < 15 ? 'wood'
      : L.anchors.landmarks.fridolinsbruecke && nearestOnPolyline(r.pts, L.anchors.landmarks.fridolinsbruecke.x, L.anchors.landmarks.fridolinsbruecke.z).d < 15 ? 'stone' : 'generic';
    // the two hero bridges use the hand models' deck widths, so physics and visuals agree
    const b = { r, len, hw: kind === 'wood' ? 2.6 : kind === 'stone' ? 4.2 : r.w / 2, kind, h0: 0, h1: 0, modern: !!r.modern, ...(r.tlm ? { tlmSamples: r.tlm, under: r.tlmUnder ?? [] } : {}) }; OSM_BRIDGES.push(b);   // #530: modern = not there in 1952
    for (let i = 0; i < r.pts.length - 1; i++) gridAddSegment(BRIDGE_GRID, ...r.pts[i], ...r.pts[i + 1], b.hw * 2, b);
  }
  // #76: OSM railway bridges become rail decks -- ground from above like a road bridge (onBridge), nothing to a car underneath
  if (L) for (const rb of L.railBridges) {
    const b = { r: { pts: rb.pts, w: 5.5 }, len: polylineLength(rb.pts), hw: 2.75, kind: 'rail', layer: rb.layer, h0: 0, h1: 0, ...(rb.tlm ? { tlmSamples: rb.tlm.map(([t, y]) => [t, y - TLM_RAIL_TOP]), under: rb.tlmUnder ?? [] } : {}) };   // #1196: measured heights; the sample is the top of the rail
    OSM_BRIDGES.push(b); RAIL_DECKS.push(b);
    for (let i = 0; i < rb.pts.length - 1; i++) gridAddSegment(BRIDGE_GRID, ...rb.pts[i], ...rb.pts[i + 1], b.hw * 2, b);
  }
  // #78: a hero piece grows along same-named generic bridge pieces sharing an endpoint (the Fridolinsbrücke is four OSM ways); rail decks (#76) never join.
  // The grid entries keep the old, wider hw -- it is only the broad phase.
  for (const kind of ['wood', 'stone']) { const seed = OSM_BRIDGES.findIndex(b => b.kind === kind); if (seed < 0) continue; for (const i of bridgeChain(OSM_BRIDGES.map(b => ({ name: b.r.n, kind: b.kind, pts: b.r.pts })), seed)) if (OSM_BRIDGES[i].kind === 'generic') Object.assign(OSM_BRIDGES[i], { kind, hw: kind === 'wood' ? 2.6 : 4.2 }); }
  // #1044: the road decks that can get an underpass -- generic only (the hero chains above and the stone abutments never do)
  const ROAD_CUTS = [], ROAD_GUARDS = [], ROAD_DECKS = OSM_BRIDGES.filter((b) => b.kind === 'generic' && !b.approach);
  // end heights need terrainH (REAL is parsed above); filled before anything calls groundH
  let STONE_AXIS = null;   // #78: the stone chain's deck line, bank point -> bank point, once the chain is a two-bank crossing
  // #78: roads (no bridges, none in skip) with an endpoint within 0.5 m of p, each oriented away from p
  // #2200: the candidates come from a 1 m grid of the road ends (rebuilt if ROADS grows), in ROADS order, so the result is the full scan's
  const ENDS = new Map(); let ENDS_FOR = -1;
  const endCell = (x, z) => Math.floor(x) + ',' + Math.floor(z);
  function endIndex() {
    if (ENDS_FOR === ROADS.length) return ENDS;
    ENDS.clear(); ENDS_FOR = ROADS.length;
    ROADS.forEach((r, k) => { for (const q of [r.pts[0], r.pts[r.pts.length - 1]]) { const c = endCell(q[0], q[1]); let a = ENDS.get(c); if (!a) ENDS.set(c, a = []); if (a[a.length - 1] !== k) a.push(k); } });
    return ENDS;
  }
  function roadsNear(p) {
    const idx = endIndex(), ks = [], cx = Math.floor(p[0]), cz = Math.floor(p[1]);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) { const a = idx.get(i + ',' + j); if (a) for (const k of a) ks.push(k); }
    if (ks.length > 1) ks.sort((a, b) => a - b);
    return ks.filter((k, n) => n === 0 || k !== ks[n - 1]).map((k) => ROADS[k]);
  }
  const roadsFrom = (p, skip) => { const out = []; for (const r of roadsNear(p)) { if (r.bridge || skip.has(r)) continue; const a = r.pts[0], e = r.pts[r.pts.length - 1]; if (Math.hypot(a[0] - p[0], a[1] - p[1]) <= 0.5) out.push({ r, pts: r.pts }); else if (Math.hypot(e[0] - p[0], e[1] - p[1]) <= 0.5) out.push({ r, pts: [...r.pts].reverse() }); } return out; };
  const sampleH = (pts, step = 1, h = terrainH) => { const n = Math.floor(polylineLength(pts) / step), hs = []; for (let k = 0; k <= n; k++) { const q = cutPolyline(pts, k * step), [x, z] = q[q.length - 1]; hs.push(h(x, z)); } return hs; };
  // #78: height of the bank an open end sits under: the mean over its roads of the terrain at the bank top, walking on (first continuation) up to 60 m
  function bankHeight(ends) { const tops = []; for (const p of ends) for (const first of roadsFrom(p, new Set())) { let pts = first.pts; const seen = new Set([first.r]); while (polylineLength(pts) < 60) { const on = roadsFrom(pts[pts.length - 1], seen)[0]; if (!on) break; seen.add(on.r); pts = [...pts, ...on.pts.slice(1)]; } const hs = sampleH(cutPolyline(pts, 60)); tops.push(hs[bankTop(hs)]); } return tops.length ? tops.reduce((s, h) => s + h, 0) / tops.length : null; }
  // #78: arc length where the terrain along pts first reaches h (1 m samples, linear between), null if it does not within maxS
  function reachAt(pts, h, maxS) { const hs = sampleH(cutPolyline(pts, maxS + 1)); for (let k = 0; k < hs.length; k++) if (hs[k] >= h) return k === 0 ? 0 : k - 1 + (h - hs[k - 1]) / (hs[k] - hs[k - 1]); return null; }
  // #78: the abutments that carry the deck up a bank -- breadth-first from the bank's open ends, so every road is claimed from the end
  // nearest the bridge, each covered up to where its terrain reaches H and at most 60 m on. A road that falls away is no approach.
  function approachPieces(ends, H, seen) {
    const out = []; let q = ends.map(p => ({ p, acc: 0 }));
    while (q.length) { const next = []; for (const { p, acc } of q) for (const { r, pts } of roadsFrom(p, seen)) { seen.add(r);
        const len = polylineLength(pts), s = reachAt(pts, H, 60 - acc), far = pts[pts.length - 1];
        if (s === null && terrainH(far[0], far[1]) <= terrainH(pts[0][0], pts[0][1])) continue;
        const cut = s === null ? Math.min(len, 60 - acc) : s, q2 = cutPolyline(pts, cut), tip = q2[q2.length - 1], joint = s === null && cut >= len;
        if (cut >= 0.5) out.push({ r, pts: q2, h1: s !== null || joint ? H : terrainH(tip[0], tip[1]), joint });
        if (joint) next.push({ p: far, acc: acc + len }); }
      q = next; }
    return out;
  }
  function addApproach({ r, pts, h1, joint }, H, modern = false) { const b = { r: { ...r, pts }, len: polylineLength(pts), hw: Math.max(4.2, r.w / 2), kind: 'stone', approach: true, modern, h0: H, h1, fade0: false, ...(joint ? { fade1: false } : { open1: true }) }; OSM_BRIDGES.push(b); for (let i = 0; i < pts.length - 1; i++) gridAddSegment(BRIDGE_GRID, ...pts[i], ...pts[i + 1], b.hw * 2, b); }
  // #78: the stone chain gets one straight deck line between its two bank tops, plus flat abutments over the bank-climbing approach roads
  function buildStoneChain() {
    const chain = OSM_BRIDGES.filter(b => b.kind === 'stone' && !b.approach), end = (b, k) => k ? b.r.pts[b.r.pts.length - 1] : b.r.pts[0], near = (p, q, d) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= d;
    const opens = []; for (const b of chain) for (const k of [0, 1]) { const p = end(b, k); if (chain.some(o => o !== b && [0, 1].some(j => near(end(o, j), p, 0.5)))) b['fade' + k] = false; else opens.push({ b, k, p }); }
    const banks = []; for (const { p } of opens) { const bk = banks.find(k => k.some(q => near(q, p, 15))); if (bk) bk.push(p); else banks.push([p]); }
    if (banks.length !== 2) return;   // not a two-bank crossing: keep the endpoint heights
    banks.sort((A, B) => A[0][0] - B[0][0]);
    const mid = (k) => [k.reduce((s, p) => s + p[0], 0) / k.length, k.reduce((s, p) => s + p[1], 0) / k.length];
    // #259: patch the banks first, so their tops (H), the abutments and the roads draped there sit on the measured ground
    addFineCentres(banks.map(mid).map(([x, z]) => ({ x, z, ...FINE_BANK })), 16);
    const H = banks.map(k => bankHeight(k) ?? terrainH(k[0][0], k[0][1]));
    STONE_AXIS = { a: mid(banks[0]), ha: H[0], e: mid(banks[1]), he: H[1] };
    for (const b of chain) for (const k of [0, 1]) b['h' + k] = deckLine(STONE_AXIS.a, H[0], STONE_AXIS.e, H[1], ...end(b, k));
    const seen = new Set(); banks.forEach((k, i) => { for (const ap of approachPieces(k, H[i], seen)) addApproach(ap, H[i], chain.some(c => c.modern)); });   // #530: an abutment goes with its bridge
    for (const o of opens) if (OSM_BRIDGES.some(x => x.approach && near(x.r.pts[0], o.p, 0.5))) o.b['fade' + o.k] = false;   // an end that continues as an abutment is a joint too
  }
  // #227: a generic deck end takes the lowest bank top its continuing roads reach within END_SEAT.reach m (seatEnd); an end joined only
  // to another bridge piece has no continuing road and keeps its height. The broad-phase grid gets the fill run past a lifted end.
  // `surf` is the surface the bank top is read from: the bare terrain while the world is still being laid out, the ground the car
  // actually drives on (roadTopH) once the road ribbons exist -- seating a metre below those leaves the bank climbing past the end.
  function seatGenericEnds(surf = terrainH) {
    for (const b of OSM_BRIDGES) { if (b.kind !== 'generic' || b.approach || b.tlm) continue;   // #1196: a TLM deck keeps the heights fillTlmDecks gave it
      for (const k of [0, 1]) { const p = b.r.pts, end = k ? p[p.length - 1] : p[0], prev = k ? p[p.length - 2] : p[1];
        const roads = roadsFrom(end, new Set()); if (!roads.length) continue;
        const seat = roads.map(({ pts }) => seatEnd(sampleH(cutPolyline(pts, END_SEAT.reach), 1, surf))).reduce((a, s) => s.h < a.h ? s : a);
        b['seat' + k] = seat.reach > 0; b['reach' + k] = seat.reach;
        b['h' + k] = seat.h - (b['seat' + k] ? DECK_OFFSET : 0);   // the deck line; bridgeSurfaceAt puts the driven surface back on the bank top
        if (seat.reach > b.hw) { const d = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1, ux = (end[0] - prev[0]) / d, uz = (end[1] - prev[1]) / d;
          gridAddSegment(BRIDGE_GRID, end[0], end[1], end[0] + ux * seat.reach, end[1] + uz * seat.reach, b.hw * 2, b); } } }
    shareTwinEnds();
  }
  // #1328: after the bank roads are matched (matchTwinDecks) the two decks of an unmeasured twin pair still stand up to 0.3 m apart: each seat reads the
  // bank surface under its own end, and the decks' ends lie metres apart along the carriageway, so one plan point sits at different stations of the two
  // linear profiles. The four end surfaces are fitted by one line over the distance along the first deck's axis, and both decks take it.
  function shareTwinEnds() {
    const done = new Set(), end = (b, k) => k ? b.r.pts[b.r.pts.length - 1] : b.r.pts[0], top = (b, k) => b['h' + k] + DECK_OFFSET;   // the interior surface: a deck end that is not seated fades down to its deck line, so the ends' own surfaces would mix 0 and 0.3 m
    for (const [d, os] of DECK_TWINS) for (const o of os) { if (d.tlm || !o.bridge || o.tlm || done.has(o)) continue;
      const a = OSM_BRIDGES.find((b) => b.r === d), c = OSM_BRIDGES.find((b) => b.r === o); if (!a || !c) continue;
      const [a0, a1] = [end(a, 0), end(a, 1)], len = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]); if (!len) continue;
      const u = (p) => ((p[0] - a0[0]) * (a1[0] - a0[0]) + (p[1] - a0[1]) * (a1[1] - a0[1])) / len, ends = [[a, 0], [a, 1], [c, 0], [c, 1]], us = ends.map(([b, k]) => u(end(b, k))), ys = ends.map(([b, k]) => top(b, k));
      const mu = us.reduce((m, v) => m + v, 0) / 4, my = ys.reduce((m, v) => m + v, 0) / 4, vu = us.reduce((m, v) => m + (v - mu) ** 2, 0); if (vu < 1) continue;
      const slope = us.reduce((m, v, i) => m + (v - mu) * (ys[i] - my), 0) / vu;
      ends.forEach(([b, k], i) => { b['h' + k] = my + slope * (us[i] - mu) - DECK_OFFSET; });
      done.add(d); }
  }
  // #1283: an approach's open end stops where the bare terrain reaches the bank top, but the car drives on the road ribbons there, which can lie
  // above it (the Stein junction: 14.72 m dip in a 14.95 -> 15.3 m run). Once the ribbons exist, seat the end on the surface the car drives on, like seatGenericEnds.
  function seatApproachEnds(surf) {
    for (const b of OSM_BRIDGES) { if (!b.approach || !b.open1) continue;
      const p = b.r.pts, tip = p[p.length - 1]; b.h1 = surf(tip[0], tip[1]) - DECK_OFFSET; b.seat1 = true; }
  }
  // #1196: a deck with swissTLM3D samples gets a height profile pinned to the surface it joins at each end: a switch end takes that
  // deck's surface, a road deck end `surf` at the end point (terrainH while laying out, roadTopH once the ribbons exist; a joint to another bridge piece keeps its end sample).
  // #1202: a rail end keeps its measured sample -- the bare-earth DTM under it is the gap under the bridge, 1-3 m below the rail; embankFill raises the ground to it
  // Hero chains (wood/stone, approaches) never carry samples. Without samples a deck is left as it was.
  function fillTlmDecks(decks, surf) {
    for (const b of decks) { if (!b.tlmSamples || b.kind === 'wood' || b.kind === 'stone' || b.approach) continue;
      const p = b.r.pts, end = (k) => k ? p[p.length - 1] : p[0], joint = (k) => b.kind === 'generic' && !roadsFrom(end(k), new Set()).length,   // joined only to another bridge piece: no bank road to meet, the ground below may be a gorge
        at = (k) => { const sw = b.kind === 'rail' ? switchUnder(b, ...end(k)) : null; return sw ? bridgeSurfaceAt(sw.o, sw.t) : b.kind === 'rail' || joint(k) || b.lift?.[k] ? b.tlmSamples[k ? b.tlmSamples.length - 1 : 0][1] : surf(...end(k)); };
      b.h0 = at(0); b.h1 = at(1); b.prof = tlmProfile(b.tlmSamples, b.len, b.h0, b.h1); b.tlmJoint = [joint(0), joint(1)]; b.tlm = true; }
  }
  // #1196: a TLM rail deck's ends lie on the measured embankment, not the 16 m mesh: one fine centre per end (ends closer than 4 m share one),
  // so fillTlmDecks reads the ground the 1 m patches draw. Built before the deck ends are read.
  function railEndCentres() {
    const out = [];
    for (const b of OSM_BRIDGES) { if (b.kind !== 'rail' || !b.tlmSamples) continue;
      for (const p of [b.r.pts[0], b.r.pts[b.r.pts.length - 1]]) if (!out.some((c) => Math.hypot(c.x - p[0], c.z - p[1]) < 4)) out.push({ x: p[0], z: p[1], inner: TLM_FINE.inner, outer: TLM_FINE.outer }); }
    return out;
  }
  // #1202: the TLM rail decks, filled before the fine patches are drawn, so patchGround can raise their embankment (embankFill)
  const EMBANK_DECKS = [];
  function fillBridgeHeights() { for (const b of OSM_BRIDGES) { const p = b.r.pts; b.h0 = terrainH(p[0][0], p[0][1]); b.h1 = terrainH(p[p.length - 1][0], p[p.length - 1][1]); } seatGenericEnds(); seatSwitchEnds(); fillTlmDecks(RAIL_DECKS, terrainH); EMBANK_DECKS.push(...RAIL_DECKS.filter((b) => b.tlm).map((b) => ({ b: { pts: b.r.pts, len: b.len, hw: b.hw, prof: b.prof }, box: deckBox(b, EMBANK_REACH) }))); addFineCentres(railEndCentres(), TLM_FINE.r); fillTlmDecks(OSM_BRIDGES, terrainH); buildStoneChain(); }
  // #1202: the embankment under and around the TLM rail decks (embankAt), never on a road or its trough (face + wall). Along a cut arm's
  // span the arm's walls retain it: it starts where the arm's lowering ends (lat), inside the wall, as the cut's own patches do. Beside any
  // other road it falls from `ground` at the trough's edge at EMBANK.fall, so no bare face opens. ARMS is empty until buildCuts, which
  // draws every fine cell again once they exist.
  const EMBANK_REACH = 20;
  function deckBox(b, m) { const xs = b.r.pts.map((p) => p[0]), zs = b.r.pts.map((p) => p[1]); return [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m]; }
  // #2200: a point reads only the decks (and fine centres, fineAt) whose box covers its INDEX_CELL cell, in array order; the index is rebuilt
  // when its array has grown (both only ever grow)
  const INDEX_CELL = 32, indexCell = (v) => Math.floor(v / INDEX_CELL), indexKey = (i, j) => (i + 32768) * 65536 + (j + 32768);
  function boxIndex(items, boxOf) {
    const m = new Map();
    items.forEach((it, k) => { const [x0, z0, x1, z1] = boxOf(it); for (let i = indexCell(x0); i <= indexCell(x1); i++) for (let j = indexCell(z0); j <= indexCell(z1); j++) { const key = indexKey(i, j); let a = m.get(key); if (!a) m.set(key, a = []); a.push(it); } });
    return { m, n: items.length };
  }
  let EMBANK_IDX = null;
  const embankDecksAt = (x, z) => { if (!EMBANK_IDX || EMBANK_IDX.n !== EMBANK_DECKS.length) EMBANK_IDX = boxIndex(EMBANK_DECKS, (d) => d.box); return EMBANK_IDX.m.get(indexKey(indexCell(x), indexCell(z))); };
  function embankFill(x, z, ground) {
    let f = -Infinity;
    const decks = embankDecksAt(x, z); if (!decks) return f;
    for (const { b, box } of decks) if (x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3]) f = Math.max(f, embankAt(b, x, z));
    if (f === -Infinity) return f;
    const arms = new Map();   // #1234: a road's walled arm once per point, not once per segment the grid returns
    // #2200: the grid's cells read in place (no Set): a segment in two cells is tested twice, which changes nothing -- any hit returns
    // -Infinity and the rest only take a minimum
    const c = ROAD_GRID.cell, R = 16;
    for (let gi = Math.floor((x - R) / c); gi <= Math.floor((x + R) / c); gi++) for (let gj = Math.floor((z - R) / c); gj <= Math.floor((z + R) / c); gj++) {
      const items = ROAD_GRID.m.get(gi + ',' + gj); if (!items) continue;
      for (const { r, i } of items) { if (r.bridge) continue;
        const pa = r.pts[i], pb = r.pts[i + 1], d = segDist(x, z, pa[0], pa[1], pb[0], pb[1]);
        if (!arms.has(r)) arms.set(r, walledArm(r, x, z));
        const arm = arms.get(r); if (arm) { if (d < arm.lat) return -Infinity; continue; }
        const off = d - (r.w / 2 + UNDERPASS.margin + UNDERPASS.wall); if (off < 0) return -Infinity;
        f = Math.min(f, ground + off * EMBANK.fall); } }
    return f;
  }
  // the cut arm on road r whose span (ramps and tails) reaches the point's foot on r, if any
  // #1234: ARMS by road, rebuilt when buildCuts has added arms (ARMS only grows), in ARMS order so find picks the same arm
  const ARMS_BY_ROAD = new Map(); let ARMS_INDEXED = -1;
  function armsOf(r) {
    if (ARMS_INDEXED !== ARMS.length) { ARMS_BY_ROAD.clear(); for (const a of ARMS) { if (!ARMS_BY_ROAD.has(a.road)) ARMS_BY_ROAD.set(a.road, []); ARMS_BY_ROAD.get(a.road).push(a); } ARMS_INDEXED = ARMS.length; }
    return ARMS_BY_ROAD.get(r) || [];
  }
  const walledArm = (r, x, z) => armsOf(r).find((a) => { const t = nearestOnPolyline(a.pts, x, z).t, [t0, t1] = armSpan(a); return t >= t0 && t <= t1; });

  // #42: inside a grade's band (the track fan over the Südspange cutting) a deck end lying on another deck is a switch: it
  // takes that deck's surface, not the ground's, so the fan is one level slab (two passes for a switch on a switch)
  const inGradeBand = (x, z) => !!L && L.grades.some((g) => nearestOnPolyline(g.pts, x, z).d < g.hw + GRADE_BAND);
  function switchUnder(deck, x, z) {
    if (!inGradeBand(x, z)) return null;
    for (const o of RAIL_DECKS) { if (o === deck) continue; const n = nearestOnPolyline(o.r.pts, x, z); if (n.d < 0.5) return { o, t: n.t }; }
    return null;
  }
  function seatSwitchEnds() {
    for (let pass = 0; pass < 2; pass++) for (const b of RAIL_DECKS) {
      const p = b.r.pts, a = switchUnder(b, ...p[0]), e = switchUnder(b, ...p[p.length - 1]);
      if (a) b.h0 = bridgeSurfaceAt(a.o, a.t);
      if (e) b.h1 = bridgeSurfaceAt(e.o, e.t);
    }
  }
  const CUTS = [], ARMS = [], WALLS = [], SLOPES = [];
  // light road gap fix: the fit is full's (fitN 4) on every profile -- its band, bank and sag. light's coarse lattice (fitN 2) takes
  // that fit at its nodes (terrainpatch.js buildCoarseFit); its own wider band (11.8 m) and sag (one 11.3 m diagonal of fall) laid the
  // ground 0.3-0.6 m under Sisseln's roads on a grade and pulled it down to any lower road within 11.8 m
  const FIT_FULL_N = 4, FIT_MARGIN = fitMargin(Math.max(FIT_N, FIT_FULL_N)), FIT_GRID = makeGrid(32), FIT_ROADS = [], YIELD_CELLS = new Set();
  const FIT_STATS = { roads: 0, cells: 0, triangles: 0, ms: 0 };
  // #1265: the roads a road cut's capped ramp runs on into a tail (the cap applies only there) and their paired carriageways: their fit does not yield to
  // the 1 m patches, the patches take it in full instead (fitCutRoads), so the road stays on its profile from the cut on --
  // beside the Zürcherstrasse cut the mesh lay 1.2 m over it and the yielding road rode it (a kink)
  const CUT_FIT_ROADS = new Set();
  // #1272: within a ramped road's carriageway (RAMPED, from a lifted deck end) the ground is its embankment, whatever lies lower beside it,
  // unless a road cut's walls retain the point (the Zürcherstrasse beside the A3 stays in its trough)
  const RAMPED = new Map();   // road -> the ends (true: its start) that ramp up to a lifted deck
  // on a ramped road's ramp (plus FIT.ramp for the fit to settle): a road is ramped only there, not along its whole length (the A3 runs on for km).
  // #1774: a point beyond the road's own fit reach is not on its ramp, however near the road's end it is (the Rütistrasse 28.3 m from the A3 pair's bank road took the ramp's fit and dug 3.4 m)
  function onRamp(f, x, z) { const ends = RAMPED.get(f.r); if (!ends) return false; const n = nearestOnPolyline(f.pts, x, z); if (n.d > f.outer) return false; const t = n.t; return ends.some((atStart) => (atStart ? t : f.len - t) <= DECK_LIFT.ramp + FIT.ramp); }
  function fitCutRoads(x, z, m) { if (!CUT_FIT_ROADS.size && !RAMPED.size) return 0; const all = [...gridQuery(FIT_GRID, x, z, 0.5)];
    // where a ramp reaches, every fitted road takes part (lowest wins): a road passing under the deck end keeps its ground, not the
    // embankment (the Blumenrainweg under the A3's west pair lay 1.5 m under it)
    const c = all.some(({ f }) => onRamp(f, x, z)) ? all : all.filter(({ f }) => CUT_FIT_ROADS.has(f.r)); if (!c.length) return 0;
    const own = c.filter(({ f }) => onRamp(f, x, z) && nearestOnPolyline(f.pts, x, z).d <= f.hw + 1);   // the carriageway itself: with FIT_MARGIN (6 m) it took the Zürcherstrasse's edge
    // #1774: inside a road cut's walled arm with no ramped carriageway there, the ground is the cut's, so a ramp's reach
    // does not make every fitted road dig it (the Rütistrasse's own fit, 1.4-3.2 m under the cut floor at z 1073-1086)
    const walled = inWalledArm(x, z), base = !own.length && walled ? all.filter(({ f }) => CUT_FIT_ROADS.has(f.r)) : c;
    if (!own.length || walled) return base.length ? roadFitAt(base, x, z, m, FIT_MARGIN) : 0;
    return Math.min(roadFitAt(own, x, z, m, FIT_MARGIN), underLiftedDeck(x, z) - m, besideLowerRoads(all, x, z) - m); }
  // the embankment's cap from the other roads near it: each one's profile, flat to 1 m past its edge, then a 1:FIT.bank bank up --
  // the Blumenrainweg runs 8 m beside the A3's west pair, 6 m under it, and the ramp's 4 m fit cells sloped over it
  function besideLowerRoads(cands, x, z) { let y = Infinity; for (const { f } of cands) { if (onRamp(f, x, z)) continue; const n = nearestOnPolyline(f.pts, x, z); if (n.d < f.outer) y = Math.min(y, f.h(n.t) + Math.max(0, n.d - f.hw - 1) / FIT.bank); } return y; }
  // how much a ramped road keeps to its profile at station s: 1 along its ramp, fading to 0 over FIT.ramp m past it -- the ground
  // under it may be cut back by a road beside it (besideLowerRoads), the carriageway is not
  function rampWeight(r, s) { const ends = RAMPED.get(r); if (!ends) return 0; const len = polylineLength(r.pts); return Math.max(...ends.map((atStart) => clamp((DECK_LIFT.ramp + FIT.ramp - (atStart ? s : len - s)) / FIT.ramp, 0, 1))); }
  // inside the walls of a road cut's arm (as embankFill tests it): the lowered road's ground, not an embankment's
  function inWalledArm(x, z) { for (const { r, i } of gridQuery(ROAD_GRID, x, z, 16)) { if (r.bridge) continue; const arm = walledArm(r, x, z); if (arm && segDist(x, z, ...r.pts[i], ...r.pts[i + 1]) < arm.lat) return true; } return false; }
  // the ground under a lifted deck (and 2 m past its edges, so the 4 m fit cannot lift an edge) stays EMBANK.lip under its surface
  // (the other carriageway's ramp reached up through the deck)
  const LIFTED_DECKS = [];
  const LIFTED_BOXES = new WeakMap();   // #2186: b.r.pts -> its polylineBox(b.hw + 2), rebuilt only if the array itself changes
  function liftedBox(b) { let c = LIFTED_BOXES.get(b.r.pts); if (!c || c.len !== b.r.pts.length) LIFTED_BOXES.set(b.r.pts, c = { box: polylineBox(b.r.pts, b.hw + 2), len: b.r.pts.length }); return c.box; }
  function underLiftedDeck(x, z) { let y = Infinity; for (const b of LIFTED_DECKS) { if (outsideBox(liftedBox(b), x, z)) continue; const n = nearestOnPolyline(b.r.pts, x, z); if (n.d <= b.hw + 2 && n.t > 0 && n.t < b.len) y = Math.min(y, bridgeSurfaceAt(b, n.t) - EMBANK.lip); } return y; }
  // #1231: each paired one-way carriageway's partners (dualPartners); none on the old drape
  const DECK_TWIN_LEVEL = 4;   // #1272: m a way may lie off a deck's measured height and still be its twin: a road under a deck lies 5 m+ lower (clearance and deck), a bank road's raw TLM profile up to 2.1 m (Stein)
  // #1272: the paired decks swissTLM3D measures (r.tlm): each keeps its height (liftBankProfiles), so its bank roads run on paired up
  // to it (closed ends: no taper back to their own profiles, which jogged the lines). An unmeasured pair is seated on its bank roads.
  // #1328: it is a twin pair too (only another unmeasured deck pairs with it), clipped at its share of the gap, and matchTwinDecks levels its ends.
  // #1353: generic road decks only (ROAD_DECKS): the Fridolinsbrücke forks into two one-way stone pieces (w175815130/131) that keep the
  // stone chain's deck line; paired, matchTwinDecks and shareTwinEnds re-seated the Stein junction up to 1.37 m off.
  const { decks: DECK_TWINS, ground: DECK_BESIDE } = L && !NO_PROFILE ? levelTwins(deckTwins(L.roads.filter((r) => !r.bridge || r.tlm || ROAD_DECKS.some((b) => b.r === r)))) : { decks: new Map(), ground: new Map() };
  // only ways at the deck's level are its twins: deckTwins pairs by plan alone, and took the slip road w60610916 passing 6 m under the
  // A3's pair at 1000/990 for one -- the deck was clipped at its share of the gap to it and broke off over the slip road
  function levelTwins({ decks, ground }) {
    const deckY = (d) => d.tlm.reduce((s, [, y]) => s + y, 0) / d.tlm.length;
    const level = (d, o) => { if (!d.tlm) return !!o.bridge && !o.tlm; if (o.bridge) return !!o.tlm && Math.abs(deckY(o) - deckY(d)) <= DECK_TWIN_LEVEL; const m = pointAtLength(d.pts, polylineLength(d.pts) / 2); return !!o.zp && Math.abs(roadProfileH(o, nearestOnPolyline(dropRepeats(o.pts), ...m).t) - deckY(d)) <= DECK_TWIN_LEVEL; };
    const keep = (m) => new Map([...m].map(([k, os]) => [k, os.filter((o) => k.bridge ? level(k, o) : level(o, k))]).filter(([, os]) => os.length));
    const d = keep(decks), g = new Map([...keep(ground)].map(([k, os]) => [k, os.filter((o) => d.has(o))]).filter(([, os]) => os.length));
    return { decks: new Map([...d].filter(([, os]) => os.some((o) => o.bridge))), ground: g };
  }
  const DUAL_PAIRS = L && !NO_PROFILE ? dualPartners(L.roads) : new Map(), DUAL_ENDS = dualEnds(DUAL_PAIRS, [...DECK_TWINS.keys()].filter((d) => d.tlm).flatMap((d) => [d.pts[0], d.pts[d.pts.length - 1]])), DUAL_DRAWN = new Map();   // road id -> its drawn edges { l, r }
  // #1231: a way that is wider than its one same-name continuation narrows to it at the joint (taperEnds); its drawn half width at arc length t
  const TAPER_ENDS = L ? taperEnds(L.roads) : new Map(), drawnHw = (r, t) => taperHalfWidth(r, TAPER_ENDS, t);
  // #42: graded roads (the Südspange's cutting): one more source for the patches. gradedH is the uncut mesh brought down to
  // their profile and banks -- the ground #76's cuts are sized on, so a crossing inside a grade cuts only what the grade
  // does not already give (nothing, at the Südspange: no walls, no arms there). Without grades gradedH === meshH.
  const GRADE_CUTS = [];
  function gradedH(x, z) { let d = 0; for (const gc of GRADE_CUTS) d = Math.max(d, gradeCutAt(gc, x, z, meshH)); return meshH(x, z) - d; }
  // #259: the stone chain's bank points; around them the patches follow the smoothed measured ground, blended back to the mesh
  // #1196: a centre is { x, z, inner, outer, ground } -- the stone chain's banks (48/72, r 16) and the TLM rail deck ends (16/28, r 4)
  const FINE_BANKS = [];
  const FINE_KEYS = new Set();
  let FINE_CALL = 0;   // #2200: the fine bake groups its cells by addFineCentres call
  function addFineCentres(centres, r) {
    const call = FINE_CALL++, fresh = centres.map((c) => ({ ...c, ground: smoothedGround(baseH, [c.x - c.outer, c.z - c.outer, c.x + c.outer, c.z + c.outer], r) }));
    FINE_BANKS.push(...fresh);
    for (const [i, j] of fineCells(fresh, TGRID)) { const key = i + ',' + j; FINE_KEYS.add(key); CUT_BASE.delete(key); CUT_CELLS.set(key, fineCell(call, i, j, key)); CUT_FLIPS.delete(key); }
  }
  function fineCell(call, i, j, key) { const p = fine?.get?.(call, key) ?? cellHeights(i, j, TGRID, CUT_N, patchGround); fine?.record?.(call, key, p); return p; }
  // the centre that weighs most at (x, z) supplies the ground (the nearest, where a bank and a rail end overlap, would not match the weight)
  // #1234: in one pass with its weight (fineWeight's max over all centres); a centre `outer` or more away on an axis weighs 0 and is skipped
  let FINE_IDX = null;
  const fineBanksAt = (x, z) => { if (!FINE_IDX || FINE_IDX.n !== FINE_BANKS.length) FINE_IDX = boxIndex(FINE_BANKS, (c) => [c.x - c.outer - 1, c.z - c.outer - 1, c.x + c.outer + 1, c.z + c.outer + 1]); return FINE_IDX.m.get(indexKey(indexCell(x), indexCell(z))) ?? []; };
  function fineAt(x, z) { let best = null, bw = 0; for (const c of fineBanksAt(x, z)) { if (Math.abs(x - c.x) >= c.outer || Math.abs(z - c.z) >= c.outer) continue; const w = fineWeight(x, z, [c]); if (w > bw) { bw = w; best = c; } } return { w: bw, best }; }
  // the ground a cut or wall measures as "before the cut": the grade-lowered mesh, with the fine patches' measured ground blended in
  function patchGround(x, z) { const g = gradedH(x, z); if (!FINE_BANKS.length) return g; const { w, best } = fineAt(x, z); if (!w) return g; const f = g + w * (best.ground(x, z) - meshH(x, z)); return f + w * Math.max(0, embankFill(x, z, f) - f); }   // #1202: plus the TLM rail embankment
  // #1649: the TLM rail embankment patchGround raised -- the road fit never digs below it
  function railEmbankH(x, z) {
    if (!FINE_BANKS.length) return -Infinity;
    const { w, best } = fineAt(x, z); if (!w) return -Infinity;
    const f = gradedH(x, z) + w * (best.ground(x, z) - meshH(x, z)), e = embankFill(x, z, f);
    return e <= f ? -Infinity : f + w * (e - f);
  }
  const uncutH = patchGround;
  const PATCH_BLEED = Math.SQRT2 * Math.max(TGRID.dx, TGRID.dz) / CUT_N;   // #156: how far a patch's triangles carry one lowered vertex
  // #1265: what a yielding road blends to: the drawn ground (a 1 m patch or the 4 m fit, fitCutRoads included), else the mesh with fitCutRoads -- the ground
  // the fit cells start from at weight 0
  function yieldBaseH(x, z) {
    const G = TGRID, fx = (x - G.x0) / G.dx, fz = (z - G.z0) / G.dz;
    if ((CUT_CELLS.size || FIT_CELLS.size) && fx >= 0 && fz >= 0 && fx <= G.nx && fz <= G.nz) {
      const i = Math.min(Math.floor(fx), G.nx - 1), j = Math.min(Math.floor(fz), G.nz - 1), key = i + ',' + j, p = CUT_CELLS.get(key);
      if (p) return patchH(p, CUT_N, fx - i, fz - j, CUT_FLIPS.get(key));
      const q = FIT_CELLS.get(key); if (q) return patchH(q, FIT_N, fx - i, fz - j);   // the drawn 4 m fit: fitCutRoads read exactly stood up to 0.3 m under its lattice in a cut (Hintere Dorfstrasse, Kaisten)
    }
    const m = meshH(x, z); return m + fitCutRoads(x, z, m);
  }
  // #1272: swissTLM3D measures a paired road deck (DECK_TWINS) above the road profile that leaves it (the A3 over the Zürcherstrasse: deck end 25.7 m,
  // the carriageway's profile 23.6 m there), and pinning the deck to the bank road bent each end down 2-3 m. A deck end standing
  // more than DECK_LIFT.min over its bank roads keeps its measured height (lift); each bank road's profile ramps from it
  // to its own over DECK_LIFT.ramp m, and along that ramp its patches take its fit in full (RAMPED), so the ground under it becomes the embankment.
  // A single measured deck lifts too, but only by up to DECK_LIFT.single m: its end was pinned to the bank road's DEM profile,
  // which follows the river bank down -- the Sissle bridge at the Smile roundabout started 1.5 m under its measured 12.21 m, so the
  // 11 m from the roundabout fell 2.1 m into a dip and the deck climbed out of it. Bigger gaps are overpasses on embankments,
  // where a 40 m ramp would be too steep; they keep their seats.
  const DECK_LIFT = { min: 1, ramp: 40, single: 3 };
  function liftBankProfiles() {
    for (const b of OSM_BRIDGES) { if (b.kind !== 'generic' || !b.tlmSamples || b.approach) continue;
      const twin = DECK_TWINS.has(b.r);
      const p = b.r.pts; b.lift = [0, 1].map((k) => { const end = k ? p[p.length - 1] : p[0], y = b.tlmSamples[k ? b.tlmSamples.length - 1 : 0][1];
        const banks = roadsFrom(end, new Set()).filter(({ r }) => r.zp); if (!banks.length) return false;
        const up = banks.map(({ r, pts }) => ({ r, atStart: pts === r.pts, off: y - roadProfileH(r, pts === r.pts ? 0 : polylineLength(r.pts)) }));
        if (!up.some((u) => u.off > DECK_LIFT.min) || (!twin && up.some((u) => u.off > DECK_LIFT.single))) return false;
        for (const u of up) if (u.off > 0) { rampProfileEnd(u.r, u.atStart, y); RAMPED.set(u.r, [...(RAMPED.get(u.r) ?? []), u.atStart]); }
        return true; }); if (b.lift.some(Boolean)) LIFTED_DECKS.push(b); }
  }
  // #1328: an unmeasured twin pair (the A3 over the Kaistenbergstrasse) is seated on its two bank roads, whose profiles run opposite ways, so the decks'
  // surfaces stood up to 0.7 m apart in the overlap. At each end of the pair the lower bank road ramps up to the higher one (rampProfileEnd, as a lifted
  // deck's), so both decks seat at one height there. A pair whose banks differ by more than TWIN_MATCH_MAX is left alone: that is no carriageway pair.
  const TWIN_MATCH_MAX = 1.5, TWIN_MATCHED = [];
  function matchTwinDecks() {
    const done = new Set(), bankEnd = (r, k) => { const p = r.pts, end = k ? p[p.length - 1] : p[0]; return roadsFrom(end, new Set()).filter(({ r: b }) => b.zp).map(({ r: b, pts }) => ({ r: b, atStart: pts === b.pts, y: roadProfileH(b, pts === b.pts ? 0 : polylineLength(b.pts)) })); };
    for (const [a, os] of DECK_TWINS) for (const o of os) { if (a.tlm || !o.bridge || o.tlm || done.has(o)) continue;
      for (const ka of [0, 1]) { const pa = ka ? a.pts[a.pts.length - 1] : a.pts[0], kb = [0, 1].map((k) => k ? o.pts[o.pts.length - 1] : o.pts[0]).map((q) => Math.hypot(q[0] - pa[0], q[1] - pa[1])).reduce((m, d, k, ds) => d < ds[m] ? k : m, 0);
        const banks = [...bankEnd(a, ka), ...bankEnd(o, kb)]; if (banks.length < 2) continue;
        const y = Math.max(...banks.map((u) => u.y)); if (y - Math.min(...banks.map((u) => u.y)) > TWIN_MATCH_MAX) continue;
        for (const u of banks) if (y - u.y > 0.02) { rampProfileEnd(u.r, u.atStart, y); RAMPED.set(u.r, [...(RAMPED.get(u.r) ?? []), u.atStart]); TWIN_MATCHED.push({ a: a.id, ka, road: u.r.id, from: u.y, to: y }); } }
      done.add(a); }
  }
  // r's profile from its start (or end) at y, straight to its own profile DECK_LIFT.ramp m on and never under it (the TLM road
  // profile climbs on its own away from the deck: raising it there too humped the road); a copy, as split ways share one zp array
  function rampProfileEnd(r, atStart, y) {
    const zp = r.zp.slice(), n = zp.length, from = r.zpFrom || 0, len = polylineLength(r.pts), R = Math.min(DECK_LIFT.ramp, len), yR = roadProfileH(r, atStart ? R : len - R);
    for (let k = 0; k < n; k++) { const s = (k === n - 1 ? r.zpLen : k * PROFILE_STEP) - from, d = atStart ? s : len - s;
      if (d > -PROFILE_STEP && d < R) zp[k] = Math.max(zp[k], y + (yR - y) * Math.max(0, d) / R); }
    r.zp = zp;
  }
  if (L && !NO_PROFILE) { liftBankProfiles(); matchTwinDecks(); }
  fillBridgeHeights();
  // #76/#119/#120: one cut per rail-deck/road crossing, an absolute floor sized on the uncut mesh (meshH): level across the
  // corridor, ramping out until it meets the ground. Side roads and the cut road's next piece joining inside it descend with
  // it on arms (cutNetwork); only what cannot (dead ends inside the world, bridges, arms out of budget) still caps the floor.
  // Then the patches
  // for every cell an arm touches.
  // the lowest deck surface over the road's band at a crossing
  function deckMinAt(c, deck = RAIL_DECKS[c.bridge]) {
    const b = deck, span = c.road.w / 2 / Math.max(0.3, c.sin) + 1;
    let deckMin = Infinity; for (const k of [-1, 0, 1]) deckMin = Math.min(deckMin, bridgeSurfaceAt(b, c.tRail + k * span));
    return deckMin;
  }
  // #42: a crossing inside a grade's corridor caps its profile at the deck's underside minus the clearance
  function gradeCaps(g, crossings) {
    const caps = [];
    for (const c of crossings) {
      const n = nearestOnPolyline(g.pts, c.x, c.z); if (n.d > g.hw) continue;
      caps.push({ t: n.t, y: deckMinAt(c) - UNDERPASS.deck - UNDERPASS.clear - UNDERPASS.lift, w: cutFlat(RAIL_DECKS[c.bridge].hw, c.sin) });
    }
    return caps;
  }
  // #1044: deck = the record's deck (a road deck for a road cut); minFloor = the water bound, applied before settleCut; skip = road ids
  // the network never enters nor caps at (a road cut's own deck and its bank roads)
  function makeCut(c, deck = RAIL_DECKS[c.bridge], minFloor = -Infinity, skip = new Set()) {
    const b = deck, hw = c.road.w / 2, flat = cutFlat(b.hw, c.sin), len = polylineLength(c.road.pts), deckMin = deckMinAt(c, b);
    const groundAt = (s) => { const [x, z] = pointAtLength(c.road.pts, c.tRoad + s); return uncutH(x, z); };
    const near = [...new Set([...gridQuery(ROAD_GRID, c.x, c.z, 250)].map(({ r }) => r))].filter((r) => !skip.has(r.id));
    const yU = b.tlm ? tlmUnderAt(b.under, c.x, c.z) : null;   // #1196: the measured road under a TLM deck
    // #1196: the highest the road lies over the flat run (the ground over its carriageway); where that is within tolerance of TLM already, no cut
    let roadTop = -Infinity; if (yU !== null) for (let s = -flat + UNDERPASS.apron; s <= flat - UNDERPASS.apron; s += 1) roadTop = Math.max(roadTop, roadwayGround(uncutH, c.road.pts, c.tRoad + s, hw));
    const target = yU === null ? cutFloorTarget(deckMin, groundAt(0)) : tlmNoCut(roadTop, yU, deckMin) ? groundAt(0) : tlmFloorTarget(deckMin, yU, groundAt(0));
    const cut = { pts: c.road.pts, t: c.tRoad, hw, flat, f0: Math.max(target, minFloor), raised: minFloor > target, capped: null, x: c.x, z: c.z, road: c.road, deck: b, tRail: c.tRail, deckMin, arms: [], tlmRoad: yU };
    settleCut(cut, (c) => {
      const r = armReach(c, groundAt, len); c.reach = r.map((p) => p.s); c.stop = r.map((p) => p.why); c.out = budgetRunOut(c, r, groundAt);   // #147: a side out of budget runs out to the ground, as an arm's does
      if (b.tlm) c.tail = armTail(c, (s) => roadwayGround(uncutH, c.pts, c.t + s, hw + UNDERPASS.margin + UNDERPASS.wall / 2), len, L.junctions);   // #1196: a TLM cut's ramp runs on until it clears the carriageway
      const net = cutNetwork(c, near, L.junctions, uncutH, undefined, !!b.tlm);   // #388: a `dead` cap on the world's edge is dropped
      return ROAD_BOUNDS ? { ...net, caps: dropEdgeCaps(net.caps, ROAD_BOUNDS) } : net; });
    if (cut.unsettled) console.warn(`underpass at ${c.road.n} (${c.x.toFixed(0)}, ${c.z.toFixed(0)}): the cut floor did not settle; kept the shallowest capped floor`);
    for (const a of cut.arms) a.deck = b;
    cut.depth = Math.max(0, groundAt(0) - cut.f0);
    return cut;
  }
  // #102 / #201: the hideout's cuts (hideout.js: T1, the rooms and corridors of the cave system) ride the same patch machinery,
  // from their own array: CUTS stays rail-only for __mm.crossings and the #119 walls. Built on the measured terrain only -- the
  // made-up hills have no Hübel.
  // the rail and road arms (ARMS) plus the hideout's cuts: everything that lowers the patches
  const patchCuts = () => HIDE ? [...ARMS, ...HIDE.cuts.filter((c) => c.depth > 0)] : ARMS;
  // #1044: a patch triangle carries a lowered vertex at most PATCH_BLEED (a cut cell's diagonal) on, so the bank road's ribbon (and the
  // deck seat read from it) stays on the ground only if every vertex within hw + PATCH_BLEED of it does -- also the PATCH_BLEED behind its
  // deck end (g.ext starts that far back), not the round cap of a plain distance, which would reach metres into the trough under the deck
  // onBank: on a bank road's ribbon + 0.5, past its deck end only -- a plain distance's round cap reaches hw + 0.5 back under the deck, which
  // under a short deck is most of it (the A3 over the Rütistrasse: 7.5 m of 19) and kept the bank's ground in the trough's wall band
  // #2186: guards.pts/.ext -> { box, len }, rebuilt only if the array itself changes (len differs) -- a box reject
  // before the nearest-point search, as underLiftedDeck's
  const GUARD_BOXES = new WeakMap();
  function guardBox(pts, reach) { let c = GUARD_BOXES.get(pts); if (!c || c.len !== pts.length) GUARD_BOXES.set(pts, c = { box: polylineBox(pts, reach), len: pts.length }); return c.box; }
  const onBank = (x, z, guards) => guards.some((g) => { if (outsideBox(guardBox(g.pts, g.hw + 0.5), x, z)) return false; const n = nearestOnPolyline(g.pts, x, z); return n.t > 1e-9 && n.d <= g.hw + 0.5; });
  const inGuardBleed = (x, z, guards) => guards.some((g) => { if (outsideBox(guardBox(g.ext, g.hw + PATCH_BLEED), x, z)) return false; const n = nearestOnPolyline(g.ext, x, z); return n.t > 1e-9 && n.d <= g.hw + PATCH_BLEED; });
  const WALL_SLACK = 0.28;   // see the trough walls (#156): how far short of another road's corridor a wall run stops
  // #1202: a road cut's wall stands nowhere its centre line would lie in another road's corridor (the runs stop there, as for the trough
  // walls below; the decks and bank roads of every road cut on the same road pass); outside its own corridor the cut lowers nothing
  // there either, or no wall retains the face
  const ROAD_CUT_PASS = new Map();   // road -> the decks and bank roads of its road-cut arms, as the trough walls' `pass`
  function roadCutPass(road) {
    if (!ROAD_CUT_PASS.has(road)) ROAD_CUT_PASS.set(road, new Set(ARMS.filter((b) => b.roadCut && b.road === road).flatMap((b) => [b.deck.r, ...b.guards.map((g) => g.road)])));
    return ROAD_CUT_PASS.get(road);
  }
  function wallBlocked(a, x, z, n = nearestOnPolyline(a.pts, x, z)) {
    const inner = a.hw + UNDERPASS.margin; if (n.d <= inner) return false;
    const [qx, qz] = pointAtLength(a.pts, n.t), k = (inner + UNDERPASS.wall / 2) / n.d, wx = qx + (x - qx) * k, wz = qz + (z - qz) * k, pass = roadCutPass(a.road);
    return [...gridQuery(ROAD_GRID, wx, wz, 8)].some(({ r, i }) => r !== a.road && !pass.has(r) && segDist(wx, wz, ...r.pts[i], ...r.pts[i + 1]) < r.w / 2 + UNDERPASS.margin + WALL_SLACK);
  }
  function cutFloorMin(x, z) {
    let f = Infinity, bank, bleed;   // #1234: the bank-road tests don't depend on the arm: once per point, when an arm asks
    const onAnyBank = () => bank ?? (bank = onBank(x, z, ROAD_GUARDS)), inAnyBleed = () => bleed ?? (bleed = inGuardBleed(x, z, ROAD_GUARDS));
    for (const a of patchCuts()) { const [x0, z0, x1, z1] = a.bounds; if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      // #1044: a bank road outside the trough keeps its ground, and so does every patch vertex whose triangles reach its ribbon, inside the
      // trough too -- every road cut's bank roads, not just its own deck's (Zürcherstrasse's cut under w4988444 runs on under w4985551's bank)
      const n = nearestOnPolyline(a.pts, x, z);   // #1234: once per arm, for the bank, wall and floor tests
      if (a.roadCut && ((onAnyBank() && n.d > a.hw + UNDERPASS.margin) || inAnyBleed() || wallBlocked(a, x, z, n))) continue;
      const h = cutFloorAt(a, x, z, a.u ?? UNDERPASS, gradedH, n); if (h !== null) f = Math.min(f, h); }
    return f;
  }
  // #1202: under a TLM road deck the corridor lies level on the cut's floor, filled where the ground falls away below it across the road
  // (Ankengasse on its side slope: the low edge 0.7 m under the floor tilted the ribbon, and its lift stood the high edge 0.4 m over the floor)
  function carriageFloor(x, z) {
    let f = Infinity;   // the lowest floor over the point, as cutFloorMin
    for (const a of ARMS) { if (!a.roadCut || !a.deck.tlm) continue; const [x0, z0, x1, z1] = a.bounds; if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      const n = nearestOnPolyline(a.pts, x, z); if (n.d > a.hw + UNDERPASS.margin) continue;   // the corridor out to the wall face, as the floor is level
      const h = cutFloorAt(a, x, z, a.u ?? UNDERPASS, gradedH, n); if (h !== null) f = Math.min(f, h); }
    return f === Infinity ? -Infinity : f;
  }
  // #1152: the cut's lowering only, against the ground before the road fit -- the fit beside a profiled road is not a cut (Lohgerbe 0.20 m, a bank road 3.4 m)
  function cutDepth(x, z) { return uncutH(x, z) - unfittedH(x, z); }
  // #477: 6c's porch and hall footprint. The EG is the terrain at the entrance (#445), but the ground a little further in can lie above it:
  // the pads lower the terrain patches there below the slab (stairhall.js terrainPads). '6c' = INT.house, which is declared further down.
  function hallTerrainPads() {
    const b = L.buildings.find(isBodenacker6); if (!b) return [];
    let porch; try { porch = bodenackerHouse(bodenackerLayout(b, 0, Math.max(b.h, 3)), '6c').porch; } catch (e) { return []; }   // the building code warns about a failing layout
    return terrainPads(porch.entrance, { w: porch.w, d: porch.d }, terrainH(porch.entrance.x, porch.entrance.z));
  }
  // #1265: per 1 m sub-cell of patch cell (i, j), split along a-c where that reaches less across the nearest cut arm's wall
  // (splitFlip): its triangles then reach at most 1 m across it, so lat (mid-wall) lowers everything in front of the inner
  // face and nothing behind the outer one. null where no sub-cell lies near an arm's wall
  function cellFlips(i, j) {
    const G = TGRID, n = CUT_N, out = new Uint8Array(n * n); let any = false;
    for (let b = 0; b < n; b++) for (let k = 0; k < n; k++) {
      const x = G.x0 + (i + (k + 0.5) / n) * G.dx, z = G.z0 + (j + (b + 0.5) / n) * G.dz; let best = null;
      for (const a of patchCuts()) { const [x0, z0, x1, z1] = a.bounds; if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        const q = nearestOnPolyline(a.pts, x, z); if (q.d <= (a.lat ?? 0) + 2 && (!best || q.d < best.q.d)) best = { a, q }; }
      if (!best) continue;
      const [ax, az] = pointAtLength(best.a.pts, Math.max(0, best.q.t - 1)), [bx, bz] = pointAtLength(best.a.pts, best.q.t + 1), l = Math.hypot(bx - ax, bz - az) || 1;
      if (splitFlip(-(bz - az) / l, (bx - ax) / l)) { out[b * n + k] = 1; any = true; }
    }
    return any ? out : null;
  }
  const ROAD_BOUNDS = L ? roadBounds(L.roads) : null;   // #388: a road clipped at the world's edge goes on outside it, so its end is no dead end
  // #1152: every profiled road's fit, in FIT_N patches; cells the 1 m patches own (and the cave) yield
  let YIELD_IDX = null, YIELD_IDX_N = -1;   // the yield table, rebuilt when the cells change (buildFit adds them before any weight is read)
  function profileWeight(x, z) { if (YIELD_IDX_N !== YIELD_CELLS.size) { YIELD_IDX = yieldIndex(YIELD_CELLS, TGRID); YIELD_IDX_N = YIELD_CELLS.size; } return yieldWeight(YIELD_CELLS, TGRID, x, z, undefined, YIELD_IDX); }

  return { L, REAL, NO_PROFILE, HIDE, TGRID, CUT_N, CUT_CELLS, CUT_BASE, CUT_FLIPS, FIT_N, FIT_CELLS, terrainH, meshH, baseH, unfittedH, OSM_BRIDGES, RAIL_DECKS, BRIDGE_GRID, ROAD_GRID,
    ROAD_CUTS, ROAD_GUARDS, ROAD_DECKS, STONE_AXIS, roadsFrom, sampleH, bankHeight, reachAt, approachPieces, addApproach, buildStoneChain, seatGenericEnds,
    shareTwinEnds, seatApproachEnds, fillTlmDecks, railEndCentres, EMBANK_DECKS, fillBridgeHeights, EMBANK_REACH, deckBox, embankFill, ARMS_BY_ROAD,
    ARMS_INDEXED, armsOf, walledArm, inGradeBand, switchUnder, seatSwitchEnds, CUTS, ARMS, WALLS, SLOPES, FIT_FULL_N, FIT_MARGIN, FIT_GRID, FIT_ROADS, YIELD_CELLS,
    FIT_STATS, CUT_FIT_ROADS, RAMPED, onRamp, fitCutRoads, besideLowerRoads, rampWeight, inWalledArm, LIFTED_DECKS, LIFTED_BOXES, liftedBox,
    underLiftedDeck, DECK_TWIN_LEVEL, DECK_TWINS, DECK_BESIDE, levelTwins, DUAL_PAIRS, DUAL_ENDS, DUAL_DRAWN, TAPER_ENDS, drawnHw, GRADE_CUTS, gradedH,
    FINE_BANKS, FINE_KEYS, addFineCentres, fineAt, patchGround, railEmbankH, uncutH, PATCH_BLEED, yieldBaseH, DECK_LIFT, liftBankProfiles,
    TWIN_MATCH_MAX, TWIN_MATCHED, matchTwinDecks, rampProfileEnd, deckMinAt, gradeCaps, makeCut, patchCuts, GUARD_BOXES, guardBox, onBank, inGuardBleed,
    WALL_SLACK, ROAD_CUT_PASS, roadCutPass, wallBlocked, cutFloorMin, carriageFloor, cutDepth, hallTerrainPads, cellFlips, ROAD_BOUNDS, YIELD_IDX,
    YIELD_IDX_N, profileWeight };
}

// #2215: with `baked` (a decodeTerrainBake() result), the network still runs live (later stages read ARMS/cutFloorMin/
// uncutH/profileWeight -- see A1), but the cell filling, the fit loop and sealFitEdges are replaced by the bake
export function runTerrainPatches(P, baked = null) {
  const { L, REAL, NO_PROFILE, HIDE, TGRID, CUT_N, FIT_N, CUT_CELLS, CUT_BASE, CUT_FLIPS, FIT_CELLS, FINE_KEYS,
    YIELD_CELLS, FIT_ROADS, FIT_GRID, FIT_FULL_N, FIT_MARGIN, FIT_STATS, DUAL_PAIRS, DUAL_ENDS, CUT_FIT_ROADS, GRADE_CUTS, CUTS, ARMS, ROAD_CUTS,
    ROAD_GUARDS, ROAD_DECKS, EMBANK_DECKS, PATCH_BLEED, terrainH, meshH, patchGround, cutFloorMin, carriageFloor, railEmbankH, underLiftedDeck,
    fitCutRoads, profileWeight, cellFlips, patchCuts, makeCut, gradeCaps, hallTerrainPads, RAMPED, DECK_LIFT } = P;
  const PATCHES = terrainPatches({ L, REAL, NO_PROFILE, HIDE, TGRID, CUT_N, FIT_N, CUT_CELLS, CUT_BASE, CUT_FLIPS, FIT_CELLS, FINE_KEYS,
    YIELD_CELLS, FIT_ROADS, FIT_GRID, FIT_FULL_N, FIT_MARGIN, FIT_STATS, DUAL_PAIRS, DUAL_ENDS, CUT_FIT_ROADS, GRADE_CUTS, CUTS, ARMS, ROAD_CUTS,
    ROAD_GUARDS, ROAD_DECKS, EMBANK_DECKS, PATCH_BLEED, terrainH, meshH, patchGround, cutFloorMin, carriageFloor, railEmbankH, underLiftedDeck,
    fitCutRoads, profileWeight, cellFlips, patchCuts, makeCut, gradeCaps, hallTerrainPads, RAMPED, DECK_LIFT });
  if (L && !NO_PROFILE) PATCHES.fitRoads();
  if (baked) {
    if (L) PATCHES.buildCutNetwork();
    PATCHES.applyBaked(baked);
    if (L && !NO_PROFILE) PATCHES.yieldCells();
  } else {
    if (L) PATCHES.buildCuts();
    if (L && !NO_PROFILE) PATCHES.buildFit();
    if (L && !NO_PROFILE) PATCHES.sealFitEdges();
  }
  return PATCHES;
}
