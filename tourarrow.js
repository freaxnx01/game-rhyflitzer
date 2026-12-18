// tourarrow.js (#2179): the tour arrow's aim point along a road route. Pure: no DOM, no three.js, so node --test
// can import it. A route is { pts, cum, len } (from route.js findRoute); the goal is { x, z } (a station).
// aimPoint returns { x, z, left } — the point the arrow aims at, and the remaining distance to show beside it.
// With a null route it returns the goal and a null left, so the arrow falls back to the beeline.
import { pointAt } from './route.js';

export const TOUR_ARROW = { lookM: 45, offRouteM: 40, replanGapS: 2, graphM: 60 };

function gapToGoal(route, goal) {
  const last = route.pts[route.pts.length - 1];
  return Math.hypot(last[0] - goal.x, last[1] - goal.z);
}

export function aimPoint(route, s, goal, cfg = TOUR_ARROW) {
  if (!route) return { x: goal.x, z: goal.z, left: null };
  const left = route.len - s + gapToGoal(route, goal);
  if (s + cfg.lookM >= route.len) return { x: goal.x, z: goal.z, left };
  const [x, z] = pointAt(route.pts, route.cum, s + cfg.lookM);
  return { x, z, left };
}