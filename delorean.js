// #126: DeLorean look-alike -- the door animation and the louvre placement, pure (no three.js, no DOM).
// Model metres: x forward, y up. The builder in game.js turns the table into a loft (carbody.js, #947) and places the louvres.
// Unit-tested with `node --test tests/*.test.mjs`.

export function profileSize(pts) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

// n slat centres along the segment, each tilted to its slope (rotation.z for a box lying along x)
export function louvreSlots(x0, y0, x1, y1, n) {
  const tilt = Math.atan2(y1 - y0, x1 - x0), out = [];
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; out.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, tilt }); }
  return out;
}

// gull-wing doors: open (1) while the car waits on the start screen, closed (0) for the run; angle in rad, rate in 1/s
export const DOOR = { angle: 1.2, rate: 3 };

export function doorTarget(raceState, speed) {
  return raceState === 'ready' && speed < 0.1 ? 1 : 0;
}

// exponential approach: frame-rate independent, never overshoots
export function stepDoor(open, target, dt, cfg = DOOR) {
  return open + (target - open) * (1 - Math.exp(-cfg.rate * dt));
}

// #831: the model's door nodes sit on the hinge, so their own position never moves; __mm.doors watches a marker at the
// door's lowest outer corner instead. box = the node-local bounds { min, max }, side -1 left (-z) / +1 right
export function doorPanelOffset(box, side) {
  return [(box.min.x + box.max.x) / 2, box.min.y, side > 0 ? box.max.z : box.min.z];
}
