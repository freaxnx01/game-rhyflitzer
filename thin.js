// thin.js (#2203): a pure position-hash thinning for the light graphics profile. No DOM, so node --test imports it.
// It hashes a position (rounded to 1/16 m, so float noise never flips the result) to [0, 1) and keeps the item
// below `keep`. It consumes no random numbers, so the shared `rnd`/`rng` stream is untouched, the result does not
// depend on iteration order, and every light load and every light multiplayer peer gets the same kept set.
export function unitHash(x, z, salt = 0) {
  let h = Math.imul(Math.round(x * 16) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 16) | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const keepAt = (x, z, keep, salt) => keep >= 1 || unitHash(x, z, salt) < keep;

export const thinList = (list, keep, salt, xz = (t) => [t[0], t[1]]) =>
  keep >= 1 ? list : list.filter((t) => { const [x, z] = xz(t); return keepAt(x, z, keep, salt); });

export const THIN_SALT = Object.freeze({ forestEdge: 11, forestFill: 12, single: 13, prop: 14 });
