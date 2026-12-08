// #1531: where the debug window's building label goes on screen. Pure: no three.js, no DOM, so node --test can load it.
// The label hangs from its anchor (the point is the middle of its bottom edge). It never covers the debug panel, and a
// building outside the view gets the label at the screen edge with an arrow pointing to it.

const ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];   // from east, counter-clockwise in 45 degree steps
const EDGE_PX = 8;      // the label stays this far inside the screen edge
const PANEL_GAP = 8;    // and this far off the panel

/** The arrow glyph for a direction on the screen (dx right, dy up). */
export function arrowFor(dx, dy) {
  const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return ARROWS[((step % 8) + 8) % 8];
}

const rectOf = (x, y, label) => ({ left: x - label.width / 2, right: x + label.width / 2, top: y - label.height, bottom: y });

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function clampToView(x, y, view, label) {
  return {
    x: Math.max(EDGE_PX + label.width / 2, Math.min(view.width - EDGE_PX - label.width / 2, x)),
    y: Math.max(EDGE_PX + label.height, Math.min(view.height - EDGE_PX, y))
  };
}

/** The nearest spot that keeps the label off the panel: left of it, else below it. */
function awayFromPanel(x, y, view, label, panel) {
  if (!panel || !overlaps(rectOf(x, y, label), panel)) return { x, y };
  const left = clampToView(panel.left - PANEL_GAP - label.width / 2, y, view, label);
  if (!overlaps(rectOf(left.x, left.y, label), panel)) return left;
  return clampToView(x, panel.bottom + PANEL_GAP + label.height, view, label);
}

/**
 * `ndc` is the anchor projected to normalised device coordinates { x, y, behind } (behind: it is behind the camera, where
 * the projection is mirrored), `view` the viewport in px, `label` its size in px, `panel` the debug panel's rectangle
 * { left, right, top, bottom } or null. Returns { left, top, arrow }: the anchor in px and the arrow glyph, null while the anchor is in view.
 */
export function placeLabel({ ndc, view, label, panel }) {
  const x = ndc.behind ? -ndc.x : ndc.x;
  const y = ndc.behind ? -ndc.y : ndc.y;
  const inside = !ndc.behind && Math.abs(x) <= 1 && Math.abs(y) <= 1;
  const px = (x * 0.5 + 0.5) * view.width;
  const py = (-y * 0.5 + 0.5) * view.height;
  const spot = clampToView(px, py, view, label);
  const placed = awayFromPanel(spot.x, spot.y, view, label, panel);
  return { left: placed.x, top: placed.y, arrow: inside ? null : arrowFor(x, y) };
}
