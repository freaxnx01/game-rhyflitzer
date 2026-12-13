// #759: the bus's interior -- seats for the driver and the passengers. Pure module, node --test only.
// Model metres: x forward, y up, z right (the door side, +z). The layout mirrors a low-floor regional bus:
// the driver left of the front door, rows between the front arch and the middle door, a free multi-purpose area
// opposite the middle door, rows behind the rear arch and a rear bench. game.js turns the boxes into two meshes.

// one seat: a cushion with its top 0.44 m over the row's floor, a back at the cushion's rear edge, a pedestal per row and side
export const SEAT = { floorY: 0.24, lift: 0.44, cushion: [0.44, 0.1, 0.42], back: [0.08, 0.5, 0.42], pedestal: 0.06 };

// the layout as measured on the cached model (carRay probe, 2026-12-13): the doors are the runs on +z where a ray
// onto the flank meets something other than Body/Stripe -- front 4.2..5.9, middle -1.6..-0.1 (sampled at 0.05,
// so the spans carry a half-step margin). The floor reads 0.243 along the cabin and 0.308 at the rear bench (the
// engine bay cover), so the bench row carries its own floorY.
export const BUS_SEATS = {
  innerZ: 1.2,
  arches: [{ x: 3.36, r: 0.9 }, { x: -2.66, r: 0.9 }],
  doors: [[4.18, 5.92], [-1.62, -0.08]],
  rows: [
    { x: 4.9, seats: [-0.75] },                                                    // the driver, left of the front door
    { x: 2.0, seats: [-0.97, -0.51, 0.51, 0.97] },                                 // front section, between the arch and the middle door
    { x: 1.25, seats: [-0.97, -0.51, 0.51, 0.97] },
    { x: 0.5, seats: [-0.97, -0.51, 0.51, 0.97] },
    { x: -4.1, seats: [-0.97, -0.51, 0.51, 0.97] },                                 // rear section, behind the rear arch
    { x: -4.85, seats: [-0.97, -0.51, 0.51, 0.97] },
    { x: -5.55, floorY: 0.31, seats: [-0.92, -0.46, 0, 0.46, 0.92] },               // the rear bench on the podium
  ],
};

export function seatCount(layout) {
  return layout.rows.reduce((n, r) => n + r.seats.length, 0);
}

// the boxes of every seat: cushion and back are 'seat', the pedestal under each row and side is 'frame'
export function seatBoxes(layout) {
  const boxes = [];
  for (const row of layout.rows) {
    const floorY = row.floorY ?? SEAT.floorY;
    for (const z of row.seats) boxes.push(cushionBox(row.x, z, floorY), backBox(row.x, z, floorY));
    for (const side of [-1, 1]) { const pedestal = pedestalBox(row, side); if (pedestal) boxes.push(pedestal); }
  }
  return boxes;
}

function cushionBox(x, z, floorY) {
  return { part: 'seat', size: [...SEAT.cushion], at: [x, floorY + SEAT.lift - SEAT.cushion[1] / 2, z] };
}

function backBox(x, z, floorY) {
  return { part: 'seat', size: [...SEAT.back], at: [x - SEAT.cushion[0] / 2 - SEAT.back[0] / 2, floorY + SEAT.lift + 0.15, z] };
}

// one pedestal per row and side (z < 0 = left), spanning that side's cushions from the floor to the cushion base
function pedestalBox(row, side) {
  const zs = row.seats.filter(z => (z < 0 ? -1 : 1) === side);
  if (!zs.length) return null;
  const half = SEAT.cushion[2] / 2, z0 = Math.min(...zs) - half, z1 = Math.max(...zs) + half;
  const height = SEAT.lift - SEAT.cushion[1];
  return { part: 'frame', size: [SEAT.pedestal, height, z1 - z0], at: [row.x, (row.floorY ?? SEAT.floorY) + height / 2, (z0 + z1) / 2] };
}

// the gap between two x-intervals; negative means they overlap
function intervalGap([a0, a1], [b0, b1]) {
  return Math.max(b0 - a1, a0 - b1);
}

function boxExtents(box) {
  const [x, y, z] = box.at, [sx, sy, sz] = box.size;
  return { x0: x - sx / 2, x1: x + sx / 2, y0: y - sy / 2, y1: y + sy / 2, z0: z - sz / 2, z1: z + sz / 2 };
}

// one readable line per clash: an arch span, a door span on the door side, the inner wall
export function seatClashes(layout, boxes) {
  const clashes = [];
  for (const box of boxes) {
    const e = boxExtents(box), at = `the seat box at x ${box.at[0]} z ${box.at[2]} (${box.part})`;
    for (const a of layout.arches) if (intervalGap([e.x0, e.x1], [a.x - a.r, a.x + a.r]) < 0.05)
      clashes.push(`${at} comes within 0.05 m of the wheel arch at x ${a.x}`);
    if (e.z1 > 0) for (const [d0, d1] of layout.doors) if (intervalGap([e.x0, e.x1], [d0, d1]) < 0.05)
      clashes.push(`${at} blocks the door span ${d0}..${d1}`);
    if (e.z1 > layout.innerZ || e.z0 < -layout.innerZ)
      clashes.push(`${at} reaches past the inner wall at |z| ${layout.innerZ}`);
  }
  return clashes;
}

// flat geometry for three.js: 24 vertices and 36 indices per box, counter-clockwise seen from outside
const FACES = [
  { n: [1, 0, 0], q: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  { n: [-1, 0, 0], q: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  { n: [0, 1, 0], q: [[1, 1, -1], [-1, 1, -1], [-1, 1, 1], [1, 1, 1]] },
  { n: [0, -1, 0], q: [[1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1]] },
  { n: [0, 0, 1], q: [[1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, 1]] },
  { n: [0, 0, -1], q: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
];

export function boxGeometry(boxes) {
  const position = new Float32Array(boxes.length * 72), normal = new Float32Array(boxes.length * 72);
  const index = new Uint32Array(boxes.length * 36);
  boxes.forEach((box, b) => {
    const [sx, sy, sz] = box.size, [cx, cy, cz] = box.at;
    FACES.forEach((face, f) => {
      const v = (b * 6 + f) * 4, i = (b * 6 + f) * 6;
      face.q.forEach(([mx, my, mz], k) => {
        position.set([cx + mx * sx / 2, cy + my * sy / 2, cz + mz * sz / 2], (v + k) * 3);
        normal.set(face.n, (v + k) * 3);
      });
      index.set([v, v + 1, v + 2, v, v + 2, v + 3], i);
    });
  });
  return { position, normal, index };
}
