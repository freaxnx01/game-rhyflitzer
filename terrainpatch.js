// #2210: the terrain cut / fit patches, moved verbatim from game.js (C2); every input is an argument (C1)
import { ROAD_UNDERPASS, UNDERPASS, FIT, GRADE_CUT, cutBounds, deckGuards, gradeCells, gradeCut, nearbyWaterLevel, nearestOnPolyline, patchCells, pointAtCum, railRoadCrossings, roadBridgeCrossings, roadProfileH, terrainHasData, dualProfileH, fitMargin, fitRoad, gridAddSegment, gridQuery, roadFitAt, splitFitAt, patchH } from './world.js';
import { GAP_WARN } from './groundgap.js';
// #2620: a conflict cell core is where lowest-wins leaves a road's edge over CONFLICT_GAP m up in the air and a patch takes most of it (the nearer
// carriageway's split, or light's lattice); the other floating-edge cells within CONFLICT_REACH m of a core join it. Not every floating-edge cell of the map:
// 6k light cells bust the light bake's 5 MB budget
const CONFLICT_GAP = 1.0, CONFLICT_REACH = 16;
import { padBounds, padFloorAt } from './stairhall.js';

export function terrainPatches(inputs) {
  const { L, REAL, NO_PROFILE, HIDE, TGRID, CUT_N, FIT_N, CUT_CELLS, CUT_BASE, CUT_FLIPS, FIT_CELLS, FINE_KEYS, YIELD_CELLS,
    FIT_ROADS, FIT_GRID, FIT_FULL_N, FIT_MARGIN, FIT_STATS, DUAL_PAIRS, DUAL_ENDS, CUT_FIT_ROADS, GRADE_CUTS, CUTS, ARMS, ROAD_CUTS,
    ROAD_GUARDS, ROAD_DECKS, EMBANK_DECKS, PATCH_BLEED, terrainH, meshH, patchGround, cutFloorMin, carriageFloor, railEmbankH,
    underLiftedDeck, fitCutRoads, profileWeight, cellFlips, patchCuts, makeCut, gradeCaps, hallTerrainPads, RAMPED, DECK_LIFT } = inputs;
  let PADS = null;   // #477: the ground under 6c's porch and stair hall, lowered below the EG slab -- set by buildCutNetwork, read by fillCutCells
  const CONFLICT = new Set();   // #2620: the 1 m conflict cells among CUT_CELLS -- unlike a cut they hold the ground at the roads' profiles, so nothing yields to them (see conflictCells)
  function buildCutNetwork() {
    const crossings = railRoadCrossings(L.roads, L.railBridges);
    PADS = hallTerrainPads();
    for (const g of L.grades) GRADE_CUTS.push(gradeCut(g, meshH, GRADE_CUT, gradeCaps(g, crossings)));
    for (const c of crossings) CUTS.push(makeCut(c));
    // #156: a lowered patch vertex reaches PATCH_BLEED on (the diagonal of a 1 m cell): lat ends the lowering that far inside the
    // wall's outer face, so nothing behind a wall is lowered
    // #1044: one cut per road-deck crossing on measured terrain, its floor kept ROAD_UNDERPASS.waterMargin over the nearby water
    for (const c of roadBridgeCrossings(L.roads, ROAD_DECKS.map((b) => ({ pts: b.r.pts, layer: b.r.layer ?? 0 })))) {
      if (!terrainHasData(REAL, c.x, c.z)) continue;
      const d = ROAD_DECKS[c.bridge], level = nearbyWaterLevel(L.water, c.x, c.z), guards = deckGuards(d.r.pts, L.roads);
      for (const g of guards) { const [a, b] = g.pts, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; g.ext = [[a[0] - (b[0] - a[0]) / l * PATCH_BLEED, a[1] - (b[1] - a[1]) / l * PATCH_BLEED], ...g.pts]; }
      const cut = makeCut(c, d, level === null ? -Infinity : level + ROAD_UNDERPASS.waterMargin, new Set([d.r.id, ...guards.map((g) => g.road.id)]));
      // a road meeting a bank road's far end is a cap too: lowering it drops the bank road's end and the deck seat with it (Lohgerbe / Werderstrasse)
      const far = guards.map((g) => { const p = g.road.pts, s = p[0], e = p[p.length - 1]; return Math.hypot(s[0] - g.pts[0][0], s[1] - g.pts[0][1]) <= 0.5 ? e : s; });
      const meetsFar = (r) => far.some(([fx, fz]) => nearestOnPolyline(r.pts, fx, fz).d < 0.6);
      if (!cut.capped) { const a = [cut, ...cut.arms].find((a) => meetsFar(a.road)); if (a) cut.capped = { x: a.x, z: a.z, kind: 'bank' }; }
      if (cut.capped) { console.warn(`road underpass at ${c.road.n || c.road.id} (${c.x.toFixed(0)}, ${c.z.toFixed(0)}): capped (${cut.capped.kind}), no cut`); continue; }   // #1044: a capped road cut is dropped, the site stays as it was
      cut.roadCut = true; cut.guards = guards; cut.water = cut.raised ? level : null;
      // roundEnds: past a road's polyline end (a junction: Fricktalstraße is a 17 m way between two) the floor runs on as a level
      // disc; else neither the road nor the one leaving there lowers the junction's outer side and its disc and ribbons ride the bank
      cut.roundEnds = true;
      for (const a of cut.arms) { a.roadCut = true; a.guards = cut.guards; a.roundEnds = true; }
      // #1260: past its reach no ramp climbs over the road's profile (the Zürcherstrasse beside the A3 rode the tail 3 m over it)
      if (!NO_PROFILE) for (const a of [cut, ...cut.arms]) if (a.road.zp && a.pts === a.road.pts) { a.cap = (t) => roadProfileH(a.road, t); if (a.tail?.some((t) => t > 0)) for (const r of [a.road, ...(DUAL_PAIRS.get(a.road) ?? [])]) CUT_FIT_ROADS.add(r); }
      ROAD_CUTS.push(cut);
    }
    for (const d of new Set(ROAD_CUTS.map((c) => c.deck))) ROAD_GUARDS.push(...ROAD_CUTS.find((c) => c.deck === d).guards);   // each kept deck's bank roads once
    for (const c of [...CUTS, ...ROAD_CUTS]) if (c.depth > 0) for (const a of [c, ...c.arms]) { a.lat = a.hw + UNDERPASS.margin + UNDERPASS.wall / 2; a.bounds = cutBounds(a); ARMS.push(a); }
    if (HIDE) for (const c of HIDE.cuts) c.bounds = cutBounds(c, c.u);
  }
  function fillCutCells() {
    const G = TGRID, W = CUT_N + 1;
    const fillCell = (i, j) => {
      const p = new Float32Array(W * W); let lowered = false, base = null;   // #1265: base, the cell without fitCutRoads (where that moved it)
      // #1202: carriageFloor fills the TLM road cut's corridor up to its floor, never over another cut's floor
      for (let b = 0; b < W; b++) for (let k = 0; k < W; k++) { const x = G.x0 + (i + k / CUT_N) * G.dx, z = G.z0 + (j + b / CUT_N) * G.dz, floor = cutFloorMin(x, z), g = patchGround(x, z); const v = b * W + k, pad = padFloorAt(PADS, x, z) ?? Infinity, carriage = Math.min(carriageFloor(x, z), floor), d = fitCutRoads(x, z, g);
        p[v] = Math.max(Math.min(g, floor, pad), carriage); if (p[v] < meshH(x, z) - 1e-4) lowered = true;
        if (d) { base ??= p.slice(); base[v] = p[v]; p[v] = Math.max(Math.min(Math.max(g + d, railEmbankH(x, z)), floor, pad), carriage); } else if (base) base[v] = p[v];
        p[v] = Math.min(p[v], underLiftedDeck(x, z)); }   // #1272: never through a lifted deck (the A3 at 950/978 showed grass at its start)
      return { p, base, lowered, flips: cellFlips(i, j) };
    };
    const keep = (key, c) => { CUT_CELLS.set(key, c.p); if (c.base) CUT_BASE.set(key, c.base); else CUT_BASE.delete(key); if (c.flips) CUT_FLIPS.set(key, c.flips); else CUT_FLIPS.delete(key); };
    const filled = new Set(), fill = (key, i, j) => { filled.add(key); return fillCell(i, j); };   // #1234: the cells drawn here, ARMS complete
    for (const a of patchCuts()) for (const [i, j] of patchCells(a.bounds, G)) { const key = i + ',' + j; if (!CUT_CELLS.has(key) || FINE_KEYS.has(key)) keep(key, fill(key, i, j)); }
    if (PADS.length) for (const [i, j] of patchCells(padBounds(PADS), G)) { const key = i + ',' + j; if (!CUT_CELLS.has(key) || FINE_KEYS.has(key)) keep(key, fill(key, i, j)); }
    // #42: the grade cells are picked generously around the band; one nothing lowers keeps the coarse mesh (the same surface,
    // without 2 x CUT_N^2 more triangles to draw)
    for (const gc of GRADE_CUTS) for (const [i, j] of gradeCells(gc, G)) { const key = i + ',' + j; if (CUT_CELLS.has(key) && !FINE_KEYS.has(key)) continue; const c = fill(key, i, j); if (c.lowered || FINE_KEYS.has(key)) keep(key, c); }
    // #1202: the TLM embankment knows its walls only now (embankFill reads ARMS): its fine cells once more (#1234: those not drawn above)
    for (const key of FINE_KEYS) { if (filled.has(key)) continue; const [i, j] = key.split(',').map(Number), x0 = G.x0 + i * G.dx, z0 = G.z0 + j * G.dz;
      if (EMBANK_DECKS.some(({ box }) => x0 <= box[2] && x0 + G.dx >= box[0] && z0 <= box[3] && z0 + G.dz >= box[1])) { filled.add(key); keep(key, fillCell(i, j)); } }
    // #1272: a fine cell drawn before the cuts lacks fitCutRoads and the deck cap; where they reach it, its edge stood up to 5 m off its
    // neighbour's (cracks to the sky beside the A3's west pair): those once more
    for (const key of FINE_KEYS) { if (filled.has(key)) continue; const [i, j] = key.split(',').map(Number); if (fitReaches(i, j)) keep(key, fillCell(i, j)); }
  }
  function buildCuts() { buildCutNetwork(); fillCutCells(); }
  // #2215: applies a baked cut/fit bake in place of fillCutCells/the fit loop -- the network and fitRoads still run live
  function applyBaked(b) {
    const t0 = performance.now();
    for (const { key, p, base, flips } of b.cut) { CUT_CELLS.set(key, p); if (base) CUT_BASE.set(key, base); else CUT_BASE.delete(key); if (flips) CUT_FLIPS.set(key, flips); else CUT_FLIPS.delete(key); }
    for (const { key, p } of b.fit) FIT_CELLS.set(key, p);
    for (const k of b.header?.conflict ?? []) {
      CONFLICT.add(k);
      const [i, j] = k.split(',').map(Number), W = CUT_N + 1, base = new Float32Array(W * W);   // the bake leaves a conflict cell's base out: it is the unfitted mesh at the vertices
      for (let q = 0; q < W; q++) for (let r = 0; r < W; r++) base[q * W + r] = meshH(TGRID.x0 + (i + r / CUT_N) * TGRID.dx, TGRID.z0 + (j + q / CUT_N) * TGRID.dz);
      CUT_BASE.set(k, base);
    }   // #2620: yieldCells, which runs after, must not yield to them
    Object.assign(FIT_STATS, { roads: FIT_ROADS.length, cells: FIT_CELLS.size, triangles: FIT_CELLS.size * (2 * FIT_N * FIT_N - 2), ms: performance.now() - t0, conflict: b.header?.counts?.conflict ?? 0 });
  }
  // whether fitCutRoads or a lifted deck's cap moves any point of cell (i, j) (a 4 m sample, the cell's edges included)
  function fitReaches(i, j) {
    const G = TGRID;
    for (let b = 0; b <= 4; b++) for (let k = 0; k <= 4; k++) { const x = G.x0 + (i + k / 4) * G.dx, z = G.z0 + (j + b / 4) * G.dz, g = patchGround(x, z); if (fitCutRoads(x, z, g) || underLiftedDeck(x, z) < g) return true; }
    return false;
  }
  // #1152: every profiled road's fit (FIT_ROADS); #1265: before the cuts, whose patches fit the roads in CUT_FIT_ROADS (fitCutRoads)
  function fitRoads() { for (const r of L.roads) { if (!r.zp || r.bridge) continue; const f = fitRoad(r, meshH, FIT_MARGIN), mates = DUAL_PAIRS.get(r); f.r = r; if (RAMPED?.has(r)) { f.embankEnds = RAMPED.get(r); f.embankLen = DECK_LIFT.ramp; }   /* #2488: a ramp stands on its embankment */ if (mates) f.at = (t, x, z, d) => dualProfileH(r, mates, x, z, t, d, DUAL_ENDS); FIT_ROADS.push(f); for (let i = 0; i < f.pts.length - 1; i++) gridAddSegment(FIT_GRID, ...f.pts[i], ...f.pts[i + 1], f.outer, { f, i }); } }
  // is a 1 m patch in reach of any point of cell (i, j)? yieldWeight looks 1 + ramp/dx cells around a point, a point of this
  // cell lies in cells i - 1 .. i + 1 (its far border rounds up) -- false means weight 1 throughout, no per-vertex scan
  function yieldNear(i, j, G) { const r = 2 + Math.ceil(FIT.ramp / G.dx); for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) if (YIELD_CELLS.has(a + ',' + b)) return true; return false; }
  function yieldCells() {
    const G = TGRID;
    for (const key of CUT_CELLS.keys()) { if (CONFLICT.has(key)) continue; YIELD_CELLS.add(key); }   // #2620: a conflict cell keeps the roads' own ground, nothing yields to it
    if (HIDE) for (const c of HIDE.cuts) for (const [i, j] of patchCells(cutBounds(c, c.u), G)) YIELD_CELLS.add(i + ',' + j);
  }
  // #2620: cells where the fit leaves a road's own edge (hw + 0.5 m, walked every 2 m) more than GAP_WARN under its
  // profile -- another profiled road's flat band or bank took the point (Kirchgasse's band under the Schulhausstrasse's
  // service road at the Gemeindehaus Sisseln, the higher road floating up to 4.2 m). Each becomes a 1 m patch filled by
  // splitFitAt: the nearer carriageway keeps its fitted band, so the road's edge sits on the ground and the strip between
  // the two bands is the bank. Ramped roads (#2488, their own embankment) and cut-corridor roads (CUT_FIT_ROADS) keep
  // their own fit; cells already drawn at 1 m (cuts, grades, banks, pads) keep theirs. It runs after the fit's own loop:
  // the conflict patch holds the ground at the roads' profiles, so the fit around it must not yield to it (a yield ring
  // would lay the neighbouring ribbons onto the raw mesh) -- instead sealFitEdges, which runs after, lays each side on the
  // neighbouring fit cell's edge exactly as for a cut patch (#1243), skipping sides against another 1 m cell.
  function conflictCells() {
    const G = TGRID, W = CUT_N + 1, cellR = Math.hypot(G.dx, G.dz) / 2 + 0.5, margin = fitMargin(CUT_N), loose = new Map(), core = new Set();
    for (const f of FIT_ROADS) {
      if (f.embankEnds || CUT_FIT_ROADS.has(f.r)) continue;
      for (let t = 0; t <= f.len + 2; t += 2) {
        const s = Math.min(t, f.len), [x, z] = pointAtCum(f.pts, f.cum, s);
        const [ax, az] = pointAtCum(f.pts, f.cum, Math.max(0, s - 1)), [bx, bz] = pointAtCum(f.pts, f.cum, s + 1);
        const l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l;
        for (const side of [-1, 1]) for (const off of [0.25, 0.5, 1]) {   // edgeGaps probes the ground from hw + 0.25 out and a junction disc rim sits at hw + 0.3 of the widest way there
          const ex = x + side * nx * (f.hw + off), ez = z + side * nz * (f.hw + off);
          const m = meshH(ex, ez), cands = gridQuery(FIT_GRID, ex, ez, 0.5);
          const y = f.at ? f.at(s, ex, ez, f.hw + off) : f.h(s);   // #1231: a paired carriageway's edge lies on the crossfall
          // the fit's own value at the point, and the drawn ground (the lattice interpolates: on light an 8 m triangle
          // stands a road's edge 0.3 m over the band even where the fitted value holds) -- conflictCells runs after the
          // fit loop, so terrainH is the ground this build draws
          const gap = Math.max(y - (m + roadFitAt(cands, ex, ez, m, FIT_MARGIN)), y - terrainH(ex, ez));
          const key = Math.floor((ex - G.x0) / G.dx) + ',' + Math.floor((ez - G.z0) / G.dz);
          if (CUT_CELLS.has(key)) continue;
          // what a patch of the cell would leave floating at every probe (not only the floating ones: a patch must not float a point the fit holds), against what the fit leaves
          const split = splitFitAt(cands, ex, ez, m, margin), w = loose.get(key) ?? { fit: 0, split: 0 };
          w.fit = Math.max(w.fit, gap); w.split = Math.max(w.split, y - (m + split)); loose.set(key, w);
          if (gap > CONFLICT_GAP && Math.abs(split - roadFitAt(cands, ex, ez, m, FIT_MARGIN)) > GAP_WARN) core.add(key);   // the #2620 failure itself: two roads' bands overlap, the nearer carriageway's split differs from lowest-wins, and the edge floats
        }
      }
    }
    // the core cells plus the other floating-edge cells right beside them (the lattice and the neighbouring bands leave 0.3-0.5 m there)
    // -- not every floating-edge cell of the map, which is 6k light cells and busts the light bake's budget
    for (const [key, w] of loose) if (w.fit > CONFLICT_GAP && w.split < w.fit - GAP_WARN) core.add(key);   // or where light's lattice leaves the edge over a metre up and a patch takes more than GAP_WARN of it (station Stein)
    const marked = new Set(core), reach = Math.ceil(CONFLICT_REACH / G.dx);
    for (const key of core) { const [i, j] = key.split(',').map(Number);
      for (let b = j - reach; b <= j + reach; b++) for (let a = i - reach; a <= i + reach; a++) { const w = loose.get(a + "," + b); if (w && w.fit > GAP_WARN) marked.add(a + "," + b); } }
    for (const key of marked) {
      const [i, j] = key.split(',').map(Number), p = new Float32Array(W * W), base = new Float32Array(W * W);
      const cands = gridQuery(FIT_GRID, G.x0 + (i + 0.5) * G.dx, G.z0 + (j + 0.5) * G.dz, cellR);
      for (let b = 0; b < W; b++) for (let k = 0; k < W; k++) {
        const x = G.x0 + (i + k / CUT_N) * G.dx, z = G.z0 + (j + b / CUT_N) * G.dz, m = meshH(x, z);
        p[b * W + k] = Math.min(m + splitFitAt(cands, x, z, m, margin), underLiftedDeck(x, z));
        base[b * W + k] = m;   // the unfitted mesh at the same vertices, so unfittedH stays the pre-fit ground (#1247)
      }
      // #1243: a side against a plain mesh cell (the neighbour has no fit entry -- the band is at the mesh level there)
      // lies on the mesh's drawn edge, which along the border is the straight line between the cell corners; the band
      // reaches the patch's border, the mesh does not follow it (a 1 m seam step where a draped ribbon crosses)
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nk = (i + di) + ',' + (j + dj);
        if (CUT_CELLS.has(nk) || FIT_CELLS.has(nk)) continue;   // a fit cell's edge: sealFitEdges; a 1 m cell: the same pointwise values
        for (let s = 0; s <= CUT_N; s++) {
          const k = di ? (di > 0 ? CUT_N : 0) : s, b = dj ? (dj > 0 ? CUT_N : 0) : s;
          const x = G.x0 + (i + k / CUT_N) * G.dx, z = G.z0 + (j + b / CUT_N) * G.dz;
          p[b * W + k] = Math.min(meshH(x, z), underLiftedDeck(x, z));
        }
      }
      CUT_CELLS.set(key, p); CUT_BASE.set(key, base); CUT_FLIPS.delete(key); FIT_CELLS.delete(key);   // the 1 m patch owns the cell; the fit entry is dead (CUT wins the draw)
      CONFLICT.add(key);
    }
    FIT_STATS.conflict = marked.size;
  }
  function buildFit() {
    if (FIT_N < FIT_FULL_N) { buildCoarseFit(); return; }
    const t0 = performance.now(), G = TGRID, W = FIT_N + 1, seen = new Set(), cellR = Math.hypot(G.dx, G.dz) / 2 + 0.5;
    yieldCells();
    for (const f of FIT_ROADS) for (const [i, j] of gradeCells(f, G)) {   // gradeCells reads only pts and outer
      const key = i + ',' + j; if (seen.has(key) || YIELD_CELLS.has(key)) continue; seen.add(key);
      // one grid query and one yield scan for the whole cell: cellR covers it, so every vertex sees the same candidates
      const cands = gridQuery(FIT_GRID, G.x0 + (i + 0.5) * G.dx, G.z0 + (j + 0.5) * G.dz, cellR);
      if (!cands.size) continue;
      const free = !yieldNear(i, j, G), p = new Float32Array(W * W); let moved = false;
      for (let b = 0; b < W; b++) for (let k = 0; k < W; k++) {
        const x = G.x0 + (i + k / FIT_N) * G.dx, z = G.z0 + (j + b / FIT_N) * G.dz, m = meshH(x, z);
        const w = free ? 1 : profileWeight(x, z), d = (w ? w * roadFitAt(cands, x, z, m, FIT_MARGIN) : 0) + (w < 1 ? (1 - w) * fitCutRoads(x, z, m) : 0);   // #1265: at the patch edge (w 0) what the patch took
        const y = Math.min(m + d, underLiftedDeck(x, z)); p[b * W + k] = y; if (Math.abs(y - m) > FIT.eps) moved = true;   // #1272: never through a lifted deck
      }
      if (moved) FIT_CELLS.set(key, p);
    }
    conflictCells();
    Object.assign(FIT_STATS, { roads: FIT_ROADS.length, cells: FIT_CELLS.size, triangles: FIT_CELLS.size * (2 * FIT_N * FIT_N - 2), ms: performance.now() - t0 });
  }
  // light road gap fix: light's coarse lattice (FIT_N 2, 8 m) takes full's fit at its nodes, so its ground meets the roads as
  // full's does. An 8 m triangle can still rise over a carriageway where full's 4 m one bends down to it (a cut's bank node 8 m
  // out): every node of an 8 m square is lowered by the most its triangles stand over a road profile inside that square (1 m
  // test points), and a node takes the most of its four squares. Every value is a function of the node's position alone, so a
  // node two cells share gets the same height in both (no crack)
  function buildCoarseFit() {
    const t0 = performance.now(), G = TGRID, W = FIT_N + 1, seen = new Set(), sx = G.dx / FIT_N, sz = G.dz / FIT_N;
    yieldCells();
    const EXCESS_N = 8, fitted = new Map(), excess = new Map(), lowered = new Map();   // test points 1 m apart
    // full's band lies at the profile itself, so an 8 m triangle over a bend or a crown stands a few cm over it almost
    // everywhere; up to LIGHT_POKE is left standing (ribbonLift lifts the strip over it, as full's own pokes, up to 0.19 m);
    // #2488: 0.15, not 0.1 -- lowering a node for a 0.1 m poke left a 0.11 m step at the next road edge (station Sisseln)
    const LIGHT_POKE = 0.15;
    const nodeXZ = (I, J) => [G.x0 + I * sx, G.z0 + J * sz];
    // full's fit at a node, as buildFit computes it for a vertex (w: profileWeight is 1 wherever buildFit's `free` holds)
    const fitAtNode = (I, J) => { const key = I + ',' + J; let y = fitted.get(key); if (y !== undefined) return y;
      const [x, z] = nodeXZ(I, J), m = meshH(x, z), cands = gridQuery(FIT_GRID, x, z, 0.5), w = cands.size ? profileWeight(x, z) : 1;
      const d = (w && cands.size ? w * roadFitAt(cands, x, z, m, FIT_MARGIN) : 0) + (w < 1 ? (1 - w) * fitCutRoads(x, z, m) : 0);
      y = Math.min(m + d, underLiftedDeck(x, z)); fitted.set(key, y); return y; };
    // a segment's foot from (x, z): distance and station
    const foot = ({ f, i }, x, z) => { const [ax, az] = f.pts[i], [bx, bz] = f.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0; return { d: Math.hypot(x - ax - u * dx, z - az - u * dz), t: f.cum[i] + u * Math.sqrt(L2) }; };
    // the lowest road profile over (x, z) among segs, or null off every carriageway
    const profileOver = (segs, x, z) => { let y = null;
      for (const c of segs) { const { d, t } = foot(c, x, z); if (d >= c.f.hw) continue; const h = c.f.at ? c.f.at(t, x, z, d) : c.f.h(t); if (y === null || h < y) y = h; }
      return y; };
    // how far the 8 m square (I, J)..(I + 1, J + 1) stands over a road profile inside it, drawn as patchH splits it
    const squareExcess = (I, J) => { const key = I + ',' + J; let e = excess.get(key); if (e !== undefined) return e; e = 0;
      const [x0, z0] = nodeXZ(I, J), cx = x0 + sx / 2, cz = z0 + sz / 2, half = Math.hypot(sx, sz) / 2;
      const segs = [...gridQuery(FIT_GRID, cx, cz, half + 0.5)].filter((c) => foot(c, cx, cz).d < c.f.hw + half);   // a carriageway reaching into the square
      if (segs.length) { const q = [fitAtNode(I, J), fitAtNode(I + 1, J), fitAtNode(I, J + 1), fitAtNode(I + 1, J + 1)];
        for (let b = 0; b <= EXCESS_N; b++) for (let k = 0; k <= EXCESS_N; k++) { const u = k / EXCESS_N, v = b / EXCESS_N, y = profileOver(segs, x0 + u * sx, z0 + v * sz); if (y === null) continue;
          e = Math.max(e, patchH(q, 1, u, v) - y); } }
      excess.set(key, e); return e; };
    const nodeH = (I, J) => { const key = I + ',' + J; let y = lowered.get(key); if (y !== undefined) return y;
      y = fitAtNode(I, J) - Math.max(0, Math.max(squareExcess(I - 1, J - 1), squareExcess(I, J - 1), squareExcess(I - 1, J), squareExcess(I, J)) - LIGHT_POKE); lowered.set(key, y); return y; };
    for (const f of FIT_ROADS) for (const [i, j] of gradeCells(f, G)) {
      const key = i + ',' + j; if (seen.has(key) || YIELD_CELLS.has(key)) continue; seen.add(key);
      if (!gridQuery(FIT_GRID, G.x0 + (i + 0.5) * G.dx, G.z0 + (j + 0.5) * G.dz, Math.hypot(G.dx, G.dz) / 2 + 0.5).size) continue;
      const p = new Float32Array(W * W); let moved = false;
      for (let b = 0; b < W; b++) for (let k = 0; k < W; k++) {
        const y = nodeH(i * FIT_N + k, j * FIT_N + b), [x, z] = nodeXZ(i * FIT_N + k, j * FIT_N + b); p[b * W + k] = y; if (Math.abs(y - meshH(x, z)) > FIT.eps) moved = true;
      }
      if (moved) FIT_CELLS.set(key, p);
    }
    conflictCells();
    Object.assign(FIT_STATS, { roads: FIT_ROADS.length, cells: FIT_CELLS.size, triangles: FIT_CELLS.size * (2 * FIT_N * FIT_N - 2), ms: performance.now() - t0 });
  }
  // #1272: a 1 m patch next to a 4 m fit cell takes the fit's straight edge on their shared side. The fit is no longer 0 there
  // (fitCutRoads reaches the patch edge), and between its 4 m nodes it is a straight line while the patch bends every metre:
  // the two edges parted up to 1.9 m beside the A3 at Stein (cracks to the sky)
  function sealFitEdges() {
    const W = CUT_N + 1;
    for (const [key, p] of CUT_CELLS) { const [i, j] = key.split(',').map(Number);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nk = (i + di) + ',' + (j + dj), q = FIT_CELLS.get(nk); if (!q || CUT_CELLS.has(nk)) continue;
        for (let s = 0; s <= CUT_N; s++) { const u = s / CUT_N, k = di ? (di > 0 ? CUT_N : 0) : s, b = dj ? (dj > 0 ? CUT_N : 0) : s;
          p[b * W + k] = patchH(q, FIT_N, di ? (di > 0 ? 0 : 1) : u, dj ? (dj > 0 ? 0 : 1) : u); } } }
  }
  return { fitRoads, buildCuts, buildCutNetwork, fillCutCells, buildFit, yieldCells, applyBaked, sealFitEdges, conflictCells, conflictKeys: () => [...CONFLICT] };
}
