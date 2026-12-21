// PoC Zürich (#2378): the yellow dashed Velostreifen line of a cycle lane -- pure geometry: 3 m of yellow every 6 m along the
// lane's centre line, 1.5 m in from the road edge, on the marked side(s) of the road. The tiles already carry the side in
// `mark` = cycle-left | cycle-right | cycle (OSM cycleway(:left|:right|:both)=lane, pipeline/world_roads.py). Pure: no three.js,
// no DOM, so node --test can load it.

/** The Velostreifen line, as the SSV and the Bern city standard give it. */
export const BIKE_LANE = Object.freeze({
  offsetFromEdge: 1.5,   // m between the road edge and the lane's line: a 1.5 m lane (its width is nowhere prescribed)
  lineWidth: 0.15,       // m the line is wide (SSV Art. 74a Abs. 1, 6.09)
  dash: 3,              // m of yellow
  gap: 3,               // m of asphalt between two dashes (Bern 2.10.10, the Normalfall; the SSV leaves the choice open)
  endClear: 6,          // m kept clear at either way end -- the junction (#1578) gets no line
  minRoadWidth: 5.5     // m below which no car fits beside the lane
});

// Which sides a `mark` draws on: +1 = the OSM right of the way, -1 = the left.
const SIDES = Object.freeze({ 'cycle-right': [1], cycle: [1, -1], 'cycle-left': [-1] });

// The polyline with consecutive repeats dropped.
function withoutRepeats(pts) {
  const out = [];
  for (const point of pts) {
    const last = out[out.length - 1];
    if (last && last[0] === point[0] && last[1] === point[1]) continue;
    out.push(point);
  }
  return out;
}

/**
 * The lane's centre line of one side: every vertex moved `off` along its averaged normal -- the road ribbon's own rule
 * (zuerich-geom.js ribbonNormals), so the line stays parallel to the drawn road edge instead of pinching at the corner.
 * With z south, the normal (-dz, dx) points to the OSM right of the way, so `off` > 0 draws the right side (#2378 A6).
 */
function offsetLine(pts, off) {
  return pts.map((_, i) => {
    const before = pts[Math.max(i - 1, 0)];
    const after = pts[Math.min(i + 1, pts.length - 1)];
    const dx = after[0] - before[0];
    const dz = after[1] - before[1];
    const length = Math.hypot(dx, dz) || 1;
    return [pts[i][0] + (-dz / length) * off, pts[i][1] + (dx / length) * off];
  });
}

// One dash piece from arc length `from` to `to` inside segment i of the offset `line`: a quad across the line,
// [start + perp, end + perp, end - perp, start - perp], wound to face up.
function quadAlong(line, i, from, to) {
  const [ax, az] = line[i - 1];
  const [bx, bz] = line[i];
  const len = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / len;
  const dz = (bz - az) / len;
  const px = -dz * (BIKE_LANE.lineWidth / 2);
  const pz = dx * (BIKE_LANE.lineWidth / 2);
  const start = [ax + dx * from, az + dz * from];
  const end = [ax + dx * to, az + dz * to];
  return [
    [start[0] + px, start[1] + pz], [end[0] + px, end[1] + pz],
    [end[0] - px, end[1] - pz], [start[0] - px, start[1] - pz]
  ];
}

// The dashes along one offset line: `dash` of yellow every `dash + gap`, from `endClear` in and to `endClear` short of the
// end; a dash across a corner is cut into one quad per segment piece.
function dashesAlong(line) {
  const { dash, gap, endClear } = BIKE_LANE;
  const arcs = [0];
  for (let i = 1; i < line.length; i++) arcs.push(arcs[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const last = arcs[arcs.length - 1] - endClear;
  const quads = [];
  let from = endClear;
  for (let i = 1; i < line.length; i++) {
    const a = arcs[i - 1];
    const b = arcs[i];
    if (b <= a) continue;
    while (from < b) {
      const to = from + dash;
      if (to > last) return quads;
      const lo = Math.max(from, a);
      const hi = Math.min(to, b);
      if (hi > lo) quads.push(quadAlong(line, i, lo - a, hi - a));
      if (to > b) break;
      from += dash + gap;
    }
  }
  return quads;
}

/**
 * The Velostreifen line of one road `({ pts, w, mark, bridge })`: a quad of four corners per dash piece, wound to face up,
 * on every marked side -- `cycle-right` on the OSM right, `cycle-left` on the left, `cycle` on both. None on a bridge road,
 * none on a road narrower than `minRoadWidth`, none on a way with fewer than two points or without a cycle mark.
 */
export function bikeLaneDashes(road) {
  const sides = SIDES[road?.mark];
  if (!sides || road.bridge || (road.w ?? 0) < BIKE_LANE.minRoadWidth) return [];
  const pts = withoutRepeats(road.pts ?? []);
  if (pts.length < 2) return [];
  const off = road.w / 2 - BIKE_LANE.offsetFromEdge;
  return sides.flatMap((side) => dashesAlong(offsetLine(pts, side * off)));
}