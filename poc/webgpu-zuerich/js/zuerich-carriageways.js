// #2808: the cross-section of a motorway carriageway and where its edges and lanes run, read from the road's own data, and the
// measure that no two carriageways of opposite directions lie on top of each other on one level.
//
// A motorway road of the tiles is drawn `w` m wide around `pts`, the middle of its asphalt. `cw` = [left, lane, right] says what
// that width holds, from the left edge in the direction of travel (the median side): the inner margin, `lanes` lanes of `lane` m
// and the hard shoulder -- w = left + lanes * lane + right. pipeline/carriageways.py writes it. Pure: no three.js, no DOM.
import { offsetPolyline, pointAtLength, nearestOnPolyline, withTable } from './zuerich-lane-geom.js';

export const OPPOSED = Object.freeze({ step: 5, cos: -0.9, reach: 30, height: 3 });

/**
 * The edges and lines of a motorway carriageway in the direction of travel, each a polyline [[x, z], ...] along `road.pts`:
 * { left, right: the asphalt's edges; leftLine, rightLine: the outer sides of the lanes (where the solid edge lines go);
 *   dividers: the lines between the lanes, left to right; lanes: the lanes' middles, leftmost first }.
 * null for a road without a cross-section (`cw`).
 */
export function carriagewayOf(road) {
  if (!road.cw || !(road.pts?.length >= 2)) return null;
  const [inner, lane] = road.cw;
  const n = Math.max(1, Math.round((road.w - road.cw[0] - road.cw[2]) / lane));
  const at = (fromLeft) => offsetPolyline(road.pts, fromLeft - road.w / 2);
  const lines = Array.from({ length: n + 1 }, (_, k) => at(inner + k * lane));
  return {
    left: at(0), right: at(road.w), leftLine: lines[0], rightLine: lines[n], dividers: lines.slice(1, n),
    lanes: Array.from({ length: n }, (_, k) => at(inner + (k + 0.5) * lane))
  };
}

const heading = (line, s) => {
  const a = pointAtLength(line, Math.max(0, s - 1));
  const b = pointAtLength(line, Math.min(line.length, s + 1));
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return [(b.x - a.x) / length, (b.z - a.z) / length];
};

/**
 * Where strips of opposite directions overlap: every `step` m along each strip, the opposite strip of the same level whose middle
 * is nearest, and by how much the two reach into each other. A strip is { id, pts, w, y(s) } with `pts` in the direction of travel
 * and `y` the height at arc length s (left out: one level). Returns { metres, samples: [{ id, other, x, z, gap }] }; `gap` is the
 * space between the two edges, negative where they overlap by more than `slack`.
 */
export function opposedOverlaps(strips, slack = 0.05) {
  const rows = strips.filter((strip) => strip.pts.length >= 2).map((strip) => {
    const line = withTable(strip.pts);
    const xs = strip.pts.map((p) => p[0]), zs = strip.pts.map((p) => p[1]);
    return { strip, line, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  const samples = [];
  for (const own of rows) {
    const near = rows.filter((o) => o !== own && o.x0 < own.x1 + OPPOSED.reach && o.x1 > own.x0 - OPPOSED.reach
      && o.z0 < own.z1 + OPPOSED.reach && o.z1 > own.z0 - OPPOSED.reach);
    if (near.length === 0) continue;
    for (let s = OPPOSED.step / 2; s < own.line.length; s += OPPOSED.step) {
      const p = pointAtLength(own.line, s);
      const dir = heading(own.line, s);
      let worst = null;
      for (const other of near) {
        const hit = nearestOnPolyline(other.strip.pts, p.x, p.z);
        if (hit.s <= 0.01 || hit.s >= other.line.length - 0.01) continue;   // beside the other's end, not beside the other
        const gap = hit.d - (own.strip.w + other.strip.w) / 2;
        if (gap >= -slack || (worst && gap >= worst.gap)) continue;
        const to = heading(other.line, hit.s);
        if (dir[0] * to[0] + dir[1] * to[1] > OPPOSED.cos) continue;
        if (own.strip.y && other.strip.y && Math.abs(own.strip.y(s) - other.strip.y(hit.s)) > OPPOSED.height) continue;
        worst = { id: own.strip.id, other: other.strip.id, x: p.x, z: p.z, gap };
      }
      if (worst) samples.push(worst);
    }
  }
  return { metres: samples.length * OPPOSED.step, samples };
}

/** The road classes drawn as motorway (zuerich-motorway-mesh.js MOTORWAY_ROADS): their ribbons are joined end to end. */
const JOINED = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);
const JOIN_TURN = 0.6;      // rad: a road turning more than this away is another road, not the one that continues
const JOIN_REACH = 0.05;    // m: two ends this near are one point

/**
 * #2809: where motorway roads on the ground continue one another, as a Map road -> { start, end }: the direction ([dx, dz], a
 * unit vector along the road's own points) the carriageway runs through that end, the mean of the road's own and of the road
 * that continues it there; null at an end where none does. A road's ribbon is cut square to its own last piece, so two roads
 * meeting at 2 degrees left a wedge of ground 0.2 to 0.5 m wide at the outer edge of every joint -- the thin seams across the
 * motorway. roadRibbon cuts both across the shared direction instead. At a fork the straighter road is the one joined, and
 * only if it chooses this one back. A bridge keeps its own end (its deck is drawn from its own piece).
 */
export function ribbonJoins(roads) {
  const ends = new Map();
  const keyOf = (p) => `${Math.round(p[0] / JOIN_REACH)},${Math.round(p[1] / JOIN_REACH)}`;
  for (const road of roads) {
    if (!JOINED.has(road.cls) || road.bridge || !(road.pts?.length >= 2)) continue;
    for (const end of ['start', 'end']) {
      const [at, towards] = end === 'start' ? [road.pts[0], road.pts[1]] : [road.pts[road.pts.length - 1], road.pts[road.pts.length - 2]];
      const length = Math.hypot(towards[0] - at[0], towards[1] - at[1]);
      if (length < 1e-9) continue;
      const entry = { road, end, into: [(towards[0] - at[0]) / length, (towards[1] - at[1]) / length], best: null };
      const key = keyOf(at);
      if (!ends.has(key)) ends.set(key, []);
      ends.get(key).push(entry);
    }
  }
  const joins = new Map();
  const turnBetween = (a, b) => Math.acos(Math.min(1, Math.max(-1, -(a.into[0] * b.into[0] + a.into[1] * b.into[1]))));
  for (const entries of ends.values()) {
    if (entries.length < 2) continue;
    for (const entry of entries) {
      for (const other of entries) {
        if (other.road === entry.road || turnBetween(entry, other) > JOIN_TURN) continue;
        if (!entry.best || turnBetween(entry, other) < turnBetween(entry, entry.best)) entry.best = other;
      }
    }
    for (const entry of entries) {
      if (!entry.best || entry.best.best !== entry) continue;
      // along the road's own point order: out of the joint at its start, into the joint at its end
      const sign = entry.end === 'start' ? 1 : -1;
      const dx = sign * (entry.into[0] - entry.best.into[0]);
      const dz = sign * (entry.into[1] - entry.best.into[1]);
      const length = Math.hypot(dx, dz) || 1;
      if (!joins.has(entry.road)) joins.set(entry.road, { start: null, end: null });
      joins.get(entry.road)[entry.end] = [dx / length, dz / length];
    }
  }
  return joins;
}
