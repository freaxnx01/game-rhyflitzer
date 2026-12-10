// adventtree.js — #1422: where the Christmas tree's decorations sit. Pure numbers, no three.js and no RNG of its own
// (#439): the caller hands in a seeded generator, so the same tree is drawn on every load and device. game.js turns
// these placements into two InstancedMeshes (baubles, lights), the star and the ring of gift boxes.
// #1726: a 30 m tree in five stacked tiers (tieredCone draws them), the lights as one garland helix wound
// garlandTurns times around the crown, and big decorations: BAUBLE_R balls, a 3 m star, 8 gift boxes.

// h/r: the crown, standing on a trunk trunkH tall and trunkR wide; boxR: the ring the gift boxes stand on;
// solid: the square collider around the trunk (the car may drive under the lower branches);
// tiers: [radius, baseY, height] per tier in units of r and h, stacked with overlap; segments: the crown's skin
export const TREE = { h: 30, r: 6, trunkR: 1, trunkH: 3, baubles: 200, lights: 420, boxes: 8, boxR: 7, solid: 3,
  tiers: [[1, 0, 0.34], [0.84, 0.2, 0.32], [0.66, 0.4, 0.3], [0.46, 0.6, 0.28], [0.26, 0.8, 0.2]], segments: 14, garlandTurns: 7 };

export const BAUBLE_R = 0.8;   // a bauble's radius: big enough to read as a decoration from the road
export const LIGHT_R = 0.28;   // one garland bulb's radius

const INSET = 0.98;      // a hair inside the crown's skin, so no bauble floats off the branches
const FOOT = 0.5;        // the lowest decorated height above the trunk's top
const TIP = 1;           // how far below the tip the decoration stops

// the crown's outer radius at a world height y: the widest of the stacked tiers there (0 above the tip)
export function crownRadiusAt(y, cfg = TREE) {
  const u = (y - cfg.trunkH) / cfg.h; let best = 0;
  for (const [r, y0, h] of cfg.tiers) if (u >= y0 && u <= y0 + h) best = Math.max(best, cfg.r * r * (1 - (u - y0) / h));
  return best;
}

// n points on the crown's skin. The height is drawn as 1 - sqrt(u) so the wide foot gets its share of the
// decorations instead of them crowding the tip, where there is almost no surface.
export function conePoints(n, cfg, rng) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const y = cfg.trunkH + FOOT + (1 - Math.sqrt(rng())) * (cfg.h - FOOT - TIP);
    const a = rng() * Math.PI * 2, r = crownRadiusAt(y, cfg) * INSET;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}

// n lights on one helix from the foot to the tip, garlandTurns turns, each bulb half outside the skin -- a string, not a scatter
export function garlandPoints(n, cfg = TREE) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n, y = cfg.trunkH + FOOT + t * (cfg.h - FOOT - TIP), a = t * cfg.garlandTurns * Math.PI * 2, rad = crownRadiusAt(y, cfg) * INSET + LIGHT_R;
    return [Math.cos(a) * rad, y, Math.sin(a) * rad];
  });
}

export const STAR = { outer: 1.2, inner: 0.5, points: 5 };

// the flat five-point star on the tip, as a closed outline: outer and inner radius alternating
export function starShape(cfg = STAR) {
  const out = [];
  for (let i = 0; i < cfg.points * 2; i++) {
    const r = i % 2 ? cfg.inner : cfg.outer, a = i / (cfg.points * 2) * Math.PI * 2 + Math.PI / 2;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

// the gift boxes under the tree, evenly around the trunk, each turned to face outwards
export function boxRing(cfg = TREE) {
  return Array.from({ length: cfg.boxes }, (_, i) => {
    const a = i / cfg.boxes * Math.PI * 2;
    return { x: Math.cos(a) * cfg.boxR, z: Math.sin(a) * cfg.boxR, rot: -a };
  });
}
