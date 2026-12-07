// adventtree.js — #1422: where the Christmas tree's decorations sit. Pure numbers, no three.js and no RNG of its own
// (#439): the caller hands in a seeded generator, so the same tree is drawn on every load and device. game.js turns
// these placements into two InstancedMeshes (baubles, lights), the star and the ring of gift boxes.

// h/r: the crown, standing on a trunk trunkH tall and trunkR wide; boxR: the ring the gift boxes stand on;
// solid: the square collider around the trunk (the car may drive under the lower branches)
export const TREE = { h: 18, r: 3.5, trunkR: 0.6, trunkH: 2, baubles: 120, lights: 160, boxes: 6, boxR: 4, solid: 2.6 };

const INSET = 0.98;      // a hair inside the cone's skin, so no bauble floats off the branches
const FOOT = 0.5;        // the lowest decorated height above the trunk's top
const TIP = 1;           // how far below the tip the decoration stops

// the cone's radius at a world height y (0 at the tip, r where the crown meets the trunk)
const radiusAt = (y, cfg) => cfg.r * (1 - (y - cfg.trunkH) / cfg.h);

// n points on the cone's skin. The height is drawn as 1 - sqrt(u) so the wide foot gets its share of the
// decorations instead of them crowding the tip, where there is almost no surface.
export function conePoints(n, cfg, rng) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const y = cfg.trunkH + FOOT + (1 - Math.sqrt(rng())) * (cfg.h - FOOT - TIP);
    const a = rng() * Math.PI * 2, r = radiusAt(y, cfg) * INSET;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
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
