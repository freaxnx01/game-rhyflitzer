// #759: the bus's interior -- seats for the driver and the passengers. Pure module, node --test only.
// Model metres, the frame of assets/bus.glb: x forward, y up, z right (the door side, +z).

// one seat: the cushion's top sits `lift` over its row's floor, the back stands at the cushion's rear (-x) edge and
// reaches 0.40 m above the cushion, and a pedestal carries that row's cushions on one side
export const SEAT = { floorY: 0.24, lift: 0.44, cushion: [0.44, 0.1, 0.42], back: [0.08, 0.5, 0.42], pedestal: 0.06 };

// Measured in the browser with __mm.carRay (2026-12-13), rays down from y 2.2 and inward from +z at y 0.45:
//   floor: Plain_7 at y 0.243 right through the cabin, rising from x -5.25 to 0.385 at the tail -- the rear bench's own floorY
//   inner wall: Plain_7 at |z| 1.275, nose to tail
//   doors (dark door panels instead of the yellow Body): x 4.18..5.70 front, -1.61..-0.10 middle, both on +z
//   arch covers: raised to y 0.912 at |z| >= 0.95 around x 3.36, to y 0.949 at |z| >= 0.55 around x -2.66
export const BUS_SEATS = {
  innerZ: 1.275,
  arches: [{ x: 3.36, r: 0.9 }, { x: -2.66, r: 0.9 }],
  doors: [[4.18, 5.7], [-1.61, -0.1]],
  rows: [
    { x: 4.9, seats: [-0.75] },                            // the driver, left of the front door
    { x: 2.0, seats: [-0.97, -0.51, 0.51, 0.97] },         // front section, between the front arch and the middle door
    { x: 1.25, seats: [-0.97, -0.51, 0.51, 0.97] },
    { x: 0.5, seats: [-0.97, -0.51, 0.51, 0.97] },
    // -1.61..-0.10: the middle door, the multi-purpose area opposite it, then the rear arch -- no seats
    { x: -4.1, seats: [-0.97, -0.51, 0.51, 0.97] },        // rear section, behind the rear arch
    { x: -4.85, seats: [-0.97, -0.51, 0.51, 0.97] },
    { x: -5.55, seats: [-0.92, -0.46, 0, 0.46, 0.92], floorY: 0.31 },   // the rear bench, on the floor where it has risen over the tail
  ],
};

const CLEARANCE = 0.05;                        // how far every box stays clear of a wheel arch and of a door span
const FACE_AXES = [[1, 2], [2, 0], [0, 1]];    // the two in-plane axes of a face, right-handed with the face's own axis

export function seatCount(layout) {
  return layout.rows.reduce((n, row) => n + row.seats.length, 0);
}

const box = (part, size, at) => ({ part, size, at });

// the cushion and the back of one seat, both 'seat'
function seatParts(x, z, floorY) {
  const [cushionX, cushionY, depth] = SEAT.cushion, [backX, backY] = SEAT.back, top = floorY + SEAT.lift;
  return [
    box('seat', [cushionX, cushionY, depth], [x, top - cushionY / 2, z]),
    box('seat', [backX, backY, depth], [x - cushionX / 2 - backX / 2, top - cushionY + backY / 2, z]),
  ];
}

// one pedestal per row and side: a slab from the row's floor up to the underside of that side's cushions
function pedestal(x, zs, floorY) {
  const depth = SEAT.cushion[2], low = Math.min(...zs) - depth / 2, high = Math.max(...zs) + depth / 2;
  const height = SEAT.lift - SEAT.cushion[1];
  return box('frame', [SEAT.pedestal, height, high - low], [x, floorY + height / 2, (low + high) / 2]);
}

export function seatBoxes(layout) {
  const out = [];
  for (const row of layout.rows) {
    const floorY = row.floorY ?? SEAT.floorY;
    for (const z of row.seats) out.push(...seatParts(row.x, z, floorY));
    for (const side of [row.seats.filter((z) => z < 0), row.seats.filter((z) => z >= 0)]) {
      if (side.length) out.push(pedestal(row.x, side, floorY));
    }
  }
  return out;
}

const extent = (b, axis) => [b.at[axis] - b.size[axis] / 2, b.at[axis] + b.size[axis] / 2];
const overlaps = ([low, high], [from, to]) => low < to + CLEARANCE && high > from - CLEARANCE;
const at = (b) => `${b.part} at x ${b.at[0]} z ${b.at[2]}`;

// one readable line per clash: a box in a wheel arch's x span, a box on the door side inside a door span, a box through the wall
export function seatClashes(layout, boxes) {
  const out = [];
  for (const b of boxes) {
    const x = extent(b, 0), z = extent(b, 2);
    for (const arch of layout.arches) {
      if (overlaps(x, [arch.x - arch.r, arch.x + arch.r])) out.push(`${at(b)}: in the wheel arch at x ${arch.x}`);
    }
    if (z[1] > 0) for (const [from, to] of layout.doors) {
      if (overlaps(x, [from, to])) out.push(`${at(b)}: in the door span x ${from}..${to}`);
    }
    if (Math.max(-z[0], z[1]) > layout.innerZ) out.push(`${at(b)}: through the wall at |z| ${layout.innerZ}`);
  }
  return out;
}

// six quads per box, each with its own four corners: 24 vertices and 36 indices, wound counter-clockwise seen from
// outside so the normals point out
export function boxGeometry(boxes) {
  const position = new Float32Array(boxes.length * 72), normal = new Float32Array(boxes.length * 72);
  const index = new Uint32Array(boxes.length * 36);
  let vertex = 0, element = 0;
  for (const b of boxes) {
    const half = b.size.map((s) => s / 2);
    for (let axis = 0; axis < 3; axis++) for (const sign of [1, -1]) {
      const [first, second] = FACE_AXES[axis], [u, w] = sign > 0 ? [first, second] : [second, first], corner0 = vertex / 3;
      for (const [su, sw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const corner = [...b.at];
        corner[axis] += sign * half[axis]; corner[u] += su * half[u]; corner[w] += sw * half[w];
        position.set(corner, vertex); normal[vertex + axis] = sign; vertex += 3;
      }
      index.set([corner0, corner0 + 1, corner0 + 2, corner0, corner0 + 2, corner0 + 3], element); element += 6;
    }
  }
  return { position, normal, index };
}
