// patrolroute.js — #1698: the patrol's query parameters and where it drives, ported from the Zürich PoC
// (poc/webgpu-zuerich/js/zuerich-patrol-route.js) onto the game's own road graph: one loop per RING_STEP metres of
// radius around a centre, each loop a ring of stops about ARC_STEP apart on its circle.
//
// The stops are a *plan*, not one long polyline. Joining every leg into a single route (the first design) puts
// retraces in it -- on a village network, reaching the next stop round a 200 m circle usually means driving back down
// the street you just came up -- and `autoStep`'s progress tracking (`trackRoute`, the nearest route point in a
// window ahead) cannot tell the two directions of one stretch apart: it jumps onto the return branch before the car
// has turned, and the car circles on the spot. Measured at Sisseln, a joined route had its first exact reversal after
// 100 m of 2.9 km and the car stalled there. So the patrol drives one `patrolLeg` at a time and plans the next on
// arrival, exactly as the autopilot drives one destination at a time -- each leg is a plain `findRoute` route, which
// never retraces itself, and a retrace *between* legs costs nothing because the next leg is tracked from its own start.
//
// Pure and deterministic: no DOM, no three.js, so node --test can import it. World metres, x east, z south.
import { snapToGraph, findRoute } from './route.js';

export const PATROL_RADIUS = 600;   // m: the outermost loop, unless ?pr= says otherwise
const RING_STEP = 100;              // m between the loops
const ARC_STEP = 80;                // m of arc between two stops of a loop
const MIN_STOPS = 6;
const SNAP_SHARE = 0.35;            // a stop takes the nearest road point within this share of its radius ...
const SNAP_MIN = 30;                // ... but at least this far
const DETOUR_FACTOR = 2.5;          // a leg longer than this times the straight line ...
const DETOUR_SLACK = 120;           // ... plus this many metres is a detour (the other bank of the Rhine) and is skipped
const MIN_LEG = 1;                  // m: a leg shorter than this leads nowhere
const SAME_SPOT = 0.5;              // m: two stops this close are one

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

const sameSpot = (a, b) => !!b && Math.hypot(a.x - b.x, a.z - b.z) <= SAME_SPOT;

/**
 * Where the patrol goes, in order: `{ start, stops, rings, span, reach }`, or null when no road is near the centre.
 * `start` and every stop are `snapToGraph` points (so `findRoute` takes them as they are) and each stop carries the
 * `ring` it belongs to. `span` is the sum of the straight lines between the stops -- a lower bound for the distance
 * to drive, which is what the panel counts progress against. A point on a loop's circle with no road in reach has no
 * stop; the ring closes back on its first stop.
 *
 * `reach` is how far the outermost stop lies from the centre. A stop snaps up to SNAP_SHARE of its ring's radius off
 * the ideal circle, so on a sparse network this is well over `r` (210 m over it at the default radius) -- a caller
 * that clips work to the run's area must use `reach`, not `r`, or it leaves out ground the car drives over.
 */
export function patrolStops(g, { cx, cz, r = PATROL_RADIUS }) {
  const start = snapToGraph(g, cx, cz);
  if (!start) return null;
  const radii = ringRadii(r), stops = [];
  radii.forEach((radius, ring) => {
    const count = Math.max(MIN_STOPS, Math.ceil((2 * Math.PI * radius) / ARC_STEP));
    const reach = Math.max(SNAP_MIN, radius * SNAP_SHARE);
    for (let j = 0; j <= count; j++) {
      const angle = (2 * Math.PI * j) / count;
      const stop = snapToGraph(g, cx + radius * Math.cos(angle), cz + radius * Math.sin(angle), reach);
      if (stop && !sameSpot(stop, stops[stops.length - 1])) stops.push({ ...stop, ring });
    }
  });
  if (!stops.length) return null;
  let span = 0, from = start;
  for (const stop of stops) { span += Math.hypot(stop.x - from.x, stop.z - from.z); from = stop; }
  const reach = stops.reduce((far, stop) => Math.max(far, Math.hypot(stop.x - cx, stop.z - cz)), 0);
  return { start, stops, rings: radii.length, span, reach };
}

/**
 * The leg from where the car is to the next stop, or null when there is no route, when it leads nowhere, or when it
 * is a detour: much longer than the straight line means the stop is across the Rhine or down a dead-end quarter, and
 * the next stop of the loop usually lies on this side again. The route is `findRoute`'s own, driven by `autoStep`.
 */
export function patrolLeg(g, from, to) {
  if (!from || sameSpot(from, to)) return null;
  const leg = findRoute(g, from, [to]);
  if (!leg || leg.len < MIN_LEG) return null;
  const straight = Math.hypot(to.x - from.x, to.z - from.z);
  return leg.len > DETOUR_FACTOR * straight + DETOUR_SLACK ? null : leg;
}
