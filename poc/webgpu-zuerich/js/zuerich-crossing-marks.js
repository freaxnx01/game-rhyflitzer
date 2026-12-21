// PoC Zürich (#1902): the stripes of a zebra crossing and the index over the baked crossings. The stripes follow
// the OSM crossing node and its baked axis, not the tile polyline (the tiler simplifies ways, up to about 1 m off),
// and a crossing belongs to the tile holding its centre, so one on a tile edge is drawn once. Pure: no three.js, no
// DOM, so node --test can load it.
export const STRIPE = Object.freeze({
  width: 0.5,     // m a stripe is across the road
  gap: 0.5,       // m between two stripes
  length: 3.0,    // m a stripe runs along the road
  margin: 0.3     // m kept clear at either carriageway edge
});

/**
 * The stripes of one crossing `({ x, z, deg, width })`, as rectangles of four corners wound to face up: each 0.5 m
 * across, 3.0 m long along the road axis `deg`, the band centred on (x, z) and spread over the road width minus
 * 0.6 m (a 0.3 m margin each side). A road too narrow for one stripe gets none.
 */
export function crossingStripes({ x, z, deg, width }) {
  const rad = (deg * Math.PI) / 180;
  const axis = [Math.cos(rad), Math.sin(rad)];
  const lateral = [-Math.sin(rad), Math.cos(rad)];
  const step = STRIPE.width + STRIPE.gap;
  const count = Math.floor((width - 2 * STRIPE.margin) / step);
  const band = count * STRIPE.width + (count - 1) * STRIPE.gap;
  const corner = (along, off) => [x + axis[0] * along + lateral[0] * off, z + axis[1] * along + lateral[1] * off];
  const halfAlong = STRIPE.length / 2;
  const halfAcross = STRIPE.width / 2;
  const stripes = [];
  for (let k = 0; k < count; k++) {
    const lat = -band / 2 + halfAcross + k * step;
    stripes.push([corner(-halfAlong, lat - halfAcross), corner(-halfAlong, lat + halfAcross),
      corner(halfAlong, lat + halfAcross), corner(halfAlong, lat - halfAcross)]);
  }
  return stripes;
}

/**
 * The baked crossings (`[[x, z, deg, width, kind], ...]`, data/crossings.json CRX1) as an index. `inBox(box)` answers
 * the crossings whose centre lies in the half-open box `[x0, x1) x [z0, z1)` (like tileOf): the tile holding the
 * centre draws them, so no crossing is drawn twice over two touching boxes. An empty index answers nothing.
 */
export function createCrossingIndex(crossings = []) {
  return {
    crossings,
    inBox(box) {
      return crossings.filter(([x, z]) => x >= box.x0 && x < box.x1 && z >= box.z0 && z < box.z1);
    }
  };
}
