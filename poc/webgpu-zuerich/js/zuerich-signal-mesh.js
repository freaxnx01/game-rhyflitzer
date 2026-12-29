// #1578: the traffic lights of one Zürich PoC tile -- Swiss signals: a slim dark mast at the right-hand kerb, a black housing
// with three round lamps (red on top, amber, green) and a visor over each, a pedestrian head with red and green only, and the
// white stop line before every car head. One `signals` group per tile: `signal-masts`, `signal-housings` (housings and visors),
// `signal-lamps` (one instance per lamp, its colour switched by zuerich-signals.js) and `signal-stoplines`.
// signalParts is pure; the meshes are made through `lib` (three.js is not installed in node: the tests inject fakes).
import { threeLib, addTileCell, nullInNode } from './zuerich-tile-fade.js';
import { addBarOnRibbon, ribbonCellSteps, CELL, ROAD_LIFT, MARK_LIFT } from './zuerich-crossing-mesh.js';
import { emptySurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';
import { EMPTY_BUCKET } from './zuerich-traffic.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

// m: the signal's measures. A Swiss head is about 0.30 m wide and 1.0 m tall, lenses 200 mm; the mast is a slim tube.
export const SIGNAL = Object.freeze({
  carMast: 3.4, pedMast: 2.6, mastRadius: 0.06,
  car: Object.freeze({ width: 0.34, height: 1.0, depth: 0.22, lampY: [0.33, 0, -0.33], lampRadius: 0.125 }),
  ped: Object.freeze({ width: 0.3, height: 0.6, depth: 0.2, lampY: [0.15, -0.15], lampRadius: 0.1 }),
  visor: Object.freeze({ width: 0.3, thickness: 0.02, depth: 0.15 }),
  lampDepth: 0.05,
  stopLineDepth: 0.35, stopLineInset: 0.1
});

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearOf = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => srgbToLinear(v / 255));

/** The lamp colours as linear rgb: dark when off, lit by lamp. */
export const LAMP_COLOURS = Object.freeze({
  off: linearOf(0x14181e), red: linearOf(0xff2b1f), amber: linearOf(0xffa012), green: linearOf(0x00c27c)
});

/** How many lamps a head has: red, amber, green on a car head, red and green on a pedestrian head. */
export const lampCount = (head) => (head.ped ? 2 : 3);

/** The slot of lamp `n` of a head: 'red' | 'amber' | 'green'. */
export const lampSlot = (head, n) => (head.ped ? ['red', 'green'][n] : ['red', 'amber', 'green'][n]);

// One instance matrix, column-major: scaled (sx, sy, sz) in its own axes, turned about y by `theta`, moved to (x, y, z).
function matrix(x, y, z, theta, sx = 1, sy = 1, sz = 1) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1];
}

// The y rotation that turns local +z to the direction `th` (an angle in world x/z, atan2(z, x)).
const facingTheta = (th) => Math.PI / 2 - th;

// A point `forward` along the head's facing direction and `up` over its mast foot.
function inFront(head, base, forward, up) {
  return [head.x + Math.cos(head.th) * forward, base + up, head.z + Math.sin(head.th) * forward];
}

/**
 * The instances of `heads` standing on the ground `baseAt(head)` gives: `masts` [{ matrix }] (a unit tube scaled to the mast's
 * height), `housings` [{ matrix }] (unit boxes: each head's housing, then its visors), `lamps` [{ head, slot, matrix }] in
 * head order, `lampBase[h]`, the index of head h's first lamp, `housingBase[h]` the index of its housing (its visors follow) and `bases[h]` the ground it stands on. A car head's mast is 3.4 m, a pedestrian head's 2.6 m; the
 * housing hangs on the mast's side that faces the traffic. Pure.
 */
export function signalParts(heads, baseAt) {
  const masts = [];
  const housings = [];
  const lamps = [];
  const lampBase = new Int32Array(heads.length);
  const housingBase = new Int32Array(heads.length);
  const bases = new Float32Array(heads.length);
  heads.forEach((head, index) => {
    const base = baseAt(head);
    bases[index] = base;
    housingBase[index] = housings.length;
    const kind = head.ped ? SIGNAL.ped : SIGNAL.car;
    const mastHeight = head.ped ? SIGNAL.pedMast : SIGNAL.carMast;
    const theta = facingTheta(head.th);
    masts.push({ matrix: matrix(head.x, base, head.z, 0, 1, mastHeight, 1) });
    const forward = SIGNAL.mastRadius + kind.depth / 2;
    const centreUp = mastHeight - kind.height / 2 + 0.1;
    const [hx, hy, hz] = inFront(head, base, forward, centreUp);
    housings.push({ matrix: matrix(hx, hy, hz, theta, kind.width, kind.height, kind.depth) });
    lampBase[index] = lamps.length;
    kind.lampY.forEach((lampY, n) => {
      const front = kind.depth / 2;
      const [lx, ly, lz] = inFront(head, base, forward + front, centreUp + lampY);
      lamps.push({ head: index, slot: lampSlot(head, n), matrix: matrix(lx, ly, lz, theta, kind.lampRadius, kind.lampRadius, SIGNAL.lampDepth) });
      const [vx, vy, vz] = inFront(head, base, forward + front + SIGNAL.visor.depth / 2 - 0.02, centreUp + lampY + kind.lampRadius + 0.03);
      housings.push({ matrix: matrix(vx, vy, vz, theta, SIGNAL.visor.width, SIGNAL.visor.thickness, SIGNAL.visor.depth) });
    });
  });
  return { masts, housings, lamps, lampBase, housingBase, bases };
}

/**
 * #2780: the solid masts of `heads` standing on the ground `bases` gives (signalParts' `bases`), one per head in head order: the drawn
 * tube's radius and height (a car head's 3.4 m, a pedestrian head's 2.6 m); the housing on its side hangs over the car's roof.
 */
export function signalProps(heads, bases) {
  return heads.map((head, index) => ({
    kind: head.ped ? 'pedMast' : 'signalMast', x: head.x, z: head.z, r: SIGNAL.mastRadius,
    y0: bases[index], y1: bases[index] + (head.ped ? SIGNAL.pedMast : SIGNAL.carMast)
  }));
}

/** The corners of a stop line `{ x, z, th, w }` as a rectangle wound to face up, across the road: w wide, 0.35 m deep along `th` (the way the traffic drives). */
export function stopLineCorners({ x, z, th, w }) {
  const axis = [Math.cos(th), Math.sin(th)];
  const lateral = [-Math.sin(th), Math.cos(th)];
  const half = Math.max(0.2, w - 2 * SIGNAL.stopLineInset) / 2;
  const along = SIGNAL.stopLineDepth / 2;
  const corner = (a, l) => [x + axis[0] * a + lateral[0] * l, z + axis[1] * a + lateral[1] * l];
  return [corner(-along, -half), corner(-along, half), corner(along, half), corner(along, -half)];
}

// The grid cells (CELL m) the stop lines reach, as ribbonCellSteps wants them.
function lineCells(lines) {
  const cells = new Set();
  for (const line of lines) {
    const corners = stopLineCorners(line);
    const xs = corners.map(([x]) => x);
    const zs = corners.map(([, z]) => z);
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) {
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) cells.add(`${i},${j}`);
    }
  }
  return cells;
}

// Without a ribbon (a tile built without its roads stage): the line as one quad on the ground plus the lifts.
function addLineQuad(out, corners, groundAt) {
  const base = out.positions.length / 3;
  for (const [x, z] of corners) out.positions.push(x, groundAt(x, z) + ROAD_LIFT + MARK_LIFT, z);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  return 4;
}

function* stopLineMesh(lines, ctx, materials, cell, lib) {
  if (lines.length === 0) return null;
  const surface = emptySurface();
  const ribbon = ctx.ribbon ?? null;
  const cells = ribbon ? yield* ribbonCellSteps(ribbon, lineCells(lines)) : null;
  const onGround = (x, z) => ctx.groundAt(x, z) + ROAD_LIFT;
  for (const line of lines) {
    const corners = stopLineCorners(line);
    const added = ribbon
      ? addBarOnRibbon(surface, corners, ribbon, cells, onGround(line.x, line.z), onGround)
      : addLineQuad(surface, corners, ctx.groundAt);
    if (spend('vertex', added)) yield;
  }
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib);
  if (!geometry) return null;
  const mesh = new lib.THREE.Mesh(geometry, materials.get('stopline', 'detail', () => city.createRoadMarkingMaterial()));
  mesh.name = 'signal-stoplines';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

// Moves `count` instances from `first` on by `dy` up.
function lift(mesh, first, count, dy) {
  const array = mesh.instanceMatrix.array;
  for (let k = first; k < first + count; k++) array[k * 16 + 13] += dy;
}

/**
 * Lifts the deck heads of one tile's signal group (`userData`) that had no deck when the tile was built onto the deck, now that it
 * answers: their mast, housing with visors and lamps move up by the difference. Returns how many were seated. The group keeps the
 * rest in `waiting` for the next call.
 */
export function seatDeckHeads(signals) {
  if (!signals?.waiting?.length) return 0;
  const { heads, bases, masts, housings, lamps, housingBase, lampBase, deckAt } = signals;
  let seated = 0;
  signals.waiting = signals.waiting.filter((index) => {
    const y = deckAt(heads[index].x, heads[index].z);
    if (y === null || y === undefined) return true;
    const dy = y - bases[index];
    lift(masts, index, 1, dy);
    lift(housings, housingBase[index], 1 + lampCount(heads[index]), dy);
    lift(lamps, lampBase[index], lampCount(heads[index]), dy);
    bases[index] = y;
    if (signals.props) { signals.props[index].y0 += dy; signals.props[index].y1 += dy; }   // #2780: the car's mast stands on the deck too
    seated++;
    return false;
  });
  if (seated > 0) for (const mesh of [masts, housings, lamps]) mesh.instanceMatrix.needsUpdate = true;
  return seated;
}

function instanced(name, geometry, material, items, cell, lib) {
  if (cell !== null) addTileCell(geometry, cell, lib);
  const array = new Float32Array(items.length * 16);
  items.forEach((item, index) => array.set(item.matrix, index * 16));
  const mesh = new lib.THREE.InstancedMesh(geometry, material, items.length);
  mesh.instanceMatrix = new lib.THREE.InstancedBufferAttribute(array, 16);
  mesh.name = name;
  return mesh;
}

// Every lamp starts dark; zuerich-signals.js writes the colours of the phase it finds.
function darkColours(count, lib) {
  const array = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) array.set(LAMP_COLOURS.off, i * 3);
  return new lib.THREE.InstancedBufferAttribute(array, 3);
}

/**
 * The signals of one tile as a Group named `signals` (null where the bucket holds neither a head nor a stop line): the masts, the
 * housings with their visors, the lamps and the stop lines. `ctx`: `groundAt(x, z)` the ground the road lies on (the roads stage's),
 * `deckAt(x, z, y?)` the bridge deck under the point (null off a deck; `y` limits it to decks that height reaches), `walkLift(x, z)`
 * how far a sidewalk raises the ground there, `ribbon` the roads stage's plain surface for the stop lines. `group.userData` =
 * { heads (the bucket's heads in instance order), lampBase, lamps (the lamp mesh), masts (the mast mesh, one instance per head), housings, waiting (the deck heads still without their deck), deckAt, housingBase, bases } for zuerich-signals.js. A generator.
 */
export function* signalTileSteps(bucket, ctx, materials, cell, lib = threeLib) {
  startStep();
  const { heads, stopLines, discs = [] } = bucket ?? EMPTY_BUCKET;
  if (heads.length === 0 && stopLines.length === 0) return null;
  const { THREE } = lib;
  const group = new THREE.Group();
  group.name = 'signals';
  // a deck head whose deck is not loaded yet (the bridge belongs to a neighbouring tile that arrives later) first stands on the
  // ground; seatDeckHeads lifts it onto the deck once that tile is there
  const waiting = new Set();
  const baseAt = (head) => {
    const ground = ctx.groundAt(head.x, head.z);
    const deck = head.deck ? ctx.deckAt(head.x, head.z) : ctx.deckAt(head.x, head.z, ground + 0.5);
    if (head.deck && deck === null) waiting.add(head);
    return deck ?? ground + ctx.walkLift(head.x, head.z);
  };
  const parts = signalParts(heads, baseAt);
  yield;
  if (heads.length > 0) {
    const structure = materials.get('signal/housing', 'detail', () => city.createStructureMaterial(0x181a1d, 0.55));
    const masts = instanced('signal-masts', new THREE.CylinderGeometry(SIGNAL.mastRadius * 0.8, SIGNAL.mastRadius, 1, 8).translate(0, 0.5, 0), structure, parts.masts, cell, lib);
    masts.castShadow = true;
    const housings = instanced('signal-housings', new THREE.BoxGeometry(1, 1, 1), structure, parts.housings, cell, lib);
    housings.castShadow = true;
    const lamps = instanced('signal-lamps', new THREE.CylinderGeometry(1, 1, 1, 14).rotateX(Math.PI / 2),
      materials.get('signal/lamp', 'detail', () => city.createSignalLampMaterial()), parts.lamps, cell, lib);
    lamps.instanceColor = darkColours(parts.lamps.length, lib);
    group.add(masts, housings, lamps);
    group.userData = {
      heads, lampBase: parts.lampBase, housingBase: parts.housingBase, bases: parts.bases, lamps, masts, housings, props: signalProps(heads, parts.bases),
      waiting: heads.flatMap((head, index) => (waiting.has(head) ? [index] : [])), deckAt: (x, z) => ctx.deckAt(x, z), stopLines: stopLines.length, discs: discs.length };
    yield;
  } else {
    group.userData = { heads, lampBase: new Int32Array(0), lamps: null, masts: null, waiting: [], stopLines: stopLines.length, discs: discs.length };
  }
  const lines = yield* stopLineMesh(stopLines, ctx, materials, cell, lib);
  if (lines) group.add(lines);
  return group;
}
