// #2140: the Rhine aircraft carrier -- pure deck frame, hit boxes, hook, arrestor wires and catapult math (no DOM, no three.js)
export const CARRIER = { x: 850, z: -524.5, th: 0, len: 267, deckW: 33, beam: 45, deckAbove: 16, water: 5.5, wires: [40, 52, 64, 76], wireHalf: 12,
  hookBack: 6, catchHead: 0.35, hookReach: 1500, hookAgl: 150, island: { along: 150, cross: 14, hl: 25, hw: 5, h: 22 },
  parked: [{ along: 200, cross: 8 }, { along: 222, cross: 8 }, { along: 244, cross: 8 }], cat: { along: 170, cross: -6, stroke: 90, over: 1.15 } };

const PARKED = { hw: 3, hd: 3, top: 4 };   // a parked jet: about 6 x 6 m, 4 m over the deck
const wrap = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a <= 0) a += 2 * Math.PI; return a - Math.PI; };   // into (-PI, PI]

// the deck frame: along from the stern towards the bow, cross to starboard (+z when th = 0, z south)
export function deckFrame(x, z, c = CARRIER) {
  const dx = x - c.x, dz = z - c.z, co = Math.cos(c.th), si = Math.sin(c.th);
  return { along: dx * co + dz * si + c.len / 2, cross: -dx * si + dz * co };
}

export function deckPoint(along, cross, c = CARRIER) {
  const a = along - c.len / 2, co = Math.cos(c.th), si = Math.sin(c.th);
  return { x: c.x + a * co - cross * si, z: c.z + a * si + cross * co };
}

export function onDeck(x, z, c = CARRIER) {
  const f = deckFrame(x, z, c);
  return f.along >= 0 && f.along <= c.len && Math.abs(f.cross) <= c.deckW / 2;
}

export const deckY = (water = CARRIER.water, c = CARRIER) => water + c.deckAbove;

// planeHitBox's format { x, z, hw, hd, c, s, h }, h the absolute top y; the hull uses the deck footprint (len x deckW)
export function carrierBoxes(water = CARRIER.water, c = CARRIER) {
  const dy = deckY(water, c), co = Math.cos(c.th), si = Math.sin(c.th);
  const box = (along, cross, hw, hd, h) => ({ ...deckPoint(along, cross, c), hw, hd, c: co, s: si, h, carrier: true });
  const isl = c.island;
  return [box(c.len / 2, 0, c.len / 2, c.deckW / 2, dy - 0.5), box(isl.along, isl.cross, isl.hl, isl.hw, dy + isl.h),
    ...c.parked.map((p) => box(p.along, p.cross, PARKED.hw, PARKED.hd, dy + PARKED.top))];
}

// the hook is out when the plane is within reach of the carrier and low enough
export function hookDown(s, c = CARRIER) {
  return Math.hypot(s.x - c.x, s.z - c.z) <= c.hookReach && s.y - deckY(c.water, c) < c.hookAgl;
}

// index of the first wire the hook crossed between prev and s, else null (also once it has passed every wire)
export function wireCaught(prev, s, c = CARRIER) {
  if (!s.ground || !onDeck(s.x, s.z, c)) return null;
  const f = deckFrame(s.x, s.z, c);
  if (Math.abs(f.cross) > c.wireHalf || Math.abs(wrap(s.th - c.th)) > c.catchHead) return null;
  const a1 = f.along - c.hookBack, a0 = deckFrame(prev.x, prev.z, c).along - c.hookBack, lo = Math.min(a0, a1), hi = Math.max(a0, a1);
  const i = c.wires.findIndex((w) => w >= lo && w <= hi);
  return i < 0 ? null : i;
}

// a constant push that takes the plane to vLiftAuto * over within the stroke
export const catapultAccel = (cfg, c = CARRIER) => (cfg.vLiftAuto * c.cat.over) ** 2 / (2 * c.cat.stroke);

export const catapultStart = (c = CARRIER) => ({ ...deckPoint(c.cat.along, c.cat.cross, c), th: c.th });
