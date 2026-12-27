// #2746: the patrol finds uneven roads on what the roads stage drew (the tile record's `ribbon`, zuerich-tile-mesh.js), not on the
// heights the page would give today: a ribbon keeps the heights it took when it was built, so one built before its neighbour had
// loaded (the wedge of #2726) shows only here. Two measures, both on the drawn ribbons:
//  - the edge gap: the ground grid's own measure (groundgap.js edgeGaps, #2735) -- the drawn road edge against the ground beside it;
//  - the bump: along a road's centre line a crest or step against the chord over BUMP_REACH m either side, and two ribbons at one
//    place at different heights.
// Pure: no three.js, no DOM.
import { edgeGaps } from '../../../groundgap.js';
import { lineSamples } from './zuerich-tunnels.js';
import { ROAD_LIFT } from './zuerich-crossing-mesh.js';

const CELL = 4;            // m: the cells of the triangle index, and the blocks of the edge raster
const EDGE_STEP = 0.5;     // m: edgeGaps' raster step, as the ground grid's (the neighbour the edge is measured against lies this far out)
const MERGE = 8;           // m: flagged samples this close, directly or through others, are one place
const LINE_STEP = 2;       // m between the centre line's samples
const BUMP_REACH = 6;      // m either side of a sample the chord of its bump is drawn over (3 samples)

const cellKey = (i, j) => i * 100003 + j;

/**
 * The triangles of the road ribbons drawn in some tiles, indexed by 4 m cell. `add(ribbon, tagOf)` takes a tile's `ribbon`
 * ({ positions, indices, parts: [{ id, from, to }] }) and keeps the triangles of every part whose `tagOf(part)` is not null,
 * the tag riding on them -- only those reaching into `box` ({ x0, x1, z0, z1 }) when one is given. `topAt(x, z, tag?)` is the highest drawn ribbon height at the point (of that tag only with one), NaN
 * where none is drawn; `heightsAt(x, z)` lists { tag, y } of every ribbon holding the point.
 */
export function createRibbonField() {
  const cells = new Map();
  const byTag = new Map();
  const put = (tri) => {
    if (!byTag.has(tri.tag)) byTag.set(tri.tag, []);
    byTag.get(tri.tag).push(tri);
    const i0 = Math.floor(Math.min(tri.ax, tri.bx, tri.cx) / CELL), i1 = Math.floor(Math.max(tri.ax, tri.bx, tri.cx) / CELL);
    const j0 = Math.floor(Math.min(tri.az, tri.bz, tri.cz) / CELL), j1 = Math.floor(Math.max(tri.az, tri.bz, tri.cz) / CELL);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const key = cellKey(i, j);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(tri);
      }
    }
  };
  const holds = (tri, x, z) => {
    const det = (tri.bz - tri.cz) * (tri.ax - tri.cx) + (tri.cx - tri.bx) * (tri.az - tri.cz);
    if (det === 0) return NaN;
    const u = ((tri.bz - tri.cz) * (x - tri.cx) + (tri.cx - tri.bx) * (z - tri.cz)) / det;
    const v = ((tri.cz - tri.az) * (x - tri.cx) + (tri.ax - tri.cx) * (z - tri.cz)) / det;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return NaN;
    return u * tri.ay + v * tri.by + (1 - u - v) * tri.cy;
  };
  const field = {
    add({ positions: p, indices, parts }, tagOf, box = null) {
      let at = 0;
      for (let t = 0; t < indices.length; t += 3) {
        while (at < parts.length && indices[t] >= parts[at].to) at++;
        const part = parts[at];
        if (!part || indices[t] < part.from) continue;
        const tag = tagOf(part);
        if (tag === null || tag === undefined) continue;
        const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
        if (box && (Math.max(p[a], p[b], p[c]) < box.x0 || Math.min(p[a], p[b], p[c]) > box.x1
          || Math.max(p[a + 2], p[b + 2], p[c + 2]) < box.z0 || Math.min(p[a + 2], p[b + 2], p[c + 2]) > box.z1)) continue;
        put({ tag, ax: p[a], ay: p[a + 1], az: p[a + 2], bx: p[b], by: p[b + 1], bz: p[b + 2], cx: p[c], cy: p[c + 1], cz: p[c + 2] });
      }
      return field;
    },
    topAt(x, z, tag) {
      let best = NaN;
      for (const tri of cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
        if (tag !== undefined && tri.tag !== tag) continue;
        const y = holds(tri, x, z);
        if (!Number.isNaN(y) && !(y <= best)) best = y;
      }
      return best;
    },
    heightsAt(x, z) {
      const best = new Map();
      for (const tri of cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
        const y = holds(tri, x, z);
        if (!Number.isNaN(y) && !(y <= (best.get(tri.tag) ?? NaN))) best.set(tri.tag, y);
      }
      return [...best].map(([tag, y]) => ({ tag, y }));
    },
    trianglesOf: (tag) => byTag.get(tag) ?? []
  };
  return field;
}

// Flagged samples { x, z, value } to places: samples within MERGE m of one another, directly or through others, are one
// place (a defect along a road, on both of its edges), reported at its worst sample (by |value|).
export function mergePlaces(samples) {
  const hash = new Map();
  const cell = (v) => Math.floor(v / MERGE);
  samples.forEach((sample, k) => {
    const key = cellKey(cell(sample.x), cell(sample.z));
    if (!hash.has(key)) hash.set(key, []);
    hash.get(key).push(k);
  });
  const done = new Set();
  const places = [];
  for (let seed = 0; seed < samples.length; seed++) {
    if (done.has(seed)) continue;
    done.add(seed);
    const queue = [seed];
    let worst = samples[seed];
    while (queue.length > 0) {
      const at = samples[queue.pop()];
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          for (const other of hash.get(cellKey(cell(at.x) + di, cell(at.z) + dj)) ?? []) {
            if (done.has(other) || Math.hypot(samples[other].x - at.x, samples[other].z - at.z) > MERGE) continue;
            done.add(other);
            queue.push(other);
            if (Math.abs(samples[other].value) > Math.abs(worst.value)) worst = samples[other];
          }
        }
      }
    }
    places.push(worst);
  }
  return places.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

/**
 * The edge gap of one road's drawn ribbon: groundgap.js's edgeGaps over every 4 m block the ribbon's triangles reach, at the
 * points where this road's own ribbon is drawn. `view` gives `ground(x, z)` (the drawn ground), `beside(x, z, top)` (what a car
 * leaving the ribbon drives onto: a deck or the ground) and `onRoad(x, z)` (another road's ribbon lies there: no edge). Every edge
 * sample { x, z, top, ground, gap } with gap = the ribbon's top minus the ground beside it (positive: the edge floats).
 */
export function edgeSamples(field, tag, view) {
  const blocks = new Set();
  for (const tri of field.trianglesOf(tag)) {
    for (let i = Math.floor(Math.min(tri.ax, tri.bx, tri.cx) / CELL); i <= Math.floor(Math.max(tri.ax, tri.bx, tri.cx) / CELL); i++) {
      for (let j = Math.floor(Math.min(tri.az, tri.bz, tri.cz) / CELL); j <= Math.floor(Math.max(tri.az, tri.bz, tri.cz) / CELL); j++) blocks.add(`${i},${j}`);
    }
  }
  const surf = (x, z) => {
    const drawn = field.topAt(x, z);
    if (Number.isFinite(drawn)) return drawn;
    return view.onRoad(x, z) ? view.ground(x, z) + ROAD_LIFT : NaN;
  };
  const heights = { surf, top: (x, z) => field.topAt(x, z, tag), ground: view.ground, beside: view.beside };
  const out = [];
  for (const key of blocks) {
    const [i, j] = key.split(',').map(Number);
    const cx = i * CELL + CELL / 2 - EDGE_STEP / 4, cz = j * CELL + CELL / 2 - EDGE_STEP / 4;
    for (const edge of edgeGaps(cx, cz, CELL / 2 - EDGE_STEP / 4, EDGE_STEP, heights)) {
      if (Number.isFinite(edge.top)) out.push(edge);
    }
  }
  return out;
}

/**
 * The places where the edge of `tag`'s ribbon stands more than `limit` m OVER the ground beside it, one per MERGE m:
 * { x, z, value }. The value is the smaller of two measures, the gap the grid shows (ribbon edge against the ground beside it)
 * and the lift off the ground under the edge point itself -- a ribbon that follows its own ground along an embankment has a
 * big gap and no lift, and is no defect; one drawn off its ground (the wedge) has both. A ribbon under the ground beside it is
 * not reported: that is a trench, an underpass or a street between walls, which the pictures of #2746 showed to be real far
 * more often than a defect. An edge a deck, a cutting or a tunnel floor explains (view.excused) is not measured.
 */
export function edgeFindings(field, tag, view, limit) {
  const excused = view.excused ?? (() => false);
  return mergePlaces(edgeSamples(field, tag, view)
    .filter((edge) => edge.gap > limit && !excused(edge.x, edge.z, edge.top))
    .map((edge) => ({ x: edge.x, z: edge.z, value: Math.min(edge.gap, edge.top - view.ground(edge.x, edge.z)) }))
    .filter((place) => place.value > limit));
}

/**
 * The drawn heights along a road's centre line, one sample every LINE_STEP m: { x, z, y } with y NaN where the road's ribbon is
 * not drawn (a tile's cut end, a tube).
 */
export function lineHeights(pts, field, tag) {
  return lineSamples(pts, LINE_STEP).map(({ x, z }) => ({ x, z, y: field.topAt(x, z, tag) }));
}

/**
 * The bump of every sample of a centre line: its height over the chord between the samples BUMP_REACH m before and after
 * (positive: a crest, negative: a dip). Samples without both neighbours or with an undrawn one give nothing. { x, z, value }.
 */
export function bumpSamples(line) {
  const reach = Math.round(BUMP_REACH / LINE_STEP);
  const out = [];
  for (let k = reach; k < line.length - reach; k++) {
    const [before, here, after] = [line[k - reach], line[k], line[k + reach]];
    if (![before.y, here.y, after.y].every(Number.isFinite)) continue;
    out.push({ x: here.x, z: here.z, y: here.y, value: here.y - (before.y + after.y) / 2 });
  }
  return out;
}

/**
 * Where two ribbons are drawn at one place at different heights: the corners and the centroid of every triangle of `tag`'s
 * ribbon against the other ribbons drawn there (the corners: a wedge past a tile edge is a corner of one ribbon over the other's).
 * { x, z, value: the height of this ribbon over the other, other: its tag }.
 */
export function overlapSamples(field, tag) {
  const out = [];
  for (const tri of field.trianglesOf(tag)) {
    const points = [[tri.ax, tri.az], [tri.bx, tri.bz], [tri.cx, tri.cz], [(tri.ax + tri.bx + tri.cx) / 3, (tri.az + tri.bz + tri.cz) / 3]];
    for (const [x, z] of points) {
      const mine = field.topAt(x, z, tag);
      if (!Number.isFinite(mine)) continue;
      for (const other of field.heightsAt(x, z)) {
        if (other.tag !== tag) out.push({ x, z, top: mine, value: mine - other.y, other: other.tag });
      }
    }
  }
  return out;
}

/**
 * The places where the drawn centre line `line` (lineHeights) bumps more than `limit` m against its chord, one per MERGE m:
 * { x, z, value: the bump, positive a crest }.
 */
export function bumpFindings(line, limit, excused = () => false) {
  return mergePlaces(bumpSamples(line).filter((sample) => Math.abs(sample.value) > limit && !excused(sample.x, sample.z, sample.y)));
}

/**
 * The places where `tag`'s ribbon is drawn more than `limit` m over another ribbon at the same point (the wedge: the other
 * lies the same distance under it and is reported from its own side only, as a lower ribbon is not the one that is off).
 */
export function overlapFindings(field, tag, limit, excused = () => false) {
  return mergePlaces(overlapSamples(field, tag).filter((sample) => sample.value > limit && !excused(sample.x, sample.z, sample.top)));
}
