// PoC Zürich (#2839): what one sees through a tram's windows -- floor, ceiling with its light strips, pairs of wooden seats with
// blue cushions, yellow poles and rails, the way through at the joints, a screen, the driver's cab and the seats at the rear
// window. No passengers yet. Generic, no operator's design. It is part of the body's mesh, so it costs no draw call; the
// lining of the walls is added where the walls are built (zuerich-tram-model.js). Frame and units as there.
import { addBar, addBox, addFace, addInnerFace, paintOf } from './zuerich-tram-shape.js';

/** Floor and ceiling height, and the way through at a joint: half its width and its top. */
export const CABIN = Object.freeze({ floor: 0.47, ceiling: 2.6, passage: 0.7, passageTop: 2.25, half: 1.2 });

const IN_CABIN_LIGHT = -1;
export const CABIN_PAINT = Object.freeze({
  lining: paintOf(0xd4d6d3, 0.7, IN_CABIN_LIGHT),
  ceiling: paintOf(0xe6e6e2, 0.8, IN_CABIN_LIGHT),
  floor: paintOf(0x5a5e63, 0.7, IN_CABIN_LIGHT),
  dark: paintOf(0x25282c, 0.7, IN_CABIN_LIGHT),
  wood: paintOf(0xa56a35, 0.45, IN_CABIN_LIGHT),
  cushion: paintOf(0x24507f, 0.9, IN_CABIN_LIGHT),
  pole: paintOf(0xf2b705, 0.35, IN_CABIN_LIGHT),
  screen: paintOf(0x4f8fd0, 0.3, 0.5),
  lamp: paintOf(0xfff0d2, 0.5, -6)
});

// A pair of seats beside the window: cushions from the aisle to the wall, a back each.
const SEAT = Object.freeze({ aisle: 0.3, wall: 1.14, gap: 0.03, depth: 0.42, top: 0.93, thick: 0.07, backTop: 1.5, back: 0.05 });
// Two pairs facing each other: from the middle between them to the back of a seat.
const GROUP_HALF = 0.74;

// A quad at constant x over y0..y1 and z0..z1, facing `toward` (+1 or -1) along x.
function addCross(shape, x, [y0, y1], [z0, z1], toward, paint) {
  addFace(shape, [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], paint, [x - toward, (y0 + y1) / 2, (z0 + z1) / 2]);
}

/** A pair of seats with its back at x, on the `side` of the aisle, looking along `facing` (+1 or -1). */
function addSeatPair(shape, x, side, facing) {
  const { aisle, wall, gap, depth, top, thick, backTop, back } = SEAT;
  const span = (a, b) => [Math.min(a, b), Math.max(a, b)];
  const [x0, x1] = span(x + facing * back, x + facing * (back + depth));
  const [z0, z1] = span(side * aisle, side * wall);
  addBox(shape, [x0, top - thick, z0], [x1, top, z1], CABIN_PAINT.cushion);
  const [f0, f1] = span(x + facing * 0.16, x + facing * 0.34);
  addBox(shape, [f0, CABIN.floor, z0 + 0.22], [f1, top - thick, z1 - 0.1], CABIN_PAINT.dark, ['y0', 'y1']);
  const middle = (z0 + z1) / 2;
  const [b0, b1] = span(x, x + facing * back);
  for (const [s0, s1] of [[z0, middle - gap / 2], [middle + gap / 2, z1]]) {
    addBox(shape, [b0, top - thick, s0], [b1, backTop, s1], CABIN_PAINT.wood, ['y0', facing > 0 ? 'x1' : 'x0']);
    addCross(shape, x + facing * back, [top, backTop], [s0, s1], facing, CABIN_PAINT.cushion);
  }
}

function addPole(shape, x, z) {
  addBar(shape, [x, CABIN.floor, z], [x, CABIN.ceiling, z], 0.045, CABIN_PAINT.pole);
}

const LAMP_STRIP = Object.freeze({ z: 0.62, half: 0.08, under: 0.01 });
const RAIL = Object.freeze({ y: 2.02, z: 0.38 });

/**
 * The cabin of a module from xa to xb: floor, ceiling, light strips, hand rails, and what `cabin` lists -- `left` and `right`
 * the middles (x) of its groups of four seats, `poles` [x, side], `screen` the x of a hanging screen.
 */
export function addCabin(shape, cabin, xa, xb) {
  const { floor, ceiling, half } = CABIN;
  const level = (y, z0, z1) => [[xa, y, z0], [xb, y, z0], [xb, y, z1], [xa, y, z1]];
  addInnerFace(shape, level(floor, -half, half), CABIN_PAINT.floor);
  addInnerFace(shape, level(ceiling, -half, half), CABIN_PAINT.ceiling);
  for (const side of [-1, 1]) {
    const { z, half: wide, under } = LAMP_STRIP;
    addInnerFace(shape, level(ceiling - under, side * z - wide, side * z + wide), CABIN_PAINT.lamp);
    addBar(shape, [xa + 0.1, RAIL.y, side * RAIL.z], [xb - 0.1, RAIL.y, side * RAIL.z], 0.035, CABIN_PAINT.pole);
  }
  for (const [groups, side] of [[cabin.left, -1], [cabin.right, 1]]) {
    for (const x of groups) for (const end of [-1, 1]) addSeatPair(shape, x + end * GROUP_HALF, side, -end);
  }
  for (const [x, side] of cabin.poles) addPole(shape, x, side * 0.62);
  if (cabin.screen !== undefined) addBox(shape, [cabin.screen - 0.03, 2.2, -0.3], [cabin.screen + 0.03, 2.52, 0.3], CABIN_PAINT.screen, ['y1']);
}

/** This module's half of the way through a joint, from its end wall xe to the pivot xj. */
export function addGangway(shape, xe, xj) {
  const { floor, passage, passageTop } = CABIN;
  const inside = [(xe + xj) / 2, (floor + passageTop) / 2, 0];
  const level = (y) => [[xe, y, -passage], [xj, y, -passage], [xj, y, passage], [xe, y, passage]];
  addInnerFace(shape, level(floor), CABIN_PAINT.floor, inside);
  addInnerFace(shape, level(passageTop), CABIN_PAINT.dark, inside);
  for (const side of [-1, 1]) {
    const z = side * passage;
    addInnerFace(shape, [[xe, floor, z], [xj, floor, z], [xj, passageTop, z], [xe, passageTop, z]], CABIN_PAINT.dark, inside);
  }
}

/** The driver's cab in the nose that starts at x0: the wall behind the driver, the seat and the desk. Nobody drives yet. */
export function addCab(shape, x0) {
  const { floor, ceiling, half } = CABIN;
  for (const toward of [-1, 1]) {
    const paint = toward < 0 ? CABIN_PAINT.lining : CABIN_PAINT.dark;
    addCross(shape, x0, [floor, 1.2], [-half, half], toward, paint);
    addCross(shape, x0, [1.2, ceiling], [-half, -0.1], toward, paint);
  }
  addBox(shape, [x0 + 0.34, 0.9, -0.28], [x0 + 0.78, 0.98, 0.2], CABIN_PAINT.dark, []);
  addBox(shape, [x0 + 0.28, 0.9, -0.28], [x0 + 0.36, 1.62, 0.2], CABIN_PAINT.cushion, []);
  addBox(shape, [x0 + 0.48, floor, -0.12], [x0 + 0.64, 0.9, 0.04], CABIN_PAINT.dark, ['y0', 'y1']);
  addBox(shape, [x0 + 1.12, floor, -0.85], [x0 + 1.62, 1.12, 0.85], CABIN_PAINT.dark);
  addBox(shape, [x0 + 1.14, 1.12, -0.2], [x0 + 1.18, 1.28, 0.12], CABIN_PAINT.screen);
}

/** The seats at the rear window, in the nose that starts at x0: two pairs looking into the tram. */
export function addRearSeats(shape, x0) {
  for (const side of [-1, 1]) addSeatPair(shape, x0 + 1.05, side * 0.9, -1);
}
