// cablecar.js (#581): the „Seilbahn Sisslerfeld" -- the gondola line that was really studied in 2023 and dropped in 2026,
// built here anyway as the last station of #582's future tour. This module holds the route, the rope with its sag, and the
// ride's little state machine. Pure: no DOM, no three.js, so node --test imports it. World metres, x east, z south,
// y up; th is the heading, forward = (cos th, sin th).
//
// Where the numbers come from (all read off data/world_hochrhein.json, the OSM-built Hochrhein world):
// * The line follows the eastern Rhine crossing of the canton's 2023 Potenzialstudie: from the DSM works in Sisseln
//   (anchors dsmChimney w806132044 at 1065/345, dsmWaterTower w194161080 at 1126/-94) north over the Rhine to the
//   German bank by Obersäckingen, where the study put a P+R site.
// * `rhine` are sampled points of the two banks of the water polygons named „Rhein" over the crossing (x 960..1160).
// * `rail` is the DSM works' siding (the rail ways that run north through the works and end at 1110.1/42.0). It is the
//   only railway near the line: the German Hochrheinbahn, which the study's line would cross, is **not traced in this
//   world** -- the world file's `rail` has no point north of z = 42 -- so the top station stops short of it, on the
//   river meadow, and `clear.rail` is the distance every mast and station keeps from the siding instead.
// * `g` of a support is the ground there, terrainH() of the Hochrhein terrain (data/terrain_hochrhein.mmh) read in the
//   browser (#581 Task 2): 19.8 at the valley station, 19.9 / 9.6 at the masts on the two banks, 12.3 at the top station.
//   The meshes ask terrainH() again at build time; `g` carries the clearance maths of this module.

// The rope's supports, valley to top. `y` is the rope's own height (not a height over the ground): the first support is
// the boarding point inside the valley station, where the rope runs low enough for the cabin floor to sit on the
// platform, the last is the arrival sheave in the top station, low enough for the same. The two in between are the
// masts on the banks.
const SUPPORTS = [
  { x: 1046, z: -182, g: 19.8, y: 24.4 },   // valley station, boarding at platform level (floor 0.4 m over the ground)
  { x: 1046, z: -214, g: 19.9, y: 28.0 },   // valley station head, where the rope leaves the roof
  { x: 1046, z: -352, g: 19.9, y: 54.0 },    // mast 1, Swiss bank -- #1478: on the meadow south of the riparian forest, not inside it
  { x: 1046, z: -640, g: 9.6, y: 54.0 },    // mast 2, German bank
  { x: 1046, z: -726, g: 12.3, y: 16.9 },   // top station, arrival at platform level
];
const VALLEY = SUPPORTS[0], TOP = SUPPORTS[SUPPORTS.length - 1];
const NORTH = -Math.PI / 2;   // both stations face along the line, which runs due north

export const CABLECAR = {
  valley: { x: VALLEY.x, z: VALLEY.z, th: NORTH, y: VALLEY.y, g: VALLEY.g },
  top: { x: TOP.x, z: TOP.z, th: NORTH, y: TOP.y, g: TOP.g },
  // #1957 / #2110: the boarding cabin's window panes -- a pale, clear tint, never writing depth, drawn after the river
  // (water renderOrder 0, current 2): with depth written and the same order, the 6 km river mesh sorted behind the
  // panes whenever its far-off centre was behind the camera, and the Rhine vanished from the windows
  glass: { colour: 0xdcebf2, opacity: 0.12, order: 3 },
  supports: SUPPORTS,
  towers: SUPPORTS.slice(2, 4).map(s => ({ x: s.x, z: s.z, g: s.g, y: s.y, h: s.y - s.g })),   // h = the mast's height over its ground
  station: { w: 13, d: 32, h: 13 },         // ~380 m² footprint, as the study's Weissenstein example
  speed: 6,                                 // m/s along the rope: the whole line in about a minute and a half
  cabins: 8,                                // the scenery cabins circulating on the loop; none of them is boardable
  cabin: { w: 2.6, d: 3.6, h: 2.6, hang: 4.2 },   // a large cabin (~15 people); hang = rope to cabin floor
  rope: { gauge: 5.4, sag: 1.333e-4 },      // the two ropes' spacing, and the sag per metre² of span (11 m over the 288 m river span, #1478)
  board: { near: 6 },                       // E boards within this many metres of the waiting cabin
  rhine: {                                  // the two banks over the crossing, from the „Rhein" water polygons
    south: [[960, -433.5], [1000, -432.0], [1040, -421.5], [1080, -392.5], [1120, -363.5], [1160, -410.0]],
    north: [[960, -615.0], [1000, -614.5], [1040, -614.5], [1080, -616.5], [1120, -619.0], [1160, -624.0]],
  },
  rail: [[1148.3, 148.1], [1110.1, 42.0]],  // the DSM works' siding, its northern stretch
  // #1478: the landward (south) edge of the riparian forest on the Swiss bank -- forest ring 138 of data/world_hochrhein.json,
  // which reaches from this edge to the river at x = 1046 (z -374..-416). Mast 1 stands south of it, on the open meadow.
  forest: [[967.6, -403.1], [1015.5, -398.4], [1107.8, -321.3]],
  clear: { water: 40, rail: 15, forest: 12 },  // the rope's lowest point over the river; the masts' distance from the siding; a mast's foot keeps this far from the forest edge, crowns included
};

const span = (a, b) => Math.hypot(b.x - a.x, b.z - a.z, b.y - a.y);

export function ropeLength(c = CABLECAR) {
  let len = 0;
  for (let i = 0; i < c.supports.length - 1; i++) len += span(c.supports[i], c.supports[i + 1]);
  return len;
}

// the rope at t (0 = the waiting cabin, 1 = the top station), measured along the straight support-to-support length.
// Between two supports the rope sags as a parabola, deepest at mid-span and proportional to the square of the span.
export function ropeAt(t, c = CABLECAR) {
  const want = Math.max(0, Math.min(1, t)) * ropeLength(c);
  let done = 0;
  for (let i = 0; i < c.supports.length - 1; i++) {
    const a = c.supports[i], b = c.supports[i + 1], len = span(a, b);
    if (want > done + len && i < c.supports.length - 2) { done += len; continue; }
    const k = len > 0 ? (want - done) / len : 0;
    const sag = c.rope.sag * len * len * 4 * k * (1 - k);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k - sag, z: a.z + (b.z - a.z) * k };
  }
  return { x: c.top.x, y: c.top.y, z: c.top.z };
}

// the bull wheel the two ropes turn round in the top hall (#1684): centred on the line at the top support, as wide as
// the ropes are apart, so each rope ends tangent on its rim
export function sheaveAt(c = CABLECAR) {
  return { x: c.top.x, y: c.top.y, z: c.top.z, r: c.rope.gauge / 2 };
}

// the wheel in the valley hall (#1730): the top wheel's twin -- same radius, on the line at the valley support, so the
// two ropes start tangent on its rim instead of in mid-air
export function valleySheaveAt(c = CABLECAR) {
  return { x: c.valley.x, y: c.valley.y, z: c.valley.z, r: c.rope.gauge / 2 };
}

// E boards only the cabin waiting in the valley station, and only while it waits
export function canBoard(px, pz, state, c = CABLECAR) {
  if (state.phase !== 'waiting') return false;
  return Math.hypot(px - c.valley.x, pz - c.valley.z) <= c.board.near;
}

export const rideIdle = () => ({ phase: 'waiting', t: 0 });
export const boardRide = (state) => (state.phase === 'waiting' ? { phase: 'riding', t: state.t } : state);

// one step; never mutates. A waiting or arrived cabin stays put, a riding one creeps along the rope and stops at the top.
export function rideStep(state, dt, c = CABLECAR) {
  if (state.phase !== 'riding') return state;
  const t = Math.min(1, state.t + c.speed * dt / ropeLength(c));
  return t >= 1 ? { phase: 'arrived', t: 1 } : { phase: 'riding', t };
}

// the line's heading, and the sideways offset `off` that tells the two ropes apart: +gauge/2 is the up rope (east of the
// line), -gauge/2 the down one
const lineAngle = (c) => Math.atan2(c.top.z - c.valley.z, c.top.x - c.valley.x);

// a cabin on one rope: the rope at t, shifted `off` m sideways
function onRope(t, off, th, c) {
  const a = lineAngle(c), p = ropeAt(t, c);
  return { x: p.x - Math.sin(a) * off, y: p.y, z: p.z + Math.cos(a) * off, th };
}

// a cabin `phi` radians round a wheel, starting on the rope at `off`: phi 0 is that rope's end, phi pi the other rope's,
// and the half in between runs out past the support, so the turn is made beyond the rope ends and not between them
function roundWheel(centre, phi, off, th, c) {
  const a = lineAngle(c), out = Math.cos(phi) * off, ahead = Math.sin(phi) * off;
  return {
    x: centre.x - Math.sin(a) * out + Math.cos(a) * ahead,
    y: centre.y,
    z: centre.z + Math.cos(a) * out + Math.sin(a) * ahead,
    th,
  };
}

// the scenery cabins (#1730): one loop is `2·L + 2·pi·r` m long -- up the east rope, half round the top wheel, down the
// west rope, half round the valley wheel -- and the cabins are spread evenly over it, so none of them ever jumps from
// one rope to the other. `th` turns with the wheels. Never boardable -- the player's cabin is the one waiting below.
export function scenicCabin(i, time, c = CABLECAR) {
  const len = ropeLength(c), r = c.rope.gauge / 2, arc = Math.PI * r, loop = 2 * len + 2 * arc;
  const s = (((time * c.speed + i * loop / c.cabins) % loop) + loop) % loop, a = lineAngle(c);
  if (s < len) return onRope(s / len, r, a, c);
  if (s < len + arc) { const phi = (s - len) / r; return roundWheel(c.top, phi, r, a + phi, c); }
  if (s < 2 * len + arc) return onRope(1 - (s - len - arc) / len, -r, a + Math.PI, c);
  const phi = (s - 2 * len - arc) / r;
  return roundWheel(c.valley, phi, -r, a + Math.PI + phi, c);
}
