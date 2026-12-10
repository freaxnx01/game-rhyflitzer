// patrolroute.js — #1698: the patrol's query parameters and the route it drives, ported from the Zürich PoC
// (poc/webgpu-zuerich/js/zuerich-patrol-route.js) onto the game's own road graph: one loop per RING_STEP metres of
// radius around a centre, each loop a chain of A* legs through waypoints about ARC_STEP apart on its circle.
// Pure and deterministic: no DOM, no three.js, so node --test can import it. World metres, x east, z south.
import { cumulative, snapToGraph, findRoute } from './route.js';

export const PATROL_RADIUS = 600;   // m: the outermost loop, unless ?pr= says otherwise
const RING_STEP = 100;              // m between the loops
const ARC_STEP = 80;                // m of arc between two waypoints of a loop
const MIN_WAYPOINTS = 6;
const SNAP_SHARE = 0.35;            // a waypoint takes the nearest road point within this share of its radius ...
const SNAP_MIN = 30;                // ... but at least this far
const DETOUR_FACTOR = 2.5;          // a leg longer than this times the straight line ...
const DETOUR_SLACK = 120;           // ... plus this many metres is a detour (the other bank of the Rhine) and is skipped
const MIN_LEG = 1;                  // m: a leg shorter than this adds nothing
const SAME_SPOT = 0.5;              // m: two waypoints this close are one
const U_TURN = Math.cos((5 * Math.PI) / 6);   // a join that turns the car by more than 150 degrees is a U-turn

const positive = (value) => (Number.isFinite(value) && value > 0 ? value : null);
const finite = (value) => (Number.isFinite(value) ? value : null);
const numberParam = (params, name) => (params.has(name) && params.get(name) !== '' ? Number(params.get(name)) : NaN);

/**
 * `?patrol=1&pcx=..&pcz=..&pr=..`: { on, cx, cz, r }. A missing or unreadable centre is null (the car's own spot),
 * a radius that is not a positive number the default. The names are prefixed: the game's query string already owns
 * `region`, `world`, `mode` and more, so a bare `cx`/`r` would be too generic.
 */
export function patrolParams(search) {
  const params = new URLSearchParams(search);
  return {
    on: params.get('patrol') === '1',
    cx: finite(numberParam(params, 'pcx')),
    cz: finite(numberParam(params, 'pcz')),
    r: positive(numberParam(params, 'pr')) ?? PATROL_RADIUS,
  };
}

/** The loop radii: every RING_STEP metres up to `r`, the last one at `r` itself. */
export function ringRadii(r) {
  const radii = [];
  for (let radius = RING_STEP; radius < r; radius += RING_STEP) radii.push(radius);
  radii.push(r);
  return radii;
}

// One loop's waypoints: road points near points about ARC_STEP apart on the circle, starting due east and going
// round until the circle closes, each snapped to the graph. A point with no road in reach is left out.
function loopWaypoints(g, { cx, cz }, radius) {
  const count = Math.max(MIN_WAYPOINTS, Math.ceil((2 * Math.PI * radius) / ARC_STEP));
  const reach = Math.max(SNAP_MIN, radius * SNAP_SHARE);
  const waypoints = [];
  for (let j = 0; j <= count; j++) {
    const angle = (2 * Math.PI * j) / count;
    const snap = snapToGraph(g, cx + radius * Math.cos(angle), cz + radius * Math.sin(angle), reach);
    if (snap && !sameSpot(snap, waypoints[waypoints.length - 1])) waypoints.push(snap);
  }
  return waypoints;
}

const sameSpot = (a, b) => !!b && Math.hypot(a.x - b.x, a.z - b.z) <= SAME_SPOT;

/**
 * The patrol route around ({ cx, cz }) out to `r`, in the shape `findRoute` returns -- { pts, cum, road, len,
 * joints } -- plus `ring` (the loop index per point) and `rings` (how many loops), so `autoStep`, `routeSignals` and
 * the Navi line read it unchanged. `g` is a `buildGraph` graph. Null when no road is near the centre, or when no leg
 * of any loop could be driven.
 */
export function patrolRoute(g, { cx, cz, r = PATROL_RADIUS }) {
  const start = snapToGraph(g, cx, cz);
  if (!start) return null;
  const joined = { pts: [], road: [], ring: [], joints: [], len: 0 };
  const radii = ringRadii(r);
  let current = start;
  radii.forEach((radius, ring) => {
    for (const waypoint of loopWaypoints(g, { cx, cz }, radius)) {
      const leg = drivableLeg(g, current, waypoint, lastDirection(joined.pts));
      if (!leg) continue;
      appendLeg(joined, leg, ring);
      current = waypoint;
    }
  });
  if (joined.pts.length < 2) return null;
  const cum = cumulative(joined.pts);
  return { pts: joined.pts, cum, road: joined.road, len: cum[cum.length - 1], joints: joined.joints, ring: joined.ring, rings: radii.length };
}

/**
 * The A* leg from one waypoint to the next, or null when there is none, when it goes nowhere, when it is a detour, or
 * when it would turn the car back the way it came (`into`, the direction the route arrives at `from`). A U-turn at a
 * join is not just an ugly line: the route then runs over the same stretch twice in opposite directions, and
 * `autoStep`'s own progress tracking (`trackRoute`) cannot tell the two apart -- the car circles on the spot. The
 * next waypoint of the loop usually lies ahead again, so skipping the leg costs a waypoint, not the loop.
 */
function drivableLeg(g, from, to, into) {
  if (sameSpot(from, to)) return null;
  const leg = findRoute(g, from, [to]);
  if (!leg || leg.len < MIN_LEG) return null;
  const straight = Math.hypot(to.x - from.x, to.z - from.z);
  if (leg.len > DETOUR_FACTOR * straight + DETOUR_SLACK) return null;
  const out = firstDirection(leg.pts);
  return into && out && into[0] * out[0] + into[1] * out[1] < U_TURN ? null : leg;
}

// The unit direction of the first / last stretch of a polyline that is longer than nothing, or null.
function firstDirection(pts) {
  for (let i = 1; i < pts.length; i++) { const d = direction(pts[0], pts[i]); if (d) return d; }
  return null;
}

function lastDirection(pts) {
  for (let i = pts.length - 2; i >= 0; i--) { const d = direction(pts[i], pts[pts.length - 1]); if (d) return d; }
  return null;
}

function direction(a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  return len < 1e-6 ? null : [dx / len, dz / len];
}

// A leg onto the joined route: its first point is the last point already there, so it is dropped (except on the very
// first leg), and its joints move by the length driven so far.
function appendLeg(joined, leg, ring) {
  const base = joined.len;
  for (let i = joined.pts.length === 0 ? 0 : 1; i < leg.pts.length; i++) {
    const last = joined.pts[joined.pts.length - 1];
    if (last) {
      joined.len += Math.hypot(leg.pts[i][0] - last[0], leg.pts[i][1] - last[1]);
      joined.road.push(leg.road[i - 1]);
    }
    joined.pts.push([leg.pts[i][0], leg.pts[i][1]]);
    joined.ring.push(ring);
  }
  for (const joint of leg.joints) joined.joints.push({ s: base + joint.s, deg: joint.deg });
}
