// #2787: the outlines the Zürich PoC's traffic cars are built from -- pure arrays (no three.js, no DOM), so node tests read them and
// zuerich-car-mesh.js only extrudes them. A car's frame: +x forward, +y up, +z the right-hand side, x = 0 the middle of the length,
// y = 0 the road. Every kind is a lower body (full width: the shoulders, the bonnet, the boot), a narrower cabin on it and a band
// of glass on the cabin; wheels sit in arches cut into the lower body's underside. No brand's shape, no marks: a generic European
// hatchback, saloon, estate, SUV, van and small city car, 130 to 200 triangles each.
import { KINDS } from './zuerich-car-kinds.js';

const GROUND_CLEARANCE = 0.2;   // m: the underside of the body
const CABIN_INSET = 0.88;       // cabin width / body width (the tumblehome)

// Where the cabin stands, as fractions of the length from the rear: rear window base, roof rear, roof front, windscreen base.
const CABIN = Object.freeze({
  city: { rw: 0.1, rr: 0.22, rf: 0.55, ws: 0.69, deck: 0.58, hood: 0.5 },
  hatch: { rw: 0.07, rr: 0.21, rf: 0.55, ws: 0.7, deck: 0.58, hood: 0.52 },
  sedan: { rw: 0.2, rr: 0.32, rf: 0.58, ws: 0.72, deck: 0.58, hood: 0.52 },
  wagon: { rw: 0.02, rr: 0.07, rf: 0.57, ws: 0.72, deck: 0.62, hood: 0.52 },
  suv: { rw: 0.03, rr: 0.1, rf: 0.58, ws: 0.72, deck: 0.63, hood: 0.56 },
  van: { rw: 0.01, rr: 0.03, rf: 0.72, ws: 0.82, deck: 0.62, hood: 0.6 }
});

/** The lower body's side outline [[x, y]...] of a kind, a closed polygon with the wheel arches cut into its underside. */
export function lowerOutline(spec) {
  const c = CABIN[spec.id];
  const L = spec.len;
  const H = spec.hgt;
  const x0 = -L / 2;
  const at = (f) => x0 + L * f;
  const deckY = c.deck * H;
  const hoodY = c.hood * H;
  const yb = GROUND_CLEARANCE;
  const arch = spec.wheel + 0.07;
  const frontAxle = spec.wheelBase / 2;
  const rearAxle = -spec.wheelBase / 2;
  const pts = [[x0, yb + 0.06], [x0, deckY - 0.05], [x0 + 0.1, deckY], [at(c.ws) - 0.05, deckY], [at(c.ws) + 0.28, hoodY],
    [L / 2 - 0.42, hoodY - 0.03], [L / 2 - 0.08, hoodY - 0.12], [L / 2, hoodY - 0.3], [L / 2, yb + 0.1], [L / 2 - 0.2, yb]];
  const arcPoints = (cx) => {   // from the front edge to the rear edge of an arch, over the top
    const out = [];
    for (let k = 0; k <= 6; k++) {
      const a = Math.PI * (k / 6);   // 0 (front edge) .. pi (rear edge)
      out.push([cx + Math.cos(a) * arch, spec.wheel + Math.sin(a) * arch * 0.92]);
    }
    return out;
  };
  const arcs = [...arcPoints(frontAxle), ...arcPoints(rearAxle)].map(([x, y]) => [x, Math.max(y, yb)]);
  return [...pts, ...arcs, [x0 + 0.2, yb]];
}

/** The cabin's side outline: rear window base, roof rear, roof front, windscreen base, closed along the underside. */
export function cabinOutline(spec) {
  const c = CABIN[spec.id];
  const L = spec.len;
  const H = spec.hgt;
  const x0 = -L / 2;
  const at = (f) => x0 + L * f;
  const deckY = c.deck * H;
  const hoodY = c.hood * H;
  return [[at(c.rw), deckY - 0.06], [at(c.rr), H], [at(c.rf), H], [at(c.ws), hoodY], [at(c.ws), hoodY - 0.06]];
}

/**
 * The glass: a polygon on each side of the cabin (`side`, in the cabin's x-y plane) and the windscreen and rear window as quads
 * (`screens`, four [x, y, z] corners each, z the half width). All inset a little from the cabin's edges.
 */
export function glassOutlines(spec) {
  const c = CABIN[spec.id];
  const L = spec.len;
  const H = spec.hgt;
  const x0 = -L / 2;
  const at = (f) => x0 + L * f;
  const deckY = c.deck * H;
  const hoodY = c.hood * H;
  const sill = deckY + 0.04;
  const top = H - 0.1;
  const lerp = (a, b, t) => a + (b - a) * t;
  const rearSlope = (y) => lerp(at(c.rw), at(c.rr), (y - (deckY - 0.06)) / (H - (deckY - 0.06)));
  const frontSlope = (y) => lerp(at(c.ws), at(c.rf), (y - hoodY) / (H - hoodY));
  const side = [[rearSlope(sill) + 0.1, sill], [rearSlope(top) + 0.08, top], [frontSlope(top) - 0.08, top], [frontSlope(sill) - 0.12, sill]];
  const half = (spec.wid * CABIN_INSET) / 2;
  const screens = [
    [[frontSlope(hoodY + 0.08), hoodY + 0.08, -half * 0.86], [frontSlope(top), top, -half * 0.86], [frontSlope(top), top, half * 0.86], [frontSlope(hoodY + 0.08), hoodY + 0.08, half * 0.86]],
    [[rearSlope(sill + 0.02), sill + 0.02, half * 0.86], [rearSlope(top), top, half * 0.86], [rearSlope(top), top, -half * 0.86], [rearSlope(sill + 0.02), sill + 0.02, -half * 0.86]]
  ];
  return { side, screens, half };
}

/** Where the lamps sit on a kind: `[[x, y, z, role]]`, role 'tail' | 'head' | 'indRear' | 'indFront'. Pairs, one on each side (z < 0 the left, z > 0 the right-hand side). */
export function lampSlots(spec) {
  const c = CABIN[spec.id];
  const H = spec.hgt;
  const deckY = c.deck * H;
  const hoodY = c.hood * H;
  const half = spec.wid / 2 - 0.26;
  const slots = [];
  for (const side of [-1, 1]) {
    slots.push([-spec.len / 2 - 0.005, deckY - 0.16, side * half, 'tail']);
    slots.push([spec.len / 2 + 0.005, hoodY - 0.2, side * half, 'head']);
    slots.push([-spec.len / 2 - 0.005, deckY - 0.3, side * (half + 0.13), 'indRear']);
    slots.push([spec.len / 2 + 0.005, hoodY - 0.32, side * (half + 0.13), 'indFront']);
  }
  return slots;
}

export { CABIN, CABIN_INSET, GROUND_CLEARANCE, KINDS };
