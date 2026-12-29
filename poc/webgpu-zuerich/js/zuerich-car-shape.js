// #2787: the shapes of the Zürich PoC's traffic cars -- pure numbers and curves (no three.js, no DOM), so node tests read them
// and zuerich-car-loft.js only lofts them. Adapted from the New York demo's cars (poc/webgpu/js/cars.js, "Slop New York",
// MIT, (c) 2026 Mr.doob; the demo's file is untouched): its design tables, body profile, glasshouse layout and loft stations are
// taken over, its taxi, police car and pickup are left out, and its saloon, SUV and van are refitted to six European everyday
// kinds whose length, width and axle distance are the simulation's (zuerich-car-kinds.js). No brand's shape, no marks.
//
// A car's frame here is the demo's: +z forward, +y up, +x the LEFT-hand side, y = 0 the road, z = 0 the middle between the
// axles (which is not the middle of the length: `centre` says where that is). zuerich-car-mesh.js turns it into the page's.
import { KINDS } from './zuerich-car-kinds.js';

// The demo's design tables. Curves are [z, value] control points (z = +front); nose / tail entries are [length, tip value,
// superellipse exponent] roundings of the same quantities into the tips.
const BASE_SEDAN = {
  name: 'sedan',
  zFront: 2.22,
  zRear: -2.28,
  wheelRadius: 0.35,
  wheelZ: 1.4,
  wheelX: 0.8,
  archGap: 0.036, // wheel arch radius = wheelRadius + archGap
  archFlare: 0.022, // extra half-width over the wheels
  tuck: 0.07, // sill tucked in from the widest point
  halfWidth: [[2.22, 0.9], [1.4, 0.918], [0, 0.926], [-1.4, 0.922], [-2.28, 0.908]],
  sill: [[2.22, 0.265], [1.2, 0.245], [-1.2, 0.245], [-2.28, 0.285]],
  shoulder: [[2.22, 0.68], [1.75, 0.76], [1.4, 0.772], [0, 0.782], [-1.4, 0.795], [-2.28, 0.77]],
  edge: [[2.08, 0.81], [1.55, 0.865], [0.82, 0.948], [0.3, 0.97], [-0.4, 0.985], [-1.2, 1.0], [-1.58, 0.995], [-1.88, 0.968], [-2.12, 0.94]],
  crown: [[2.1, 0.04], [0.95, 0.035], [0.68, 0.004], [-1.66, 0.004], [-1.92, 0.018], [-2.28, 0.014]],
  tumble: [[2.22, 0.12], [0.9, 0.1], [-1.6, 0.1], [-2.28, 0.115]],
  nose: { halfWidth: [0.32, 0.68, 2.8], edge: [0.14, 0.74, 2.6], crown: [0.14, 0.012, 2], sill: [0.16, 0.31, 2], shoulder: [0.22, 0.62, 2.6] },
  tail: { halfWidth: [0.3, 0.72, 2.8], edge: [0.1, 0.91, 3], crown: [0.1, 0.008, 2], sill: [0.16, 0.36, 2], shoulder: [0.22, 0.7, 2.6] },
  noseRake: { length: 0.55, y: [[0.25, 0.045], [0.36, 0], [0.54, 0], [0.68, 0.03], [0.78, 0.1], [0.86, 0.14]], plan: 0.085 },
  tailRake: { length: 0.42, y: [[0.27, 0.075], [0.44, 0], [0.56, 0], [0.62, 0.012], [0.76, 0.015], [0.94, 0.03]], plan: 0.065 },
  cabin: {
    cowl: 0.82,
    roofFront: -0.02,
    roofRear: -1.12,
    deck: -1.86,
    roofY: [[-0.02, 1.41], [-0.55, 1.445], [-1.12, 1.405]],
    rail: [0.62, 0.595], // roof rail half-width at the front & rear of the roof
    inset: 0.03, // side glass base inset from the body's top edge
    bulge: 0.014, // side glass outward curvature
    roofEdge: 0.05, // roof rail rounding height
    roofCrown: 0.035,
    roofRound: 4,
    pillars: [-0.36], // B (and C) pillar centres
    glassEnd: -1.56 // where the side glass ends on the belt, ahead of the deck: the C-pillar's base
  },
  doors: [0.79, -0.36, -0.98], // door shut lines
  handles: [-0.2, -0.86],
  headlight: [0.6, 0.68, 0.24, 0.048], // centre |x|, y, half-width, half-height
  taillight: [0.6, 0.815, 0.265, 0.052],
  grille: [0.66, 0.3, 0.042], // upper grille between the headlights: y, half-width, half-height
  intake: [0.4, 0.55, 0.072], // lower grille
  plates: [0.46, 0.665], // front / rear plate centre heights
  bumperLine: [0.75, 0.555], // hood / bumper and trunk / bumper shut lines on the nose & tail
  bumpers: [[0.44, 0.03], [0.48, 0.03]], // front / rear bumper reference lines: centre height, half-height
  chrome: true, // chrome strip along the side windows' sills
  cladding: 0, // height of the unpainted lower body cladding (SUVs)
  rails: false,
  rearWiper: false
};
const BASE_SUV = {
  name: 'suv',
  zFront: 2.32,
  zRear: -2.35,
  wheelRadius: 0.38,
  wheelZ: 1.45,
  wheelX: 0.845,
  archGap: 0.05,
  archFlare: 0.032,
  tuck: 0.065,
  halfWidth: [[2.32, 0.935], [1.45, 0.964], [0, 0.97], [-1.45, 0.966], [-2.35, 0.945]],
  sill: [[2.32, 0.38], [1.2, 0.335], [-1.2, 0.335], [-2.35, 0.415]],
  shoulder: [[2.32, 0.81], [1.75, 0.885], [1.45, 0.9], [0, 0.925], [-1.45, 0.955], [-2.35, 0.94]],
  edge: [[2.16, 0.985], [1.65, 1.068], [1.1, 1.098], [0.82, 1.105], [0, 1.125], [-0.95, 1.15], [-1.55, 1.185], [-1.9, 1.2], [-2.2, 1.195], [-2.35, 1.17]],
  crown: [[2.16, 0.048], [0.95, 0.042], [0.68, 0.004], [-2.35, 0.004]],
  tumble: [[2.32, 0.125], [0.9, 0.105], [-1.6, 0.11], [-2.35, 0.125]],
  nose: { halfWidth: [0.34, 0.72, 2.8], edge: [0.14, 0.91, 2.6], crown: [0.14, 0.015, 2], sill: [0.16, 0.43, 2], shoulder: [0.22, 0.7, 2.6] },
  tail: { halfWidth: [0.28, 0.76, 2.8], edge: [0.06, 1.15, 3], crown: [0.06, 0.004, 2], sill: [0.16, 0.46, 2], shoulder: [0.2, 0.86, 2.6] },
  noseRake: { length: 0.62, y: [[0.35, 0.085], [0.5, 0], [0.76, 0.012], [0.92, 0.075], [1.04, 0.145]], plan: 0.075 },
  tailRake: { length: 0.42, y: [[0.38, 0.085], [0.54, 0], [0.66, 0], [0.76, 0.02], [1.02, 0.028], [1.19, 0.035]], plan: 0.045 },
  cabin: {
    cowl: 0.82,
    roofFront: -0.22,
    roofRear: -1.7,
    deck: -2.2,
    roofY: [[-0.22, 1.71], [-0.85, 1.735], [-1.7, 1.67]],
    rail: [0.665, 0.635],
    inset: 0.035,
    bulge: 0.014,
    roofEdge: 0.055,
    roofCrown: 0.032,
    roofRound: 4,
    pillars: [-0.38, -1.2],
    glassEnd: -1.9
  },
  doors: [0.78, -0.38, -1.04],
  handles: [-0.2, -0.92],
  headlight: [0.63, 0.875, 0.245, 0.05],
  taillight: [0.65, 0.98, 0.25, 0.058],
  grille: [0.835, 0.375, 0.105],
  intake: [0.49, 0.48, 0.058],
  plates: [0.58, 0.82],
  bumperLine: [0.94, 0.66],
  bumpers: [[0.54, 0.04], [0.56, 0.04]],
  chrome: false,
  cladding: 0.46,
  rails: true,
  rearWiper: true
};
// High-roof delivery van (~Mercedes Sprinter / Ford Transit 148"): short sloped nose, a tall wide windshield, glass
// only in the cab doors, flat cargo sides & a flat rear (spec.cargo, see buildCargoCabin). spec.cabin describes the cab
// alone, its roof ending at the B-pillar, so the material's windshield & door glass outlines land on the cab.
const BASE_VAN = {
  name: 'van',
  zFront: 2.8,
  zRear: -3.08,
  wheelRadius: 0.38,
  wheelZ: 1.8,
  wheelX: 0.86,
  archGap: 0.05,
  archFlare: 0.012,
  tuck: 0.05,
  lowerRound: 4,
  upperRound: 5,
  upperSamples: [1],
  halfWidth: [[2.8, 0.95], [1.8, 0.99], [0.8, 1.0], [-3.08, 1.0]],
  sill: [[2.8, 0.36], [2.1, 0.42], [1.2, 0.45], [-3.08, 0.48]],
  shoulder: [[2.8, 0.66], [2.2, 0.82], [1.6, 0.9], [-3.08, 0.92]],
  edge: [[2.64, 0.97], [2.2, 1.08], [1.75, 1.18], [1.0, 1.21], [0.4, 1.22], [-3.08, 1.22]],
  crown: [[2.64, 0.03], [1.9, 0.025], [1.6, 0.004], [-3.08, 0]],
  tumble: [[2.8, 0.1], [2.0, 0.06], [1.3, 0.015], [-3.08, 0.015]],
  nose: { halfWidth: [0.38, 0.74, 2.6], edge: [0.16, 0.95, 2.4], crown: [0.16, 0.01, 2], sill: [0.18, 0.4, 2], shoulder: [0.24, 0.62, 2.4] },
  tail: { halfWidth: [0.09, 0.93, 3.2], edge: [0.03, 1.2, 3], crown: [0.03, 0, 2], sill: [0.08, 0.5, 2], shoulder: [0.08, 0.9, 3] },
  noseRake: { length: 0.55, y: [[0.32, 0.06], [0.45, 0], [0.7, 0], [0.85, 0.05], [1.0, 0.12]], plan: 0.09 },
  cabin: {
    cowl: 1.75,
    roofFront: 1.22,
    roofRear: 0.48, // B-pillar: the cab's glass ends here, the cargo box (spec.cargo) carries the roof on to the tail
    deck: 0.42,
    roofY: [[1.22, 2.02], [0.48, 2.02]],
    rail: [0.92, 0.94],
    inset: 0,
    bulge: 0.006,
    roofEdge: 0.06,
    roofCrown: 0.03,
    roofRound: 4,
    pillars: [-0.1, -0.9], // behind the door glass: no B / C pillar bars
    glassEnd: 0.44
  },
  cargo: {
    // High roof above the cab roof along z; its first knot is the windshield header (cabin.roofFront)
    rise: [[1.22, 0], [1.08, 0.12], [0.9, 0.29], [0.7, 0.44], [0.5, 0.54], [0.28, 0.6], [0.05, 0.62], [-2.94, 0.62], [-3.08, 0.585]],
    roofEdge: 0.15, // height of the high roof's rounded shoulder
    roofRound: 4,
    bumper: [0.42, 0.62, 0.08] // rear step bumper: bottom, top, protrusion
  },
  doors: [1.32, 0.42, 0.33, -0.97], // front door, sliding door
  handles: [0.55, 0.22],
  headlight: [0.66, 0.84, 0.24, 0.08],
  taillight: [0.9, 0.9, 0.065, 0.28],
  grille: [0.73, 0.42, 0.13],
  intake: [0.46, 0.5, 0.05],
  plates: [0.47, 0.78],
  bumperLine: [0.575, 0.62],
  bumpers: [[0.48, 0.07], [0.52, 0.1]],
  chrome: false,
  cladding: 0.56,
  mirrorScale: [1.3, 2.6, 1.1],
  rails: false,
  rearWiper: false,
  // Painted van details: rear barn doors (half-width, top) and a curb-side (-x) sliding door (front z, rear z, top)
  barnDoors: [0.8, 2.34],
  slidingDoor: [0.33, -0.97, 2.28]
};

const HEIGHT_OF = { sedan: 1.445, suv: 1.735 };   // the demo's roof heights, for scaling a base to a kind's height
const VAN_CAB_ROOF = 1.9;        // m: the delivery van's cab roof (the demo's van is a 2.6 m high-roof one)
const VAN_RISE = 0.085 / 0.62;    // the high roof's rise over the cab, scaled down to a low roof
const MEMO = ['_body', '_layout', '_rake'];

// The widest section of a table, sampled: the flares over the wheels add to the half-width curve.
function widestOf(spec) {
  const section = bodyProfile(spec);
  let widest = 0;
  for (let z = spec.zRear; z <= spec.zFront; z += 0.02) widest = Math.max(widest, section(z).W);
  return widest;
}

/**
 * A base table refitted to a kind: its length, axle distance and width become the kind's. z is remapped piecewise (tail, rear
 * axle, middle, front axle, nose keep their meaning), x is scaled to the kind's width, y by `sy`; `overrides` then replaces
 * whole fields (`cabin` and `cargo` are merged field by field).
 */
function refit(base, { zFront, zRear, wheelZ, halfWidth, sy = 1 }, overrides = {}) {
  const anchors = [[base.zRear, zRear], [-base.wheelZ, -wheelZ], [0, 0], [base.wheelZ, wheelZ], [base.zFront, zFront]];
  const mz = (z) => {
    let i = 0;
    while (i < anchors.length - 2 && z > anchors[i + 1][0]) i++;
    const [a0, b0] = anchors[i];
    const [a1, b1] = anchors[i + 1];
    return b0 + ((z - a0) / (a1 - a0)) * (b1 - b0);
  };
  const widest = widestOf(base);
  const sx = halfWidth / widest;
  const curve = (points, scale) => points.map(([z, value]) => [mz(z), value * scale]);
  const tip = (t) => ({
    halfWidth: [t.halfWidth[0], t.halfWidth[1] * sx, t.halfWidth[2]], edge: [t.edge[0], t.edge[1] * sy, t.edge[2]], crown: t.crown,
    sill: [t.sill[0], t.sill[1] * sy, t.sill[2]], shoulder: [t.shoulder[0], t.shoulder[1] * sy, t.shoulder[2]]
  });
  const rake = (r) => r && { length: r.length, y: r.y.map(([y, back]) => [y * sy, back]), plan: r.plan };
  const lamp = ([x, y, w, h]) => [x * sx, y * sy, w * sx, h];
  const cab = base.cabin;
  const spec = {
    ...base, zFront, zRear, wheelZ, wheelX: base.wheelX * sx,
    halfWidth: curve(base.halfWidth, sx), sill: curve(base.sill, sy), shoulder: curve(base.shoulder, sy), edge: curve(base.edge, sy),
    crown: curve(base.crown, 1), tumble: curve(base.tumble, 1),
    nose: tip(base.nose), tail: tip(base.tail), noseRake: rake(base.noseRake), tailRake: rake(base.tailRake),
    cabin: {
      ...cab, cowl: mz(cab.cowl), roofFront: mz(cab.roofFront), roofRear: mz(cab.roofRear), deck: mz(cab.deck), roofY: curve(cab.roofY, sy),
      rail: cab.rail.map((x) => x * sx), pillars: cab.pillars.map(mz), glassEnd: mz(cab.glassEnd)
    },
    doors: base.doors.map(mz), handles: base.handles.map(mz),
    headlight: lamp(base.headlight), taillight: lamp(base.taillight),
    grille: [base.grille[0] * sy, base.grille[1] * sx, base.grille[2]], intake: [base.intake[0] * sy, base.intake[1] * sx, base.intake[2]],
    plates: base.plates.map((y) => y * sy), bumperLine: base.bumperLine.map((y) => y * sy),
    bumpers: base.bumpers.map(([y, h]) => [y * sy, h]), cladding: base.cladding * sy
  };
  if (base.cargo) spec.cargo = { ...base.cargo, rise: base.cargo.rise.map(([z, up]) => [mz(z), up]) };
  if (base.barnDoors) spec.barnDoors = [base.barnDoors[0] * sx, base.barnDoors[1] * sy];
  if (base.slidingDoor) spec.slidingDoor = [mz(base.slidingDoor[0]), mz(base.slidingDoor[1]), base.slidingDoor[2] * sy];
  for (const key of MEMO) delete spec[key];
  const out = { ...spec, ...overrides, cabin: { ...spec.cabin, ...overrides.cabin } };
  if (spec.cargo) out.cargo = { ...spec.cargo, ...overrides.cargo };
  return out;
}

const kindOf = (id) => KINDS.find((kind) => kind.id === id);

// Where a kind's nose and tail are, from its length and its overhangs' share (`front` of the two overhangs lies ahead of the axle).
function frame(id, front) {
  const kind = kindOf(id);
  const overhang = kind.len - kind.wheelBase;
  const wheelZ = kind.wheelBase / 2;
  return { zFront: wheelZ + overhang * front, zRear: -wheelZ - overhang * (1 - front), wheelZ, halfWidth: kind.wid / 2 };
}

// `stance` lowers the sill and the bumpers' undersides (the demo's cars stand a little high for European ones).
const lowered = (spec, stance) => ({
  ...spec, sill: spec.sill.map(([z, y]) => [z, y * stance]),
  nose: { ...spec.nose, sill: [spec.nose.sill[0], spec.nose.sill[1] * stance, spec.nose.sill[2]] },
  tail: { ...spec.tail, sill: [spec.tail.sill[0], spec.tail.sill[1] * stance, spec.tail.sill[2]] }
});

const fitted = (id, base, front, sy, stance, overrides) => {
  const kind = kindOf(id);
  const at = frame(id, front);
  const plain = refit(base, { ...at, sy });
  const own = typeof overrides === 'function' ? overrides(plain) : overrides;
  const build = (halfWidth) => lowered(refit(base, { ...at, halfWidth, sy }, { name: id, wheelRadius: kind.wheel, ...own }), stance);
  // the flares over the wheels do not scale with the width, so the fit is corrected until the widest section is the kind's
  let aim = at.halfWidth;
  for (let pass = 0; pass < 3; pass++) aim *= (at.halfWidth - 0.001) / widestOf(build(aim));
  const spec = build(aim);
  spec.centre = (spec.zFront + spec.zRear) / 2;   // z of the middle of the length: the simulation's box is centred there
  return spec;
};

/**
 * The six kinds. A small city car and a hatchback, an estate and an SUV are the demo's SUV (a two-box body with a hatch),
 * lowered and with their own glasshouse; the saloon is the demo's saloon; the delivery van is the demo's high-roof van with a
 * low roof and windows in its rear doors.
 */
export const SPECS = Object.freeze({
  city: fitted('city', BASE_SUV, 0.53, 1.5 / HEIGHT_OF.suv, 0.74, {
    archGap: 0.04, archFlare: 0.02, cladding: 0, rails: false, chrome: false,
    edge: [[1.74, 0.84], [1.42, 0.93], [1.0, 0.985], [0.4, 1.0], [-0.5, 1.02], [-1.2, 1.045], [-1.6, 1.055], [-1.82, 1.04]],
    crown: [[1.74, 0.04], [1.2, 0.034], [0.95, 0.004], [-1.82, 0.004]],
    cabin: { cowl: 1.0, roofFront: 0.3, roofRear: -1.3, deck: -1.68, roofY: [[0.3, 1.455], [-0.45, 1.495], [-1.3, 1.46]], rail: [0.59, 0.57], pillars: [-0.16, -0.98], glassEnd: -1.4 },
    doors: [0.92, -0.16, -0.92], handles: [0.0, -0.78],
    headlight: [0.54, 0.76, 0.19, 0.06], taillight: [0.62, 0.9, 0.11, 0.13], grille: [0.7, 0.3, 0.035], intake: [0.44, 0.44, 0.07],
    plates: [0.44, 0.74], bumperLine: [0.82, 0.6]
  }),
  hatch: fitted('hatch', BASE_SUV, 0.53, 1.46 / HEIGHT_OF.suv, 0.72, {
    archGap: 0.04, archFlare: 0.022, cladding: 0, rails: false, chrome: false,
    cabin: { cowl: 0.8, roofFront: -0.08, roofRear: -1.42, deck: -1.9, roofY: [[-0.08, 1.425], [-0.7, 1.46], [-1.42, 1.42]], pillars: [-0.3, -1.1], glassEnd: -1.56 },
    doors: [0.86, -0.3, -1.06], handles: [-0.13, -0.9],
    headlight: [0.6, 0.72, 0.23, 0.05], taillight: [0.62, 0.88, 0.2, 0.075], grille: [0.7, 0.34, 0.04], intake: [0.42, 0.5, 0.075],
    plates: [0.42, 0.7], bumperLine: [0.79, 0.57]
  }),
  sedan: fitted('sedan', BASE_SEDAN, 0.47, 1.44 / HEIGHT_OF.sedan, 0.86, {
    archGap: 0.04, chrome: true,
    headlight: [0.6, 0.68, 0.24, 0.05], grille: [0.67, 0.32, 0.045]
  }),
  wagon: fitted('wagon', BASE_SUV, 0.45, 1.47 / HEIGHT_OF.suv, 0.72, {
    archGap: 0.04, archFlare: 0.02, cladding: 0, rails: true, chrome: true,
    cabin: { cowl: 0.84, roofFront: 0.0, roofRear: -2.0, deck: -2.4, roofY: [[0.0, 1.425], [-0.9, 1.47], [-2.0, 1.435]], pillars: [-0.34, -1.22], glassEnd: -2.1 },
    doors: [0.84, -0.34, -1.16], handles: [-0.17, -1.0],
    headlight: [0.62, 0.72, 0.25, 0.048], taillight: [0.66, 0.9, 0.2, 0.07], grille: [0.69, 0.36, 0.045], intake: [0.42, 0.52, 0.07],
    plates: [0.42, 0.72], bumperLine: [0.79, 0.58]
  }),
  suv: fitted('suv', BASE_SUV, 0.48, 1.68 / HEIGHT_OF.suv, 0.84, { cladding: 0.42 }),
  van: fitted('van', BASE_VAN, 0.47, 1, 0.74, (plain) => ({
    cabin: { roofY: plain.cabin.roofY.map(([z]) => [z, VAN_CAB_ROOF]) },
    cargo: { rise: plain.cargo.rise.map(([z, up]) => [z, up * VAN_RISE]), roofEdge: 0.1, bumper: [0.33, 0.52, 0.07] },
    barnDoors: [plain.barnDoors[0], 1.8], slidingDoor: [plain.slidingDoor[0], plain.slidingDoor[1], 1.76],
    rib: (plain.slidingDoor[1] + plain.zRear) / 2,   // a pressed rib on the cargo side, behind the sliding door
    taillight: [0.87, 0.95, 0.06, 0.24],
    rearWindows: [0.39, 1.48, 0.27, 0.19],   // a window in each rear door: centre |x|, centre y, half-width, half-height
    mirrorScale: [1.2, 2.0, 1.1]
  }))
});

/** The spec of the kind with index `i` in KINDS. */
export const specOf = (i) => SPECS[KINDS[i].id];

const lerp = (a, b, t) => a + (b - a) * t;

// Monotone cubic (Fritsch-Carlson) interpolation through [x, y] control points: smooth, never overshoots
function smoothCurve(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  if (n === 1) return () => pts[0][1];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const h = [];
  const d = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    d.push((ys[i + 1] - ys[i]) / h[i]);
  }
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m.push(0);
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m.push((w1 + w2) / (w1 / d[i - 1] + w2 / d[i]));
    }
  }
  m.push(d[n - 2]);
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

// 1 along the body, falling to 0 at the tip along a superelliptic quarter (vertical tangent at the tip)
function endFactor(z, zTip, length, exponent = 2) {
  const u = zTip > 0 ? (z - (zTip - length)) / length : (zTip + length - z) / length;
  if (u <= 0) return 1;
  if (u >= 1) return 0;
  return Math.pow(1 - Math.pow(u, exponent), 1 / exponent);
}

/**
 * Evaluates a body spec's curves into the cross-section parameters along the vehicle (memoized on the spec):
 *   body(z) -> { W: half-width, yB: sill, yS: shoulder (widest), yE / xE: top edge, yT: crown, xB: sill half-width }
 */
function bodyProfile(spec) {
  if (spec._body) return spec._body;
  const W0 = smoothCurve(spec.halfWidth);
  const B0 = smoothCurve(spec.sill);
  const S0 = smoothCurve(spec.shoulder);
  const E0 = smoothCurve(spec.edge);
  const C0 = smoothCurve(spec.crown);
  const T0 = smoothCurve(spec.tumble);
  const archR = spec.wheelRadius + spec.archGap;
  const axles = [spec.wheelZ, -spec.wheelZ];

  const rounded = (z, value, key) => {
    const nose = spec.nose[key];
    const tail = spec.tail[key];
    if (nose && z > 0) value = nose[1] + (value - nose[1]) * endFactor(z, spec.zFront, nose[0], nose[2]);
    if (tail && z < 0) value = tail[1] + (value - tail[1]) * endFactor(z, spec.zRear, tail[0], tail[2]);
    return value;
  };

  const body = (z) => {
    let flare = 0;
    for (const axle of axles) {
      const d = (z - axle) / (archR + 0.4);
      if (Math.abs(d) < 1) flare = Math.max(flare, (1 - d * d) ** 2);
    }
    const W = rounded(z, W0(z) + spec.archFlare * flare, 'halfWidth');
    const ySill = rounded(z, B0(z), 'sill');
    const archPow = spec.archPower || 2;
    let yB = ySill;
    for (const axle of axles) {
      const d = Math.abs(z - axle);
      if (d < archR) {
        yB = Math.max(yB, ySill + (spec.wheelRadius + archR - ySill) * Math.pow(1 - Math.pow(d / archR, archPow), 1 / archPow));
      }
    }
    const yE = rounded(z, E0(z), 'edge');
    const yT = yE + Math.max(0, rounded(z, C0(z), 'crown'));
    const yS = Math.min(Math.max(rounded(z, S0(z), 'shoulder'), yB + 0.035), yE - 0.035);
    const xE = Math.max(W - T0(z), W * 0.55);
    return { z, W, yB, ySill, yS, yE, yT, xE, xB: W - spec.tuck };
  };
  spec._body = body;
  return body;
}

/**
 * A car's body profile plus its glasshouse (memoized on the spec):
 *   cabin(z) -> { beltX, beltY: side glass base, railX, railY: top of the side glass, h: roof / glass crown height }
 */
function carLayout(spec) {
  if (spec._layout) return spec._layout;
  if (!spec.lamps && spec.headlight && spec.taillight) {
    spec.lamps = [spec.headlight[1], spec.taillight[1]];
    spec.lampX = [spec.headlight[0], spec.taillight[0]];
  }
  const body = bodyProfile(spec);
  const archR = spec.wheelRadius + spec.archGap;
  const cab = spec.cabin;
  const roofY = smoothCurve(cab.roofY);
  const H = cab.roofEdge + cab.roofCrown;
  const belt = (z) => {
    const s = body(z);
    return { x: s.xE - cab.inset, y: s.yE - 0.004 };
  };
  const bc = belt(cab.cowl);
  const bd = belt(cab.deck);
  const railF = { x: cab.rail[0], y: roofY(cab.roofFront) - H };
  const railR = { x: cab.rail[1], y: roofY(cab.roofRear) - H };
  const roofMid = (cab.roofFront + cab.roofRear) / 2;
  const railM = { x: (cab.rail[0] + cab.rail[1]) / 2, y: roofY(roofMid) - H };
  // At the cowl & deck the glass arch stays under the hood / trunk crown, so the glass grows out of the panel
  const hCowl = Math.max(0.006, body(cab.cowl).yT - bc.y - 0.008);
  const hDeck = Math.max(0.006, body(cab.deck).yT - bd.y - 0.008);

  const cabin = (z) => {
    const b = belt(z);
    let railX;
    let railY;
    let h;
    if (z >= cab.roofFront) {
      const t = (cab.cowl - z) / (cab.cowl - cab.roofFront);
      railX = lerp(bc.x, railF.x, t);
      railY = lerp(bc.y, railF.y, t);
      h = lerp(hCowl, H, Math.min(1, t * 1.6));
    } else if (z <= cab.roofRear) {
      const t = (z - cab.deck) / (cab.roofRear - cab.deck);
      railX = lerp(bd.x, railR.x, t);
      railY = lerp(bd.y, railR.y, t);
      h = lerp(hDeck, H, Math.min(1, t * 1.6));
    } else {
      const t = (cab.roofFront - z) / (cab.roofFront - cab.roofRear);
      railX = lerp(railF.x, railR.x, t);
      railY = roofY(z) - H;
      h = H;
    }
    return { z, beltX: Math.max(b.x, railX), beltY: Math.min(b.y, railY), railX, railY, h, bulge: cab.bulge };
  };

  // Height of the glasshouse's top surface (roof / windshield crown) at |x| for a cabin section
  const cabinTop = (c, x) => {
    const n = cab.roofRound;
    const ratio = Math.min(1, Math.abs(x) / Math.max(c.railX, 1e-4));
    const th = Math.acos(Math.pow(ratio, n / 2));
    return c.railY + c.h * Math.pow(Math.sin(th), 2 / n);
  };

  spec._layout = { spec, body, cabin, cabinTop, archR, belt: { cowl: bc, deck: bd }, rail: { front: railF, mid: railM, rear: railR, roofMid } };
  return spec._layout;
}

const BODY_LOWER_ROUND = 2.8;
const BODY_UPPER_ROUND = 3.2;

// Right half of a body cross-section: superelliptic lower corner (sill -> widest point), superelliptic upper corner
// (widest point -> top edge) and a parabolic crown. Specs may sharpen the corners (lowerRound / upperRound) and sample
// the upper corner more densely (upperSamples).
function bodyHalfProfile(s, detail, spec = {}) {
  const n1 = spec.lowerRound || BODY_LOWER_ROUND;
  const n2 = spec.upperRound || BODY_UPPER_ROUND;
  const right = [];
  const low = detail ? [0, 0.32, 0.64, 1] : [0, 1];
  const up = detail ? spec.upperSamples || [0.38, 0.72, 1] : [1];
  const top = detail ? [0.66, 0.33] : [0.5];
  for (const a of low) {
    const th = (a * Math.PI) / 2;
    const y = s.yS - (s.yS - s.yB) * Math.pow(Math.cos(th), 2 / n1);
    if (s.ySill !== undefined) {
      const u = Math.min(1, Math.max(0, (s.yS - y) / Math.max(s.yS - s.ySill, 1e-4)));
      right.push([s.xB + (s.W - s.xB) * Math.pow(Math.max(0, 1 - Math.pow(u, n1)), 1 / n1), y]);
    } else {
      right.push([s.xB + (s.W - s.xB) * Math.pow(Math.sin(th), 2 / n1), y]);
    }
  }
  for (const a of up) {
    const th = (a * Math.PI) / 2;
    right.push([s.xE + (s.W - s.xE) * Math.pow(Math.cos(th), 2 / n2), s.yS + (s.yE - s.yS) * Math.pow(Math.sin(th), 2 / n2)]);
  }
  for (const f of top) right.push([s.xE * f, s.yE + (s.yT - s.yE) * (1 - f * f)]);
  return right;
}

// Cars place their sections at the features (tips, nose & tail roundings, wheel arches, cowl & deck) and fill the gaps
// in between: finely over the hood & deck, coarsely along the doors, where the cabin hides the body's top. Other
// lofts (the bus) keep a regular step plus the feature stations.
function bodyStations(spec, detail) {
  const zs = [];
  const add = (z) => zs.push(Math.min(spec.zFront, Math.max(spec.zRear, z)));
  const cab = spec.cabin;
  const step = detail ? spec.stationStep || 0.28 : 0.75;
  if (!cab) {
    for (let z = spec.zRear; z < spec.zFront; z += step) add(z);
  }
  add(spec.zFront);
  add(spec.zRear);
  const noseLen = Math.max(...Object.values(spec.nose).map((v) => v[0]));
  const tailLen = Math.max(...Object.values(spec.tail).map((v) => v[0]));
  for (const u of detail ? [0, 0.3, 0.52, 0.7, 0.83, 0.92, 0.97, 0.993] : [0, 0.72]) {
    add(spec.zFront - noseLen * (1 - u));
    add(spec.zRear + tailLen * (1 - u));
  }
  const archR = spec.wheelRadius + spec.archGap;
  const k = detail ? 8 : 4;
  for (const axle of [spec.wheelZ, -spec.wheelZ]) {
    for (let i = 0; i <= k; i++) add(axle + archR * Math.cos((i / k) * Math.PI));
    if (!cab) {
      add(axle + archR + 0.006);
      add(axle - archR - 0.006);
    }
  }
  if (detail && cab) {
    add(cab.cowl);
    add(cab.deck);
  }
  zs.sort((a, b) => b - a);
  const eps = detail ? 0.004 : 0.04;
  const out = [];
  for (const z of zs) {
    if (!out.length || out[out.length - 1] - z > eps) out.push(z);
  }
  out[0] = spec.zFront;
  out[out.length - 1] = spec.zRear;
  if (!cab) return out;
  const filled = [out[0]];
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1];
    const b = out[i];
    const mid = (a + b) / 2;
    const gap = !detail ? (spec.proxyStep || 0.75) : mid < cab.cowl - 0.1 && mid > cab.deck + 0.1 ? 0.5 : (spec.stationStep || 0.27);
    const n = Math.ceil((a - b) / gap - 0.15);
    for (let j = 1; j < n; j++) filled.push(lerp(a, b, j / n));
    filled.push(b);
  }
  return filled;
}

// Optional raked nose & tail, spec.noseRake / tailRake = { length, y: [[height, setback], ...], plan }: every body
// vertex within `length` of the tip moves back by a setback that depends on its height (plus plan * x^2, which rounds
// the fascia in plan view), eased in quadratically, so the fascia slopes back from the bumper up to the hood and the
// tail tucks in under its lip instead of ending in vertical slabs. Returns (x, y, z) => z, or null (memoized).
function bodyRake(spec) {
  if (spec._rake !== undefined) return spec._rake;
  const ends = [[spec.noseRake, spec.zFront, 1], [spec.tailRake, spec.zRear, -1]]
    .filter(([rake]) => rake)
    .map(([rake, tip, dir]) => ({ tip, dir, length: rake.length, plan: rake.plan || 0, setback: smoothCurve(rake.y) }));
  spec._rake = ends.length
    ? (x, y, z) => {
      for (const e of ends) {
        const u = ((z - e.tip) * e.dir + e.length) / e.length;
        if (u > 0) return z - e.dir * (e.setback(y) + e.plan * x * x) * u * u;
      }
      return z;
    }
    : null;
  return spec._rake;
}

// z of a body's nose (front) or tail surface on the centreline at height y, for plates & badges mounted on the tips
function carTipZ(spec, y, front = true) {
  const rake = bodyRake(spec);
  const z = front ? spec.zFront : spec.zRear;
  return rake ? rake(0, y, z) : z;
}

// Right half of a glasshouse cross-section and its top point: belt, the side glass (bulged), the rail and the roof's rounding.
function cabinHalf(c, detail, roundness) {
  const right = [[c.beltX, c.beltY]];
  if (detail) {
    for (const s of [1 / 3, 2 / 3]) {
      right.push([lerp(c.beltX, c.railX, s) + c.bulge * 4 * s * (1 - s), lerp(c.beltY, c.railY, s)]);
    }
  }
  right.push([c.railX, c.railY]);
  for (const f of detail ? [0.2, 0.42, 0.68] : [0.5]) {
    const th = (f * Math.PI) / 2;
    right.push([c.railX * Math.pow(Math.cos(th), 2 / roundness), c.railY + c.h * Math.pow(Math.sin(th), 2 / roundness)]);
  }
  return { right, top: [0, c.railY + c.h], z: c.z };
}

function cabinStations(spec, detail) {
  const cab = spec.cabin;
  const zs = [];
  for (const t of detail ? [0, 0.1, 0.24, 0.42, 0.62, 0.82] : [0, 0.5]) zs.push(lerp(cab.cowl, cab.roofFront, t));
  for (const t of detail ? [0, 0.25, 0.5, 0.75] : [0, 0.5]) zs.push(lerp(cab.roofFront, cab.roofRear, t));
  for (const t of detail ? [1, 0.8, 0.6, 0.4, 0.22, 0.1, 0] : [1, 0.5, 0]) zs.push(lerp(cab.deck, cab.roofRear, t));
  return zs;
}

/** The glasshouse's sections from the cowl to the deck: [{ right: [[x, y]...], top: [0, y], z }]. Not for a van (see cargoSections). */
function cabinSections(spec, detail = 1) {
  const L = carLayout(spec);
  return cabinStations(spec, detail).map((z) => cabinHalf(L.cabin(z), detail, spec.cabin.roofRound));
}

/**
 * The delivery van's upper body (spec.cargo), in place of the glasshouse: sections from the cowl to the tail. spec.cabin
 * describes the cab alone (its roof ends at the B-pillar); behind the windscreen header the roof rises a little (spec.cargo.rise)
 * and runs flat over the cargo box, whose sides carry the door glass plane on up to the roof shoulder.
 */
function cargoSections(spec, detail = 1) {
  const L = carLayout(spec);
  const cab = spec.cabin;
  const cargo = spec.cargo;
  const rise = smoothCurve(cargo.rise);
  const fullRise = Math.max(...cargo.rise.map((p) => p[1]));
  const H = cab.roofEdge + cab.roofCrown;
  const rr = L.rail.rear;
  const bR = L.body(cab.roofRear);
  // Lean (dx / dy) of the door glass at the B-pillar, continued up the cargo sides
  const lean = (bR.xE - cab.inset - rr.x) / (rr.y - (bR.yE - 0.004));
  const n = cargo.roofRound;
  const section = (z) => {
    let c;
    if (z >= cab.roofRear) {
      c = L.cabin(z);
    } else {
      const s = L.body(z);
      const beltX = s.xE - cab.inset;
      const beltY = s.yE - 0.004;
      c = { beltX, beltY, railX: beltX - (rr.y - beltY) * lean, railY: rr.y, h: H, bulge: cab.bulge };
    }
    const up = z < cab.roofFront ? rise(z) : 0;
    // The roof's rounded shoulder grows from the cab roof's edge to the high roof's as the cap rises
    const hR = lerp(c.h, cargo.roofEdge, Math.min(1, up / fullRise));
    const top = c.railY + c.h + up;
    const sy = top - hR;
    const sx = c.railX - (sy - c.railY) * lean;
    const round = (f, x, y) => {
      const th = (f * Math.PI) / 2;
      return [x * Math.pow(Math.cos(th), 2 / n), y + hR * Math.pow(Math.sin(th), 2 / n)];
    };
    const right = [[c.beltX, c.beltY]];
    if (detail) {
      for (const t of [1 / 3, 2 / 3]) {
        right.push([lerp(c.beltX, c.railX, t) + c.bulge * 4 * t * (1 - t), lerp(c.beltY, c.railY, t)]);
      }
      right.push([c.railX, c.railY]);
      // Under the cab roof the shoulder vertex slides onto the roof's rounding instead of doubling the rail
      const k = Math.min(1, up / 0.05);
      const r0 = round(0.1, sx, sy);
      right.push([lerp(r0[0], sx, k), lerp(r0[1], sy, k)]);
    } else {
      right.push([sx, sy]);
    }
    for (const f of detail ? [0.2, 0.42, 0.68] : [0.5]) right.push(round(f, sx, sy));
    return { right, top: [0, top], z };
  };
  // Sections along the windscreen, at the rise curve's knots (the first one is the windscreen header) and on the tail's plan
  // rounding; the far proxy keeps the header, the end of the cap and the tail
  const zr = spec.zRear;
  const knots = cargo.rise.map((p) => p[0]).filter((z) => z > zr);
  const capEnd = cargo.rise.find((p) => p[1] === fullRise)[0];
  const zs = detail
    ? [...[0, 0.12, 0.3, 0.55, 0.8].map((t) => lerp(cab.cowl, cab.roofFront, t)), ...knots, zr + 0.045, zr + 0.015, zr]
    : [cab.cowl, cab.roofFront, lerp(cab.roofFront, capEnd, 0.4), capEnd, zr];
  return zs.map(section);
}

/** The body's sections from the nose to the tail: [{ right: [[x, y]...], top: [0, y], z }], before the rake (see bodyRake). */
function bodySections(spec, detail = 1) {
  const body = bodyProfile(spec);
  return bodyStations(spec, detail).map((z) => {
    const s = body(z);
    return { right: bodyHalfProfile(s, detail, spec), top: [0, s.yT], z };
  });
}

// Outward half-planes of a counter-clockwise polygon, each edge moved in by its margin
function polygonPlanes(points, margins) {
  const planes = [];
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    const len = Math.hypot(bx - ax, by - ay);
    const nx = (by - ay) / len;
    const ny = -(bx - ax) / len;
    planes.push([nx, ny, ax * nx + ay * ny - margins[i]]);
  }
  return planes;
}

/**
 * The outlines of a kind's glass, as the paint draws them on the glasshouse: `side` in side view [[z, y]...], `front` and `rear`
 * from above [[|x|, z]...] (the half on one side of the centreline), each with the `margins` its edges are moved in by (the
 * seals and pillars), `pillars` the z of the bars across the side glass. A van has no sloped rear glass (`rear` null) but
 * `rearWindows`, a pane in each rear door: [centre |x|, centre y, half-width, half-height] on the tail's wall.
 */
function glassOutlines(spec) {
  const L = carLayout(spec);
  const cab = spec.cabin;
  const bc = L.belt.cowl;
  const bd = L.belt.deck;
  const glassEnd = cab.glassEnd ?? cab.deck;
  const endY = L.body(glassEnd).yE - 0.004;
  const rf = L.rail.front;
  const rm = L.rail.mid;
  const rr = L.rail.rear;
  return {
    glassEnd,
    side: { points: [[cab.cowl, bc.y], [cab.roofFront, rf.y], [L.rail.roofMid, rm.y], [cab.roofRear, rr.y], [glassEnd, endY]], margins: [0.048, 0.028, 0.028, cab.glassEnd !== undefined ? 0.034 : 0.065, 0.02] },
    front: { points: [[-1, cab.cowl], [-1, cab.roofFront], [rf.x, cab.roofFront], [bc.x, cab.cowl]], margins: [0, 0.042, 0.058, 0.048] },
    rear: spec.cargo ? null : { points: [[-1, cab.roofRear], [-1, cab.deck], [bd.x, cab.deck], [rr.x, cab.roofRear]], margins: [0, 0.045, 0.062, 0.048] },
    rearWindows: spec.rearWindows ?? null,
    pillars: cab.pillars.filter((z) => z < cab.cowl && z > glassEnd)
  };
}

/**
 * The box a kind's drawn body fills, in the car's own frame: `front` and `rear` (z of the nose and the tail), `halfWidth` (the
 * widest section, without the mirrors), `top` (the roof, without rails), `bottom` (the sill). For the tests and the README.
 */
function extents(spec) {
  const rake = bodyRake(spec);
  let front = -Infinity;
  let rear = Infinity;
  let halfWidth = 0;
  let top = 0;
  let bottom = Infinity;
  const take = (sections, raked) => {
    for (const { right, top: [, ty], z } of sections) {
      for (const [x, y] of [...right, [0, ty]]) {
        const pz = raked && rake ? rake(x, y, z) : z;
        front = Math.max(front, pz);
        rear = Math.min(rear, pz);
        halfWidth = Math.max(halfWidth, x);
        top = Math.max(top, y);
        bottom = Math.min(bottom, y);
      }
    }
  };
  take(bodySections(spec, 1), true);
  take(spec.cargo ? cargoSections(spec, 1) : cabinSections(spec, 1), false);
  return { front, rear, halfWidth, top, bottom };
}

/** Where a kind's four wheels stand: [{ x, y, z, radius }], y the hub's height (the tyre touches y = 0). */
const wheelCentres = (spec) => [-1, 1].flatMap((side) => [spec.wheelZ, -spec.wheelZ].map((z) => ({ x: side * spec.wheelX, y: spec.wheelRadius, z, radius: spec.wheelRadius })));

export {
  lerp, smoothCurve, bodyProfile, carLayout, bodyRake, carTipZ, bodySections, cabinSections, cargoSections, polygonPlanes, glassOutlines,
  extents, wheelCentres
};
