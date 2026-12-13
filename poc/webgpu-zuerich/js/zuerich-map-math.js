// #1493: the Zürich PoC's map transform. Pure: no three.js, no DOM.
// North is up. World z grows to the south (the lake at z ~ +1100, the station at z ~ -590), so z maps straight to
// canvas y and x to canvas x. A box is { x0, x1, z0, z1 } in world metres.

/** World (x, z) to canvas pixels; `layout` = { box, w, h }: the world box drawn w x h px. */
export function worldToMap(x, z, { box, w, h }) {
  return { x: (x - box.x0) / (box.x1 - box.x0) * w, y: (z - box.z0) / (box.z1 - box.z0) * h };
}

export function mapToWorld(px, py, { box, w, h }) {
  return { x: box.x0 + px / w * (box.x1 - box.x0), z: box.z0 + py / h * (box.z1 - box.z0) };
}

/** The square window of `span` metres centred on the car. */
export function miniView(car, span) {
  const half = span / 2;
  return { x0: car.x - half, x1: car.x + half, z0: car.z - half, z1: car.z + half };
}

/** The part of the static layer (`layout`: its whole box drawn w x h px) that shows `view`. Outside the box it is clipped by the caller. */
export function blitRect(view, layout) {
  const a = worldToMap(view.x0, view.z0, layout);
  const b = worldToMap(view.x1, view.z1, layout);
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

/** The largest w x h of the given aspect (width / height) inside maxW x maxH. */
function fitAspect(maxW, maxH, aspect) {
  const mapH = Math.min(maxH, maxW / aspect);
  return { mapW: Math.max(1, Math.round(mapH * aspect)), mapH: Math.max(1, Math.round(mapH)) };
}

/**
 * How a map canvas lies in a viewport of vw x vh CSS px (#1531). `aspect` is the frame's width / height (#1551: not square).
 * 'big' (the M map) is the frame fitted into 80 % of the height; 'full' (Tab held) fills the whole viewport and the frame is
 * fitted into it, centred. `ox`, `oy` is where the map's top left corner sits in the canvas, `mapW` x `mapH` its size.
 */
export function mapLayout(mode, vw, vh, aspect) {
  const width = Math.max(1, Math.round(vw));
  const height = Math.max(1, Math.round(vh));
  if (mode === 'big') {
    const { mapW, mapH } = fitAspect(width, Math.round(height * BIG_HEIGHT_SHARE), aspect);
    return { width: mapW, height: mapH, mapW, mapH, ox: 0, oy: 0 };
  }
  const { mapW, mapH } = fitAspect(width, height, aspect);
  return { width, height, mapW, mapH, ox: Math.round((width - mapW) / 2), oy: Math.round((height - mapH) / 2) };
}

/** The world point under a canvas pixel of a map laid out by `mapLayout`, or null outside the map. `layout` gives the world box. */
export function canvasToWorld(px, py, placed, { box }) {
  const x = px - placed.ox;
  const y = py - placed.oy;
  if (x < 0 || y < 0 || x > placed.mapW || y > placed.mapH) return null;
  return mapToWorld(x, y, { box, w: placed.mapW, h: placed.mapH });
}

/**
 * The minimap's rolling static layer: `span` metres square, centred where it was last painted. The window the minimap shows
 * (400 m) stays inside it while the car is within `recentre` metres of the centre; past that it is painted again.
 */
export function rollingLayer({ span, recentre }) {
  let centre = null;
  return {
    span,
    get centre() {
      return centre;
    },
    get box() {
      return centre && miniView(centre, span);
    },
    needsRecentre: (car) => centre === null || Math.hypot(car.x - centre.x, car.z - centre.z) >= recentre,
    recentre(car) {
      centre = { x: car.x, z: car.z };
    }
  };
}

/** #1797: the big map zooms in up to this factor over the whole frame. */
export const MAP_ZOOM_MAX = 8;

/** The zoom factor one wheel event gives: `deltaY` < 0 (wheel up) zooms in. Symmetric, so up then down returns. */
export const wheelZoomFactor = (deltaY) => Math.exp(-Math.max(-300, Math.min(300, deltaY)) * 0.0015);

/**
 * The part of the frame the big map shows after zooming `current` by `factor` (> 1 in) around the world point `anchor`, which
 * stays under the pointer. Keeps the frame's aspect, never shows more than `frame` and never less than frame / MAP_ZOOM_MAX.
 */
export function zoomBoxAt(current, frame, anchor, factor) {
  const frameW = frame.x1 - frame.x0;
  const frameH = frame.z1 - frame.z0;
  const width = Math.max(frameW / MAP_ZOOM_MAX, Math.min(frameW, (current.x1 - current.x0) / factor));
  const height = width / frameW * frameH;
  const fx = (anchor.x - current.x0) / (current.x1 - current.x0);
  const fz = (anchor.z - current.z0) / (current.z1 - current.z0);
  const x0 = Math.max(frame.x0, Math.min(frame.x1 - width, anchor.x - fx * width));
  const z0 = Math.max(frame.z0, Math.min(frame.z1 - height, anchor.z - fz * height));
  return { x0, x1: x0 + width, z0, z1: z0 + height };
}

/** #1987: a press of the big map that moves less than this many CSS px is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 4;

/** #1987: whether a press that has moved (dx, dy) CSS px since it went down is a drag. */
export const isDrag = (dx, dy) => Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;

/**
 * #1987: the box `start` moved so the map follows a pointer dragged (dx, dy) CSS px over a map of mapW x mapH CSS px
 * (dragging right shows what lies further west). Keeps the size and stays inside `frame`.
 */
export function panBox(start, frame, dx, dy, mapW, mapH) {
  const width = start.x1 - start.x0;
  const height = start.z1 - start.z0;
  const x0 = Math.max(frame.x0, Math.min(frame.x1 - width, start.x0 - dx / mapW * width));
  const z0 = Math.max(frame.z0, Math.min(frame.z1 - height, start.z0 - dy / mapH * height));
  return { x0, x1: x0 + width, z0, z1: z0 + height };
}

/** #1987: a double-click beams only when neither of its two presses was a drag; `presses` says per press whether it dragged, newest last. */
export const beamAllowed = (presses) => presses.slice(-2).every((dragged) => !dragged);

/** #1987: the sharp layer covers the shown part plus this share of its size on each side, so most drags need no repaint. */
export const SHARP_OVERSCAN = 0.5;
/** #1987: ...but no more than this many canvas px across (never less than the shown part). */
export const SHARP_MAX_PX = 4096;

function grownSpan(lo, hi, frameLo, frameHi, pxPerMetre) {
  const size = hi - lo;
  const wanted = Math.max(size, Math.min(size * (1 + 2 * SHARP_OVERSCAN), SHARP_MAX_PX / pxPerMetre));
  const extra = (wanted - size) / 2;
  return [Math.max(frameLo, lo - extra), Math.min(frameHi, hi + extra)];
}

/** #1987: the world box the big map's sharp layer paints for `shown` at `pxPerMetre`: shown plus the overscan, inside `frame`. */
export function sharpCover(shown, frame, pxPerMetre) {
  const [x0, x1] = grownSpan(shown.x0, shown.x1, frame.x0, frame.x1, pxPerMetre);
  const [z0, z1] = grownSpan(shown.z0, shown.z1, frame.z0, frame.z1, pxPerMetre);
  return { x0, x1, z0, z1 };
}

const SCALE_TOLERANCE = 0.005;   // the layer's size is rounded to whole pixels

/** #1987: whether the sharp layer `cache` ({ box, pxPerMetre } or null) has to be painted again to show `shown` at `pxPerMetre`. */
export function needsSharpRepaint(cache, shown, pxPerMetre) {
  if (!cache) return true;
  if (Math.abs(cache.pxPerMetre - pxPerMetre) > pxPerMetre * SCALE_TOLERANCE) return true;
  const { box } = cache;
  const slack = 1e-6;
  return shown.x0 < box.x0 - slack || shown.x1 > box.x1 + slack || shown.z0 < box.z0 - slack || shown.z1 > box.z1 + slack;
}
