// PoC Zürich (#2685): the tram -- one generic articulated low-floor city tram, about 43 m in 7 modules (carbodies on
// bogies alternating with suspended modules that carry the doors), white with a blue band, no logo, no wordmark and
// no real manufacturer's shape. The line number and its colour on the displays are facts and come in as parameters.
//
// Every module is one small mesh on one shared material (`tramBody`: vertex colour plus a per-vertex `surface` of
// roughness and glow), so a later stage draws all trams with one instanced draw call per module shape and bends a
// tram through a curve by placing each module between its own pivots. The displays are their own tiny geometry, one
// per line, so the module shapes stay the same for every line.
//
// A module's frame: +x forward, +y up, +z the right-hand side (where the doors are), y = 0 the rail top, x = 0 the
// module's middle. The shapes are pure arrays (node tests read them); three.js only wraps them at the end.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { glyph } from '../../../busdisplay.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

export const TRAM_MODEL = Object.freeze({
  gauge: 1.0,
  halfWidth: 1.2,
  roofY: 3.12,          // the roof deck's ridge
  kitY: 3.42,           // the top of the roof equipment
  loweredY: 3.6,        // the pantograph's head when it is down
  wireHeight: 6.0,      // the contact wire the raised pantograph reaches (stage 1's catenary)
  bellows: 0.25,        // each module's half of the gangway at a joint
  head: 7.5,
  long: 6.8,
  short: 3.8,
  nose: 1.9,
  triangleBudget: 6000
});

export const TRAM_MATERIAL_KEY = 'tramBody';

const srgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const paintOf = (hex, roughness, glow = 0) => Object.freeze({ colour: srgb(hex), roughness, glow });

// Glass is the only paint under roughness 0.1: the material lights the cabin behind it at night.
const PAINT = Object.freeze({
  white: paintOf(0xf1f2ef, 0.42),
  blue: paintOf(0x2a74d8, 0.4),
  glass: paintOf(0x17242e, 0.06),
  gloss: paintOf(0x0d1013, 0.14),
  frame: paintOf(0x0e0f11, 0.5),
  dark: paintOf(0x24272b, 0.8),
  bellows: paintOf(0x33363a, 0.95),
  fold: paintOf(0x1e2023, 0.95),
  roof: paintOf(0xc4c8ca, 0.7),
  kit: paintOf(0x9da2a6, 0.6),
  kitDark: paintOf(0x6d7276, 0.6),
  steel: paintOf(0x4a4e53, 0.45),
  headlight: paintOf(0xfff4dc, 0.3, 5),
  taillight: paintOf(0xd00808, 0.3, 0.9),
  amber: paintOf(0xffa21a, 0.5, 2.6),
  ledWhite: paintOf(0xffffff, 0.5, 2.2),
  ledBlack: paintOf(0x0a0a0a, 0.5, 0)
});

// The side wall's rows, bottom to top: skirt (two rows: the lower one is open over a bogie), door sill, door foot,
// lower panel, window band (frame, glass, frame), door head, fascia.
const ROW_Y = Object.freeze([0.14, 0.26, 0.45, 0.5, 0.62, 1.05, 1.1, 2.32, 2.37, 2.5, 2.75]);
const ROW = Object.freeze({ skirtLow: 0, skirtHigh: 1, sill: 2, foot: 3, panel: 4, bandLow: 5, glass: 6, bandHigh: 7, doorHead: 8, fascia: 9 });
const CHAMFER = Object.freeze({ y: 3.05, half: 1.02 });
const SKIRT_HALF = 1.12;

// Half the body's width at height y: the skirt leans in below the floor line, the chamfer leans in to the roof.
function halfAt(y) {
  const { halfWidth } = TRAM_MODEL;
  if (y < ROW_Y[2]) return SKIRT_HALF + ((halfWidth - SKIRT_HALF) * (y - ROW_Y[0])) / (ROW_Y[2] - ROW_Y[0]);
  if (y <= ROW_Y[10]) return halfWidth;
  return halfWidth + ((CHAMFER.half - halfWidth) * (y - ROW_Y[10])) / (CHAMFER.y - ROW_Y[10]);
}

// The half profile from the skirt's foot to the roof's edge; the ridge (roofY, 0) closes it.
const PROFILE = Object.freeze([...ROW_Y, CHAMFER.y].map((y) => Object.freeze([y, halfAt(y)])));

const emptyShape = () => ({ positions: [], normals: [], colours: [], surface: [], indices: [] });

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const along = (p, dir, d) => [p[0] + dir[0] * d, p[1] + dir[1] * d, p[2] + dir[2] * d];
function unit(v) {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}
function centroid(points) {
  const sum = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) sum[k] += p[k] / points.length;
  return sum;
}

const AXIS_Y = 1.7;
// The point on the body's axis beside `points`: a wall, roof or floor panel faces away from it.
const axisBeside = (points) => [centroid(points)[0], AXIS_Y, 0];

// A flat polygon of 3 or 4 corners in loop order, wound so that it faces away from `inside`.
function addFace(shape, corners, paint, inside = axisBeside(corners)) {
  let normal = cross(sub(corners[1], corners[0]), sub(corners[corners.length - 1], corners[0]));
  let loop = corners;
  if (dot(normal, sub(centroid(corners), inside)) < 0) {
    loop = [...corners].reverse();
    normal = [-normal[0], -normal[1], -normal[2]];
  }
  normal = unit(normal);
  const base = shape.positions.length / 3;
  for (const p of loop) {
    shape.positions.push(p[0], p[1], p[2]);
    shape.normals.push(normal[0], normal[1], normal[2]);
    shape.colours.push(paint.colour[0], paint.colour[1], paint.colour[2]);
    shape.surface.push(paint.roughness, paint.glow);
  }
  shape.indices.push(base, base + 1, base + 2);
  if (loop.length === 4) shape.indices.push(base, base + 2, base + 3);
}

const BOX_FACES = Object.freeze([
  [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]   // axis, end (0 low, 1 high)
]);
// An axis-aligned box from `low` to `high`; `open` lists the faces left out as 'x0', 'y1' and so on.
function addBox(shape, low, high, paint, open = ['y0']) {
  const inside = mix(low, high, 0.5);
  for (const [axis, end] of BOX_FACES) {
    if (open.includes('xyz'[axis] + end)) continue;
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    const corner = (a, b) => {
      const p = [0, 0, 0];
      p[axis] = end ? high[axis] : low[axis];
      p[u] = a ? high[u] : low[u];
      p[v] = b ? high[v] : low[v];
      return p;
    };
    addFace(shape, [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], paint, inside);
  }
}

// A square bar from `from` to `to` (both in a plane of constant z), `thick` across: the pantograph's arms.
function addBar(shape, from, to, thick, paint) {
  const dir = unit(sub(to, from));
  const side = [0, 0, 1];
  const up = cross(side, dir);
  const inside = mix(from, to, 0.5);
  const ring = (p) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => along(along(p, side, (a * thick) / 2), up, (b * thick) / 2));
  const [near, far] = [ring(from), ring(to)];
  for (let k = 0; k < 4; k++) addFace(shape, [near[k], near[(k + 1) % 4], far[(k + 1) % 4], far[k]], paint, inside);
}

const WHEEL = Object.freeze({ radius: 0.3, sides: 8, inner: 0.44, outer: 0.56, spread: 0.9 });
// One wheel standing on the rail at (x, z = side * gauge / 2): the outer disc and the tread.
function addWheel(shape, x, side) {
  const { radius, sides, inner, outer } = WHEEL;
  const rim = (z) => Array.from({ length: sides }, (_, k) => {
    const angle = ((k + 0.75 * sides) / sides) * Math.PI * 2;   // a corner on the rail
    return [x + Math.cos(angle) * radius, radius + Math.sin(angle) * radius, side * z];
  });
  const [back, front] = [rim(inner), rim(outer)];
  const hub = [x, radius, side * outer];
  const inside = [x, radius, side * (inner + outer) / 2];
  for (let k = 0; k < sides; k++) {
    const next = (k + 1) % sides;
    addFace(shape, [front[k], front[next], hub], PAINT.steel, inside);
    addFace(shape, [back[k], back[next], front[next], front[k]], PAINT.dark, inside);
  }
}

const BOGIE = Object.freeze({ half: 1.05, cover: 1.3 });
function addBogie(shape, x) {
  addBox(shape, [x - BOGIE.half, 0.1, -0.4], [x + BOGIE.half, 0.42, 0.4], PAINT.dark, []);
  for (const end of [-1, 1]) for (const side of [-1, 1]) addWheel(shape, x + end * WHEEL.spread, side);
}

const DOOR = Object.freeze({ width: 1.3, edge: 0.09, meet: 0.06, seam: 0.01 });
const PILLAR = 0.035;

// Where a door's own cuts fall, and what a column of it is: 'leaf', 'glass' or 'seam'.
const doorCuts = ([x0, x1]) => {
  const mid = (x0 + x1) / 2;
  return [x0, x0 + DOOR.edge, mid - DOOR.seam - DOOR.meet, mid - DOOR.seam, mid + DOOR.seam, mid + DOOR.seam + DOOR.meet, x1 - DOOR.edge, x1];
};
function doorColumn([x0, x1], x) {
  const off = Math.abs(x - (x0 + x1) / 2);
  if (off < DOOR.seam) return 'seam';
  if (off < DOOR.seam + DOOR.meet || off > (x1 - x0) / 2 - DOOR.edge) return 'leaf';
  return 'glass';
}

function doorPaint(door, x, row) {
  if (row <= ROW.skirtHigh) return PAINT.blue;
  if (row === ROW.sill) return PAINT.frame;
  if (row === ROW.fascia) return PAINT.white;
  const column = doorColumn(door, x);
  if (column === 'seam') return PAINT.frame;
  if (column === 'leaf' || row === ROW.foot || row === ROW.doorHead) return PAINT.blue;
  return PAINT.glass;
}

// The paint of the side wall at (x, row) of a module: a door, the window band with its pillars, the bogie's dark
// cover, or the body's livery. null leaves the cell open (the wheels show under the skirt).
function wallPaint(spec, doors, x, row) {
  const door = doors.find(([x0, x1]) => x > x0 && x < x1);
  if (door) return doorPaint(door, x, row);
  if (row <= ROW.skirtHigh && spec.bogies.some((b) => Math.abs(x - b) < BOGIE.cover)) return row === ROW.skirtLow ? null : PAINT.dark;
  if (row <= ROW.foot) return PAINT.blue;
  const inBand = x > spec.band[0] && x < spec.band[1];
  if (!inBand || row === ROW.panel || row >= ROW.doorHead) return PAINT.white;
  if (row !== ROW.glass) return PAINT.frame;
  return spec.pillars.some((p) => Math.abs(x - p) < PILLAR) ? PAINT.frame : PAINT.glass;
}

function wallCuts(spec, doors, xa, xb) {
  const cuts = [xa, xb, ...spec.band, ...doors.flatMap(doorCuts)];
  for (const p of spec.pillars) cuts.push(p - PILLAR, p + PILLAR);
  for (const b of spec.bogies) cuts.push(b - BOGIE.cover, b + BOGIE.cover);
  return [...new Set(cuts.filter((x) => x >= xa && x <= xb).map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
}

// One side wall over xa..xb: per row, the cells of one paint in a run become one quad.
function addSideWall(shape, spec, side, xa, xb) {
  const doors = side > 0 || spec.doorSides === 'both' ? spec.doors : [];
  const cuts = wallCuts(spec, doors, xa, xb);
  for (let row = 0; row < ROW_Y.length - 1; row++) {
    const [y0, y1] = [ROW_Y[row], ROW_Y[row + 1]];
    let start = 0;
    for (let k = 0; k < cuts.length - 1; k++) {
      const paint = wallPaint(spec, doors, (cuts[k] + cuts[k + 1]) / 2, row);
      const last = k === cuts.length - 2;
      const next = last ? undefined : wallPaint(spec, doors, (cuts[k + 1] + cuts[k + 2]) / 2, row);
      if (!last && next === paint) continue;
      if (paint) {
        const [x0, x1] = [cuts[start], cuts[k + 1]];
        addFace(shape, [[x0, y0, side * halfAt(y0)], [x1, y0, side * halfAt(y0)], [x1, y1, side * halfAt(y1)], [x0, y1, side * halfAt(y1)]], paint);
      }
      start = k + 1;
    }
  }
}

// The chamfer and the roof deck over xa..xb, and the dark floor underneath.
function addRoofAndFloor(shape, xa, xb) {
  const { halfWidth, roofY } = TRAM_MODEL;
  const top = ROW_Y[10];
  for (const side of [-1, 1]) {
    addFace(shape, [[xa, top, side * halfWidth], [xb, top, side * halfWidth], [xb, CHAMFER.y, side * CHAMFER.half], [xa, CHAMFER.y, side * CHAMFER.half]], PAINT.white);
    addFace(shape, [[xa, CHAMFER.y, side * CHAMFER.half], [xb, CHAMFER.y, side * CHAMFER.half], [xb, roofY, 0], [xa, roofY, 0]], PAINT.roof);
  }
  addFace(shape, [[xa, ROW_Y[0], -SKIRT_HALF], [xb, ROW_Y[0], -SKIRT_HALF], [xb, ROW_Y[0], SKIRT_HALF], [xa, ROW_Y[0], SKIRT_HALF]], PAINT.dark);
}

const GANGWAY = Object.freeze({ half: 1.07, y0: 0.3, y1: 2.97, folds: 2 });
// A jointed end: the body's end wall at xe and this module's half of the bellows out to the pivot at xj.
function addJointEnd(shape, xe, xj) {
  const { roofY } = TRAM_MODEL;
  const inside = [0, AXIS_Y, 0];
  const at = (y, z) => [xe, y, z];
  const levels = [ROW_Y[0], ROW_Y[2], ROW_Y[10], CHAMFER.y];
  for (let k = 0; k < levels.length - 1; k++) {
    const [y0, y1] = [levels[k], levels[k + 1]];
    addFace(shape, [at(y0, -halfAt(y0)), at(y0, halfAt(y0)), at(y1, halfAt(y1)), at(y1, -halfAt(y1))], PAINT.frame, inside);
  }
  addFace(shape, [at(CHAMFER.y, -CHAMFER.half), at(CHAMFER.y, CHAMFER.half), at(roofY, 0)], PAINT.frame, inside);
  for (let k = 0; k < GANGWAY.folds; k++) {
    const [x0, x1] = [xe + ((xj - xe) * k) / GANGWAY.folds, xe + ((xj - xe) * (k + 1)) / GANGWAY.folds];
    const half = GANGWAY.half - (k % 2) * 0.05;
    const paint = k % 2 ? PAINT.fold : PAINT.bellows;
    addBox(shape, [Math.min(x0, x1), GANGWAY.y0, -half], [Math.max(x0, x1), GANGWAY.y1 - (k % 2) * 0.05, half], paint, ['x0', 'x1']);
  }
}

const NOSE = Object.freeze({
  rings: [0, 0.22, 0.42, 0.6, 0.75, 0.87, 0.95, 1],
  taper: 0.3,        // how much narrower the face is than the body
  rake: 0.3,         // the windscreen leans back this much per metre of height
  tuck: 0.35         // the bumper leans back under the face
});
const noseWidth = (t) => 1 - NOSE.taper * t ** 2.6;
function noseRake(y) {
  if (y >= ROW_Y[5]) return NOSE.rake * (y - ROW_Y[5]);
  if (y < ROW_Y[4]) return NOSE.tuck * (ROW_Y[4] - y);
  return 0;
}
// A point of the nose at ring position t (0 the body's end, 1 the face), height y and half width z.
const nosePoint = (x0, length, t, y, z) => [x0 + length * t - noseRake(y) * t * t, y, z * noseWidth(t)];

const NOSE_SIDE_PAINT = Object.freeze(['blue', 'blue', 'blue', 'blue', 'white', 'frame', 'glass', 'frame', 'white', 'white', 'white']);
const FACE_PAINT = Object.freeze(['dark', 'dark', 'blue', 'blue', 'white', 'frame', 'glass', 'gloss', 'gloss', 'gloss', 'white']);
const SCREEN_PILLAR = 0.05;

// The cab: the body's profile lofted to a narrower, raked face, and the face itself.
function addNose(shape, x0, length) {
  const { roofY } = TRAM_MODEL;
  const ring = (t, side) => PROFILE.map(([y, z]) => nosePoint(x0, length, t, y, side * z));
  const ridge = (t) => nosePoint(x0, length, t, roofY, 0);
  for (let k = 0; k < NOSE.rings.length - 1; k++) {
    const [t0, t1] = [NOSE.rings[k], NOSE.rings[k + 1]];
    for (const side of [-1, 1]) {
      const [a, b] = [ring(t0, side), ring(t1, side)];
      for (let i = 0; i < PROFILE.length - 1; i++) {
        const lastSpan = k === NOSE.rings.length - 2 && i === ROW.glass;
        addFace(shape, [a[i], b[i], b[i + 1], a[i + 1]], lastSpan ? PAINT.frame : PAINT[NOSE_SIDE_PAINT[i]]);
      }
      const top = PROFILE.length - 1;
      addFace(shape, [a[top], b[top], ridge(t1), ridge(t0)], PAINT.white);
    }
  }
  const inside = [0, AXIS_Y, 0];
  const [left, right] = [ring(1, 1), ring(1, -1)];
  for (let i = 0; i < PROFILE.length - 1; i++) {
    const cell = (u0, u1, paint) => addFace(shape, [mix(left[i], right[i], u0), mix(left[i], right[i], u1), mix(left[i + 1], right[i + 1], u1), mix(left[i + 1], right[i + 1], u0)], paint, inside);
    if (i !== ROW.glass) {
      cell(0, 1, PAINT[FACE_PAINT[i]]);
      continue;
    }
    cell(0, SCREEN_PILLAR, PAINT.frame);
    cell(SCREEN_PILLAR, 1 - SCREEN_PILLAR, PAINT.glass);
    cell(1 - SCREEN_PILLAR, 1, PAINT.frame);
  }
  addFace(shape, [left[PROFILE.length - 1], right[PROFILE.length - 1], ridge(1)], PAINT.white, inside);
}

const LAMP = Object.freeze({ y0: 0.74, y1: 0.92, z0: 0.34, z1: 0.7, proud: 0.02 });
// The lamps on the face's upright strip: white at the front, red at the tail.
function addLamps(shape, xFace, paint) {
  const x = xFace + LAMP.proud;
  for (const side of [-1, 1]) {
    addBox(shape, [x - 0.05, LAMP.y0, Math.min(side * LAMP.z0, side * LAMP.z1)], [x, LAMP.y1, Math.max(side * LAMP.z0, side * LAMP.z1)], paint, ['x0']);
  }
}

const FAIRING = Object.freeze({ top: 3.36, outer: 0.97, inner: 0.9 });
// The roof's side fairings over xa..xb: they hide the equipment from the street.
function addFairings(shape, xa, xb) {
  for (const side of [-1, 1]) {
    const profile = [[CHAMFER.y, CHAMFER.half], [FAIRING.top, FAIRING.outer], [FAIRING.top, FAIRING.inner], [CHAMFER.y + 0.03, FAIRING.inner]];
    const at = (x) => profile.map(([y, z]) => [x, y, side * z]);
    const [a, b] = [at(xa), at(xb)];
    const inside = [(xa + xb) / 2, (CHAMFER.y + FAIRING.top) / 2, side * (FAIRING.inner + 0.04)];
    addFace(shape, [a[0], b[0], b[1], a[1]], PAINT.white, inside);
    addFace(shape, [a[1], b[1], b[2], a[2]], PAINT.roof, inside);
    addFace(shape, [a[2], b[2], b[3], a[3]], PAINT.roof, inside);
    addFace(shape, a, PAINT.white, inside);
    addFace(shape, b, PAINT.white, inside);
  }
}

function addRoofKit(shape, boxes) {
  const { kitY } = TRAM_MODEL;
  boxes.forEach(([x0, x1, half = 0.72, drop = 0], k) => {
    addBox(shape, [x0, CHAMFER.y, -half], [x1, kitY - drop, half], k % 2 ? PAINT.kitDark : PAINT.kit);
  });
}

// The single-arm pantograph at x, its head at `top`: base frame, lower arm, upper arm, the two contact strips.
function addPantograph(shape, x, top) {
  const base = TRAM_MODEL.roofY + 0.16;
  addBox(shape, [x - 0.8, TRAM_MODEL.roofY - 0.04, -0.5], [x + 0.8, base, 0.5], PAINT.kitDark);
  const foot = [x - 0.62, base, 0];
  const knee = [x + 0.6, base + (top - base) * 0.46, 0];
  const head = [x - 0.08, top - 0.07, 0];
  addBar(shape, foot, knee, 0.1, PAINT.steel);
  addBar(shape, knee, head, 0.07, PAINT.steel);
  addBox(shape, [head[0] - 0.2, top - 0.1, -0.35], [head[0] + 0.2, top - 0.05, 0.35], PAINT.steel, []);
  for (const dx of [-0.17, 0.17]) addBox(shape, [head[0] + dx - 0.04, top - 0.05, -0.8], [head[0] + dx + 0.04, top, 0.8], PAINT.frame, []);
}

// The x of the upright part of a head's face (front orientation), and the raked plane the displays sit on.
const faceX = () => TRAM_MODEL.head / 2 - LAMP.proud;
const DISPLAY = Object.freeze({ top: 2.71, bottom: 2.41, half: 0.7, proud: 0.015, layer: 0.008 });

function buildModule(spec, options) {
  const shape = emptyShape();
  const half = spec.length / 2;
  const xa = -half + TRAM_MODEL.bellows;
  const xb = spec.nose ? half - TRAM_MODEL.nose : half - TRAM_MODEL.bellows;
  const walls = { ...spec, doorSides: options.doorSides };
  for (const side of [-1, 1]) addSideWall(shape, walls, side, xa, xb);
  addRoofAndFloor(shape, xa, xb);
  addJointEnd(shape, xa, -half);
  if (spec.nose) {
    addNose(shape, xb, TRAM_MODEL.nose - LAMP.proud);
    addLamps(shape, faceX(), spec.tail ? PAINT.taillight : PAINT.headlight);
  } else {
    addJointEnd(shape, xb, half);
  }
  addFairings(shape, xa + 0.05, spec.nose ? xb - 0.1 : xb - 0.05);
  addRoofKit(shape, spec.kit);
  if (spec.pantograph !== null) addPantograph(shape, spec.pantograph, options.wireHeight ?? TRAM_MODEL.loweredY);
  for (const x of spec.bogies) addBogie(shape, x);
  return shape;
}

// A shape turned end for end (x -> -x) with the doors kept on the right: the tail is the head, mirrored.
function mirrored(shape) {
  const flipX = (values) => values.map((value, k) => (k % 3 === 0 ? -value : value));
  const indices = [];
  for (let k = 0; k < shape.indices.length; k += 3) indices.push(shape.indices[k], shape.indices[k + 2], shape.indices[k + 1]);
  return { positions: flipX(shape.positions), normals: flipX(shape.normals), colours: [...shape.colours], surface: [...shape.surface], indices };
}

const HEAD = Object.freeze({
  length: TRAM_MODEL.head, nose: true, tail: false, doors: [[0.3, 0.3 + DOOR.width]], band: [-3.2, 1.86], pillars: [-2.55, -1.2, 0.12, 1.78],
  bogies: [-1.3], kit: [[-3.3, -1.1], [-0.7, 0.9, 0.6, 0.08]], pantograph: null
});
const LONG = Object.freeze({
  length: TRAM_MODEL.long, nose: false, doors: [[-2.45, -2.45 + DOOR.width], [2.45 - DOOR.width, 2.45]], band: [-2.95, 2.95], pillars: [-0.55, 0.55],
  bogies: [], kit: [[-2.9, -0.5], [0.3, 2.9, 0.6, 0.06]], pantograph: null
});
const SHORT = Object.freeze({
  length: TRAM_MODEL.short, nose: false, doors: [], band: [-1.4, 1.4], pillars: [0], bogies: [0], kit: [[-1.35, 1.35, 0.66, 0.04]], pantograph: null
});
const SHORT_PANTOGRAPH = Object.freeze({ ...SHORT, kit: [], pantograph: 0 });

/**
 * The tram's 7 modules, front first, as pure shapes: `{ key, length, offset, pivotFront, pivotRear, bogies, shape }`.
 * `shape` is `{ positions, normals, colours, surface, indices }` in the module's own frame (+x forward, y = 0 the
 * rail top); modules with the same `key` share one shape object. `offset` is the module's middle, in metres behind
 * the tram's front on a straight track. `pivotFront` / `pivotRear` are the x of the joints to the neighbours (null
 * at the tram's two ends), `bogies` the x of the bogie centres that ride the track (none: the module hangs between
 * its pivots). `options`: `doorSides` 'right' (default, as on a one-way city tram) or 'both'; `wireHeight` the
 * contact wire the pantograph reaches (default TRAM_MODEL.wireHeight; null folds it down to 3.6 m).
 */
export function tramModuleShapes(options = {}) {
  const settings = { doorSides: options.doorSides ?? 'right', wireHeight: options.wireHeight === undefined ? TRAM_MODEL.wireHeight : options.wireHeight };
  const shapes = {
    headFront: buildModule(HEAD, settings),
    headRear: mirrored(buildModule({ ...HEAD, tail: true }, settings)),
    long: buildModule(LONG, settings),
    short: buildModule(SHORT, settings),
    shortPantograph: buildModule(SHORT_PANTOGRAPH, settings)
  };
  const order = [['headFront', HEAD], ['long', LONG], ['shortPantograph', SHORT], ['long', LONG], ['short', SHORT], ['long', LONG], ['headRear', HEAD]];
  let front = 0;
  return order.map(([key, spec], index) => {
    const half = spec.length / 2;
    const module = {
      key,
      length: spec.length,
      offset: front + half,
      pivotFront: index === 0 ? null : half,
      pivotRear: index === order.length - 1 ? null : -half,
      bogies: key === 'headRear' ? spec.bogies.map((x) => -x) : [...spec.bogies],
      shape: shapes[key]
    };
    front += spec.length;
    return module;
  });
}

export const tramLength = (modules) => modules.reduce((sum, module) => sum + module.length, 0);
export const shapeTriangles = (shape) => shape.indices.length / 3;
/** The triangles of one whole tram (all 7 modules; the displays come on top, see tramDisplayShapes). */
export const tramTriangles = (modules) => modules.reduce((sum, module) => sum + shapeTriangles(module.shape), 0);

const GLYPH = Object.freeze({ cols: 5, rows: 7, pitch: 6 });
const textCols = (text) => (text.length ? text.length * GLYPH.pitch - 1 : 0);

// LED text on a display plane: every run of lit dots in a glyph row is one quad. `at(u, v)` maps metres right and
// down from the plane's top left corner to the module's frame.
function addLedText(shape, text, u0, v0, cell, paint, at, inside) {
  [...text].forEach((character, index) => {
    glyph(character).forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        if (row[c] !== '#') continue;
        let end = c;
        while (end + 1 < row.length && row[end + 1] === '#') end++;
        const [ua, ub] = [u0 + (index * GLYPH.pitch + c) * cell, u0 + (index * GLYPH.pitch + end + 1) * cell];
        const [va, vb] = [v0 + (r + 0.08) * cell, v0 + (r + 0.92) * cell];
        addFace(shape, [at(ua, va), at(ub, va), at(ub, vb), at(ua, vb)], paint, inside);
        c = end;
      }
    });
  });
}

function hexColour(colour) {
  const text = String(colour).replace('#', '');
  const hex = Number.parseInt(text.length === 3 ? [...text].map((c) => c + c).join('') : text, 16);
  if (!Number.isFinite(hex)) throw new Error(`Tram display: '${colour}' is not a hex colour.`);
  return hex;
}

// The display plane of a head in the frame of its module, `proud` metres off the glass: `end` +1 the front head, -1
// the tail (mirrored in x).
function displayPlane(end, proud) {
  const xAt = (y) => end * (faceX() - noseRake(y) + proud);
  return {
    width: DISPLAY.half * 2,
    height: DISPLAY.top - DISPLAY.bottom,
    // seen from outside, the viewer's right is -z at the front and +z at the tail
    at: (u, v) => [xAt(DISPLAY.top - v), DISPLAY.top - v, end * (DISPLAY.half - u)],
    inside: [0, AXIS_Y, 0]
  };
}

const BADGE = Object.freeze({ width: 0.46, cell: 0.03, glow: 0.9 });

// The line's badge at u0: the line colour as a lit field, the number in dots on a plane just in front of it.
function addBadge(shape, end, u0, line, colour) {
  const hex = hexColour(colour);
  const [r, g, b] = srgb(hex);
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45;
  const field = displayPlane(end, DISPLAY.proud);
  addFace(shape, [field.at(u0, 0), field.at(u0 + BADGE.width, 0), field.at(u0 + BADGE.width, field.height), field.at(u0, field.height)], paintOf(hex, 0.5, BADGE.glow), field.inside);
  const dots = displayPlane(end, DISPLAY.proud + DISPLAY.layer);
  const cell = Math.min(BADGE.cell, (BADGE.width - 0.04) / Math.max(1, textCols(line)));
  addLedText(shape, line, u0 + (BADGE.width - textCols(line) * cell) / 2, (dots.height - GLYPH.rows * cell) / 2, cell, light ? PAINT.ledBlack : PAINT.ledWhite, dots.at, dots.inside);
}

const DESTINATION = Object.freeze({ gap: 0.07, cell: 0.026 });

/**
 * The displays of one line as pure shapes, `{ front, rear }`, each in the frame of its head module: the front shows
 * the line number on its line colour and the destination in amber LED dots, the tail the line number alone.
 * `line` is the number as text ('11'), `colour` a hex colour ('#1c9e4a', a fact of the line), `destination` plain
 * text (the 5 x 7 font of busdisplay.js; it shrinks to fit, about 12 characters stay readable).
 */
export function tramDisplayShapes({ line = '11', colour = '#1c9e4a', destination = '' } = {}) {
  const front = emptyShape();
  addBadge(front, 1, 0, String(line), colour);
  if (destination) {
    const plane = displayPlane(1, DISPLAY.proud);
    const u0 = BADGE.width + DESTINATION.gap;
    const cell = Math.min(DESTINATION.cell, (plane.width - u0) / textCols(destination));
    addLedText(front, destination, u0, (plane.height - GLYPH.rows * cell) / 2, cell, PAINT.amber, plane.at, plane.inside);
  }
  const rear = emptyShape();
  addBadge(rear, -1, DISPLAY.half - BADGE.width / 2, String(line), colour);
  return { front, rear };
}

function toGeometry(shape, lib) {
  const { BufferGeometry, BufferAttribute } = lib.THREE;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(shape.positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(shape.normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(shape.colours), 3));
  geometry.setAttribute('surface', new BufferAttribute(new Float32Array(shape.surface), 2));
  geometry.setIndex(new BufferAttribute(new Uint16Array(shape.indices), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The tram as geometries: `{ modules, displays, length, triangles }`. `modules` are the 7 descriptors of
 * tramModuleShapes with `geometry` in place of `shape` and `materialKey` ('tramBody'); modules of one `key` share
 * one geometry (5 geometries in all), so each key is one instanced draw call for every tram. `displays` is
 * `{ front, rear, materialKey }`, the line's display geometries in the frames of the first and the last module.
 * Four vertex buffers per geometry (position, normal, color, surface), so an instance matrix and one more
 * per-instance buffer stay under WebGPU's 8.
 */
export function tramModules(lib = threeLib, options = {}) {
  const shapes = tramModuleShapes(options);
  const geometries = new Map();
  const geometryOf = (module) => {
    if (!geometries.has(module.key)) geometries.set(module.key, toGeometry(module.shape, lib));
    return geometries.get(module.key);
  };
  const modules = shapes.map(({ shape, ...module }) => ({ ...module, geometry: geometryOf({ ...module, shape }), materialKey: TRAM_MATERIAL_KEY }));
  const display = tramDisplayShapes(options.display);
  return {
    modules,
    displays: { front: toGeometry(display.front, lib), rear: toGeometry(display.rear, lib), materialKey: TRAM_MATERIAL_KEY },
    length: tramLength(shapes),
    triangles: tramTriangles(shapes)
  };
}

/** The tram's one material from the page's material cache (never faded: a tram is not part of a tile). */
export const tramMaterial = (materials) => materials.get(TRAM_MATERIAL_KEY, null, () => city.createTramBodyMaterial());

/**
 * A straight tram for screenshots: a `tram-preview` group, its middle at the origin, the front towards +x, standing
 * on y = 0. `materials` is the page's material cache; `options` as tramModules (`display: { line, colour,
 * destination }`, `doorSides`, `wireHeight`).
 */
export function buildTramPreview(lib = threeLib, materials, options = {}) {
  const { Group, Mesh } = lib.THREE;
  const tram = tramModules(lib, options);
  const material = tramMaterial(materials);
  const group = new Group();
  group.name = 'tram-preview';
  const meshAt = (geometry, x, name) => {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.position.x = x;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  tram.modules.forEach((module) => meshAt(module.geometry, tram.length / 2 - module.offset, `tram-${module.key}`));
  meshAt(tram.displays.front, tram.length / 2 - tram.modules[0].offset, 'tram-display-front');
  meshAt(tram.displays.rear, tram.length / 2 - tram.modules[tram.modules.length - 1].offset, 'tram-display-rear');
  group.userData.tram = { length: tram.length, triangles: tram.triangles };
  return group;
}
