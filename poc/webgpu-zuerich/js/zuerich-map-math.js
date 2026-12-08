// #1493: the Zürich PoC's map transform. Pure: no three.js, no DOM.
// North is up. World z grows to the south (the lake at z ~ +1100, the station at z ~ -590), so z maps straight to
// canvas y and x to canvas x. A box is { x0, x1, z0, z1 } in world metres.

/** World (x, z) to canvas pixels for a square box drawn at `size` px. */
export function worldToMap(x, z, box, size) {
  return { x: (x - box.x0) / (box.x1 - box.x0) * size, y: (z - box.z0) / (box.z1 - box.z0) * size };
}

export function mapToWorld(px, py, box, size) {
  return { x: box.x0 + px / size * (box.x1 - box.x0), z: box.z0 + py / size * (box.z1 - box.z0) };
}

/** The square window of `span` metres centred on the car. */
export function miniView(car, span) {
  const half = span / 2;
  return { x0: car.x - half, x1: car.x + half, z0: car.z - half, z1: car.z + half };
}

/** The part of the static layer (the whole `slice` drawn at `size` px) that shows `view`. Outside the slice it is clipped by the caller. */
export function blitRect(view, slice, size) {
  const a = worldToMap(view.x0, view.z0, slice, size);
  const b = worldToMap(view.x1, view.z1, slice, size);
  return { sx: a.x, sy: a.y, sw: b.x - a.x, sh: b.y - a.y };
}

/** The car arrow's three corners (tip first) at a canvas point; th in the game's convention, forward = (cos th, sin th) on (x, z). */
export function arrowPoints(px, py, th, size) {
  const corner = (angle, length) => ({ x: px + Math.cos(th + angle) * length, y: py + Math.sin(th + angle) * length });
  return [corner(0, size), corner(2.5, size * 0.75), corner(-2.5, size * 0.75)];
}

/** Compass bearing in degrees for a heading th (game convention): 0 = north (-z), 90 = east (+x). */
export function bearingDeg(th) {
  return ((Math.atan2(Math.cos(th), -Math.sin(th)) * 180) / Math.PI + 360) % 360;
}

const BIG_HEIGHT_SHARE = 0.8;   // the M map's share of the viewport height

/**
 * How a map canvas lies in a viewport of vw x vh CSS px (#1531). 'big' (the M map) is a square of 80 % of the height;
 * 'full' (Tab held) fills the whole viewport and the square slice is fitted into it, centred. `ox`, `oy` is where the
 * slice's top left corner sits in the canvas.
 */
export function mapLayout(mode, vw, vh) {
  const width = Math.max(1, Math.round(vw));
  const height = Math.max(1, Math.round(vh));
  if (mode === 'big') {
    const side = Math.max(1, Math.round(height * BIG_HEIGHT_SHARE));
    return { width: side, height: side, side, ox: 0, oy: 0 };
  }
  const side = Math.min(width, height);
  return { width, height, side, ox: Math.round((width - side) / 2), oy: Math.round((height - side) / 2) };
}

/** The world point under a canvas pixel of a map laid out by `mapLayout`, or null outside the slice's square. */
export function canvasToWorld(px, py, layout, slice) {
  const x = px - layout.ox;
  const y = py - layout.oy;
  if (x < 0 || y < 0 || x > layout.side || y > layout.side) return null;
  return mapToWorld(x, y, slice, layout.side);
}
