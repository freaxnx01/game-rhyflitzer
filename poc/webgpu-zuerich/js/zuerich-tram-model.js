// PoC Zürich (#2685): the tram -- one generic articulated low-floor city tram, about 43 m in 7 modules (carbodies on
// bogies alternating with suspended modules that carry the doors), in the livery of the city's trams: a blue skirt,
// a white band under the windows, blue again over the windows and the windscreen; no logo, no wordmark and no real
// manufacturer's shape.
//
// Every module is one small mesh on one shared material (`tramBody`: vertex colour plus a per-vertex `surface` of
// roughness and glow), so a later stage draws all trams with one instanced draw call per module shape and bends a
// tram through a curve by placing each module between its own pivots. The displays are no geometry of their own: one
// unit quad, placed per display by tramDisplaySlots and drawn from the display atlas (zuerich-tram-displays.js), so
// the module shapes stay the same for every line.
//
// A module's frame: +x forward, +y up, +z the right-hand side (where the doors are), y = 0 the rail top, x = 0 the
// module's middle. The shapes are pure arrays (node tests read them); three.js only wraps them at the end.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { AXIS_Y, addBar, addBox, addFace, addInnerFace, cross, emptyShape, mix, paintOf, unit } from './zuerich-tram-shape.js';
import { CABIN, CABIN_PAINT, addCab, addCabin, addGangway, addRearSeats } from './zuerich-tram-interior.js';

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
  triangleBudget: 9000   // #2839: 6000 before the trams had an interior
});

export const TRAM_MATERIAL_KEY = 'tramBody';
export const TRAM_GLASS_MATERIAL_KEY = 'tramGlass';

// Faces in `glass` go to the shape's own glass part (zuerich-tram-shape.js): the panes are see-through (#2839).
const PAINT = Object.freeze({
  white: paintOf(0xf1f2ef, 0.42),
  blue: paintOf(0x469abc, 0.4),      // on screen at midday about #1483c1 in the sun: the photos' blue (README, Trams)
  glass: Object.freeze({ ...paintOf(0x17242e, 0.06), glass: true }),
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
  taillight: paintOf(0xd00808, 0.3, 0.9)
});

// The side wall's rows, bottom to top: skirt (two rows: the lower one is open over a bogie), door sill, door foot (blue
// up to here), lower panel (the white band), window band (frame, glass, frame), door head, fascia (blue, and the chamfer
// over it).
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
  if (row === ROW.fascia) return PAINT.blue;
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
  if (row <= ROW.foot || row === ROW.fascia) return PAINT.blue;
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

// The cabin's side of a wall cell painted `paint`: dark door leaves, light lining elsewhere; none under the floor.
function liningPaint(doors, x, row) {
  if (row < ROW.sill) return null;
  return doors.some(([x0, x1]) => x > x0 && x < x1) ? CABIN_PAINT.dark : CABIN_PAINT.lining;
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
        const corners = [[x0, y0, side * halfAt(y0)], [x1, y0, side * halfAt(y0)], [x1, y1, side * halfAt(y1)], [x0, y1, side * halfAt(y1)]];
        addFace(shape, corners, paint);
        const lining = paint.glass ? null : liningPaint(doors, (x0 + x1) / 2, row);
        if (lining) addInnerFace(shape, corners, lining);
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
    addFace(shape, [[xa, top, side * halfWidth], [xb, top, side * halfWidth], [xb, CHAMFER.y, side * CHAMFER.half], [xa, CHAMFER.y, side * CHAMFER.half]], PAINT.blue);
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
  const wall = (y0, y1, z0, z1, add = addFace, paint = PAINT.frame) => add(shape, [at(y0, z0(y0)), at(y0, z1(y0)), at(y1, z1(y1)), at(y1, z0(y1))], paint, inside);
  const edge = (side) => (y) => side * halfAt(y);
  const post = (side) => () => side * CABIN.passage;
  for (const [y0, y1] of [[ROW_Y[0], ROW_Y[2]], [ROW_Y[2], CABIN.floor], [CABIN.passageTop, ROW_Y[10]], [ROW_Y[10], CHAMFER.y]]) wall(y0, y1, edge(-1), edge(1));
  // #2839: the way through to the next module, with a post on either side
  for (const side of [-1, 1]) {
    wall(CABIN.floor, CABIN.passageTop, post(side), edge(side));
    wall(CABIN.floor, CABIN.passageTop, post(side), edge(side), addInnerFace, CABIN_PAINT.lining);
  }
  wall(CABIN.passageTop, CABIN.ceiling, edge(-1), edge(1), addInnerFace, CABIN_PAINT.lining);
  addGangway(shape, xe, xj);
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

const NOSE_SIDE_PAINT = Object.freeze(['blue', 'blue', 'blue', 'blue', 'white', 'frame', 'glass', 'frame', 'white', 'blue', 'blue']);
const FACE_PAINT = Object.freeze(['dark', 'dark', 'blue', 'blue', 'white', 'frame', 'glass', 'gloss', 'gloss', 'gloss', 'blue']);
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
        const paint = lastSpan ? PAINT.frame : PAINT[NOSE_SIDE_PAINT[i]];
        addFace(shape, [a[i], b[i], b[i + 1], a[i + 1]], paint);
        if (!paint.glass && i >= ROW.sill && i <= ROW.fascia) addInnerFace(shape, [a[i], b[i], b[i + 1], a[i + 1]], CABIN_PAINT.dark);
      }
      const top = PROFILE.length - 1;
      addFace(shape, [a[top], b[top], ridge(t1), ridge(t0)], PAINT.blue);
    }
    const level = (y) => [[t0, 1], [t1, 1], [t1, -1], [t0, -1]].map(([t, side]) => nosePoint(x0, length, t, y, side * halfAt(y)));
    addInnerFace(shape, level(CABIN.floor), CABIN_PAINT.floor);
    addInnerFace(shape, level(CABIN.ceiling), CABIN_PAINT.dark);
  }
  const inside = [0, AXIS_Y, 0];
  const [left, right] = [ring(1, 1), ring(1, -1)];
  for (let i = 0; i < PROFILE.length - 1; i++) {
    const cell = (u0, u1, paint) => {
      const corners = [mix(left[i], right[i], u0), mix(left[i], right[i], u1), mix(left[i + 1], right[i + 1], u1), mix(left[i + 1], right[i + 1], u0)];
      addFace(shape, corners, paint, inside);
      if (!paint.glass && i >= ROW.sill && i <= ROW.fascia) addInnerFace(shape, corners, CABIN_PAINT.dark, inside);
    };
    if (i !== ROW.glass) {
      cell(0, 1, PAINT[FACE_PAINT[i]]);
      continue;
    }
    cell(0, SCREEN_PILLAR, PAINT.frame);
    cell(SCREEN_PILLAR, 1 - SCREEN_PILLAR, PAINT.glass);
    cell(1 - SCREEN_PILLAR, 1, PAINT.frame);
  }
  addFace(shape, [left[PROFILE.length - 1], right[PROFILE.length - 1], ridge(1)], PAINT.blue, inside);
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

// The x of the upright part of a head's face (front orientation).
const faceX = () => TRAM_MODEL.head / 2 - LAMP.proud;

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
    if (spec.tail) addRearSeats(shape, xb);
    else addCab(shape, xb);
  } else {
    addJointEnd(shape, xb, half);
  }
  addFairings(shape, xa + 0.05, spec.nose ? xb - 0.1 : xb - 0.05);
  addRoofKit(shape, spec.kit);
  if (spec.pantograph !== null) addPantograph(shape, spec.pantograph, options.wireHeight ?? TRAM_MODEL.loweredY);
  for (const x of spec.bogies) addBogie(shape, x);
  addCabin(shape, spec.cabin, xa, xb);
  return shape;
}

// A shape turned end for end (x -> -x) with the doors kept on the right: the tail is the head, mirrored.
function mirrored(shape) {
  const flipX = (values) => values.map((value, k) => (k % 3 === 0 ? -value : value));
  const indices = [];
  for (let k = 0; k < shape.indices.length; k += 3) indices.push(shape.indices[k], shape.indices[k + 2], shape.indices[k + 1]);
  const turned = { positions: flipX(shape.positions), normals: flipX(shape.normals), colours: [...shape.colours], surface: [...shape.surface], indices };
  return shape.glass ? { ...turned, glass: mirrored(shape.glass) } : turned;
}

const HEAD = Object.freeze({
  length: TRAM_MODEL.head, nose: true, tail: false, doors: [[0.3, 0.3 + DOOR.width]], band: [-3.2, 1.86], pillars: [-2.55, -1.2, 0.12, 1.78],
  bogies: [-1.3], kit: [[-3.3, -1.1], [-0.7, 0.9, 0.6, 0.08]], pantograph: null,
  cabin: { left: [-2.45, -0.85, 0.75], right: [-2.45, -0.85], poles: [[0.2, 1], [1.72, 1], [-1.65, -1]] }
});
const LONG = Object.freeze({
  length: TRAM_MODEL.long, nose: false, doors: [[-2.45, -2.45 + DOOR.width], [2.45 - DOOR.width, 2.45]], band: [-2.95, 2.95], pillars: [-0.55, 0.55],
  bogies: [], kit: [[-2.9, -0.5], [0.3, 2.9, 0.6, 0.06]], pantograph: null,
  cabin: { left: [-1.75, 0, 1.75], right: [0], poles: [[-2.55, 1], [-1.02, 1], [1.02, 1], [2.55, 1]], screen: -0.88 }
});
const SHORT = Object.freeze({
  length: TRAM_MODEL.short, nose: false, doors: [], band: [-1.4, 1.4], pillars: [0], bogies: [0], kit: [[-1.35, 1.35, 0.66, 0.04]], pantograph: null,
  cabin: { left: [-0.8, 0.8], right: [-0.8, 0.8], poles: [[0, 1], [0, -1]] }
});
const SHORT_PANTOGRAPH = Object.freeze({ ...SHORT, kit: [], pantograph: 0 });

/**
 * The tram's 7 modules, front first, as pure shapes: `{ key, length, offset, pivotFront, pivotRear, bogies, shape }`.
 * `shape` is `{ positions, normals, colours, surface, indices, glass }` in the module's own frame (+x forward, y = 0 the
 * rail top), `glass` the panes as a shape of the same kind, `glassKey` names it (the two short modules have the same panes); modules with the same `key` share one shape object. `offset` is the module's middle, in metres behind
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
      glassKey: key === 'shortPantograph' ? 'short' : key,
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
/** The triangles of a shape, its panes included. */
export const shapeTriangles = (shape) => (shape.indices.length + (shape.glass?.indices.length ?? 0)) / 3;
/** The triangles of one whole tram (all 7 modules; the displays come on top: two triangles each, see tramDisplaySlots). */
export const tramTriangles = (modules) => modules.reduce((sum, module) => sum + shapeTriangles(module.shape), 0);

// The head's display: on the dark strip over the windscreen, which leans back with the screen.
const HEAD_DISPLAY = Object.freeze({ top: 2.71, bottom: 2.41, half: 0.7, proud: 0.015 });
const TAIL_BADGE_WIDTH = 0.44;
// A side display fills the top of a window: `x` its middle on a head (mirrored on the tail) and on a short module.
const SIDE_DISPLAY = Object.freeze({ width: 1.26, top: 2.29, proud: 0.02, head: -1.875, short: -0.7 });
const SIDE_MODULES = Object.freeze([[0, SIDE_DISPLAY.head], [2, SIDE_DISPLAY.short], [4, SIDE_DISPLAY.short], [6, -SIDE_DISPLAY.head]]);

// The Matrix4 (column-major) that lays the unit quad (x right, y up, both 0..1, facing +z) at `origin` with its
// bottom edge along `right` and its left edge along `up` (both as long as the quad is wide and high).
function quadMatrix(origin, right, up) {
  const normal = unit(cross(right, up));
  return [...right, 0, ...up, 0, ...normal, 0, ...origin, 1];
}

// A head's display seen from outside: `end` +1 the front (the viewer's right is -z), -1 the tail (mirrored in x).
function headSlot(module, end, width, part) {
  const { top, bottom, proud } = HEAD_DISPLAY;
  const xAt = (y) => end * (faceX() - noseRake(y) + proud);
  return {
    module, part,
    matrix: quadMatrix([xAt(bottom), bottom, (end * width) / 2], [0, 0, -end * width], [xAt(top) - xAt(bottom), top - bottom, 0])
  };
}

// A side display, as high as the grid's cells make it: `side` +1 the right-hand wall (the viewer's right is +x).
function sideSlot(module, x, side) {
  const { width, top, proud } = SIDE_DISPLAY;
  const height = (width * (HEAD_DISPLAY.top - HEAD_DISPLAY.bottom)) / (HEAD_DISPLAY.half * 2);
  const z = side * (TRAM_MODEL.halfWidth + proud);
  return { module, part: 'full', matrix: quadMatrix([x - (side * width) / 2, top - height, z], [side * width, 0, 0], [0, height, 0]) };
}

/**
 * Where a tram wears its displays: `[{ module, part, matrix }]`. `module` is the index into tramModuleShapes, `matrix`
 * a column-major Matrix4 in that module's frame that lays the unit display quad (tramDisplayQuad) onto the body, and
 * `part` what it shows: 'full' the line number and the destination (the front, and both sides of the two heads and the
 * two short modules), 'badge' the number alone (the tail).
 */
export function tramDisplaySlots() {
  const sides = SIDE_MODULES.flatMap(([module, x]) => [sideSlot(module, x, 1), sideSlot(module, x, -1)]);
  return [headSlot(0, 1, HEAD_DISPLAY.half * 2, 'full'), headSlot(6, -1, TAIL_BADGE_WIDTH, 'badge'), ...sides];
}

/** The unit quad every display is an instance of: x right and y up from 0 to 1, facing +z, `uv` the same. */
export function tramDisplayQuad(lib = threeLib) {
  const { BufferGeometry, BufferAttribute } = lib.THREE;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
  return geometry;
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

// The panes: position and normal are all their material reads.
function toGlassGeometry(shape, lib) {
  const { BufferGeometry, BufferAttribute } = lib.THREE;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(shape.positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(shape.normals), 3));
  geometry.setIndex(new BufferAttribute(new Uint16Array(shape.indices), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The tram as geometries: `{ modules, length, triangles }`. `modules` are the 7 descriptors of
 * tramModuleShapes with `geometry` and `glassGeometry` in place of `shape` and `materialKey` ('tramBody'); modules of one
 * `key` share one geometry (5 in all), those of one `glassKey` one glass geometry (4 in all), so each is one instanced draw
 * call for every tram. Four vertex buffers per body geometry (position, normal, color, surface), so an instance matrix and
 * one more per-instance buffer stay under WebGPU's 8.
 */
export function tramModules(lib = threeLib, options = {}) {
  const shapes = tramModuleShapes(options);
  const made = new Map();
  const once = (key, make) => {
    if (!made.has(key)) made.set(key, make());
    return made.get(key);
  };
  const modules = shapes.map(({ shape, ...module }) => ({
    ...module,
    geometry: once(module.key, () => toGeometry(shape, lib)),
    glassGeometry: once(`glass-${module.glassKey}`, () => toGlassGeometry(shape.glass, lib)),
    materialKey: TRAM_MATERIAL_KEY
  }));
  return {
    modules,
    length: tramLength(shapes),
    triangles: tramTriangles(shapes)
  };
}

/** The body's and the interior's one material from the page's material cache (never faded: a tram is not part of a tile). */
export const tramMaterial = (materials) => materials.get(TRAM_MATERIAL_KEY, null, () => city.createTramBodyMaterial());
/** The panes' see-through material (#2839). */
export const tramGlassMaterial = (materials) => materials.get(TRAM_GLASS_MATERIAL_KEY, null, () => city.createTramGlassMaterial());

/**
 * A straight tram for screenshots: a `tram-preview` group, its middle at the origin, the front towards +x, standing
 * on y = 0. `materials` is the page's material cache; `options` as tramModules (`doorSides`, `wireHeight`). Its
 * displays are added by tramPreviewDisplays (zuerich-tram-displays.js), which reads `userData.tram.moduleX`.
 */
export function buildTramPreview(lib = threeLib, materials, options = {}) {
  const { Group, Mesh } = lib.THREE;
  const tram = tramModules(lib, options);
  const material = tramMaterial(materials);
  const group = new Group();
  group.name = 'tram-preview';
  const glass = tramGlassMaterial(materials);
  const meshAt = (geometry, paint, x, name) => {
    const mesh = new Mesh(geometry, paint);
    mesh.name = name;
    mesh.position.x = x;
    mesh.castShadow = paint === material;   // the sun shines in through the panes
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  tram.modules.forEach((module) => {
    const x = tram.length / 2 - module.offset;
    meshAt(module.geometry, material, x, `tram-${module.key}`);
    meshAt(module.glassGeometry, glass, x, `tram-glass-${module.glassKey}`);
  });
  group.userData.tram = { length: tram.length, triangles: tram.triangles, moduleX: tram.modules.map((module) => tram.length / 2 - module.offset) };
  return group;
}
