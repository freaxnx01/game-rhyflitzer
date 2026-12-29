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
