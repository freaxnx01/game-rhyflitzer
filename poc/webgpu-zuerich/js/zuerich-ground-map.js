// #2445 (part 4/5 of #2439): where a ground point samples its tile's baked aerial colour. Pure arithmetic, so
// node tests cover it without three.js: the tile UV (texel centres on the box edges, as the bake writes them: the
// pitch is 500 / 511 m, so the first and last texel centres sit on the edges and two neighbours sample the same
// spot), the box weight (a road may run past its own tile -- #2445 A4: 131 of 39,525 road points lie outside theirs
// by up to 202 m, and a fract() there would show them the far side of the tile), the coarse UV over the frame and
// the coarse weight (the bake leaves a tile without imagery black, so a tile without gnd keeps today's colour).
import { threeLib } from './zuerich-tile-fade.js';

export const MAP_PX = 512;        // texels per tile edge, as the bake writes it (index.ground.px)
export const TILE_SIZE = 500;     // metres per tile edge
export const BOX_FADE_M = 4;      // metres over which the aerial colour fades out past the tile's box

const clamp01 = (t) => Math.min(1, Math.max(0, t));

/**
 * The colour map texel a world point samples: `t = clamp((p - origin) / size, 0, 1)` per axis, mapped onto the
 * texel centres `(0.5 + 511 t) / 512`. `origin` is the tile's own corner { x, z }; v grows with z (the bake's row 0
 * is the north edge, the smallest z). Outside the box the clamp holds the edge texel: a road running past its tile
 * samples its own tile's edge, never the far side.
 */
export function tileUv(x, z, origin, size = TILE_SIZE) {
  const t = clamp01((x - origin.x) / size);
  const s = clamp01((z - origin.z) / size);
  return { u: (0.5 + (MAP_PX - 1) * t) / MAP_PX, v: (0.5 + (MAP_PX - 1) * s) / MAP_PX };
}

// The share of one axis' colour that survives `fade` metres past the box: 1 inside (an edge included -- the skirts
// hang from it), 0 at `fade` metres out.
const axisWeight = (p, o, size, fade) => {
  const outside = Math.max(o - p, p - (o + size), 0);
  return clamp01(1 - outside / fade);
};

/** 1 inside the tile's box, fading to 0 over {@link BOX_FADE_M} metres outside it, per axis multiplied. */
export function boxWeight(x, z, origin, size = TILE_SIZE, fade = BOX_FADE_M) {
  return axisWeight(x, origin.x, size, fade) * axisWeight(z, origin.z, size, fade);
}

/**
 * The frame's coarse map UV: `(p - frame origin) / frame size`, plain, without the half texel the tile maps need --
 * the coarse map is cell-averaged (64 px per 500 m tile), so its cells fill their area rather than sit on centres.
 */
export function coarseUv(x, z, frame) {
  return {
    u: (x - frame.x0) / (frame.x1 - frame.x0),
    v: (z - frame.z0) / (frame.z1 - frame.z0)
  };
}

/** Whether a coarse tile's entry baked a map: 0 keeps today's vertex colours, so a black bake does not show. */
export const coarseWeight = (entry) => (entry && entry.gnd ? 1 : 0);

/**
 * The tile's cell as its box origin, in TSL: the `tileCell` attribute every tile geometry carries, decoded with the
 * grid's `cols` (see cellToIJ, zuerich-tile-fade.js: the interpolated cell reaches the fragment a hair under the
 * integer, so the row is floor((cell + 0.5) / cols)).
 */
export function tileOriginNode(grid, lib = threeLib) {
  const { attribute, floor, float } = lib.tsl;
  const cell = attribute('tileCell', 'float');
  const j = floor(cell.add(0.5).div(grid.cols));
  const i = cell.sub(j.mul(grid.cols));
  return { x: float(grid.x0).add(i.mul(grid.size)), z: float(grid.z0).add(j.mul(grid.size)) };
}

/** {@link tileUv} in TSL, from `positionWorld.xz` and the `tileCell` attribute. */
export function tileUvNode(grid, lib = threeLib) {
  const { positionWorld, vec2, clamp } = lib.tsl;
  const origin = tileOriginNode(grid, lib);
  const t = clamp(vec2(positionWorld.x, positionWorld.z)
    .sub(vec2(origin.x, origin.z)).div(grid.size), 0, 1);
  return t.mul(MAP_PX - 1).add(0.5).div(MAP_PX);
}

/** {@link boxWeight} in TSL: 1 inside the tile's box, fading out over {@link BOX_FADE_M} metres. */
export function boxWeightNode(grid, lib = threeLib) {
  const { positionWorld, max, clamp, float } = lib.tsl;
  const origin = tileOriginNode(grid, lib);
  const outsideX = max(max(origin.x.sub(positionWorld.x), positionWorld.x.sub(origin.x.add(grid.size))), 0);
  const outsideZ = max(max(origin.z.sub(positionWorld.z), positionWorld.z.sub(origin.z.add(grid.size))), 0);
  const fade = (outside) => clamp(float(1).sub(outside.div(BOX_FADE_M)), 0, 1);
  return fade(outsideX).mul(fade(outsideZ));
}

/** {@link coarseUv} in TSL, over the frame `index.json` carries. */
export function coarseUvNode(frame, lib = threeLib) {
  const { positionWorld, vec2 } = lib.tsl;
  return vec2(positionWorld.x.sub(frame.x0), positionWorld.z.sub(frame.z0))
    .div(vec2(frame.x1 - frame.x0, frame.z1 - frame.z0));
}