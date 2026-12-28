// Pure helpers for the OSM world (no three.js, no DOM): spatial grid, water distance field,
// water levels, polyline tools, world file -> layout. Unit-tested with `node --test tests/`.

// #2200: each cell is kept twice -- `m` under the "i,j" string key (read directly by the PoCs and tests) and `n` under a
// numeric key, with the min corner (i0, j0) of the cell rectangle each item was added over. The queries read `n`: no
// string building per cell, and the repeats drop without hashing -- an item spans a rectangle of cells, so the first cell
// of the query (i-major, then j) that holds it is (max(qi0, i0), max(qj0, j0)), and it is listed there only. gridQuery
// answers the old Set, same items in the same order (an item added over two rectangles is listed at the first cell of
// either -- where the old Set first met it -- and the Set drops the second). gridItems answers that list as a plain
// array without the Set, for the hot loops that take a min or an any over it: such an item may come twice there.
// `m` is built on first read (and rebuilt after a new cell), so a grid only the queries read never builds its strings
export function makeGrid(cell = 32) {
  return { cell, n: new Map(), sm: null, get m() { if (!this.sm) { this.sm = new Map(); for (const e of this.n.values()) this.sm.set(gk(e.i, e.j), e.a); } return this.sm; } };
}
const gk = (i, j) => i + ',' + j;
const nk = (i, j) => (i > -16384 && i < 16384 && j > -32768 && j < 32768 ? i * 65536 + j : gk(i, j));
export function gridAdd(g, x0, z0, x1, z1, item) {
  const c = g.cell, i0 = Math.floor(x0 / c), i1 = Math.floor(x1 / c), j0 = Math.floor(z0 / c), j1 = Math.floor(z1 / c);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    if (!g.n) { const k = gk(i, j); let a = g.m.get(k); if (!a) g.m.set(k, a = []); a.push(item); continue; }   // a grid built without makeGrid
    const k = nk(i, j); let e = g.n.get(k);
    if (!e) { e = { a: [], ij: [], i, j }; g.n.set(k, e); g.sm = null; }
    e.a.push(item); e.ij.push(i0, j0);
  }
}
export function gridAddSegment(g, ax, az, bx, bz, pad, item) { gridAdd(g, Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad, item); }
function gridQueryLegacy(g, x, z, r) {   // a grid built without makeGrid: the string-keyed cells only
  const c = g.cell, out = new Set();
  for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) { const a = g.m.get(gk(i, j)); if (a) for (const it of a) out.add(it); }
  return out;
}
export function gridQuery(g, x, z, r) {
  if (!g.n) return gridQueryLegacy(g, x, z, r);
  const c = g.cell, n = g.n, qi0 = Math.floor((x - r) / c), qi1 = Math.floor((x + r) / c), qj0 = Math.floor((z - r) / c), qj1 = Math.floor((z + r) / c), out = new Set();
  for (let i = qi0; i <= qi1; i++) for (let j = qj0; j <= qj1; j++) {
    const e = n.get(nk(i, j)); if (e === undefined) continue;
    const a = e.a, ij = e.ij;
    for (let k = 0; k < a.length; k++) { const i0 = ij[2 * k], j0 = ij[2 * k + 1]; if ((i0 > qi0 ? i0 : qi0) === i && (j0 > qj0 ? j0 : qj0) === j) out.add(a[k]); }
  }
  return out;
}
export function gridItems(g, x, z, r) {
  if (!g.n) return [...gridQueryLegacy(g, x, z, r)];
  const c = g.cell, n = g.n, qi0 = Math.floor((x - r) / c), qi1 = Math.floor((x + r) / c), qj0 = Math.floor((z - r) / c), qj1 = Math.floor((z + r) / c), out = [];
  for (let i = qi0; i <= qi1; i++) for (let j = qj0; j <= qj1; j++) {
    const e = n.get(nk(i, j)); if (e === undefined) continue;
    const a = e.a, ij = e.ij;
    for (let k = 0; k < a.length; k++) { const i0 = ij[2 * k], j0 = ij[2 * k + 1]; if ((i0 > qi0 ? i0 : qi0) === i && (j0 > qj0 ? j0 : qj0) === j) out.push(a[k]); }
  }
  return out;
}

function b64(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Int8Array(u.buffer); }
export function sdfSampler(sdf) {
  const d = b64(sdf.data), { x0, z0, step, w, h } = sdf;
  return (x, z) => {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    if (fx < 0 || fz < 0 || fx > w - 1 || fz > h - 1) return 127;
    const i = Math.max(0, Math.min(Math.floor(fx), w - 2)), j = Math.max(0, Math.min(Math.floor(fz), h - 2));
    const tx = w > 1 ? fx - i : 0, tz = h > 1 ? fz - j : 0;
    const at = (a, b) => d[Math.min(b, h - 1) * w + Math.min(a, w - 1)];
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * tx, bot = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * tx;
    return top + (bot - top) * tz;
  };
}

// The terrain mesh: exact 16 m cells laid from the world's north-west corner, so a region that grows south or east keeps every
// existing vertex where it was and the ground under a bridge or a road does not shift with the map's extent (#47).
const MESH_CELL = 16;
export function terrainGrid(sdf) {
  if (!sdf) return { GW: 6400, GD: 3800, nx: 400, nz: 240, x0: -3200, z0: -1840, dx: 6400 / 400, dz: 3800 / 240, h: null };
  const nx = Math.ceil((sdf.w - 1) * sdf.step / MESH_CELL), nz = Math.ceil((sdf.h - 1) * sdf.step / MESH_CELL);
  return { GW: nx * MESH_CELL, GD: nz * MESH_CELL, nx, nz, x0: sdf.x0, z0: sdf.z0, dx: MESH_CELL, dz: MESH_CELL, h: null };
}

function inRing(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const pi = r[i], pj = r[j], zi = pi[1], zj = pj[1]; if ((zi > z) !== (zj > z)) { const xi = pi[0]; if (x < (pj[0] - xi) * (z - zi) / (zj - zi) + xi) c = !c; } } return c; }
export function waterIndex(water) {
  const items = water.map(w => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, z] of w.rings[0]) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } return { w, bb: [a, b, c, d] }; });
  // #2200: the items whose box reaches each WATER_CELL cell, in list order -- a query tests only its cell's list, so the
  // first hit is the same item the full scan finds (every item it skips fails the box test anyway)
  const cells = new Map(), key = (i, j) => i * 65536 + j, none = [];
  items.forEach((it) => { const [a, b, c, d] = it.bb; for (let i = Math.floor(a / WATER_CELL); i <= Math.floor(c / WATER_CELL); i++) for (let j = Math.floor(b / WATER_CELL); j <= Math.floor(d / WATER_CELL); j++) { const k = key(i, j); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(it); } });
  const near = (x, z) => cells.get(key(Math.floor(x / WATER_CELL), Math.floor(z / WATER_CELL))) ?? none;
  return { levelAt(x, z) { for (const { w, bb } of near(x, z)) { if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; if (inRing(w.rings[0], x, z) && !w.rings.slice(1).some(h => inRing(h, x, z))) return w.level; } return null; },
    nameAt(x, z) { for (const { w, bb } of near(x, z)) { if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; if (inRing(w.rings[0], x, z) && !w.rings.slice(1).some(h => inRing(h, x, z))) return w.name || ''; } return ''; } };
}
const WATER_CELL = 128;

// car parks (#72): is a disc (a tree's footprint) clear of every lot surface? holes are islands, not car park
function ringDist(r, x, z) {
  let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j], [bx, bz] = r[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}
export function parkingIndex(lots) {
  const items = lots.map(l => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, z] of l.ring) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } return { rings: [l.ring, ...(l.holes || [])], bb: [a, b, c, d] }; });
  // #2200: a grid of the lots' boxes padded by PAD, so a query with r <= PAD reads the lots of its own cell only (the
  // trees ask ~20 000 times); a larger r scans them all. Any lot rejecting the spot rejects it, so the order is free.
  const PAD = 16, grid = makeGrid(64);
  for (const it of items) gridAdd(grid, it.bb[0] - PAD, it.bb[1] - PAD, it.bb[2] + PAD, it.bb[3] + PAD, it);
  const blocks = (it, x, z, r) => {
    const { rings, bb } = it;
    if (x < bb[0] - r || x > bb[2] + r || z < bb[1] - r || z > bb[3] + r) return false;
    if (inRing(rings[0], x, z)) { let hole = false; for (let h = 1; h < rings.length; h++) if (inRing(rings[h], x, z)) { hole = true; break; } if (!hole) return true; }
    for (const ring of rings) if (ringDist(ring, x, z) < r) return true;
    return false;
  };
  return {
    clear(x, z, r = 0) {
      for (const it of (r <= PAD ? gridItems(grid, x, z, 0) : items)) if (blocks(it, x, z, r)) return false;
      return true;
    },
  };
}

// #226: where the minimap writes the motorway ref. Links and stubs are skipped; a way yields one spot per `spacing` metres;
// a spot within MIN_GAP of an accepted one is dropped, longest ways first (the two carriageways would double-label).
export function motorwayLabelSpots(roads, spacing = 1500) {
  const MIN_GAP = 900, MIN_LEN = 300, out = [];
  const ways = roads.filter(r => r.cls === 'motorway').map(r => ({ r, len: polylineLength(r.pts) })).filter(w => w.len >= MIN_LEN).sort((a, b) => b.len - a.len);
  for (const { r, len } of ways) {
    const n = Math.max(1, Math.floor(len / spacing));
    for (let i = 0; i < n; i++) {
      const [x, z] = pointAtLength(r.pts, (i + 0.5) / n * len);
      if (out.every(s => Math.hypot(s.x - x, s.z - z) >= MIN_GAP)) out.push({ x, z });
    }
  }
  return out;
}

export function polylineLength(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; }
// #319: a polyline without consecutive repeated points; a zero-length step has no direction, and a ribbon built on one gets NaN vertices
export function dropRepeats(pts) { return pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]); }
// #2186: a scalar loop (no per-segment { d, t, i } allocation) and a squared-distance pre-check (no hypot) until a
// segment can actually beat the best so far -- bit-identical to the old per-segment-object body (tests/world-nearest.test.mjs)
export function nearestOnPolyline(pts, x, z) {
  let bd = Infinity, bt = 0, bi = 0, acc = 0, lim = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], ax = a[0], az = a[1], dx = b[0] - ax, dz = b[1] - az, L2 = dx * dx + dz * dz, L = Math.sqrt(L2);
    const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
    const ex = x - ax - dx * u, ez = z - az - dz * u;
    if (ex * ex + ez * ez <= lim) { const d = Math.hypot(ex, ez); if (d < bd) { bd = d; bt = acc + u * L; bi = i; lim = bd * bd * (1 + 1e-9); } }
    acc += L;
  }
  return { d: bd, t: bt, i: bi };
}
// #2186: the axis-aligned box `reach` m past a polyline's extent -- a point outsideBox of it is farther than reach
// from every point on the polyline, so a query need not run nearestOnPolyline at all (underLiftedDeck, onBank,
// inGuardBleed, presents.js's underDeck)
export function polylineBox(pts, reach) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  return [x0 - reach - 1e-6, z0 - reach - 1e-6, x1 + reach + 1e-6, z1 + reach + 1e-6];
}
export function outsideBox(b, x, z) { return x < b[0] || x > b[2] || z < b[1] || z > b[3]; }
export function offsetPolyline(pts, d) {   // d: metres, or (#1231) d(arc length, vertex, its unit normal)
  const n = pts.length, out = []; let s = 0;
  const nrm = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; };
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? nrm(pts[i - 1], pts[i]) : null, b = i < n - 1 ? nrm(pts[i], pts[i + 1]) : null;
    let m = a && b ? [a[0] + b[0], a[1] + b[1]] : (a || b); const l = Math.hypot(m[0], m[1]) || 1; m = [m[0] / l, m[1] / l];
    const k = a && b ? 1 / Math.max(0.35, m[0] * a[0] + m[1] * a[1]) : 1;
    if (i > 0) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const dd = typeof d === 'function' ? d(s, pts[i], m) : d;
    out.push([pts[i][0] + m[0] * dd * k, pts[i][1] + m[1] * dd * k].map(v => Math.round(v * 1000) / 1000 + 0));   // +d = right of travel (x east, z south)
  }
  return out;
}

// #530: the part of a polyline between a and b metres along it, cut points interpolated, interior vertices kept in order
function polylineSlice(pts, a, b) {
  const out = [pointAtLength(pts, a)];
  let acc = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc > a && acc < b) out.push(pts[i].slice());
  }
  out.push(pointAtLength(pts, b));
  return out;
}
// #530: a road that keeps only keep1952 intervals in 1952 becomes alternating pieces: kept stretches as they are, gaps `modern`
const MIN_PIECE = 0.5;
function splitKept(r) {
  const { keep1952, ...rest } = r;
  if (!keep1952) return [r];
  const total = polylineLength(r.pts), pieces = [];
  let from = 0;
  // #1152: a piece keeps the whole road's profile and reads it from its own start on (zpFrom)
  const prof = (a) => (r.zp ? { zpFrom: a, zpLen: total } : {});
  const add = (a, b, modern) => { if (b - a >= MIN_PIECE) pieces.push(modern ? { ...rest, pts: polylineSlice(r.pts, a, b), ...prof(a), modern: true } : { ...rest, pts: polylineSlice(r.pts, a, b), ...prof(a) }); };
  for (const [a, b] of keep1952) { add(from, a, true); add(a, b, false); from = b; }
  add(from, total, true);
  return pieces;
}

export function layoutFromWorld(w) {
  const roads = w.roads.flatMap(splitKept).map(r => ({ ...r, tex: r.trail ? 'gravel' : r.cls === 'motorway' || r.cls === 'motorway_link' ? 'motorway' : 'road',
                                                        ...(r.zp && r.zpLen === undefined ? { zpFrom: 0, zpLen: polylineLength(r.pts) } : {}) }));   // #1152
  return { roads, bridges: roads.filter(r => r.bridge), junctions: w.junctions, water: w.water, buildings: w.buildings,
           rail: w.rail, railBridges: w.railBridges || [], grades: w.grades || [], props: w.props || [], parking: w.parking || [], stations: w.stations || [], streams: w.streams || [], boundaries: w.boundaries || [], forests: w.forests || [], fields: w.fields || [], eraFields: w.era?.fields || [], eraHouses: w.era?.houses || [], busRoutes: w.busRoutes || [], anchors: w.anchors, bbox: w.bbox, sdf: w.waterSdf, sources: w.sources || [], origin: w.origin || null };
}

// #1196: a bridge carrying a measured height profile (b.prof, swissTLM3D) reads its surface from it; the deck line sits DECK_OFFSET below
export function bridgeDeckAt(b, t) { if (b.prof) return profileY(b.prof, t) - DECK_OFFSET; const u = Math.max(0, Math.min(1, t / (b.len || 1))); return b.h0 + (b.h1 - b.h0) * u; }
// Surface sits up to 0.3 m above the deck, fading in over the first/last 5 m so the bridge meets the terrain at both ends; an end
// flagged fade0/fade1 === false is a joint with the next piece of a chain (#78) and keeps the full offset.
// #227: an end seated on its bank (seat0/seat1) carries its deck line DECK_OFFSET below the bank top, so the surface meets the bank
// at the end and keeps the full offset. Fading it there instead puts a 6 % ramp in the last 5 m of the deck, and the kink where that
// ramp meets the level bank threw the car off the Sägeweg bridge.
export const DECK_OFFSET = 0.3;
export function bridgeDeckOffset(b, t) { const a = b.fade0 === false || b.seat0 ? Infinity : t, e = b.fade1 === false || b.seat1 ? Infinity : b.len - t; return DECK_OFFSET * Math.max(0, Math.min(1, Math.min(a, e) / 5)); }
export function bridgeSurfaceAt(b, t) { return b.prof ? profileY(b.prof, t) : bridgeDeckAt(b, t) + bridgeDeckOffset(b, t); }

// #76: railway bridges over roads. The road dips into a cut so the deck's underside (surface - deck) clears it by `clear` m;
// the cut ramps out along the road at `grade`, never deeper than `maxDepth`. #119: `wall` m thick stone walls retain the
// ground beside it instead of grass banks, their face `margin` m out from the road edge.
// #120: side roads joining inside a cut descend with it on arms ramping at sideGrade (the same street going on: grade).
export const UNDERPASS = { clear: 4.5, deck: 1.2, lift: 0.04, grade: 0.08, sideGrade: 0.12, margin: 1, wall: 2, maxDepth: 6, apron: 3, runout: 0.25 };

export function pointAtLength(pts, t) {
  let acc = 0;
  if (t <= 0) return pts[0].slice();
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (acc + L >= t) { const u = L ? (t - acc) / L : 0; return [ax + (bx - ax) * u, az + (bz - az) * u]; }
    acc += L;
  }
  return pts[pts.length - 1].slice();
}

// #2200: the running arc lengths of pts, summed as pointAtLength sums them (cum[i] = length up to point i)
export function polylineCum(pts) { const cum = new Float64Array(pts.length); for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return cum; }
// #2200: pointAtLength with the arc lengths given (polylineCum): a binary search for the first segment whose end reaches t, the
// one the linear scan stops at -- bit-identical to it
export function pointAtCum(pts, cum, t) {
  const n = pts.length;
  if (t <= 0) return pts[0].slice();
  if (!(cum[n - 1] >= t)) return pts[n - 1].slice();
  let lo = 0, hi = n - 2;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m + 1] >= t) hi = m; else lo = m + 1; }
  const [ax, az] = pts[lo], [bx, bz] = pts[lo + 1], L = Math.hypot(bx - ax, bz - az), u = L ? (t - cum[lo]) / L : 0;
  return [ax + (bx - ax) * u, az + (bz - az) * u];
}

// #2200: pointAtCum for a caller stepping forward along pts: the segment search resumes where the last call ended (and restarts if t
// goes back), so a walk costs one pass -- the same first segment whose end reaches t, so bit-identical to pointAtLength
export function cumWalker(pts, cum) {
  const n = pts.length; let seg = 0, last = -Infinity;
  return (t) => {
    if (t <= 0) return pts[0].slice();
    if (!(cum[n - 1] >= t)) return pts[n - 1].slice();
    if (t < last) seg = 0;
    last = t;
    while (!(cum[seg + 1] >= t)) seg++;
    const [ax, az] = pts[seg], [bx, bz] = pts[seg + 1], L = Math.hypot(bx - ax, bz - az), u = L ? (t - cum[seg]) / L : 0;
    return [ax + (bx - ax) * u, az + (bz - az) * u];
  };
}

function segmentHit(ax, az, bx, bz, cx, cz, dx, dz) {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qx = cx - ax, qz = cz - az, u = (qx * sz - qz * sx) / den, v = (qx * rz - qz * rx) / den;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { u, v, sin: Math.abs(den) / (Math.hypot(rx, rz) * Math.hypot(sx, sz)) } : null;
}

// #2200: the road segments are walked once against a grid (CROSS_CELL m) of the bridges' boxes, CROSS_PAD m wide; each bridge
// collects its hits in road, segment and bridge-segment order, and the arc lengths are summed as before (polylineCum), so the
// crossings come out bit-identical to the full scan
const CROSS_PAD = 1, CROSS_CELL = 64, crossKey = (i, j) => (i + 32768) * 65536 + (j + 32768);
export function railRoadCrossings(roads, railBridges) {
  const grid = new Map(), cell = (v) => Math.floor(v / CROSS_CELL), hits = railBridges.map(() => []);
  const boxes = railBridges.map((rb) => polylineBox(rb.pts, CROSS_PAD)), cumB = railBridges.map((rb) => polylineCum(rb.pts));
  boxes.forEach((box, n) => { for (let i = cell(box[0]); i <= cell(box[2]); i++) for (let j = cell(box[1]); j <= cell(box[3]); j++) { const key = crossKey(i, j); let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(n); } });
  const seen = new Set();
  for (const road of roads) {
    if (road.bridge) continue;
    const p = road.pts, layer = road.layer ?? 0;
    let ta = 0;
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1], la = Math.hypot(bx - ax, bz - az), x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), z0 = Math.min(az, bz), z1 = Math.max(az, bz);
      seen.clear();
      for (let gi = cell(x0); gi <= cell(x1); gi++) for (let gj = cell(z0); gj <= cell(z1); gj++) { const a = grid.get(crossKey(gi, gj)); if (!a) continue;
        for (const n of a) { if (seen.has(n)) continue; seen.add(n);
          const rb = railBridges[n], box = boxes[n];
          if (layer >= rb.layer || x1 < box[0] || x0 > box[2] || z1 < box[1] || z0 > box[3]) continue;
          for (let j = 0; j < rb.pts.length - 1; j++) {
            const [cx, cz] = rb.pts[j], [dx, dz] = rb.pts[j + 1], h = segmentHit(ax, az, bx, bz, cx, cz, dx, dz);
            if (h) hits[n].push({ road, bridge: n, x: ax + (bx - ax) * h.u, z: az + (bz - az) * h.u, tRoad: ta + la * h.u, tRail: cumB[n][j] + Math.hypot(dx - cx, dz - cz) * h.v, sin: h.sin });
          } } }
      ta += la;
    }
  }
  return hits.flat();
}

// #1044: ground roads under a road bridge; a deck end within DECK_END_GAP of the road is a join, not a crossing, and motorways stay up
export const DECK_END_GAP = 1;
export const UNDERPASS_SKIP_CLS = new Set(['motorway', 'motorway_link']);
export function roadBridgeCrossings(roads, decks) {
  return railRoadCrossings(roads.filter((r) => !UNDERPASS_SKIP_CLS.has(r.cls)), decks)
    .filter((c) => Math.min(c.tRail, polylineLength(decks[c.bridge].pts) - c.tRail) >= DECK_END_GAP);
}

// #1044: ground roads that end on a road deck's end keep their ground (the cut under the deck must not eat the bank road); pts run
// away from the deck, cut to `reach` m
// #2200: the roads with an end in the 1 m cells around p, as indices into roads in order -- a 1 m grid of the road ends per roads
// array, rebuilt only if the array's length changes; every road with an end within 0.5 m of p is among them
const END_INDEX = new WeakMap();
function roadEndCandidates(roads, ps) {
  let c = END_INDEX.get(roads);
  if (!c || c.len !== roads.length) {
    const m = new Map();
    roads.forEach((r, k) => { for (const q of [r.pts[0], r.pts[r.pts.length - 1]]) { const key = Math.floor(q[0]) + ',' + Math.floor(q[1]); let a = m.get(key); if (!a) m.set(key, a = []); if (a[a.length - 1] !== k) a.push(k); } });
    END_INDEX.set(roads, c = { m, len: roads.length });
  }
  const ks = new Set();
  for (const p of ps) { const cx = Math.floor(p[0]), cz = Math.floor(p[1]); for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) { const a = c.m.get(i + ',' + j); if (a) for (const k of a) ks.add(k); } }
  return [...ks].sort((a, b) => a - b).map((k) => roads[k]);
}
export function deckGuards(deckPts, roads, reach = 30) {
  const ends = [deckPts[0], deckPts[deckPts.length - 1]], near = (p) => ends.some((e) => Math.hypot(p[0] - e[0], p[1] - e[1]) <= 0.5), out = [];
  for (const road of roadEndCandidates(roads, ends)) {
    if (road.bridge) continue;
    const first = near(road.pts[0]), last = near(road.pts[road.pts.length - 1]);
    if (!first && !last) continue;
    out.push({ road, pts: cutPolyline(first ? road.pts : [...road.pts].reverse(), reach), hw: road.w / 2 });
  }
  return out;
}

// #1044: an underpass needs measured terrain (an all-zero block is the world file's no-data fill) and a floor above the nearby water
export const ROAD_UNDERPASS = { waterRadius: 400, waterArea: 1000, waterMargin: 1.0 };
export function terrainHasData(mmh, x, z) {
  if (!mmh) return false;
  const { hdr, data } = mmh, i0 = Math.floor((x - hdr.x0) / hdr.step) - 1, j0 = Math.floor((z - hdr.z0) / hdr.step) - 1;
  let zeros = 0;
  for (let j = j0; j < j0 + 4; j++) for (let i = i0; i < i0 + 4; i++)
    if (data[Math.max(0, Math.min(hdr.h - 1, j)) * hdr.w + Math.max(0, Math.min(hdr.w - 1, i))] === 0) zeros++;
  return zeros < 8;
}
function ringDistance(ring, x, z) {
  if (inRing(ring, x, z)) return 0;
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) best = Math.min(best, nearestOnPolyline([ring[j], ring[i]], x, z).d);
  return best;
}
function ringArea(ring) { let s = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return Math.abs(s) / 2; }
export function nearbyWaterLevel(water, x, z, u = ROAD_UNDERPASS) {
  let best = null, bd = u.waterRadius;
  for (const w of water) {
    if (ringArea(w.rings[0]) < u.waterArea) continue;
    const d = ringDistance(w.rings[0], x, z);
    if (d <= bd) { bd = d; best = w.level ?? 0; }
  }
  return best;
}

export function cutFlat(deckHalfWidth, sin, u = UNDERPASS) { return deckHalfWidth / Math.max(0.3, sin) + u.apron; }

// #119: a cut is an absolute floor along its road, level across the corridor: f0 under the deck band, ramping out at
// u.grade until it meets the ground. The road ribbon lies u.lift above the floor.
// #1196: heights measured by swissTLM3D. A deck profile [t, y] is pinned to the bank heights at both ends and keeps the measured samples
// from `B` m inward, mixing linearly toward the pin in between; gaps between samples interpolate linearly (profileY).
export const TLM_RAIL_TOP = 0.3, TLM_CLEAR_MIN = 3.0, TLM_FINE = { inner: 16, outer: 28, r: 4 }, TLM_UNDER_REACH = 8;
// #1202: the bare-earth DTM drops under a bridge, so a TLM rail deck gets its embankment back: along its span EMBANK.lip under the
// surface (the deck covers it; the road through is a cut, retained by its walls), eased in over the first and last metre so the 1 m
// patches smear no step; EMBANK.run m past each end at the end's surface, the rail running on; beyond that falling EMBANK.fall per
// metre, sideways past the deck's half-width too
export const EMBANK = { run: 6, fall: 0.67, lip: 0.3 };
export function embankAt(deck, x, z) {
  const p = deck.pts, n = nearestOnPolyline(p, x, z), inside = n.t > 1e-9 && n.t < deck.len - 1e-9;
  let lat = n.d, past = 0;
  if (!inside) { const k = n.t > 1e-9, e = k ? p[p.length - 1] : p[0], q = k ? p[p.length - 2] : p[1], l = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1;
    const ox = (e[0] - q[0]) / l, oz = (e[1] - q[1]) / l, vx = x - e[0], vz = z - e[1];
    past = Math.max(0, vx * ox + vz * oz); lat = Math.abs(vx * oz - vz * ox); }
  return bridgeSurfaceAt(deck, n.t) - (inside ? EMBANK.lip * Math.min(1, n.t, deck.len - n.t) : 0) - Math.max(0, lat - deck.hw) * EMBANK.fall - Math.max(0, past - EMBANK.run) * EMBANK.fall;
}
export function tlmProfile(samples, len, y0, y1) {
  const raw = samples.map(([t, y]) => [t, y]).filter(([t]) => t > 0 && t < len).sort((a, b) => a[0] - b[0]);
  if (!raw.length) return [[0, y0], [len, y1]];
  const B = Math.min(8, len / 4), at = (t) => profileY(raw, t);
  for (const t of [B, len - B]) if (!raw.some((p) => p[0] === t)) raw.push([t, at(t)]);
  raw.sort((a, b) => a[0] - b[0]);
  const mixed = raw.map(([t, y]) => {
    const w = t < B ? 1 - t / B : t > len - B ? 1 - (len - t) / B : 0;
    return [t, w ? y + ((t < B ? y0 : y1) - y) * w : y];
  });
  return [[0, y0], ...mixed, [len, y1]];
}
// the y of the nearest road point of `under` [x, z, y, kind] within TLM_UNDER_REACH of (x, z); a rail line below never counts
export function tlmUnderAt(under, x, z) {
  let best = null, bd = TLM_UNDER_REACH;
  for (const [ux, uz, uy, kind] of under) {
    if (kind !== 'road') continue;
    const d = Math.hypot(ux - x, uz - z);
    if (d <= bd) { bd = d; best = uy; }
  }
  return best;
}
// the cut floor under a deck: the measured road y yU, but at least TLM_CLEAR_MIN under the deck's underside, never deeper than maxDepth
export function tlmFloorTarget(surface, yU, ground, u = UNDERPASS) { return Math.max(Math.min(yU, surface - u.deck - TLM_CLEAR_MIN) - u.lift, ground - u.maxDepth); }
// #1196: a road whose highest point over the crossing (the ground over its carriageway: where the ribbon will lie) is already within 0.5 m of
// the measured road, and clear of the deck by TLM_CLEAR_MIN, needs no cut: a trough that shallow on a side slope only makes steps and
// spikes beside the road (Ankengasse under its road decks, 0.3 m over TLM). The ground alone is no measure: the ribbon lifts above it.
export const TLM_NO_CUT = 0.5;
export function tlmNoCut(roadTop, yU, surface, u = UNDERPASS) { return roadTop - yU <= TLM_NO_CUT - 0.05 && roadTop <= surface - u.deck - TLM_CLEAR_MIN; }
export function cutFloorTarget(deckMin, ground, u = UNDERPASS) { return Math.max(deckMin - u.deck - u.clear - u.lift, ground - u.maxDepth); }
// #120: the points the network cannot descend through (dead ends, bridge joins, arms out of budget) keep their ground:
// f0 >= ground - rise, rise = how far the floor climbs from the crossing to that point along the network
export function capFloor(f0, caps) {
  let out = { f0, capped: null };
  for (const p of caps) { const f = p.ground - p.rise; if (f > out.f0) out = { f0: f, capped: p }; }
  return out;
}
// #388: the min and max over every point of every road -- the extent the world's roads reach
export function roadBounds(roads) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const r of roads) for (const [x, z] of r.pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  return [x0, z0, x1, z1];
}
// #388: a road piece clipped at the world's edge goes on outside the world, so its end is no #120 dead end:
// a `dead` cap within tol of any side of the bounds is dropped. Interior dead caps and `bridge` caps still cap.
export function dropEdgeCaps(caps, bounds, tol = 1) {
  const [x0, z0, x1, z1] = bounds, atEdge = (v, a, b) => v <= a + tol || v >= b - tol;
  return caps.filter((p) => p.kind !== 'dead' || !(atEdge(p.x, x0, x1) || atEdge(p.z, z0, z1)));
}
// #120, review of #156: reach -> network -> cap until no cap lifts the floor any more. A cap only ever raises f0, so the last
// one applied is the shallowest floor seen: if the floor has still not settled after `tries` lifts, the cut keeps that floor
// (never the deeper one a cap rejected), rebuilds its arms from it and is flagged `unsettled` for the build to report.
export function settleCut(cut, network, tries = 8) {
  cut.unsettled = false;
  for (let k = 0; ; k++) {
    const net = network(cut), cap = capFloor(cut.f0, net.caps);
    cut.arms = net.arms;
    if (!cap.capped) return cut;
    cut.f0 = cap.f0; cut.capped = cap.capped;
    if (k === tries) { cut.arms = network(cut).arms; cut.unsettled = true; return cut; }
  }
}
export function cutFloor(c, s, u = UNDERPASS) { return c.f0 + (c.grade ?? u.grade) * Math.max(0, Math.abs(s) - c.flat); }
// #120: per side of the anchor t, how far a cut or arm reaches and why it stops: the floor meets the ground ('ground', first
// whole metre), its road piece ends first ('end'), or it is still below the ground after flat + maxDepth / grade ('budget')
export function armReach(a, groundAt, len, u = UNDERPASS) {
  const max = a.flat + u.maxDepth / (a.grade ?? u.grade);
  return [-1, 1].map((dir) => {
    const room = Math.max(0, dir < 0 ? a.t : len - a.t);   // #156: an anchor on a piece end can land a hair past it
    for (let s = 0; s <= Math.min(room, max); s++) if (cutFloor(a, s, u) >= groundAt(dir * s) - 1e-9) return { s, why: 'ground' };
    return room <= max ? { s: room, why: 'end' } : { s: max, why: 'budget' };
  });
}
// review of #156, #147: a cut or arm still below the ground at its budget ends there (capping it instead lifts the floor above
// the deck's underside and loses the underpass); past that end its floor runs out to the ground, losing the depth d left there
// over d / u.runout m, so the road has no step. groundAt(s): the ground at arc length s, signed from the anchor
export function budgetRunOut(c, reach, groundAt, u = UNDERPASS) {
  return reach.map((p, k) => {
    if (p.why !== 'budget') return null;
    const s = k ? p.s : -p.s, d = groundAt(s) - cutFloor(c, s, u);
    return d > 0 ? { d, len: d / u.runout } : null;
  });
}
// #1196: the highest ground over the cut's band (the centre line and both edges at hw: the carriageway plus margin and half a wall) at arc length t of pts. A cut ramp that ends where
// its floor meets the centre line's ground leaves a step across a road lying on a side slope: the ribbon past the cut is lifted over
// the higher edge, the ribbon in the cut is not.
export function roadwayGround(ground, pts, t, hw) {
  const [x, z] = pointAtLength(pts, t), [ax, az] = pointAtLength(pts, Math.max(0, t - 0.5)), [bx, bz] = pointAtLength(pts, t + 0.5), d = Math.hypot(bx - ax, bz - az) || 1;
  const nx = -(bz - az) / d * hw, nz = (bx - ax) / d * hw;
  return Math.max(ground(x, z), ground(x + nx, z + nz), ground(x - nx, z - nz));
}
// #1196: per side, how far past its reach (where its floor met the centre line) a cut's ramp runs on, until the floor clears the highest
// ground over the band it lowers (`roadway(s)`, s signed from the anchor): the cut stays on the lowered side of the slope, so the step the
// ribbon would make at the reach end becomes the ramp's own grade and no face is left at the end. Only a side that stopped on the ground gets one; it ends before a
// junction or a piece end (those are nodes of the network only inside the reach, so nothing is cut there), at most TLM_TAIL_MAX m.
export const TLM_TAIL_MAX = 40;
// #2200: the junctions in the JUNCTION_CELL cells a box covers, in array order (a 32 m grid per junctions array, rebuilt only
// if its length changes); the caller still tests each against the box
const JUNCTION_CELL = 32, JUNCTION_INDEX = new WeakMap();
function junctionsIn(junctions, box) {
  if (junctions.length < 64) return junctions;
  let c = JUNCTION_INDEX.get(junctions);
  if (!c || c.len !== junctions.length) {
    const m = new Map();
    junctions.forEach((q, k) => { const key = Math.floor(q[0] / JUNCTION_CELL) + ',' + Math.floor(q[1] / JUNCTION_CELL); let a = m.get(key); if (!a) m.set(key, a = []); a.push(k); });
    JUNCTION_INDEX.set(junctions, c = { m, len: junctions.length });
  }
  const i0 = Math.floor(box[0] / JUNCTION_CELL), i1 = Math.floor(box[2] / JUNCTION_CELL), j0 = Math.floor(box[1] / JUNCTION_CELL), j1 = Math.floor(box[3] / JUNCTION_CELL);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > c.m.size) return junctions;   // a box wider than the grid holds: the plain scan is cheaper
  const ks = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = c.m.get(i + ',' + j); if (a) for (const k of a) ks.push(k); }
  return ks.sort((a, b) => a - b).map((k) => junctions[k]);
}
export function armTail(a, roadway, len, junctions, u = UNDERPASS) {
  return [-1, 1].map((dir, k) => {
    if (a.stop?.[k] !== 'ground') return 0;
    const room = Math.max(0, dir < 0 ? a.t : len - a.t), r = a.reach[k];
    let limit = Math.min(TLM_TAIL_MAX, room - r);
    const box = polylineBox(a.pts, a.hw + 2);   // #2200: a junction outside it is farther than hw + 2 from the arm
    for (const [jx, jz] of junctionsIn(junctions, box)) { if (outsideBox(box, jx, jz)) continue; const n = nearestOnPolyline(a.pts, jx, jz); if (n.d < a.hw + 2) { const s = dir * (n.t - a.t); if (s > r) limit = Math.min(limit, s - r - a.hw - u.margin); } }
    let t = 0;
    while (t < limit && cutFloor(a, r + t, u) < roadway(dir * (r + t)) - 1e-9) t++;
    return Math.max(0, Math.min(t, limit));
  });
}
// #120: the nodes along a cut or arm inside its reach -- junction points on its road and the piece ends it reaches, never its
// own anchor; s is signed from the anchor; one node per 0.5 m (a piece end on a junction is one node, an end)
export function armNodes(a, junctions, len) {
  const out = [], add = (x, z, s, end) => {
    if (Math.abs(s) <= 0.5 || s < -a.reach[0] - 1e-9 || s > a.reach[1] + 1e-9 || out.some((o) => Math.hypot(o.x - x, o.z - z) < 0.5)) return;
    out.push({ x, z, s, end });
  };
  add(...a.pts[0], -a.t, true); add(...a.pts[a.pts.length - 1], len - a.t, true);
  const box = polylineBox(a.pts, a.hw + 2);   // #2200: a junction outside it is farther than hw + 2 from the arm
  for (const [jx, jz] of junctionsIn(junctions, box)) { if (outsideBox(box, jx, jz)) continue; const n = nearestOnPolyline(a.pts, jx, jz); if (n.d < a.hw + 2) add(jx, jz, n.t - a.t, false); }
  return out;
}
const sameStreet = (a, b) => a.id === b.id || (!!a.n && a.n === b.n);
// #156: how long a side road starting at t on `pts` stays in the corridor of the cut or arm `a` it leaves, and the floor of `a`
// where it gets out. Leaving square-on that is the corridor's half-width at the junction's own floor; leaving at a slant it is
// longer, and `a`'s floor climbs under it meanwhile, so the side road waits level at the floor where it gets out -- held at the
// junction's floor it would sink below `a`'s road and step across its carriageway where its own corridor ends.
function leaveCorridor(a, pts, t, floor, u, level = a.hw + u.margin + u.wall / 2) {
  const len = polylineLength(pts);
  const inside = (s) => { const [x, z] = pointAtLength(pts, t + s); return cutFloorAt(a, x, z, u) !== null; };
  let best = { flat: level, f0: floor };
  for (const dir of [-1, 1]) {
    const room = dir < 0 ? t : len - t;
    let s = 0;
    while (s + 0.25 <= room && inside(dir * (s + 0.25))) s += 0.25;
    if (s + 0.25 <= room) for (let lo = s, hi = s + 0.25, k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (inside(dir * m)) lo = s = m; else hi = m; }
    if (s <= best.flat + 1e-6) continue;
    const [x, z] = pointAtLength(pts, t + dir * s);
    best = { flat: s, f0: cutFloorAt(a, x, z, u) };
  }
  return best;
}
// #575: the same street going on has no trough to cross, so its arm starts at `floor` and ramps at u.grade at once. But where it
// leaves `a`'s corridor at a slant while `a`'s floor there lies lower (a is still on its level part, or climbs slower along its
// own road than the arm does along its), the terrain steps from a's floor up to the arm's where the corridor ends: 0.3 m and
// more in one metre. Where the arm lies more than ARM_STEP above a's floor there, it waits level ARM_DROP lower there instead,
// as a side road does. A smaller gap leaves the arm as it is: lowering it moves where it meets the ground, and with it the
// nodes it reaches (the Koenigsweg crossing at 4609/5563 loses its whole cut to a cap node that a 2 m longer arm reaches).
const ARM_STEP = 0.3, ARM_DROP = 0.15;
function continuedFloor(a, pts, t, floor, u) {
  const out = leaveCorridor(a, pts, t, floor, u, 0), own = floor + u.grade * out.flat;
  return own - out.f0 > ARM_STEP ? { flat: out.flat, f0: Math.max(floor, own - ARM_DROP) } : { flat: 0, f0: floor };
}
// #120: every road piece meeting the cut (or one of its arms) at a node below the ground descends with it: an arm anchored
// there, starting at the floor of the road it leaves and ramping back up at u.grade (same street) or u.sideGrade. Breadth-
// first, each piece once. What cannot take an arm becomes a cap point for capFloor.
// #2200: a road's box 0.6 m wide (the reach a node touches it within), per pts array -- rebuilt only if the array's length changes
const TOUCH_BOXES = new WeakMap();
function touchBox(pts) { let c = TOUCH_BOXES.get(pts); if (!c || c.len !== pts.length) TOUCH_BOXES.set(pts, c = { box: polylineBox(pts, 0.6), len: pts.length }); return c.box; }
export function cutNetwork(cut, roads, junctions, ground, u = UNDERPASS, tail = false) {
  const arms = [], caps = [], used = new Set([cut.road]), queue = [{ a: cut, rise0: 0 }];
  while (queue.length) {
    const { a, rise0 } = queue.shift();
    for (const nd of armNodes(a, junctions, polylineLength(a.pts))) {
      const floor = cutFloor(a, nd.s, u), g = ground(nd.x, nd.z), rise = rise0 + floor - a.f0;
      if (floor >= g - 0.05) continue;
      const touch = roads.filter((o) => o !== a.road && !outsideBox(touchBox(o.pts), nd.x, nd.z) && nearestOnPolyline(o.pts, nd.x, nd.z).d < 0.6), open = touch.filter((o) => !o.bridge && (o.layer ?? 0) === 0);
      if (open.length < touch.length) caps.push({ x: nd.x, z: nd.z, rise, ground: g, kind: 'bridge' });
      else if (nd.end && !open.length) caps.push({ x: nd.x, z: nd.z, rise, ground: g, kind: 'dead' });
      for (const o of open) {
        if (used.has(o)) continue;
        used.add(o);
        // a side road crosses the trough it leaves before it can ramp, so it stays level over that corridor (else the floor
        // steps up by grade * corridor where the parent's corridor ends); the same street going on has no trough to cross
        const on = sameStreet(o, a.road), t = nearestOnPolyline(o.pts, nd.x, nd.z).t, lev = on ? continuedFloor(a, o.pts, t, floor, u) : leaveCorridor(a, o.pts, t, floor, u);
        const arm = { pts: o.pts, road: o, t, hw: o.w / 2, flat: lev.flat, f0: lev.f0, grade: on ? u.grade : u.sideGrade, x: nd.x, z: nd.z };
        const r = armReach(arm, (s) => ground(...pointAtLength(o.pts, t + s)), polylineLength(o.pts), u);
        arm.reach = r.map((p) => p.s); arm.stop = r.map((p) => p.why);
        if (tail) arm.tail = armTail(arm, (s) => roadwayGround(ground, o.pts, t + s, arm.hw + u.margin + u.wall / 2), polylineLength(o.pts), junctions, u);   // #1196: a TLM cut
        arm.out = budgetRunOut(arm, r, (s) => ground(...pointAtLength(o.pts, t + s)), u);   // an arm out of budget runs out to the ground
        arms.push(arm); queue.push({ a: arm, rise0: rise });
      }
    }
  }
  return { arms, caps };
}
// the floor at (x, z), or null outside the corridor and the reach; past an end with a run-out (`out`, see cutNetwork) it rises
// from the floor there to `ground` on the centre line, linearly in the depth left
export function cutFloorAt(c, x, z, u = UNDERPASS, ground = null, n = nearestOnPolyline(c.pts, x, z)) {   // n (#1234): the point's nearest road point, if the caller has it
  const s = n.t - c.t, k = s < 0 ? 0 : 1, past = Math.abs(s) - c.reach[k];
  if (n.d > (c.lat ?? c.hw + u.margin + u.wall / 2)) return null;   // #156: lat, if set, keeps the patch bleed behind the wall
  const b = c.roundEnds ? 0 : beyondEnd(c.pts, x, z, n.t);     // roundEnds (the hideout's cuts): the corridor runs on as a level disc
  if (b !== 0 && Math.abs(s) < 1e-9) return null;                 // behind an anchor at the road end: the road it leaves covers that
  // #1260: past the flat span never over the road's own profile (cap(t), a road cut's arm on a profiled road); under the profile it
  // descends from f0 at the grade, so the floor leaves the flat span without a step. Only on a side that runs on into a tail: where
  // the ramp ends at its reach, the ground past it is where the uncapped ramp met it, and a capped floor would stop short of it
  const off = Math.abs(s + b) - c.flat, capped = (y) => off > 0 && c.cap && c.tail?.[k] > 0 ? Math.min(y, Math.max(c.cap(n.t), c.f0 - (c.grade ?? u.grade) * off)) : y;
  if (past <= (c.tail?.[k] ?? 0)) return capped(cutFloor(c, s + b, u));   // #1196: the ramp's tail runs on past the reach
  const o = c.out?.[k];
  if (!o || !ground || past > o.len) return null;
  return capped(ground(...pointAtLength(c.pts, n.t)) - o.d * (1 - past / o.len));
}
// #156: how far (x, z) lies past the polyline's end along its last segment (+), or behind its start along the first (-), when
// the nearest road point t is that end; else 0
function beyondEnd(pts, x, z, t) {
  const last = pts.length - 1, atStart = t <= 1e-9, atEnd = !atStart && t >= polylineLength(pts) - 1e-9;
  if (!atStart && !atEnd) return 0;
  const [ax, az] = atStart ? pts[1] : pts[last - 1], [bx, bz] = atStart ? pts[0] : pts[last], L = Math.hypot(bx - ax, bz - az) || 1;
  const ext = Math.max(0, ((x - bx) * (bx - ax) + (z - bz) * (bz - az)) / L);
  return atStart ? -ext : ext;
}
// PR #156, option (a): (x, z) lies in a shared trough when its two nearest road corridors face each other across it (the
// directions to their nearest points within 30 deg of opposite) and their edges there are less than margin + wall + margin
// apart. No wall fits between them without standing in one of the corridors, so the two roads share one trough with no bank
// between them to retain (the Bahndammstrasse and the service road beside it). A junction corner is not one: its roads meet.
export function sharedTrough(x, z, roads, u = UNDERPASS) {
  const near = roads.map((r) => { const n = nearestOnPolyline(r.pts, x, z), [px, pz] = pointAtLength(r.pts, n.t); return { d: n.d, e: n.d - r.w / 2, hw: r.w / 2, px, pz }; }).sort((p, q) => p.e - q.e);
  if (near.length < 2 || near[0].d < 1e-9 || near[1].d < 1e-9) return false;
  const [a, b] = near, facing = ((a.px - x) * (b.px - x) + (a.pz - z) * (b.pz - z)) / (a.d * b.d) <= -Math.cos(Math.PI / 6);
  return facing && Math.hypot(a.px - b.px, a.pz - b.pz) - a.hw - b.hw < u.margin + u.wall + u.margin;
}
// the part of its road a cut or arm lowers, run-outs included: [t0, t1]
export function armSpan(c) { return [c.t - c.reach[0] - (c.out?.[0]?.len ?? 0) - (c.tail?.[0] ?? 0), c.t + c.reach[1] + (c.out?.[1]?.len ?? 0) + (c.tail?.[1] ?? 0)]; }
export function cutBounds(c, u = UNDERPASS) {
  const [a, b] = armSpan(c), pad = c.hw + u.margin + u.wall + 1, n = Math.max(1, Math.ceil(b - a));
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let k = 0; k <= n; k++) { const [x, z] = pointAtLength(c.pts, a + (b - a) * k / n); x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  return [x0 - pad, z0 - pad, x1 + pad, z1 + pad];
}

export function mergeIntervals(iv) {
  const out = [];
  for (const [a, b] of [...iv].sort((p, q) => p[0] - q[0])) { const last = out[out.length - 1]; if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); }
  return out;
}
// #119: wall pieces along a road over the (merged) spans, `offset` m to each side; (nx, nz) points away from the road.
// #156: each piece is the chord of the wall line itself (both ends offset along the road's normal there, as wallSpans tests
// them), so on the outside of a bend the pieces still meet; where the wall line folds back on the inside of a tight bend the
// piece keeps the road's chord, moved out.
export function wallStations(pts, intervals, offset, step, sides = [-1, 1]) {
  const out = [];
  for (const [a, b] of mergeIntervals(intervals)) {
    const n = Math.max(1, Math.round((b - a) / step)), len = (b - a) / n;
    for (let k = 0; k < n; k++) {
      const t = a + (k + 0.5) * len, [x0, z0] = pointAlong(pts, t - len / 2), [x1, z1] = pointAlong(pts, t + len / 2), rot = Math.atan2(z1 - z0, x1 - x0);
      for (const side of sides) {
        const [ax, az] = wallPoint(pts, t - len / 2, offset, side), [bx, bz] = wallPoint(pts, t + len / 2, offset, side);
        const along = (bx - ax) * Math.cos(rot) + (bz - az) * Math.sin(rot) > 1e-6;
        const r = along ? Math.atan2(bz - az, bx - ax) : rot, nx = -Math.sin(r) * side, nz = Math.cos(r) * side;
        out.push(along ? { t, side, len: Math.hypot(bx - ax, bz - az), rot: r, nx, nz, x: (ax + bx) / 2, z: (az + bz) / 2 }
          : { t, side, len, rot, nx, nz, x: (x0 + x1) / 2 + nx * offset, z: (z0 + z1) / 2 + nz * offset });
      }
    }
  }
  return out;
}
// #156: the cap piece for an acute corner, where a wall run stops short of another road's corridor and the run of that road
// stops short of this one. a, b: a point q on each road's centre line, its unit normal n towards the corner, its half width hw.
// The piece lies across the corner's bisector, its centre where its inner face meets both margins, its ends `end` m off both
// edges (the run-end distance); null at 90 deg or more, where the two runs close the corner themselves.
export function cornerPiece(a, b, end, u = UNDERPASS) {
  const cosA = -(a.n[0] * b.n[0] + a.n[1] * b.n[1]), det = a.n[0] * b.n[1] - a.n[1] * b.n[0];
  if (cosA <= 1e-9 || Math.abs(det) < 1e-9) return null;
  const sinH = Math.sqrt((1 - cosA) / 2), cosH = Math.sqrt((1 + cosA) / 2), c = u.margin + u.wall / 2 * sinH, len = 2 * (c - end) / cosH;
  if (len <= 0) return null;
  const ra = a.n[0] * a.q[0] + a.n[1] * a.q[1] + a.hw + c, rb = b.n[0] * b.q[0] + b.n[1] * b.q[1] + b.hw + c;
  const x = (ra * b.n[1] - rb * a.n[1]) / det, z = (a.n[0] * rb - b.n[0] * ra) / det;
  const bx = a.n[0] + b.n[0], bz = a.n[1] + b.n[1], L = Math.hypot(bx, bz), nx = bx / L, nz = bz / L;
  return { x, z, len, rot: Math.atan2(nz, nx) + Math.PI / 2, nx, nz };
}
// the point `offset` m to `side` of the road at t, along the road's normal there (tangent over +-0.1 m, so a vertex gets the mitre)
export function wallPoint(pts, t, offset, side) {
  const [x0, z0] = pointAlong(pts, t - 0.1), [x1, z1] = pointAlong(pts, t + 0.1), rot = Math.atan2(z1 - z0, x1 - x0), [x, z] = pointAlong(pts, t);
  return [x - Math.sin(rot) * side * offset, z + Math.cos(rot) * side * offset];
}
// pointAtLength, but past either end it goes on along the end segment (a wall overhang keeps its normal there)
function pointAlong(pts, t) {
  const len = polylineLength(pts);
  if (t >= 0 && t <= len) return pointAtLength(pts, t);
  const [ax, az] = t < 0 ? pts[0] : pts[pts.length - 1], [bx, bz] = t < 0 ? pts[1] : pts[pts.length - 2], L = Math.hypot(bx - ax, bz - az) || 1, e = t < 0 ? t : len - t;
  return [ax + (bx - ax) / L * e, az + (bz - az) / L * e];
}
// #120: the parts of the spans where the wall centre line (`offset` m to `side`, normal as in wallStations) stays outside
// `blocked` -- another road's corridor -- sampled every 0.25 m, so a run ends at that road's wall face; bits < 0.5 m dropped
export function wallSpans(pts, intervals, offset, side, blocked, overhang = 0) {
  const out = [], len = polylineLength(pts);
  // on the road, or at most `overhang` m past its ends (#156, see pointAlong): past an end pointAtLength clamps and the normal
  // is lost (review of #156)
  for (const [a, b] of mergeIntervals(intervals).map(([a, b]) => [Math.max(-overhang, a), Math.min(len + overhang, b)]).filter(([a, b]) => b - a >= 0.5)) {
    const n = Math.max(1, Math.ceil((b - a) / 0.25)), freeAt = (t) => !blocked(...wallPoint(pts, t, offset, side));
    // #156: between a free and a blocked sample, the last free t to the centimetre
    const edge = (free, blockedT) => { for (let k = 0; k < 6; k++) { const m = (free + blockedT) / 2; if (freeAt(m)) free = m; else blockedT = m; } return free; };
    let start = null, last = null, prev = null;
    for (let k = 0; k <= n; k++) {
      const t = a + (b - a) * k / n, free = freeAt(t);
      if (free) { if (start === null) start = prev === null ? t : edge(t, prev); last = t; }
      if ((!free || k === n) && start !== null) { const end = free ? last : edge(last, t); if (end - start >= 0.5) out.push([start, end]); start = null; }
      prev = t;
    }
  }
  return out;
}

export function patchCells([bx0, bz0, bx1, bz1], G) {
  const cl = (v, n) => Math.max(0, Math.min(n - 1, v)), out = [];
  const i0 = cl(Math.floor((bx0 - G.x0) / G.dx), G.nx), i1 = cl(Math.floor((bx1 - G.x0) / G.dx), G.nx);
  const j0 = cl(Math.floor((bz0 - G.z0) / G.dz), G.nz), j1 = cl(Math.floor((bz1 - G.z0) / G.dz), G.nz);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push([i, j]);
  return out;
}

// #259: the ground around a stone bridge's banks is drawn in 1 m patches of the smoothed measured terrain, so the bank top an abutment
// stands on, the roads draped there and the ground the car drives on do not depend on where the coarse 16 m mesh rows fall.
// Full weight up to `inner` from a bank, blended back to the coarse mesh by `outer`, where the patches meet it without a crack.
export const FINE_BANK = { inner: 48, outer: 72 };
// #1196: a centre is [x, z] (radii from `opts`) or { x, z, inner, outer } with its own radii; the heaviest centre wins
export function fineWeight(x, z, centres, opts = FINE_BANK) {
  let w = 0;
  for (const c of centres) {
    const cx = c.x ?? c[0], cz = c.z ?? c[1], { inner, outer } = c.x === undefined ? opts : c;
    const t = Math.max(0, Math.min(1, (Math.hypot(x - cx, z - cz) - inner) / (outer - inner)));
    w = Math.max(w, 1 - t * t * (3 - 2 * t));
  }
  return w;
}
// the cells with any point closer than `outer` to a bank: every edge they share with an unpatched cell lies at outer or beyond
// (#1196: a centre may be { x, z, outer } with its own radius)
export function fineCells(centres, G, outer = FINE_BANK.outer) {
  const out = new Map();
  for (const c of centres) {
    const cx = c.x ?? c[0], cz = c.z ?? c[1], o = c.outer ?? outer;
    for (const [i, j] of patchCells([cx - o, cz - o, cx + o, cz + o], G)) {
      const x = Math.max(G.x0 + i * G.dx, Math.min(cx, G.x0 + (i + 1) * G.dx)), z = Math.max(G.z0 + j * G.dz, Math.min(cz, G.z0 + (j + 1) * G.dz));
      if (Math.hypot(x - cx, z - cz) < o) out.set(i + ',' + j, [i, j]);
    }
  }
  return [...out.values()];
}
// #259: the measured ground under a bank, low-passed with a tent of half-width r -- the smoothing a linear mesh of r-metre cells
// gives, but centred on every point, so no row phase enters. Tabulated on a `step` grid anchored at world multiples of step
// (whatever the box), filtered separably, read bilinearly; box is [x0, z0, x1, z1], reads outside it clamp to its edge.
export function smoothedGround(h, [bx0, bz0, bx1, bz1], r = 16, step = 2) {
  const k = Math.round(r / step), x0 = Math.floor(bx0 / step) * step, z0 = Math.floor(bz0 / step) * step;
  const nx = Math.ceil((bx1 - x0) / step) + 1, nz = Math.ceil((bz1 - z0) / step) + 1, W = nx + 2 * k, D = nz + 2 * k;
  const wt = []; let ws = 0; for (let a = -k; a <= k; a++) { wt.push(1 - Math.abs(a) / (k + 1)); ws += wt[wt.length - 1]; }
  const raw = new Float64Array(W * D); for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) raw[j * W + i] = h(x0 + (i - k) * step, z0 + (j - k) * step);
  const rows = new Float64Array(nx * D); for (let j = 0; j < D; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let a = 0; a <= 2 * k; a++) s += wt[a] * raw[j * W + i + a]; rows[j * nx + i] = s / ws; }
  const g = new Float64Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let a = 0; a <= 2 * k; a++) s += wt[a] * rows[(j + a) * nx + i]; g[j * nx + i] = s / ws; }
  return (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1, (x - x0) / step)), fz = Math.max(0, Math.min(nz - 1, (z - z0) / step));
    const i = Math.min(Math.floor(fx), nx - 2), j = Math.min(Math.floor(fz), nz - 2), u = fx - i, v = fz - j, at = (a, b) => g[b * nx + a];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}
// the (n+1)^2 vertex heights of cell (i, j) cut into n x n, row-major, from h(x, z)
export function cellHeights(i, j, G, n, h) {
  const W = n + 1, p = new Float32Array(W * W);
  for (let b = 0; b < W; b++) for (let k = 0; k < W; k++) p[b * W + k] = h(G.x0 + (i + k / n) * G.dx, G.z0 + (j + b / n) * G.dz);
  return p;
}

// #1265: the same cell split along its a-c diagonal (u = v) instead of b-d
export function triLerpFlip(ha, hb, hc, hd, u, v) { return u >= v ? ha + (hd - ha) * u + (hc - hd) * v : ha + (hb - ha) * v + (hc - hb) * u; }
// #1265: whether a sub-cell beside a wall with unit normal (nx, nz) is split along a-c: the diagonal that reaches less across the
// wall (|diagonal . n|); the cell's sides reach |nx| and |nz|, so a triangle never reaches more than 1 m across it
export function splitFlip(nx, nz) { return Math.abs(nx + nz) < Math.abs(nx - nz); }
export function triLerp(ha, hb, hc, hd, u, v) { return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v); }
// height inside an n x n patch (row-major (n + 1)^2 heights) at cell fractions u, v, with the ground mesh's own split
// #1265: flips (n x n, row-major), where set, splits that sub-cell along its a-c diagonal instead
export function patchH(p, n, u, v, flips = null) {
  const sx = u * n, sz = v * n, a = Math.min(Math.floor(sx), n - 1), b = Math.min(Math.floor(sz), n - 1), W = n + 1;
  return (flips && flips[b * n + a] ? triLerpFlip : triLerp)(p[b * W + a], p[(b + 1) * W + a], p[(b + 1) * W + a + 1], p[b * W + a + 1], sx - a, sz - b);
}

// #1152: a road's smooth height profile (zp, pipeline/road_profiles.py): heights every PROFILE_STEP m along the road, the
// last at its full length; a 1952 piece reads it from zpFrom on (splitKept), so zpLen is always the whole road's length
export const PROFILE_STEP = 4;
export function profileAt(zp, len, t) {
  const n = zp.length; if (n === 1 || t <= 0) return zp[0]; if (t >= len) return zp[n - 1];
  const k = Math.min(Math.floor(t / PROFILE_STEP), n - 2), s0 = k * PROFILE_STEP, s1 = k === n - 2 ? len : s0 + PROFILE_STEP;
  return zp[k] + (zp[k + 1] - zp[k]) * (t - s0) / ((s1 - s0) || 1);
}
export function roadProfileH(r, t) { return profileAt(r.zp, r.zpLen, (r.zpFrom || 0) + t); }
// #1152: the terrain beside a profiled road is fitted to it, #42's grade cut generalised to cut and fill: flat at the
// profile within hw + margin (margin = one patch sub-cell diagonal + 0.5, so no drawn triangle reaching the carriageway
// rises over it), then a 1:bank bank back to the mesh, the change capped so it is 0 at `outer`
export const FIT = { bank: 2, maxBank: 12, eps: 0.01, ramp: 16 };
// #1243: a fine patch side next to a coarser cell lies on the coarser cell's straight edge. `values` are the n+1 samples
// along the side, `step` the fine segments per coarse segment; every step-th sample stays, the rest are interpolated
export function snapSeamEdge(values, step) {
  const out = values.slice(); if (step <= 1) return out;
  for (let a = 0; a + step < values.length; a += step) for (let k = 1; k < step; k++) out[a + k] = values[a] + (values[a + step] - values[a]) * k / step;
  return out;
}
export function fitMargin(n, cell = MESH_CELL) { return cell / n * Math.SQRT2 + 0.5; }
export function fitRoad(r, h0, margin) {
  const pts = dropRepeats(r.pts), cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1], h = (t) => roadProfileH(r, t), at = cumWalker(pts, cum); let maxGap = 0;
  for (let t = 0; t <= len + 2; t += 4) { const s = Math.min(t, len), [x, z] = at(s); maxGap = Math.max(maxGap, Math.abs(h(s) - h0(x, z))); }
  const hw = r.w / 2; return { pts, hw, cum, h, len, outer: hw + margin + Math.min(FIT.bank * (maxGap + 0.5), FIT.maxBank) };
}
// one road's change at distance d from its axis, station t. The flat band (d <= hw + margin) is always exactly at the
// profile -- truncating the cut there leaves the terrain over the carriageway. Beyond it the change banks back at 1:bank
// where that reaches 0 inside `outer`, else linearly to 0 at `outer` (a steeper face, as a deep cutting's wall is):
// continuous either way, so no crack against the mesh.
function fitDelta(f, d, t, m, margin, x, z) {
  // the band lies at the profile itself: an allowance `sag` under it (#1152 AC 9, the profile's change over one sub-cell
  // diagonal) left the ground up to 0.6 m under a road's edges on a 10 % grade; where a lattice triangle still rises over
  // the carriageway (at most ~0.2 m, at road ends), ribbonLift (#290) lifts the strip over it
  const y = f.at ? f.at(t, x, z, d) : f.h(t);   // #1231: a carriageway paired with another lies on their shared crossfall
  const need = y - m, over = Math.max(0, d - f.hw - margin), span = f.outer - f.hw - margin;
  const mag = Math.min(Math.abs(need) - over / FIT.bank, Math.abs(need) * (1 - over / (span || 1)));
  return Math.sign(need) * Math.max(0, mag);
}
// the lowest of the roads reaching this point wins, as a grade cut does (gradedH): where two profiled roads at different
// heights share a cell, the ground goes to the lower one, so neither road is covered by the terrain beside the other
// A road counts only with segments where (x, z) is locally nearest to it: around a bend on a grade a segment further along
// reaches with its station's lower profile too, and the lowest-wins rule took it (the ground up to 1 m under the carriageway
// on the Sisseln Hauptstrasse). Both legs of a hairpin are local minima, so there the lower leg still wins.
function segFoot(f, i, x, z) {
  const [ax, az] = f.pts[i], [bx, bz] = f.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  return { d: Math.hypot(x - ax - u * dx, z - az - u * dz), t: f.cum[i] + u * Math.sqrt(L2) };
}
function nearerNeighbour(f, i, x, z, d) {
  return (i > 0 && segFoot(f, i - 1, x, z).d < d - 1e-9) || (i + 2 < f.pts.length && segFoot(f, i + 1, x, z).d < d - 1e-9);
}
// #2488: a road ramped up to a lifted deck stands on its own embankment along the ramp (f.embankEnds: which ends ramp, RAMPED;
// f.embankLen m from such an end): within its flat band there its fit wins over a lower road's bank (the Sissle bridge ramp
// at the Smile roundabout: the roundabout's own bank pulled the ramp's side 1.3 m down on light). A lower road's flat band
// still wins: there that road keeps its ground (the Zürcherstrasse beside the A3's ramped bank roads).
const onEmbankment = (f, t) => !!f.embankEnds && f.embankEnds.some((atStart) => (atStart ? t : f.len - t) <= f.embankLen);
export function roadFitAt(cands, x, z, m, margin) {
  let best = 0, any = false, bank = null, otherBand = Infinity;
  for (const { f, i } of cands) {
    const { d, t } = segFoot(f, i, x, z);
    if (d >= f.outer || nearerNeighbour(f, i, x, z, d)) continue;
    const delta = fitDelta(f, d, t, m, margin, x, z);
    if (!any || delta < best) { best = delta; any = true; }
    if (d <= f.hw + margin && onEmbankment(f, t)) bank = bank === null ? delta : Math.max(bank, delta);
    else if (d <= f.hw + margin) otherBand = Math.min(otherBand, delta);
  }
  if (bank !== null && otherBand >= bank) return bank;
  return any ? best : 0;
}
// #2620: lowest-wins hands two fitted roads whose flat bands overlap (Kirchgasse below the Schulhausstrasse's service
// road, their edges 6 m apart) to the lower one, so the higher road's edge floats over its band. In a 1 m conflict cell
// this split gives the ground to the carriageway it is beside: on a carriageway (d < hw) lowest wins as before, past every
// carriageway edge its own flat band holds (margin wide, so each road keeps fitted ground past its edge), and beyond the
// bands it is roadFitAt's lowest-wins as before. Where two bands cover the same point (a junction corner, the edges
// within 2 m) the higher ground wins: the cliff between the roads then falls outside both roads' edge samples instead of
// through them, and the corner reads as a curb.
export function splitFitAt(cands, x, z, m, margin) {
  let on = null, band = null;
  for (const { f, i } of cands) {
    const { d, t } = segFoot(f, i, x, z);
    if (d >= f.outer || nearerNeighbour(f, i, x, z, d)) continue;
    const delta = fitDelta(f, d, t, m, margin, x, z);
    if (d < f.hw) on = on === null || delta < on ? delta : on;
    else if (d - f.hw <= margin) band = band === null || delta > band ? delta : band;
  }
  if (on !== null) return on;
  if (band !== null) return band;
  return roadFitAt(cands, x, z, m, margin);
}
// #1231: OSM draws a dual carriageway's two one-way ways closer than their drawn widths (the A3: axes 11.4 m apart, each
// 14 m wide), and each has its own profile, so the higher strip's edge stood over the lower one. Paired carriageways
// share one surface between their axes -- a crossfall from one profile to the other -- and each is drawn only up to its
// share of the gap. Pairs: one-way, profiled, not a bridge, running opposite ways (cos <= -cos: a slip lane beside its
// motorway runs the same way and ramps off to its own height) and within fade of touching.
// grade caps the crossfall: where two ways converge (a merge, a slip road's gore) the gap goes to 0 and the slope with it to infinity.
// taper: metres over which the crossfall comes in from an open end (dualEnds), so the tilt never jumps within a ribbon step.
export const DUAL = { cos: 0.9, fade: 2, grade: 0.06, taper: 24 };
const dualable = (r) => r.oneway && r.zp && !r.bridge;
// #1272: one-way bridge decks paired the same way as the ground carriageways (the A3's two decks over the Zürcherstrasse): decks maps
// each such deck to the decks and ground ways beside it, ground each ground way to the decks beside it (their strips clip at each other)
export function deckTwins(roads) {
  const as = roads.filter((r) => r.oneway && (r.bridge || r.zp)).map((r) => ({ ...r, bridge: false, zp: r.zp ?? [0], orig: r })), pairs = dualPartners(as);
  const decks = new Map(), ground = new Map();
  for (const [a, bs] of pairs) { const o = a.orig, ds = bs.filter((b) => b.orig.bridge).map((b) => b.orig);
    if (o.bridge && ds.length) decks.set(o, bs.map((b) => b.orig)); else if (!o.bridge && ds.length) ground.set(o, ds); }
  for (const [g, ds] of ground) { const keep = ds.filter((d) => decks.has(d)); if (keep.length) ground.set(g, keep); else ground.delete(g); }
  return { decks, ground };
}
const DUAL_LEN = new WeakMap(), dualLen = (r) => { let l = DUAL_LEN.get(r); if (l === undefined) DUAL_LEN.set(r, l = polylineLength(r.pts)); return l; };   // the fit asks per lattice vertex
function axisDir(pts, t, cum = null) { const at = (q) => (cum ? pointAtCum(pts, cum, q) : pointAtLength(pts, q)), a = at(Math.max(0, t - 1)), b = at(t + 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
// b seen from the point (x, z) on a's axis at station s: its nearest point, or null where b is past its end or not parallel
function partnerFoot(a, s, b, x, z, cumA = null, cumB = null) {   // cumA/cumB (#2200): a's and b's polylineCum, if the caller has them
  if (pastEnd(b.pts, x, z) !== 0) return null;
  const n = nearestOnPolyline(b.pts, x, z), da = axisDir(a.pts, s, cumA), db = axisDir(b.pts, n.t, cumB);
  return da[0] * db[0] + da[1] * db[1] <= -DUAL.cos ? n : null;
}
// #2200: per item, the items whose box lies within `pad` of its own, in array order -- a DUAL_CELL grid over the boxes; a
// non-finite pad (a road without a width) gives every item, as the plain scan did
const DUAL_CELL = 128;
function boxNeighbours(items, pad) {
  if (!Number.isFinite(pad)) return () => items;
  const m = new Map(), cell = (v) => Math.floor(v / DUAL_CELL);
  items.forEach((it, k) => { for (let i = cell(it.box[0]); i <= cell(it.box[2]); i++) for (let j = cell(it.box[1]); j <= cell(it.box[3]); j++) { const key = i + ',' + j; let a = m.get(key); if (!a) m.set(key, a = []); a.push(k); } });
  return (it) => {
    const ks = new Set();
    for (let i = cell(it.box[0] - pad - 1); i <= cell(it.box[2] + pad + 1); i++) for (let j = cell(it.box[1] - pad - 1); j <= cell(it.box[3] + pad + 1); j++) { const a = m.get(i + ',' + j); if (a) for (const k of a) ks.add(k); }
    return [...ks].sort((a, b) => a - b).map((k) => items[k]);
  };
}
export function dualPartners(roads) {
  const cand = roads.filter(dualable).map((r) => { const xs = r.pts.map((p) => p[0]), zs = r.pts.map((p) => p[1]); return { r, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], len: polylineLength(r.pts), cum: polylineCum(r.pts) }; });
  const out = new Map(), add = (a, b) => { if (!out.has(a)) out.set(a, []); if (!out.get(a).includes(b)) out.get(a).push(b); };
  const near = boxNeighbours(cand, Math.max(0, ...cand.map((c) => c.r.w)) + DUAL.fade);   // #2200
  for (const A of cand) for (const B of near(A)) {
    if (A === B) continue;
    const reach = (A.r.w + B.r.w) / 2 + DUAL.fade;
    if (A.box[0] > B.box[2] + reach || B.box[0] > A.box[2] + reach || A.box[1] > B.box[3] + reach || B.box[1] > A.box[3] + reach) continue;
    const at = cumWalker(A.r.pts, A.cum);
    for (let s = 0; s <= A.len; s += 8) { const [x, z] = at(s), n = partnerFoot(A.r, s, B.r, x, z, A.cum, B.cum); if (n && n.d < reach) { add(A.r, B.r); add(B.r, A.r); break; } }
  }
  return out;
}
// per paired road, whether its start and end are open: no other paired way begins or ends there (a joint between two
// OSM ways of one carriageway is not open; the start of a bridge deck, a merge or the end of the dual stretch is)
// joints (#1272): more points that close an end -- the ends of paired bridge decks, which carry the pair on
export function dualEnds(pairs, joints = []) {
  const ends = [...pairs.keys()].flatMap((r) => [[r, r.pts[0]], [r, r.pts[r.pts.length - 1]]]);
  const open = (r, p) => !ends.some(([o, q]) => o !== r && Math.hypot(q[0] - p[0], q[1] - p[1]) <= 0.5) && !joints.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= 0.5);
  return new Map([...pairs.keys()].map((r) => [r, [open(r, r.pts[0]), open(r, r.pts[r.pts.length - 1])]]));
}
// 0 at an open end of r, rising to 1 over DUAL.taper metres; station t of a road len long
function endTaper(ends, r, t, len) {
  const o = ends && ends.get(r); if (!o) return 1;
  return Math.min(1, (o[0] ? t : Infinity) / DUAL.taper, (o[1] ? len - t : Infinity) / DUAL.taper);
}
// how much of b's crossfall a point of a takes: 1 while the strips overlap or touch, 0 once they are fade apart
const dualWeight = (a, b, sep) => Math.min(1, Math.max(0, ((a.w + b.w) / 2 + DUAL.fade - sep) / DUAL.fade));
// a's raw profile height at (x, z), station s, dA metres off its axis: one plane across the strip (a ribbon has vertices
// only at its edges), through its own profile on the axis and the nearest partner's profile at that partner's axis -- so
// between the two axes both carriageways read the same height. ends (dualEnds): taper the crossfall in from open ends
export function dualProfileH(a, partners, x, z, s, dA, ends = null) {
  const own = roadProfileH(a, s), tb = dualTable(a, partners, ends), f = Math.max(0, Math.min(tb.n, s / (tb.len || 1) * tb.n)), i = Math.min(tb.n - 1, Math.floor(f)), w = f - i;
  const r0 = tb.rows[i], r1 = tb.rows[i + 1] || r0, g = r0.g + (r1.g - r0.g) * w; if (!g) return own;
  const u = (w < 0.5 ? r0.u : r1.u) || r0.u || r1.u, cx = r0.c[0] + (r1.c[0] - r0.c[0]) * w, cz = r0.c[1] + (r1.c[1] - r0.c[1]) * w;
  return own + g * ((x - cx) * u[0] + (z - cz) * u[1] >= 0 ? 1 : -1) * dA;
}
// the crossfall of a at station s (axis point c): g, the signed slope toward the nearest partner (capped, faded, tapered),
// and u, the unit vector toward that partner's axis (null without one)
function dualSlope(a, partners, s, [cx, cz], ends) {
  let best = null;
  for (const b of partners) { const n = partnerFoot(a, s, b, cx, cz); if (n && (!best || n.d < best.n.d)) best = { b, n }; }
  if (!best || !best.n.d) return { g: 0, u: null };
  const k = dualWeight(a, best.b, best.n.d) * endTaper(ends, a, s, dualLen(a)) * endTaper(ends, best.b, best.n.t, dualLen(best.b));
  const q = pointAtLength(best.b.pts, best.n.t), u = [(q[0] - cx) / best.n.d, (q[1] - cz) / best.n.d];
  return { g: k * Math.max(-DUAL.grade, Math.min(DUAL.grade, (roadProfileH(best.b, best.n.t) - roadProfileH(a, s)) / best.n.d)), u };
}
// dualSlope every DUAL_STEP metres along a, built once per (partners, ends, a): the fit asks for every lattice vertex
const DUAL_STEP = 2, DUAL_TABLES = new WeakMap();
function dualTable(a, partners, ends) {
  let memo = DUAL_TABLES.get(partners); if (!memo || memo.ends !== ends) DUAL_TABLES.set(partners, memo = { ends, m: new Map() });
  let tb = memo.m.get(a); if (tb) return tb;
  const len = dualLen(a), n = Math.max(1, Math.ceil(len / DUAL_STEP)), rows = [];
  for (let k = 0; k <= n; k++) { const s = len * k / n, c = pointAtLength(a.pts, s); rows.push({ c, ...dualSlope(a, partners, s, c, ends) }); }
  memo.m.set(a, tb = { len, n, rows }); return tb;
}
// how far a's strip may reach on each side of its axis point (x, z) with unit normal (nx, nz) (left = -n, right = +n):
// to its share of the gap to a partner it overlaps, split by their half widths; Infinity where nothing overlaps
export function dualClip(a, partners, x, z, nx, nz) {
  const out = { l: Infinity, r: Infinity }, s = nearestOnPolyline(a.pts, x, z).t;
  for (const b of partners) {
    const n = partnerFoot(a, s, b, x, z); if (!n || n.d >= (a.w + b.w) / 2) continue;
    const q = pointAtLength(b.pts, n.t), side = (q[0] - x) * nx + (q[1] - z) * nz > 0 ? 'r' : 'l';
    out[side] = Math.min(out[side], n.d * a.w / (a.w + b.w));
  }
  return out;
}
// #1152: where the game already patches the terrain at 1 m (cuts, grades, banks, pads, the cave) profile and fit step back:
// 0 inside those cells and the ring around them, rising to 1 over `ramp` m, so a fitted cell never borders a 1 m one
// idx (yieldIndex): a per-cell table, 1 where a yield cell lies within the scan's reach; 0 means weight 1, no scan
export function yieldWeight(cells, G, x, z, ramp = FIT.ramp, idx = null) {
  if (!cells.size) return 1;
  const ci = Math.floor((x - G.x0) / G.dx), cj = Math.floor((z - G.z0) / G.dz);
  if (idx && ci >= 0 && cj >= 0 && ci < G.nx && cj < G.nz && !idx[cj * G.nx + ci]) return 1;
  const r = 1 + Math.ceil(ramp / G.dx); let best = Infinity;
  for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
    if (!cells.has(i + ',' + j)) continue;
    const x0 = G.x0 + i * G.dx, z0 = G.z0 + j * G.dz, ex = Math.max(0, x0 - x, x - x0 - G.dx), ez = Math.max(0, z0 - z, z - z0 - G.dz);
    best = Math.min(best, Math.hypot(ex, ez));
  }
  return Math.max(0, Math.min(1, (best - G.dx) / ramp));
}
// the table for yieldWeight: per grid cell, is any yield cell within the scan's reach (r cells each way)? Built once from the
// cells, so a point on the free ground (nearly all of them) costs one lookup instead of (2r + 1)^2 string keys
export function yieldIndex(cells, G, ramp = FIT.ramp) {
  const idx = new Uint8Array(G.nx * G.nz), r = 1 + Math.ceil(ramp / G.dx);
  for (const key of cells) {
    const [ci, cj] = key.split(',').map(Number);
    for (let j = Math.max(0, cj - r); j <= Math.min(G.nz - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(G.nx - 1, ci + r); i++) idx[j * G.nx + i] = 1;
  }
  return idx;
}

// #42 grades: a stretch of road on its own vertical profile (the Südspange's cutting and underpass). g = { pts, hw,
// ctl: [[t, cut]] } from the world file; h0(x, z) = the uncut mesh. A grade is one more source for #76's terrain patch:
// the ground comes down to the profile inside hw + margin, a 1:bank grass bank rises back beside it (no trough walls),
// and the depth is 0 at `outer` (never past hw + GRADE_BAND, which the pipeline's BAND mirrors), so the patch meets the
// coarse mesh. caps [{ t, y, w }]: a rail deck over the corridor holds the profile at y (its underside minus the
// clearance) for w either side of t and lets it climb back at the underpass grade, so every deck clears the road.
export const GRADE_BAND = 24;
export const GRADE_CUT = { margin: UNDERPASS.margin, bank: 2, grade: UNDERPASS.grade };
export function gradeProfile(g, h0) { return g.ctl.map(([t, cut]) => { const [x, z] = pointAtLength(g.pts, t); return [t, h0(x, z) - cut]; }); }
export function profileY(prof, t) {
  if (t <= prof[0][0]) return prof[0][1];
  for (let i = 1; i < prof.length; i++) if (t <= prof[i][0]) { const [t0, y0] = prof[i - 1], [t1, y1] = prof[i]; return y0 + (y1 - y0) * (t - t0) / ((t1 - t0) || 1); }
  return prof[prof.length - 1][1];
}
export function gradeY(gc, t, u = GRADE_CUT) {
  let y = profileY(gc.prof, t);
  for (const c of gc.caps) y = Math.min(y, c.y + u.grade * Math.max(0, Math.abs(t - c.t) - c.w));
  return y;
}
export function gradeCut(g, h0, u = GRADE_CUT, caps = []) {
  const gc = { pts: g.pts, hw: g.hw, prof: gradeProfile(g, h0), caps, inner: g.hw + u.margin }, len = polylineLength(g.pts);
  let max = 0;
  for (let t = 0; t <= len; t += 2) { const [x, z] = pointAtLength(g.pts, t); max = Math.max(max, h0(x, z) - gradeY(gc, t, u)); }
  for (const c of caps) { const [x, z] = pointAtLength(g.pts, c.t); max = Math.max(max, h0(x, z) - gradeY(gc, c.t, u)); }
  return { ...gc, outer: Math.min(gc.inner + u.bank * (max + 2), g.hw + GRADE_BAND) };
}
export function gradeCutAt(gc, x, z, h0, u = GRADE_CUT) {
  const n = nearestOnPolyline(gc.pts, x, z);
  if (n.d >= gc.outer) return 0;
  const raw = h0(x, z) - gradeY(gc, n.t, u) - Math.max(0, n.d - gc.inner) / u.bank;
  return Math.max(0, Math.min(raw, (gc.outer - n.d) / u.bank));
}
export function gradeCells(gc, G) {
  const out = [], seen = new Set(), len = polylineLength(gc.pts), r = gc.outer;
  for (let t = 0; t <= len + 4; t += 4) {
    const [x, z] = pointAtLength(gc.pts, Math.min(t, len));
    for (const c of patchCells([x - r - 4, z - r - 4, x + r + 4, z + r + 4], G)) { const k = c[0] + ',' + c[1]; if (!seen.has(k)) { seen.add(k); out.push(c); } }
  }
  return out;
}
// An OSM bridge is ground for a query at height y only from 1.5 m below its surface upward: a car on the road underneath an overpass
// is not snapped onto the deck. Callers that pass no height (placement code) keep the plain 2D test.
export function bridgeAccepts(surface, y) { return y === undefined || y >= surface - 1.5; }
// #1283: a stone-chain parapet is a 2 m wall OBB that starts PARAPET_REACH below the deck. Where its wall point stands on a carriageway
// whose surface lies within that reach (or above the deck) the wall would stop the car on that road, so the segment is dropped.
export const PARAPET_REACH = 1.5;
export function parapetBlocksRoad(deckY, roadY) { return roadY > -Infinity && deckY - roadY < PARAPET_REACH; }
// #1288: tilted road ribbons overlap in a junction; "highest wins" leaves a ridge where the higher one ends. Hits within BLEND_GAP of the top are
// averaged, each weighted by how far inside its own edge the point lies (`room`, fading over BLEND_FADE); a bridge metres above a road keeps its height.
export const BLEND_GAP = 1.0, BLEND_FADE = 1.0;
export function blendSurfaces(hits) { let top = -Infinity; for (const k of hits) top = Math.max(top, k.h); let sw = 0, sh = 0; for (const { h, room } of hits) { const w = Math.min(Math.max(room / BLEND_FADE, 0), 1) * Math.min(Math.max((BLEND_GAP - (top - h)) / (BLEND_GAP / 2), 0), 1); sw += w; sh += w * (h - top); } return sw > 0 ? top + sh / sw : top; }
// #78: indices of the bridge pieces that join the hero piece `seed`: same non-empty name and an endpoint within 0.5 m of the group,
// generic pieces only (so #76's rail decks never join). The Fridolinsbrücke is four OSM ways.
export function bridgeChain(pieces, seed) {
  const out = [seed], name = pieces[seed].name, ends = (p) => [p.pts[0], p.pts[p.pts.length - 1]];
  const touches = (p) => ends(p).some(e => out.some(j => ends(pieces[j]).some(q => Math.hypot(e[0] - q[0], e[1] - q[1]) <= 0.5)));
  if (!name) return out;
  for (let grew = true; grew;) { grew = false; for (let i = 0; i < pieces.length; i++) { const p = pieces[i]; if (out.includes(i) || p.kind !== 'generic' || p.name !== name || !touches(p)) continue; out.push(i); grew = true; } }
  return out;
}
// #78: first sample (1 m apart) whose rise over the next `run` samples is below maxGrade: the top of the bank an approach road climbs.
// #47: and whose own next metre climbs less than twice that -- one steep last metre of the face (0.25 m on the 8 m terrain) passes the
// chord test from a sample still on the face, which put the abutment 0.25 m below the bank top
export function bankTop(hs, maxGrade = 0.08, run = 4) { for (let i = 0; i + run < hs.length; i++) if ((hs[i + run] - hs[i]) / run < maxGrade && hs[i + 1] - hs[i] < 2 * maxGrade) return i; return hs.length - 1; }
// #78: -1 behind the polyline's first vertex, 1 beyond its last, else 0 (nearestOnPolyline clamps, this does not)
export function pastEnd(pts, x, z) {
  const n = pts.length, [ax, az] = pts[0], [bx, bz] = pts[1], [cx, cz] = pts[n - 2], [dx, dz] = pts[n - 1];
  if ((x - ax) * (bx - ax) + (z - az) * (bz - az) < 0) return -1;
  return (x - dx) * (dx - cx) + (z - dz) * (dz - cz) > 0 ? 1 : 0;
}
// #78: height on the straight deck line from bank point a (height ha) to bank point b (height hb), clamped at both banks
export function deckLine(a, ha, b, hb, x, z) { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); return ha + (hb - ha) * u; }
// #227: a generic bridge end sits where the OSM node is, partway down the bank (swissALTI3D removes bridges). Seat it on the bank
// top its road reaches within END_SEAT.reach m, lifting at most maxLift; hs = bare terrain every 1 m along that road, hs[0] at the end
export const END_SEAT = { reach: 12, maxLift: 3 };
export function seatEnd(hs, u = END_SEAT) {
  const k = bankTop(hs), keep = { h: hs[0], reach: 0 };
  if (k === 0 || k === hs.length - 1) return keep;
  if (hs[k] - hs[0] > u.maxLift) return keep;
  return { h: Math.max(hs[0], hs[k]), reach: k };
}
// #227: where (x, z) lies relative to the polyline end it is past: e = pastEnd, along = metres beyond that end along its last
// segment, across = metres off that segment's line; on the polyline (e = 0) both are 0
export function endFrame(pts, x, z) {
  const e = pastEnd(pts, x, z);
  if (e === 0) return { e, along: 0, across: 0 };
  const n = pts.length, [ex, ez] = e > 0 ? pts[n - 1] : pts[0], [px, pz] = e > 0 ? pts[n - 2] : pts[1];
  const len = Math.hypot(ex - px, ez - pz) || 1, ux = (ex - px) / len, uz = (ez - pz) / len, dx = x - ex, dz = z - ez;
  return { e, along: dx * ux + dz * uz, across: Math.abs(dx * uz - dz * ux) };
}
// #78: the first s metres of a polyline
export function cutPolyline(pts, s) {
  const out = [pts[0]]; let acc = 0; s = Math.max(0, s);
  for (let i = 0; i < pts.length - 1; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], L = Math.hypot(x1 - x0, z1 - z0); if (acc + L >= s) { const u = L ? (s - acc) / L : 0; out.push([x0 + (x1 - x0) * u, z0 + (z1 - z0) * u]); return out; } out.push(pts[i + 1]); acc += L; }
  return out;
}
// Water surface height at a point: the chunk's level inside the water, null on land or where no polygon gives a level (#1243:
// the old 0 fallback sank vertices up to 73 m; the hand path passes 0 explicitly). Callers test bridges first.
export function waterSurface(riverDist, level) { return riverDist < 0 && level != null ? level : null; }

// Road markings, metres. Dash/gap/width follow VSS SN 640 850a ("Markierungen: Ausgestaltung und Anwendungsbereiche") as quoted by
// the cantonal guidelines Luzern vif 653.201 "Richtlinie Markierung" (2024, p. 8: Leitlinie innerorts 3.00 m / 3.00 m, ausserorts
// 3.00 m / 6.00 m, width 15 cm) and Zürich TBA "Markierungen auf Haupt- und Nebenstrassen" (Radstreifen 3/3, 1/1 across junctions).
// The norm itself is paywalled, so these are second-hand but consistent. Our roads with a centre line are mostly inner-town, so the
// innerorts 3/3 rhythm is used everywhere. Not from the norm: the solid line width (taken as the Leitlinie's 15 cm) and the cycle-lane
// inset (1.3 m, measured on design/reference/2026-09-29_sisseln-hauptstrasse-cycle-lanes.jpg; the usual Radstreifen is 1.25-1.5 m).
export const MARK = {
  centre: { dash: 3, gap: 3, w: 0.15, color: 'white' },
  'centre-solid': { dash: 1, gap: 0, w: 0.15, color: 'white' },
  cycle: { dash: 3, gap: 3, w: 0.15, color: 'yellow', inset: 1.3 },
};
// One-sided cycle lanes also get a white centre line (pipeline contract). Order: left yellow, right yellow, centre.
// clip(p, nx, nz, t) -> { l, r } (#1231): the drawn reach either side, as the road ribbon's clip (a paired carriageway's
// share of the gap, a narrowing way's half width); the cycle lines keep their inset from the drawn edge
export function markLines(r, clip = null) {
  const out = [], hw = r.w / 2, line = clip ? densify(r.pts, 2) : r.pts;
  const edge = (side, sign) => clip ? (t, p, n) => sign * Math.max(0, Math.min(hw, clip(p, n[0], n[1], t)[side]) - MARK.cycle.inset) : sign * (hw - MARK.cycle.inset);
  if (r.mark === 'centre' || r.mark === 'centre-solid') out.push({ pts: r.pts, spec: MARK[r.mark] });
  if (r.mark === 'cycle' || r.mark === 'cycle-left') out.push({ pts: offsetPolyline(line, edge('l', -1)), spec: MARK.cycle });
  if (r.mark === 'cycle' || r.mark === 'cycle-right') out.push({ pts: offsetPolyline(line, edge('r', 1)), spec: MARK.cycle });
  if (r.mark === 'cycle-left' || r.mark === 'cycle-right') out.push({ pts: r.pts, spec: MARK.centre });
  return out;
}

// #1231: OSM changes a street's width abruptly from one way to the next (the Zürcherstrasse at Stein: 9 m with two lanes
// before the junction, 4.5 m after), so its edges and cycle lines jumped sideways at the joint. The wider way narrows
// to its one same-name continuation over TAPER.len metres (at most half its length), where the step is TAPER.step or more.
export const TAPER = { len: 20, step: 1 };
// road -> [width at its start, width at its end] it narrows to (null: no taper there); only roads that taper are listed
export function taperEnds(roads) {
  const named = roads.filter((r) => !r.bridge && r.n), out = new Map(), cell = (p) => `${Math.round(p[0])},${Math.round(p[1])}`, byCell = new Map();
  for (const r of named) for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) { const k = cell(p); if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push([r, p]); }
  const near = (p) => { const out = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const e of byCell.get(cell([p[0] + dx, p[1] + dz])) || []) if (Math.hypot(e[1][0] - p[0], e[1][1] - p[1]) <= 0.5) out.push(e[0]); return out; };
  for (const r of named) {
    const ends = [r.pts[0], r.pts[r.pts.length - 1]].map((p) => {
      const ws = near(p).filter((o) => o !== r && o.n === r.n).map((o) => o.w);
      const w = ws.length === 1 ? ws[0] : null;   // two same-name ways there: the street splits into its carriageways
      return w !== null && r.w - w >= TAPER.step ? w : null;
    });
    if (ends[0] !== null || ends[1] !== null) out.set(r, ends);
  }
  return out;
}
// r's drawn half width at arc length t: its own, narrowed linearly to a tapered end's over TAPER.len (or half its length)
export function taperHalfWidth(r, ends, t) {
  const e = ends.get(r), hw = r.w / 2; if (!e) return hw;
  const len = polylineLength(r.pts), span = Math.min(TAPER.len, len / 2);
  let h = hw;
  for (const [w, d] of [[e[0], t], [e[1], len - t]]) if (w !== null) h = Math.min(h, w / 2 + (hw - w / 2) * Math.min(1, Math.max(0, d) / span));
  return h;
}
// pts with a point every `step` metres along each segment; the vertices stay
export function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], L = Math.hypot(x1 - x0, z1 - z0);
    for (let s = step; s < L - 1e-9; s += step) out.push([x0 + (x1 - x0) * s / L, z0 + (z1 - z0) * s / L]);
    out.push(pts[i + 1]);
  }
  return out;
}

// #12: name of the road under the car -- the nearest named segment whose centre line is within half its width (+ margin)
export function roadNameAt(cands, x, z, margin = 1) {
  let best = '', bd = Infinity;
  for (const { r, i } of cands) {
    if (!r.n) continue;
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const u = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0, d = Math.hypot(x - ax - dx * u, z - az - dz * u);
    if (d <= r.w / 2 + margin && d < bd) { bd = d; best = r.n; }
  }
  return best;
}
// roof top above the base, as osmBuilding draws it (roughly); shared by the house-number (#12) and debug height (#39) labels
export const PITCHED = new Set(['gable', 'hipped']);   // #1316: roof kinds with a ridge
export function roofTop(b) { return typeof b.rh === 'number' ? b.h + b.rh : PITCHED.has(b.roof) ? b.h + 0.4 * Math.min(b.rect[2], b.rect[3]) : Math.max(b.h, 3); }
// #1316: hipped roof over w x d (w along x), eaves y 0, ridge rh, equal pitch; local tris, CCW from outside
export function hipFaces(w, d, rh, over = 0.45) {
  const hw = w / 2 + over, hd = d / 2 + over, r = Math.max(0, hw - hd);
  const A = [-hw, 0, hd], B = [hw, 0, hd], C = [hw, 0, -hd], D = [-hw, 0, -hd], P = [r, rh, 0], Q = [-r, rh, 0];
  return [[A, B, P], [A, P, Q], [C, D, Q], [C, Q, P], [B, C, P], [D, A, Q]];
}
// #45: the Bodenackerstrasse row houses in Sisseln, by OSM way id -- the six-unit blocks 3-21 plus the three-unit block 16a-16c.
// Picked by id, not by addr: 6a-6d and 1a-1d share the a-x pattern and are the big blocks next door.
export const ROW_HOUSE_IDS = new Set([512632899, 171822953, 171822664, 171822908, 171822930, 171822939, 171822935, 171822913, 171822943, 171822937, 171822949, 171822938, 171822934, 171822932, 171822933, 171822799]);
export function isRowHouse(b) { return ROW_HOUSE_IDS.has(b.id); }
// house units from the OSM addr range ('3a–3f' -> 6); 6 when the range is missing or unreadable
export function rowUnits(addr) { const m = /^\d+([a-z])[–-]\d+([a-z])$/.exec(addr || ''); return m ? m[2].charCodeAt(0) - m[1].charCodeAt(0) + 1 : 6; }
// texture tile for a row house: one unit wide, one whole storey tall (3 m nominal), so the yellow panels fall on the unit joints
export function rowHouseTile(b) { const w = Math.max(b.rect[2], b.rect[3]), h = Math.max(b.h, 3); return [w / rowUnits(b.addr), h / Math.max(1, Math.round(h / 3))]; }
// #12 / #520 / #557: house-number plates (OSM addr) on the real wall: a ring building gets the ring edge facing the road point
// (wallPlate), a box (landmark, degenerate ring) the façade of the drawn box that faces it. roadAt(x, z, st) gives the nearest
// point of the street named st -- the address's own street, when the data has it -- or of any road, as [x, z] or null (then the
// +z side). foot = the ring the base height comes from (null for a landmark, which stands on the terrain at its centre).
// #2349: place(b, road) puts a building's plate clear of its windows as { x, z, y, rotY, k } (houseplate.js), or null for the spot above.
export function addrLabels(buildings, landmarks = {}, roadAt = () => null, place = () => null) {
  const plate = (t, x, z, w, d, rot, foot, st, ring, modern, b = null) => {
    const road = roadAt(x, z, st);
    return { t, ...((b && place(b, road)) || wallPlate(ring, x, z, road) || facingFacade(x, z, rot, w, d, road)), foot, ...(modern ? { modern: true } : {}) };   // #530: modern = newer than 1952
  };
  return [...buildings.filter(b => b.addr).map(b => plate(b.addr, ...b.rect, b.ring, b.st, b.ring, b.modern, b)),
          ...Object.values(landmarks).filter(l => l.addr).map(l => plate(l.addr, l.x, l.z, ...l.size, l.rot || 0, null, undefined, null))];
}
export const PLATE_OFF = 0.06, PLATE_IN = 1;   // m off the wall (clear of z-fighting); m in from the façade's right corner
// as in Switzerland: near the right edge of the façade as seen from outside, not in its middle; the face itself is #901's facingFace
function facingFacade(x, z, rot, w, d, road) {
  const faces = facadeLabels(x, z, rot, w, d, PLATE_OFF), lengths = [w, d, w, d];
  const k = facingFace(x, z, rot, w, d, road), f = faces[k];
  const nx = Math.sin(f.rotY), nz = Math.cos(f.rotY), shift = Math.max(0, lengths[k] / 2 - PLATE_IN);   // right of a viewer facing -n: (n.z, -n.x)
  return { x: f.x + nz * shift, z: f.z - nx * shift, rotY: f.rotY };
}
const MIN_WALL = 3;   // m: shorter ring edges (stair notches, porch sides) are not walls for a plate unless nothing else faces the street
// #557: the wall a plate goes on: the ring edge facing `target` (nearest, outward normal towards it, >= MIN_WALL) as { ax, az, dx, dz,
// len, ox, oz }, (ox, oz) the outward normal. null target = the +z side; null on a degenerate ring.
export function plateEdge(ring, cx, cz, target) {
  if (!ring || ring.length < 3) return null;
  const n = ring.length; let area = 0;
  for (let i = 0; i < n; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n]; area += ax * bz - bx * az; }
  const sgn = area >= 0 ? 1 : -1, edges = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    if (len > 1e-6) edges.push({ ax, az, dx, dz, len, ox: sgn * dz / len, oz: -sgn * dx / len });
  }
  const T = target || [cx, cz + 1e6];
  const dist = (e) => { const u = Math.max(0, Math.min(1, ((T[0] - e.ax) * e.dx + (T[1] - e.az) * e.dz) / (e.len * e.len))); return Math.hypot(T[0] - e.ax - e.dx * u, T[1] - e.az - e.dz * u); };
  const facing = (e) => (T[0] - (e.ax + e.dx / 2)) * e.ox + (T[1] - (e.az + e.dz / 2)) * e.oz;
  let pool = edges.filter(e => e.len >= MIN_WALL && facing(e) > 0);
  if (!pool.length) pool = edges.filter(e => facing(e) > 0);
  if (!pool.length) pool = edges;
  if (!pool.length) return null;
  return pool.reduce((a, b) => (dist(b) < dist(a) - 1e-9 ? b : a));
}
// #557: a plate on the real footprint: PLATE_OFF off plateEdge's wall, PLATE_IN in from its right end as seen from outside (middle on
// a short edge). #2349: only where houseplate.js knows no window grid or finds no free spot.
export function wallPlate(ring, cx, cz, target) {
  const e = plateEdge(ring, cx, cz, target);
  if (!e) return null;
  const rightIsB = e.dx * e.oz - e.dz * e.ox >= 0, inset = Math.min(PLATE_IN, e.len / 2), s = rightIsB ? e.len - inset : inset;
  return { x: e.ax + e.dx / e.len * s + e.ox * PLATE_OFF, z: e.az + e.dz / e.len * s + e.oz * PLATE_OFF, rotY: Math.atan2(e.ox, e.oz) };
}
export function pickLabels(items, x, z, maxDist = 60, maxN = 40) {
  const out = [];
  for (const it of items) { const d = Math.hypot(it.x - x, it.z - z); if (d <= maxDist) out.push({ ...it, d }); }
  return out.sort((a, b) => a.d - b.d).slice(0, maxN);
}
// #38: one label per façade of a w x d hall rotated like box() (rotateY(-rot)) -- façades +z, +x, -z, -x in the local frame, each
// just off its wall and facing outward, 0.6 x the façade long (at most 20 m) with the sign texture's 16:2.2 aspect.
export function facadeLabels(x, z, rot, w, d, off = 0.1) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[0, d / 2 + off, w], [w / 2 + off, 0, d], [0, -(d / 2 + off), w], [-(w / 2 + off), 0, d]].map(([lx, lz, len], k) => {
    const lw = Math.min(0.6 * len, 20);
    return { x: x + lx * c - lz * s, z: z + lx * s + lz * c, rotY: -rot + k * Math.PI / 2, w: lw, h: lw * 2.2 / 16 };
  });
}
// #901: the facade layout of a gable house -- storeys anchored at the door's ground, whole window columns, the attic window
// and the face the door goes on. index.html's gableHouseWalls draws from these; pure maths here, node-tested.
// #2225: sill = where a window's frame starts, as a share of the storey (TEX.facade's frame bottom at canvas y 154 of 192)
export const FACADE = { storey: 3, maxStorey: 3.5, minWall: 2.2, half: 2, minFace: 1.6, sill: 0.2, reach: 40, door: { w: 1.0, h: 2.1, off: 0.03 },
  attic: { w: 0.9, h: 1.1, sill: 0.4, margin: 0.3 } };
// rows of window texture from floor0 to bandTop: whole storeys fitted between the door's ground (clamped under the eave) and
// base + h; floors 0 when what is left is under minWall (sheds); a storey over maxStorey falls back to the nominal height
export function facadeRows(base, h, ground) {
  const floor0 = Math.min(Math.max(ground, base), base + Math.max(0, h - FACADE.minWall)), H = base + h - floor0;
  if (H < FACADE.minWall) return { floor0, floors: 0, sh: FACADE.storey, bandTop: floor0 };
  const floors = Math.max(1, Math.round(H / FACADE.storey)); let sh = H / floors;
  if (sh > FACADE.maxStorey) sh = FACADE.storey;
  return { floor0, floors, sh, bandTop: floor0 + floors * sh };
}
// n half tiles stretched to exactly len, so a face always ends on a whole window; n 0 on a sliver face
export function facadeColumns(len) { if (len < FACADE.minFace) return { n: 0, cw: len }; const n = Math.max(1, Math.round(len / FACADE.half)); return { n, cw: len / n }; }
// #2225: the highest ground along a wall a..b ([x, z]), sampled every step m with both ends included (the PoC's wallHigh)
export function edgeHigh(a, b, groundAt, step = 1) {
  const parts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
  let high = -Infinity;
  for (let k = 0; k <= parts; k++) high = Math.max(high, groundAt(a[0] + (b[0] - a[0]) * k / parts, a[1] + (b[1] - a[1]) * k / parts));
  return high;
}
// #2225: the first facadeRows row whose window frame starts at or above `high` (the PoC's rowStart) -- a row the ground
// covers is left out instead of cut; rows.floors when no row is left at all, so the wall goes out as plain plaster
export function wallRowStart(rows, high) {
  for (let k = 0; k < rows.floors; k++) if (rows.floor0 + (k + FACADE.sill) * rows.sh >= high - 1e-9) return k;
  return rows.floors;
}
// #2225: whole tiles of about tileW stretched to exactly len, so a tile never ends mid-window at a corner; n 0 on a sliver wall
export function fitTiles(len, tileW) {
  if (len < FACADE.minFace) return { n: 0, tw: len };
  const n = Math.max(1, Math.round(len / tileW));
  return { n, tw: len / n };
}
// one attic window under both slopes of a d-wide, rh-tall gable (margin included), or null when it does not fit
export function gableWindow(span, rh) {
  const a = FACADE.attic, x = a.w / 2 + a.margin, top = a.sill + a.h + a.margin;
  return span / 2 > x && rh * (1 - x / (span / 2)) >= top ? { w: a.w, h: a.h, y: a.sill } : null;
}
// the index (facadeLabels order: +z, +x, -z, -x) of the face whose centre looks at `road` most (0 = +z without one)
export function facingFace(x, z, rot, w, d, road) {
  const faces = facadeLabels(x, z, rot, w, d, 0);
  const facing = (f) => road ? ((f.x - x) * (road[0] - x) + (f.z - z) * (road[1] - z)) / Math.hypot(f.x - x, f.z - z) : 0;
  return faces.reduce((a, f, i) => (facing(f) > facing(faces[a]) ? i : a), 0);
}

// car parks (#40): split triangles at their longest edge until no edge is longer than maxEdge, so a lot draped on the
// terrain follows it; midpoints are shared between neighbours. pts: [[x, z]], tris: [[i, j, k]] (winding kept)
// #2200: a flat stack of index triples and numeric midpoint keys -- the same pops, the same longest edge (the first of
// (a, b), (b, c), (c, a) that is strictly longest) and the same midpoint order as the array-per-triangle version.
// Lengths are compared on their squares and Math.hypot only decides when two squares (or a square and maxEdge^2) lie
// within 1e-9 of each other -- far wider than either rounding, so every decision is the one Math.hypot makes.
const SUB_EPS = 1e-9;
export function subdivideTris(pts, tris, maxEdge) {
  const out = pts.slice(), done = [], todo = [], mid = new Map(), xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  for (const t of tris) todo.push(t[0], t[1], t[2]);
  const max2 = maxEdge * maxEdge;
  const sq = (a, b) => { const dx = xs[a] - xs[b], dz = zs[a] - zs[b]; return dx * dx + dz * dz; };
  const len = (a, b) => Math.hypot(xs[a] - xs[b], zs[a] - zs[b]);
  // Math.hypot(edge a-b) > Math.hypot(edge c-d), given their squares sab and scd
  const longer = (sab, scd, a, b, c, d) => (sab > scd * (1 + SUB_EPS) ? true : sab < scd * (1 - SUB_EPS) ? false : len(a, b) > len(c, d));
  const midpoint = (a, b) => {
    const key = a < b ? a * 67108864 + b : b * 67108864 + a;
    let m = mid.get(key);
    if (m === undefined) { const x = (xs[a] + xs[b]) / 2, z = (zs[a] + zs[b]) / 2; out.push([x, z]); xs.push(x); zs.push(z); m = out.length - 1; mid.set(key, m); }
    return m;
  };
  while (todo.length) {
    const c = todo.pop(), b = todo.pop(), a = todo.pop();
    const s0 = sq(a, b), s1 = sq(b, c), s2 = sq(c, a), sMax = Math.max(s0, s1, s2);
    if (sMax < max2 * (1 - SUB_EPS)) { done.push([a, b, c]); continue; }   // no edge can reach maxEdge: the split edge does not matter
    let p = a, q = b, r = c, sL = s0;
    if (longer(s1, sL, b, c, p, q)) { p = b; q = c; r = a; sL = s1; }
    if (longer(s2, sL, c, a, p, q)) { p = c; q = a; r = b; sL = s2; }
    if (sL > max2 * (1 + SUB_EPS) ? false : len(p, q) <= maxEdge) { done.push([a, b, c]); continue; }
    const m = midpoint(p, q);
    todo.push(p, m, r, m, q, r);
  }
  return { pts: out, tris: done };
}

// #1409: the depot slab cuts a rectangular hole out of the field triangles under it. Clips each triangle's area outside
// the rect into 4 disjoint convex strips (left of it, right of it, below it, above it, each still the full triangle's
// extent on the other axis) via Sutherland-Hodgman, so winding and area are exact and no new triangle crosses the rect.
function clipAxis(poly, axis, keepLE, value) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i], prev = poly[(i - 1 + poly.length) % poly.length];
    const cv = curr[axis], pv = prev[axis];
    const currIn = keepLE ? cv <= value : cv >= value, prevIn = keepLE ? pv <= value : pv >= value;
    if (currIn !== prevIn) { const t = (value - pv) / (cv - pv); out.push([prev[0] + t * (curr[0] - prev[0]), prev[1] + t * (curr[1] - prev[1])]); }
    if (currIn) out.push(curr);
  }
  return out;
}
const polyArea = (poly) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

export function cutRect(pts, tris, { x0, x1, z0, z1 }) {
  const out = pts.slice(), result = [];
  const addPoly = (poly) => {
    if (poly.length < 3 || polyArea(poly) < 1e-6) return;
    const i0 = out.length;
    for (const p of poly) out.push(p);
    for (let k = 1; k + 1 < poly.length; k++) result.push([i0, i0 + k, i0 + k + 1]);
  };
  for (const [ia, ib, ic] of tris) {
    const a = pts[ia], b = pts[ib], c = pts[ic];
    const minX = Math.min(a[0], b[0], c[0]), maxX = Math.max(a[0], b[0], c[0]);
    const minZ = Math.min(a[1], b[1], c[1]), maxZ = Math.max(a[1], b[1], c[1]);
    if (maxX <= x0 || minX >= x1 || maxZ <= z0 || minZ >= z1) { result.push([ia, ib, ic]); continue; }
    const tri = [a, b, c], mid = clipAxis(clipAxis(tri, 0, false, x0), 0, true, x1);
    addPoly(clipAxis(tri, 0, true, x0));
    addPoly(clipAxis(tri, 0, false, x1));
    addPoly(clipAxis(mid, 1, true, z0));
    addPoly(clipAxis(mid, 1, false, z1));
  }
  return { pts: out, tris: result };
}

// #2111: split triangles ([[x, y, z] x 3]) by a union of bands. A band { a, b, hw } is the rectangle from a to b
// ([x, z]), hw either side. Returns { inside, outside }: the winding is kept, and a cut vertex's y is interpolated
// along the cut edge, so both halves lie in the original triangle's plane (a field split this way shows no seam).
// A triangle whose box misses every band goes to `outside` as the same array.
function clipPlane(poly, nx, nz, c, keepIn) {
  const out = [], side = (p) => nx * p[0] + nz * p[2] - c;
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i], prev = poly[(i - 1 + poly.length) % poly.length], cv = side(curr), pv = side(prev);
    const currIn = keepIn ? cv <= 0 : cv >= 0, prevIn = keepIn ? pv <= 0 : pv >= 0;
    if (currIn !== prevIn) { const t = pv / (pv - cv); out.push([0, 1, 2].map((k) => prev[k] + t * (curr[k] - prev[k]))); }
    if (currIn) out.push(curr);
  }
  return out;
}
function fanInto(poly, into) {
  if (poly.length < 3) return;
  for (let k = 1; k + 1 < poly.length; k++) {
    const t = [poly[0], poly[k], poly[k + 1]];
    if (Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[1][2] - t[0][2]) * (t[2][0] - t[0][0])) > 1e-9) into.push(t);
  }
}
function bandPlanes({ a, b, hw }) {                     // each [nx, nz, c]: inside the band where nx * x + nz * z <= c
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const va = -uz * a[0] + ux * a[1];
  return [[-ux, -uz, -(ux * a[0] + uz * a[1])], [ux, uz, ux * b[0] + uz * b[1]], [-uz, ux, va + hw], [uz, -ux, -va + hw]];
}
export function splitByBands(tris, bands) {
  let outside = tris; const inside = [];
  for (const band of bands) {
    const planes = bandPlanes(band), r = band.hw;
    const x0 = Math.min(band.a[0], band.b[0]) - r, x1 = Math.max(band.a[0], band.b[0]) + r;
    const z0 = Math.min(band.a[1], band.b[1]) - r, z1 = Math.max(band.a[1], band.b[1]) + r;
    const next = [];
    for (const t of outside) {
      if (Math.max(t[0][0], t[1][0], t[2][0]) <= x0 || Math.min(t[0][0], t[1][0], t[2][0]) >= x1
        || Math.max(t[0][2], t[1][2], t[2][2]) <= z0 || Math.min(t[0][2], t[1][2], t[2][2]) >= z1) { next.push(t); continue; }
      let rest = t;
      for (const [nx, nz, c] of planes) {
        fanInto(clipPlane(rest, nx, nz, c, false), next);   // beyond this plane: outside the band
        rest = clipPlane(rest, nx, nz, c, true);
        if (rest.length < 3) break;
      }
      fanInto(rest, inside);
    }
    outside = next;
  }
  return { inside, outside };
}

// #2147: positions plus an index for draped triangles. A corner carrying its `pts` id (tri.ids) shares one vertex with every
// other corner of that id; a corner without one (a vertex a crossing band's cut created) keeps its own.
export function weldTris(tris) {
  const pos = [], index = [], byId = [];
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const id = t.ids ? t.ids[k] : undefined;
    let v = id === undefined ? undefined : byId[id];
    if (v === undefined) { v = pos.length / 3; pos.push(t[k][0], t[k][1], t[k][2]); if (id !== undefined) byId[id] = v; }
    index.push(v);
  }
  return { pos, index };
}

// car parks (#40): each [ax, az, bx, bz] line becomes a quad `width` wide, corners [[x, z] x4] in order around it
export function lineQuads(lines, width) {
  const out = [];
  for (const [ax, az, bx, bz] of lines) {
    const length = Math.hypot(bx - ax, bz - az);
    if (!length) continue;
    const nx = -(bz - az) / length * width / 2, nz = (bx - ax) / length * width / 2;
    out.push([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]);
  }
  return out;
}

// forests (#13): woods from the world file -> an 8 m bit mask, edge segments with inward normals, and seeded trees under a budget.
// mulberry32, the same generator as the page's rnd(); forests get their own seed so the main scatter's sequence stays as it is
export function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// #214: the woods minus every polygon that contains one of the points [x, z] (an island the OSM draws as a wood).
// A point clears every polygon it lies in (overlaps included), so pin a point inside exactly the wood you mean.
export function clearWoods(forests, points) {
  if (!points || !points.length) return forests;
  const inRing = (x, z, ring) => { let c = false; for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) { const [xi, zi] = ring[i], [xk, zk] = ring[k]; if ((zi > z) !== (zk > z) && x < xi + (z - zi) * (xk - xi) / (zk - zi)) c = !c; } return c; };
  return forests.filter(f => !points.some(([x, z]) => inRing(x, z, f.ring)));
}

export function forestIndex(forests, step = 8) {
  if (!forests.length) return { w: 0, h: 0, step, x0: 0, z0: 0, mask: new Uint8Array(0), inside: () => false };
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const f of forests) for (const [x, z] of f.ring) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const w = Math.ceil((x1 - x0) / step) + 1, h = Math.ceil((z1 - z0) / step) + 1, mask = new Uint8Array(w * h);
  for (const f of forests) {                       // even-odd scanline fill of ring + holes at the grid nodes, OR-ed into the mask
    const rings = [f.ring, ...(f.holes || [])];
    let j0 = Infinity, j1 = -Infinity; for (const [, z] of f.ring) { j0 = Math.min(j0, z); j1 = Math.max(j1, z); }
    // #2200: each edge adds its crossing to the rows it spans (a row tests its own z exactly, one row of slack either side), not
    // every row every edge; a row's crossings are sorted, so the order they arrive in changes nothing
    const ja = Math.max(0, Math.ceil((j0 - z0) / step)), jb = Math.min(h - 1, Math.floor((j1 - z0) / step)), rows = [];
    for (let j = ja; j <= jb; j++) rows.push([]);
    for (const r of rings) for (let i = 0, k = r.length - 1; i < r.length; k = i++) { const [xi, zi] = r[i], [xk, zk] = r[k];
      const ea = Math.max(ja, Math.floor((Math.min(zi, zk) - z0) / step) - 1), eb = Math.min(jb, Math.ceil((Math.max(zi, zk) - z0) / step) + 1);
      for (let j = ea; j <= eb; j++) { const z = z0 + j * step; if ((zi > z) !== (zk > z)) rows[j - ja].push(xi + (z - zi) * (xk - xi) / (zk - zi)); } }
    for (let j = ja; j <= jb; j++) {
      const xs = rows[j - ja];
      xs.sort((a, b) => a - b);
      for (let n = 0; n + 1 < xs.length; n += 2) { const ia = Math.max(0, Math.ceil((xs[n] - x0) / step)), ib = Math.min(w - 1, Math.floor((xs[n + 1] - x0) / step)); for (let i = ia; i <= ib; i++) mask[j * w + i] = 1; }
    }
  }
  return { w, h, step, x0, z0, mask, inside(x, z) { const i = Math.round((x - x0) / step), j = Math.round((z - z0) / step); return i >= 0 && j >= 0 && i < w && j < h && mask[j * w + i] === 1; } };
}

export function forestEdges(forests, index, maxLen = 48) {
  const out = [], s = index.step;
  for (const f of forests) for (const ring of [f.ring, ...(f.holes || [])]) for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
    const [ax, az] = ring[k], [bx, bz] = ring[i], full = Math.hypot(bx - ax, bz - az); if (full < 0.5) continue;
    const n = Math.ceil(full / maxLen), len = full / n, ux = (bx - ax) / full, uz = (bz - az) / full, px = -uz, pz = ux;
    for (let q = 0; q < n; q++) {
      const x0 = ax + ux * len * q, z0 = az + uz * len * q, x1 = x0 + ux * len, z1 = z0 + uz * len, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      let side = 0;
      for (const d of [0.75 * s, 1.5 * s]) { if (index.inside(mx + px * d, mz + pz * d)) { side = 1; break; } if (index.inside(mx - px * d, mz - pz * d)) { side = -1; break; } }
      out.push({ x0, z0, x1, z1, mx, mz, len, rot: Math.atan2(z1 - z0, x1 - x0), nx: px * side, nz: pz * side });
    }
  }
  return out;
}

// #461: one interior tree per 300 m2 (~17 m apart, 33 per ha; was 600 m2 and thinned to ~6 per ha by the cap on the Hochrhein world); cap 150000 holds edge 71k + fill 78k unthinned
export const FOREST_BUDGET = { edgeStep: 6, fillArea: 300, cap: 150000, edgeH: [7, 12], fillH: [8, 14], tile: 512 };
export function forestTrees(forests, index, edges, rnd, budget = FOREST_BUDGET) {
  const edge = [], fill = [], rr = ([a, b]) => a + rnd() * (b - a);
  for (const e of edges) {
    const n = Math.max(1, Math.round(e.len / budget.edgeStep)), ux = (e.x1 - e.x0) / e.len, uz = (e.z1 - e.z0) / e.len;
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) / n + (rnd() - 0.5) * 0.5 / n) * e.len, d = 0.5 + rnd() * 2.5;
      edge.push([e.x0 + ux * t + e.nx * d, e.z0 + uz * t + e.nz * d, rr(budget.edgeH)]);
    }
  }
  const g = Math.sqrt(budget.fillArea);
  for (let z = index.z0; z <= index.z0 + index.h * index.step; z += g) for (let x = index.x0; x <= index.x0 + index.w * index.step; x += g) {
    const px = x + (rnd() - 0.5) * g, pz = z + (rnd() - 0.5) * g, h = rr(budget.fillH);
    if (index.inside(px, pz)) fill.push([px, pz, h]);
  }
  const keep = Math.max(0, Math.min(fill.length, budget.cap - edge.length));
  const kept = keep === fill.length ? fill : fill.filter((_, i) => Math.floor((i + 1) * keep / fill.length) > Math.floor(i * keep / fill.length));
  return { edge, fill: kept, thinned: fill.length - kept.length };
}

export function tileKey(x, z, size) { return Math.floor(x / size) + ',' + Math.floor(z / size); }

// #16: big village names (Midtown Madness style). Centres are the OSM place=town/village nodes inside the world, converted with
// pipeline/geo.py Frame(*DEFAULT_ORIGIN).to_game on 2026-10-02; Sisslerfeld has no place node and uses its map label (pipeline/anchors.json).
// r = rough village radius in metres: within it the village's own name is hidden.
export const VILLAGES = [
  { t: 'BAD SÄCKINGEN', x: -1372.9, z: -263.1, r: 800 },   // node 240042433 (town)
  { t: 'STEIN', x: -981.8, z: 615.7, r: 450 },             // node 240097537
  { t: 'SISSELN', x: 1677.6, z: -329.8, r: 450 },          // node 240055476
  { t: 'SISSLERFELD', x: 420, z: 300, r: 600, flur: true },            // map label, no place node
  { t: 'MÜNCHWILEN', x: -299.3, z: 1408.4, r: 350 },       // node 240115055
  { t: 'MUMPF', x: -3484.8, z: 596.6, r: 450 },            // node 192826016
  { t: 'MURG', x: 4361.6, z: -689.8, r: 550 },             // node 240124251
  { t: 'WALLBACH', x: -3984.9, z: -1744.8, r: 450 },       // node 3608448837 (Wallbach, Bad Säckingen)
  { t: 'EIKEN', x: 1696.8, z: 2139.8, r: 450 },             // node 191017634 (#47: inside the map since the south extension; place nodes via geo.Frame(*DEFAULT_ORIGIN).to_game, 2026-10-10)
  { t: 'OBERMUMPF', x: -2160.9, z: 2378.8, r: 450 },        // node 1420719124
  { t: 'OESCHGEN', x: 3788.1, z: 3471.3, r: 450 },          // node 240041868
  { t: 'SCHUPFART', x: -72.4, z: 4009.3, r: 450 },          // node 240030566
  { t: 'HELLIKON', x: -3142.8, z: 4582.5, r: 450 },         // node 1592994106
  { t: 'FRICK', x: 4040.6, z: 4762.8, r: 450 },             // node 191017638
  { t: 'ZUZGEN', x: -3760.5, z: 2395.7, r: 450 },            // #228: place node 240088266 is west of the world bbox; labelled at its Gemeinde boundary centre
  { t: 'KAISTEN', x: 3914.7, z: 932.3, r: 450 },             // #228: place node 240042337 is east of the world bbox; labelled at its Gemeinde boundary centre
  { t: 'WEGENSTETTEN', x: -2165.9, z: 4979.7, r: 450 },     // #228: place node 192817739 is south of the world bbox; labelled at its Gemeinde boundary centre
  { t: 'GIPF-OBERFRICK', x: 1764.6, z: 5094.5, r: 450 },    // #228: place node 240047695 is south of the world bbox; labelled at its Gemeinde boundary centre
];
// #127: Ehrendingen's village names, place nodes converted with geo.Frame(*EHRENDINGEN_ORIGIN).to_game on 2026-10-09
export const VILLAGES_EHRENDINGEN = [
  { t: 'UNTEREHRENDINGEN', x: 377.2, z: -995.5, r: 450 },   // node 102311519
  { t: 'OBEREHRENDINGEN', x: 26.2, z: 127.2, r: 450 },      // node 102311797
];
export const VILLAGE_FADE = { in: 200, full: 2600, out: 3400 };
// Opacity by the car's distance d to the centre: hidden inside r, fades in over f.in, full until f.full, gone at f.out.
export function villageFade(d, r, f = VILLAGE_FADE) {
  if (d <= r || d >= f.out) return 0;
  if (d < r + f.in) return (d - r) / f.in;
  if (d > f.full) return (f.out - d) / (f.out - f.full);
  return 1;
}
// World height of the name: a constant ~3.4 deg of view beyond 500 m, at least 30 m, at most 180 m.
export function villageHeight(d) { return Math.max(30, Math.min(180, 0.06 * d)); }
export function villageLabels(villages, x, z) {
  const out = [];
  for (const v of villages) {
    const d = Math.hypot(v.x - x, v.z - z), opacity = villageFade(d, v.r);
    if (opacity > 0) out.push({ t: v.t, x: v.x, z: v.z, d, opacity, h: villageHeight(d) });
  }
  return out.sort((a, b) => a.d - b.d);
}

// #228: the minimap names every village at its place node; a hand-placed anchor label stays only if it is not a village (RHEIN, HOLZBRÜCKE)
export function minimapNames(villages, anchorLabels) {
  const own = new Set(villages.map(v => v.t));
  return [...villages.map(({ t, x, z }) => ({ t, x, z })), ...anchorLabels.filter(l => !own.has(l.t)).map(({ t, x, z }) => ({ t, x, z }))];
}

// #73: the national border runs in the Rhine. It is every #48 Gemeinde line between one German Gemeinde (BORDER_DE, the
// admin_level=8 relations with a de:amtlicher_gemeindeschluessel) and a Swiss one, joined into one polyline. Names from the
// other bank are hidden, except within VILLAGE_BANK_FADE metres of the border (on the river and its bridges).
export const BORDER_DE = ['Bad Säckingen', 'Murg'];
export const VILLAGE_BANK_FADE = 150;
function joinPiece(chain, p, same) {
  if (same(chain.at(-1), p[0])) return chain.concat(p.slice(1));
  if (same(chain.at(-1), p.at(-1))) return chain.concat(p.slice(0, -1).reverse());
  if (same(chain[0], p.at(-1))) return p.slice(0, -1).concat(chain);
  return p.slice(1).reverse().concat(chain);
}
// The lines joined end to end into one polyline, or null when there are none or one of them does not join.
function chainLines(pieces, same) {
  if (!pieces.length) return null;
  const rest = pieces.slice(1);
  let chain = pieces[0].slice();
  while (rest.length) {
    const i = rest.findIndex(p => [p[0], p.at(-1)].some(e => same(chain[0], e) || same(chain.at(-1), e)));
    if (i < 0) return null;
    chain = joinPiece(chain, rest.splice(i, 1)[0], same);
  }
  return chain;
}
// One polyline from the CH/DE border lines, or null when there are none or they don't join end to end.
export function nationalBorder(boundaries, de = BORDER_DE, tol = 1) {
  const pieces = boundaries.filter(b => b.names.length === 2 && b.names.filter(n => de.includes(n)).length === 1).map(b => b.pts);
  return chainLines(pieces, (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol);
}
// #1969: one Gemeinde's ring: every #48 boundary line that names it, chained into a closed loop (1952 keeps only what
// stands inside Sisseln). null when the world has no such lines or they do not close.
export function villageRing(boundaries, name, tol = 1) {
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  const ring = chainLines(boundaries.filter(b => b.names.includes(name)).map(b => b.pts), same);
  return ring && ring.length > 3 && same(ring[0], ring.at(-1)) ? ring : null;
}
const RING_BOX = new WeakMap();   // #2200: a point off a ring's box (1e-6 slack) is never inside it -- skips the edge walk
function ringBox(ring) { let b = RING_BOX.get(ring); if (!b) { b = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of ring) { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; } b[0] -= 1e-6; b[1] -= 1e-6; b[2] += 1e-6; b[3] += 1e-6; RING_BOX.set(ring, b); } return b; }
export function outsideRing(ring, x, z) { if (!ring) return false; const b = ringBox(ring); return x < b[0] || x > b[2] || z < b[1] || z > b[3] || !inRing(ring, x, z); }
// #397: the ring of the first wood that contains the point (the Fridolinsinsel is an OSM wood), or null
export function ringAround(forests, pt) { return forests.find(f => inRing(f.ring, pt[0], pt[1]))?.ring ?? null; }
// #397: the OLD national border (the Talweg of 1808). There is no data source for it; this is an APPROXIMATION from the press reports
// (Aargauer Zeitung 2023, Blick 2026, swisstopo 2025): the treaty moved the line only at the Holzbrücke and around the Fridolinsinsel,
// so the old line is the new one (nationalBorder) with two local deviations and equal everywhere else.
//  crossing [x, z]: where the old line crosses the bridge (the old deck line); the new line is pulled there, fading out over reach m.
//  island: a ring; where the new line hugs its shore the old one runs through the island's middle (half CH, half DE), fading out over ramp m.
const smooth = (u) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };
function lineSample(pts, cum, s) {
  let i = 0; while (i < pts.length - 2 && cum[i + 1] < s) i++;
  const L = cum[i + 1] - cum[i] || 1, u = Math.min(1, Math.max(0, (s - cum[i]) / L)), dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz) || 1;
  return { p: [pts[i][0] + dx * u, pts[i][1] + dz * u], n: [-dz / l, dx / l] };
}
// the midline of where the normal through p cuts the ring, as a displacement along the normal; null when it misses the ring
function islandShift(ring, p, n) {
  const ts = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], ea = (a[0] - p[0]) * -n[1] + (a[1] - p[1]) * n[0], eb = (b[0] - p[0]) * -n[1] + (b[1] - p[1]) * n[0];
    if ((ea > 0) === (eb > 0)) continue;
    const u = ea / (ea - eb); ts.push((a[0] + (b[0] - a[0]) * u - p[0]) * n[0] + (a[1] + (b[1] - a[1]) * u - p[1]) * n[1]);
  }
  return ts.length < 2 ? null : (Math.min(...ts) + Math.max(...ts)) / 2;
}
export function oldNationalBorder(border, { crossing = null, island = null, reach = 60, ramp = 60, step = 4 } = {}) {
  const cum = [0]; for (let i = 1; i < border.length; i++) cum.push(cum[i - 1] + Math.hypot(border[i][0] - border[i - 1][0], border[i][1] - border[i - 1][1]));
  const features = [];   // {a, b, at(s) -> [dx, dz]}
  if (crossing) {
    const q = nearestOnPolyline(border, crossing[0], crossing[1]), at = pointAtLength(border, q.t), D = [crossing[0] - at[0], crossing[1] - at[1]];
    features.push({ a: q.t - reach, b: q.t + reach, at: (s) => { const w = 1 - smooth(Math.abs(s - q.t) / reach); return [D[0] * w, D[1] * w]; } });
  }
  if (island) {
    const ts = island.map(v => nearestOnPolyline(border, v[0], v[1]).t), s0 = Math.min(...ts), s1 = Math.max(...ts), valid = [];
    for (let s = s0; s <= s1 + 1e-9; s += step / 2) { const { p, n } = lineSample(border, cum, s), t = islandShift(island, p, n); if (t !== null) valid.push({ s, d: [n[0] * t, n[1] * t] }); }
    if (valid.length) {
      const lo = valid[0].s, hi = valid.at(-1).s;
      features.push({ a: lo - ramp, b: hi + ramp, at: (s) => {
        const v = valid.reduce((best, c) => Math.abs(c.s - s) < Math.abs(best.s - s) ? c : best), out = Math.max(lo - s, s - hi, 0), w = 1 - smooth(out / ramp);
        return [v.d[0] * w, v.d[1] * w]; } });
    }
  }
  if (!features.length) return border.map(p => p.slice());
  const inside = (s) => features.some(f => s > f.a && s < f.b), entries = [];
  border.forEach((p, i) => { if (!inside(cum[i])) entries.push([cum[i], p.slice()]); });
  for (const f of features) {
    const a = Math.max(0, f.a), b = Math.min(cum.at(-1), f.b), n = Math.max(1, Math.ceil((b - a) / step));
    for (let k = 0; k <= n; k++) {
      const s = a + (b - a) * k / n, { p } = lineSample(border, cum, s);
      const d = features.reduce((acc, g) => { const e = s > g.a && s < g.b ? g.at(s) : [0, 0]; return [acc[0] + e[0], acc[1] + e[1]]; }, [0, 0]);
      entries.push([s, [p[0] + d[0], p[1] + d[1]]]);
    }
  }
  return entries.sort((x, y) => x[0] - y[0]).map(e => e[1]);
}
// the stretches of the old line that lie more than gap metres from the new one: where both are drawn, the coincident part is drawn once
export function apartRuns(old, border, gap = 0.4) {
  const runs = []; let run = null;
  for (const p of old) {
    if (nearestOnPolyline(border, p[0], p[1]).d > gap) (run ??= []).push(p);
    else if (run) { runs.push(run); run = null; }
  }
  if (run) runs.push(run);
  return runs;
}
function crossZ(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
function segmentsCross(a, b, c, d) { return (crossZ(c, d, a) > 0) !== (crossZ(c, d, b) > 0) && (crossZ(a, b, c) > 0) !== (crossZ(a, b, d) > 0); }
// The border splits the world in two (it ends on the world edge): an even number of crossings means the same bank.
export function sameBank(border, ax, az, bx, bz) {
  if (!border) return true;
  let crossings = 0;
  for (let i = 0; i < border.length - 1; i++) if (segmentsCross([ax, az], [bx, bz], border[i], border[i + 1])) crossings++;
  return crossings % 2 === 0;
}
export function bankFade(border, x, z, w = VILLAGE_BANK_FADE) {
  if (!border) return 1;
  return Math.max(0, 1 - nearestOnPolyline(border, x, z).d / w);
}
// Inside any village every name is hidden; it comes back over f.in metres as the car leaves the village.
export function villageQuiet(villages, x, z, f = VILLAGE_FADE) {
  let quiet = 1;
  for (const v of villages) quiet = Math.min(quiet, Math.max(0, (Math.hypot(v.x - x, v.z - z) - v.r) / f.in));
  return quiet;
}
export function villageNames(villages, x, z, border = null) {
  const quiet = villageQuiet(villages, x, z), across = bankFade(border, x, z);
  return villageLabels(villages, x, z)
    .map(l => ({ ...l, opacity: Math.min(l.opacity, quiet, sameBank(border, x, z, l.x, l.z) ? 1 : across) }))
    .filter(l => l.opacity > 0);
}

// #36: a circle of radius r against a building footprint ring (either winding). null when it is clear; else the unit push
// (wx, wz) out of the footprint and the overlap pen: r - d from outside, r + d from inside, r with the centre on the wall
export function ringPush(ring, x, z, r) {
  let best = Infinity, px = 0, pz = 0, ex = 0, ez = 0, inside = false, area = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    area += ax * bz - bx * az;
    if ((az > z) !== (bz > z) && x < ax + (z - az) * dx / dz) inside = !inside;
    const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0, cx = ax + dx * t, cz = az + dz * t, d2 = (x - cx) ** 2 + (z - cz) ** 2;
    if (d2 < best) { best = d2; px = cx; pz = cz; ex = dx; ez = dz; }
  }
  const d = Math.sqrt(best);
  if (!inside && d > r) return null;
  if (d < 1e-6) { const L = Math.hypot(ex, ez) || 1, sg = area > 0 ? 1 : -1; return { wx: sg * ez / L, wz: -sg * ex / L, pen: r }; }   // centre on the wall: its outward normal
  const k = inside ? -1 / d : 1 / d;
  return { wx: (x - px) * k, wz: (z - pz) * k, pen: inside ? r + d : r - d };
}

// #202: the push-out of a circle (x, z, r) from one collider -- OBB, circle or ring -- as collide() has always computed it, now
// shared by the car (collide, which adds the impact response) and the walker (collideFoot, position only). null: no contact.
export function colliderPush(o, x, z, r) {
  if (o.ring) return ringPush(o.ring, x, z, r);
  const dx = x - o.x, dz = z - o.z;
  if (o.circle) { const dd = Math.hypot(dx, dz) || 1e-4; return dd > r + o.circle ? null : { wx: dx / dd, wz: dz / dd, pen: r + o.circle - dd }; }
  const lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
  let nx = lx - Math.max(-o.hw, Math.min(o.hw, lx)), nz = lz - Math.max(-o.hd, Math.min(o.hd, lz)), d = Math.hypot(nx, nz);
  if (d > r) return null;
  if (d < 1e-4) { const px = o.hw - Math.abs(lx), pz = o.hd - Math.abs(lz); if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; d = -px; } else { nx = 0; nz = Math.sign(lz) || 1; d = -pz; } } else { nx /= d; nz /= d; }
  return { wx: nx * o.c - nz * o.s, wz: nx * o.s + nz * o.c, pen: r - d };
}

// #131: trees are solid at the trunk, not the crown -- one circle per tree, in the shape collide() already reads
// (circle, like the Smile-Kreisel island); hw/hd = r so the coarse bounds, heliFloor and the camera box test work as is.
// Billboard trunks are ~0.04 h wide in radius, the cone style's ~0.14 h: one value in between for both styles.
export const TREE_TRUNK = 0.06;
export function treeTrunkR(h) { return TREE_TRUNK * h; }
export function treeCollider(x, z, h, base) { const r = treeTrunkR(h); return { x, z, hw: r, hd: r, c: 1, s: 0, h: base + h, circle: r, low: true }; }

// #211: an OSM forest tree is solid at the trunk exactly like a scattered tree (#131); `forest` keeps #100's pontoon exception in collide()
export function forestCollider(x, z, h, base) { return { ...treeCollider(x, z, h, base), forest: true }; }

// #211: the forest floor rolls heavier than grass or asphalt; added to stepCar's rolling drag. Roads through a wood stay road.
export const FOREST_FLOOR = { drag: 0.4 };
export function floorDrag(inWood, roadD) { return inWood && roadD > 0 ? FOREST_FLOOR.drag : 0; }
// the forest floor drag stacks on top of the wet (underwater) drag as well as the dry rolling drag
// #1122: `dry` is the vehicle's own dry base (drive.drag); the trucks need a lower one to reach their top; the wet drag and the forest floor stay
export function rollingDrag(wet, wetDrag, inWood, roadD, dry = 0.12) { return (wet ? wetDrag : dry) + floorDrag(inWood, roadD); }

// #273: pick a point by its coordinates, not by its index, so a bigger world does not change which points a check sees
export function sampled(x, z, pct) {
  const h = (Math.imul(Math.round(x * 4), 73856093) ^ Math.imul(Math.round(z * 4), 19349663)) >>> 0;
  return h % 100 < pct;
}

// #273: the height of a triangle list (flat [x, y, z] x 3 per triangle) at (x, z), the highest one there; -Infinity off them all
export function trisHeightAt(tris, x, z) {
  let h = -Infinity;
  for (let k = 0; k < tris.length; k += 9) {
    const ax = tris[k], ay = tris[k + 1], az = tris[k + 2], bx = tris[k + 3], by = tris[k + 4], bz = tris[k + 5], cx = tris[k + 6], cy = tris[k + 7], cz = tris[k + 8], det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, w = 1 - u - v;
    if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
    h = Math.max(h, u * ay + v * by + w * cy);
  }
  return h;
}

// #2275: trisHeightAt's twin for a triangle list stored as shared vertices (flat [x, y, z] per vertex) plus a
// shared index (the triangle corners, 3 per triangle) instead of every corner expanded -- same arithmetic in the
// same order, so it returns the same double for the same geometry.
export function ringHeightAt(verts, index, x, z) {
  let h = -Infinity;
  for (let k = 0; k < index.length; k += 3) {
    const ia = index[k] * 3, ib = index[k + 1] * 3, ic = index[k + 2] * 3;
    const ax = verts[ia], ay = verts[ia + 1], az = verts[ia + 2], bx = verts[ib], by = verts[ib + 1], bz = verts[ib + 2], cx = verts[ic], cy = verts[ic + 1], cz = verts[ic + 2], det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, w = 1 - u - v;
    if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
    h = Math.max(h, u * ay + v * by + w * cy);
  }
  return h;
}

// #290: how far to lift each vertex of a draped strip so its drawn triangles stay on or over hAt([x, z]) everywhere on it.
// Per quad (A/B = left/right at i, D/C at i + 1, drawn as (A,B,C) and (A,C,D) like ribbonGeo emits them) a lattice at most
// `across` m apart across and `along` m along, edges included; both ends of the quad take its worst excess. Lifting a quad's
// four corners by e raises both its triangles by e and its neighbours only rise, so one pass is enough.
// The triangle pair and the point handed to hAt are two scratch buffers reused for every sample, so sampling allocates
// nothing. dist (the strip's arc length at each edge pair) gives hAt the station of a probe, so it needn't search for it.
// The region has ~140 000 quads, and reading the ground costs most of the time: where the ground is planar under a
// quad the drawn triangles lie in that same plane and the lattice finds nothing anywhere, so six points inside the quad go
// first and the lattice only runs where they show the ground bending over the strip at all (PROBE, 0.1 mm).
const PROBE = 1e-4;
export function ribbonLift(left, right, hl, hr, hAt, across = 0.5, along = 1, dist = null) {
  const n = left.length, up = new Float64Array(n), tris = new Float64Array(18), at = [0, 0];
  for (let i = 0; i < n - 1; i++) {
    const axl = left[i][0], azl = left[i][1], axr = right[i][0], azr = right[i][1], dxl = left[i + 1][0], dzl = left[i + 1][1], cxr = right[i + 1][0], czr = right[i + 1][1];
    tris.set([axl, hl[i], azl, axr, hr[i], azr, cxr, hr[i + 1], czr, axl, hl[i], azl, cxr, hr[i + 1], czr, dxl, hl[i + 1], dzl]);
    const wide = Math.max(Math.hypot(axr - axl, azr - azl), Math.hypot(cxr - dxl, czr - dzl)), long = Math.max(Math.hypot(dxl - axl, dzl - azl), Math.hypot(cxr - axr, czr - azr));
    // how far the ground rises over the drawn triangles on an nu x nv lattice over the quad; `inside` leaves its edges out
    // (the four corners are on the ground by construction, so an edge point only repeats what the neighbour quad sees)
    const scan = (nu, nv, inside) => {
      let e = 0;
      for (let a = inside ? 1 : 0; a <= (inside ? nu - 1 : nu); a++) for (let b = inside ? 1 : 0; b <= (inside ? nv - 1 : nv); b++) {
        const u = a / nu, v = b / nv, lx = axl + (dxl - axl) * v, lz = azl + (dzl - azl) * v, rx = axr + (cxr - axr) * v, rz = azr + (czr - azr) * v;
        at[0] = lx + (rx - lx) * u; at[1] = lz + (rz - lz) * u;
        const drawn = trisHeightAt(tris, at[0], at[1]);
        if (drawn !== -Infinity) e = Math.max(e, hAt(at, dist ? dist[i] + (dist[i + 1] - dist[i]) * v : undefined) - drawn);
      }
      return e;
    };
    let e = scan(4, 3, true);
    if (e > PROBE) e = Math.max(e, scan(Math.max(1, Math.ceil(wide / across)), Math.max(1, Math.ceil(long / along)), false));
    up[i] = Math.max(up[i], e); up[i + 1] = Math.max(up[i + 1], e);
  }
  return up;
}

// #290, #2234: the height of a registered strip (sf = { pts, hw, hl, hr }) at (x, z) with the split it is drawn with --
// triangle (A,B,C) where f >= t, (A,C,D) elsewhere, as surfH reads it -- on the nearest segment; null where the strip does
// not reach. `cand`, if given, is an ascending array of segment indices to search instead of every segment of the strip --
// the caller (SURF_GRID) already knows which segments can possibly be nearest, since it pads each one by hw + 1.
export function surfTriAt(sf, x, z, cand = null) {
  const { pts, hw, hl, hr } = sf; let best = null;
  if (cand) for (const i of cand) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (!L2) continue;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const side = ((x - ax) * -dz + (z - az) * dx) / Math.sqrt(L2);
    if (!best || d < best.d) best = { d, i, t, side, f: Math.min(1, Math.max(0, (side / hw + 1) / 2)) };
  } else for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (!L2) continue;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const side = ((x - ax) * -dz + (z - az) * dx) / Math.sqrt(L2);
    if (!best || d < best.d) best = { d, i, t, side, f: Math.min(1, Math.max(0, (side / hw + 1) / 2)) };
  }
  if (!best || best.d > hw + 0.01) return null;
  // #1231: a strip clipped at a paired carriageway (lim: drawn reach per vertex each side) ends at its drawn edge
  const { lim } = sf; if (lim && (best.side < -Math.max(lim.l[best.i], lim.l[best.i + 1]) - 0.01 || best.side > Math.max(lim.r[best.i], lim.r[best.i + 1]) + 0.01)) return null;
  const { i, t, f } = best, hA = hl[i], hB = hr[i], hC = hr[i + 1], hD = hl[i + 1];
  return f >= t ? hA + (hB - hA) * (f - t) + (hC - hA) * t : hA + (hC - hA) * f + (hD - hA) * (t - f);
}
// #290: pts plus every point where the line crosses a fold of the strip under it -- a segment's transverse edge (s = 0, 1)
// or its diagonal (t = f) -- so heights from surfTriAt at the points, linear in between, lie on the drawn triangles
export function surfFolds(sf, pts) {
  const out = [pts[0]], eps = 1e-4;
  for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k], q = pts[k + 1], us = [], i0 = nearestOnPolyline(sf.pts, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2).i;
    for (let i = Math.max(0, i0 - 2); i <= Math.min(sf.pts.length - 2, i0 + 2); i++) {
      const [ax, az] = sf.pts[i], [bx, bz] = sf.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (!L2) continue;
      const len = Math.sqrt(L2), local = ([x, z]) => [((x - ax) * dx + (z - az) * dz) / L2, (((x - ax) * -dz + (z - az) * dx) / len / sf.hw + 1) / 2];
      const [s0, f0] = local(p), [s1, f1] = local(q), ds = s1 - s0, df = f1 - f0, cand = [];
      if (ds) cand.push(-s0 / ds, (1 - s0) / ds);
      if (ds !== df) cand.push((f0 - s0) / (ds - df));
      for (const u of cand) { const s = s0 + ds * u, f = f0 + df * u; if (u > eps && u < 1 - eps && s >= -eps && s <= 1 + eps && f >= -eps && f <= 1 + eps) us.push(u); }
    }
    us.sort((a, b) => a - b);
    let last = 0; for (const u of us) { if (u - last < eps) continue; out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); last = u; }
    out.push(q);
  }
  return out;
}
// #290: the runs of consecutive points that pass keep (runs of one point dropped)
export function keptRuns(pts, keep) {
  const runs = []; let run = null;
  for (const p of pts) { if (keep(p)) (run ??= []).push(p); else if (run) { runs.push(run); run = null; } }
  if (run) runs.push(run);
  return runs.filter(r => r.length > 1);
}

// #506: farm fields. kind (world_fields.KINDS in the pipeline) -> vertex colour and ground role (field = furrows, meadow = mown grass).
export const FIELD_KINDS = Object.freeze({
  cereal: { color: '#d9c57c', role: 'field' }, maize: { color: '#4e7d38', role: 'field' }, rapeseed: { color: '#cfc94a', role: 'field' },
  root: { color: '#5f8a3f', role: 'field' }, fallow: { color: '#b9a95f', role: 'meadow' }, bare: { color: '#9b7b55', role: 'field' },
  meadow: { color: '#86aa4e', role: 'meadow' }, meadowDry: { color: '#a6ad5a', role: 'meadow' }, pasture: { color: '#8db05a', role: 'meadow' },
  orchard: { color: '#5a8a46', role: 'field' }, vine: { color: '#6d8f4a', role: 'field' },
});

// #1302: the winter ground, December to February -- dull yellow-brown meadows and bare fields, read once at world build
// (index.html) like the autumn tree palette. Pure tables; the green values are today's, so every other season is bit-identical.
export const WINTER_GRASS = '#9a9460';
const GROUND_COLOURS = Object.freeze({ green: Object.freeze({ lo: '#6f8a4a', mid: '#5d7a40', hi: '#3f5a35', floor: '#2f4a2c' }), winter: Object.freeze({ lo: '#9a8f5e', mid: '#857c52', hi: '#6b6648', floor: '#5a4e3a' }) });
export function groundColours(season) { return GROUND_COLOURS[season] || GROUND_COLOURS.green; }
const WINTER_FIELD = Object.freeze({ cereal: '#9a8a62', maize: '#8a7652', rapeseed: '#7d925a', root: '#8d7b58', fallow: '#a39a6a', bare: '#8a6e4c', meadow: '#9d9a5e', meadowDry: '#a89e62', pasture: '#99985c', orchard: '#8f8f58', vine: '#8b7d5a' });   // stubble, bare soil, young winter rape (dull green), root-crop ground, fallow, wet soil
export function fieldColour(kind, season) { return season === 'winter' ? WINTER_FIELD[kind] : FIELD_KINDS[kind]?.color; }

// #688: the ground layers are a few cm apart (fields 0.02 m, roads 0.04 m over the terrain); from the helicopter the depth
// buffer cannot resolve that and the terrain flickers through. A polygon offset per role keeps the order at any range:
// terrain, then fields and meadows, then roads (more negative = drawn nearer). The Crash-Platz slab uses -3 (yardGround).
export const SURFACE_DEPTH_OFFSET = Object.freeze({ field: -1, meadow: -1, road: -2, roadOsm: -2, roadPlain: -2, motorway: -2, gravel: -2, contactShade: -3 });   // #1366: the AO contact strip on the ground, under the roads (a higher road covers it) and over the decals
export function depthOffsetFor(role) { return SURFACE_DEPTH_OFFSET[role] ?? null; }
// decals on the roads (markings, bay lines, street names, the bus-stop zigzag): nearer than every surface and the slab, factor and units
export const DECAL_DEPTH_OFFSET = -4;

// #506: texture coordinates of a parcel so the stripes of TEX.field (which vary with v) run along `dir`, the parcel's long side.
export function fieldUV(x, z, cx, cz, dir, tile = 20) {
  const c = Math.cos(dir), s = Math.sin(dir), dx = x - cx, dz = z - cz;
  return [(dx * c + dz * s) / tile, (-dx * s + dz * c) / tile];
}

// #506: how far to lift each vertex of a draped triangle mesh so every triangle stays on or over hAt([x, z]) (the ribbonLift
// idea for triangles): a lattice at most `step` m apart per triangle, the worst excess goes to its three corners.
// Lifting all three corners by e raises the triangle's plane by exactly e, and a shared vertex taking a neighbour's bigger
// lift only tilts its own triangle upward, so one pass is enough and the lift is never a lowering.
// The lattice fans out from the vertex opposite the shortest edge: rows at `step` m along the longer sides, each row split at
// `step` m across. earcut's fans make slivers (48 m long, a few m wide), and a barycentric lattice on those spends
// (long / step)^2 / 2 lookups on points that all lie on one line -- 10 s over the 350 k triangles of the real fields.
export function meshLift(pts, tris, h, hAt, step = 3) {
  const up = new Float64Array(pts.length);
  for (const t of tris) {
    const lens = [[1, 2], [2, 0], [0, 1]].map(([i, j]) => Math.hypot(pts[t[j]][0] - pts[t[i]][0], pts[t[j]][1] - pts[t[i]][1]));
    const k = lens.indexOf(Math.min(...lens));                                  // the shortest edge is [t[(k+1)%3], t[(k+2)%3]]
    const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];                    // a: apex, bc: the shortest edge
    const tri = [pts[a][0], h[a], pts[a][1], pts[b][0], h[b], pts[b][1], pts[c][0], h[c], pts[c][1]];
    const rows = Math.max(1, Math.ceil(Math.max(Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]), Math.hypot(pts[c][0] - pts[a][0], pts[c][1] - pts[a][1])) / step));
    let e = 0;
    for (let r = 0; r <= rows; r++) {
      const s = r / rows, cols = r === 0 ? 0 : Math.max(1, Math.ceil(s * lens[k] / step));
      const bx = pts[a][0] + s * (pts[b][0] - pts[a][0]), bz = pts[a][1] + s * (pts[b][1] - pts[a][1]);
      const cx = pts[a][0] + s * (pts[c][0] - pts[a][0]), cz = pts[a][1] + s * (pts[c][1] - pts[a][1]);
      for (let q = 0; q <= cols; q++) {
        const f = cols ? q / cols : 0, x = bx + f * (cx - bx), z = bz + f * (cz - bz);
        const drawn = trisHeightAt(tri, x, z);
        if (drawn !== -Infinity) e = Math.max(e, hAt([x, z]) - drawn);
      }
    }
    if (e > up[a]) up[a] = e; if (e > up[b]) up[b] = e; if (e > up[c]) up[c] = e;
  }
  return up;
}

// #1943: the worst |hAt - the triangle's own plane| on a lattice at most `step` m apart, fanned from the apex opposite the
// shortest edge (as in meshLift, so an earcut sliver stays cheap); gives up as soon as it is over tol.
function drapeDev(pts, h, t, hAt, tol, step) {
  const lens = [[1, 2], [2, 0], [0, 1]].map(([i, j]) => Math.hypot(pts[t[j]][0] - pts[t[i]][0], pts[t[j]][1] - pts[t[i]][1]));
  const k = lens.indexOf(Math.min(...lens));
  const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];                     // a: apex, bc: the shortest edge
  const [A, B, C] = [pts[a], pts[b], pts[c]];
  const rows = Math.max(1, Math.ceil(Math.max(Math.hypot(B[0] - A[0], B[1] - A[1]), Math.hypot(C[0] - A[0], C[1] - A[1])) / step));
  let dev = 0;
  for (let r = 0; r <= rows; r++) {
    const s = r / rows, cols = r === 0 ? 0 : Math.max(1, Math.ceil(s * lens[k] / step));
    const bx = A[0] + s * (B[0] - A[0]), bz = A[1] + s * (B[1] - A[1]);
    const cx = A[0] + s * (C[0] - A[0]), cz = A[1] + s * (C[1] - A[1]);
    for (let q = 0; q <= cols; q++) {
      const f = cols ? q / cols : 0, x = bx + f * (cx - bx), z = bz + f * (cz - bz);
      const plane = (1 - s) * h[a] + s * (1 - f) * h[b] + s * f * h[c];         // the lattice point's barycentric weights
      dev = Math.max(dev, Math.abs(hAt([x, z]) - plane));
      if (dev > tol) return dev;
    }
  }
  return dev;
}

const EDGE_BASE = 2 ** 26;                       // vertex indices stay far below this; lo * base + hi < 2^53 is exact
// #2206: a numeric, order-independent key for an undirected (a, b) edge — avoids allocating a string per edge test
export function edgeKey(a, b) { return a < b ? a * EDGE_BASE + b : b * EDGE_BASE + a; }

// #1943: split the draped triangles that do not follow hAt: corners on hAt, the worst |hAt - plane| on a lattice <= step m
// apart (early out past tol). Over tol and longest edge > minEdge: that edge is split at its midpoint, shared by both
// neighbours, so no T-junction opens a crack. Children are checked again, accepted triangles not. Winding kept.
// `splits` lists the [a, b] edges split in each pass: replaySplits makes the same mesh from them without hAt.
export function refineDraped(pts, tris, hAt, tol, minEdge, step) {
  const P = pts.slice(), h = P.map((p) => hAt(p)), mid = new Map(), done = new Set(), splits = [];
  const edgeLen = (a, b) => Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]);
  let list = tris.slice();
  for (let pass = 0; pass < 12; pass++) {
    const marked = new Set();
    for (const t of list) {
      if (done.has(t)) continue;
      const lens = [edgeLen(t[0], t[1]), edgeLen(t[1], t[2]), edgeLen(t[2], t[0])];
      const i = lens.indexOf(Math.max(...lens));
      if (lens[i] <= minEdge || drapeDev(P, h, t, hAt, tol, step) <= tol) { done.add(t); continue; }
      marked.add(edgeKey(t[i], t[(i + 1) % 3]));
    }
    if (!marked.size) break;
    splits.push([...marked].map((key) => [Math.floor(key / EDGE_BASE), key % EDGE_BASE]));
    list = splitMarked(P, mid, list, marked);
    while (h.length < P.length) h.push(hAt(P[h.length]));
  }
  return { pts: P, tris: list, splits };
}

// one pass of refineDraped: every triangle holding a marked edge split at that edge's midpoint (appended to P, kept in mid)
function splitMarked(P, mid, list, marked) {
  const edgeLen = (a, b) => Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]);
  const next = [], stack = list.slice();
  while (stack.length) {                                                        // a child may still hold another marked edge
    const t = stack.pop();
    let i = -1, longest = 0;
    for (let k = 0; k < 3; k++) {
      if (!marked.has(edgeKey(t[k], t[(k + 1) % 3]))) continue;
      const l = edgeLen(t[k], t[(k + 1) % 3]);
      if (l > longest) { longest = l; i = k; }
    }
    if (i < 0) { next.push(t); continue; }
    const p = t[i], q = t[(i + 1) % 3], r = t[(i + 2) % 3], key = edgeKey(p, q);
    let m = mid.get(key);
    if (m === undefined) { m = P.length; P.push([(P[p][0] + P[q][0]) / 2, (P[p][1] + P[q][1]) / 2]); mid.set(key, m); }
    stack.push([p, m, r], [m, q, r]);
  }
  return next;
}

// refineDraped's mesh from its recorded `splits`, point for point -- no terrain lookups
export function replaySplits(pts, tris, splits) {
  const P = pts.slice(), mid = new Map();
  let list = tris;
  for (const pass of splits) list = splitMarked(P, mid, list, new Set(pass.map(([a, b]) => edgeKey(a, b))));
  return { pts: P, tris: list };
}

// #1200: a flat-roof building on a slope. base = the lowest ground under the ring (the walls start there); the roof stands on the
// ground under the ring's area centroid + h, because h is measured there (pipeline/building_heights.py). Never lower than base + h.
export function flatRoofLevels(ring, h, groundAt) {
  let base = Infinity;
  for (const [x, z] of ring) base = Math.min(base, groundAt(x, z));
  let a2 = 0, cx = 0, cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length], k = x0 * z1 - x1 * z0;
    a2 += k; cx += (x0 + x1) * k; cz += (z0 + z1) * k;
  }
  const c = Math.abs(a2) < 1e-9 ? [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length] : [cx / (3 * a2), cz / (3 * a2)];
  return { base, top: Math.max(base + h, groundAt(c[0], c[1]) + h) };
}
// #1200: an OSM building's solid whose top lies under the ground where the car (or walker) is cannot block it
export function buriedSolid(o, ground) { return !!o.bldg && ground >= o.h - 0.2; }
