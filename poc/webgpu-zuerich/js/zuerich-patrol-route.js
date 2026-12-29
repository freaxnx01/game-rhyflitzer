// #1535: the patrol's route through the slice. The drivable roads become a graph (a node per road vertex, joined where roads
// share one), and the route runs from a centre outwards in loops: one loop per RING_STEP metres of radius, each a chain of
// shortest paths through waypoints about ARC_STEP apart on that circle. Pure and deterministic: no three.js, no DOM.

export const PATROL_RADIUS = 600;   // m, default radius of the outermost loop
const RING_STEP = 100;              // m between the loops
const ARC_STEP = 80;                // m of arc between two waypoints of a loop
const MIN_WAYPOINTS = 6;
const SNAP_SHARE = 0.35;            // a waypoint takes the nearest node within this share of its radius ...
const SNAP_MIN = 30;                // ... but at least this far
const OUTSIDE_SLACK = 30;           // m past the radius before an edge costs extra
const OUTSIDE_COST = 10;            // cost factor of an edge outside the radius
const REUSE_COST = 3;               // cost factor of an edge the route has already driven
const DETOUR_FACTOR = 2.5;          // a leg longer than this times the straight line ...
const DETOUR_SLACK = 120;           // ... plus this many metres is a detour
const MIN_WIDTH = 3;                // m: narrower lanes (Altstadt gassen of 1 to 2.5 m) the car does not fit through
const UNDRIVABLE = new Set(['footway', 'steps', 'path', 'cycleway']);
const MIN_NETWORK = 500;            // m of road a start must be joined to: a cut-off plaza or stub is no start

/** #1551: whether the car fits on the road -- no footways, nothing narrower than MIN_WIDTH (the patrol graph and the big map). */
export const isDrivable = (road) => !UNDRIVABLE.has(road.cls) && (road.w ?? MIN_WIDTH) >= MIN_WIDTH;

const positive = (value) => (Number.isFinite(value) && value > 0 ? value : null);
const finite = (value) => (Number.isFinite(value) ? value : null);
const numberParam = (params, name) => (params.has(name) && params.get(name) !== '' ? Number(params.get(name)) : NaN);

const MAX_WARP = 8;
const MAX_RADIUS = 1200;   // m
const LOAD_MARGIN = 200;   // m: the route needs the roads within r + this of the centre, inside the tile load ring

/** #1551: the largest patrol radius for a tile load distance `load`: the roads out to r + 200 m must lie inside the loaded ring. */
export const maxPatrolRadius = (load = 1500) => Math.min(MAX_RADIUS, load - LOAD_MARGIN);

/**
 * `?patrol=1&cx=..&cz=..&r=..&warp=..`: { on, cx, cz, r, warp }; a missing centre is null (the car's spot), a bad radius the
 * default, a big one capped at maxPatrolRadius(load). `warp` (1 to 8, whole) runs the car's simulation that many times faster: the patrol script uses it, a watcher does not.
 */
export function patrolParams(search, load = 1500) {
  const params = new URLSearchParams(search);
  return {
    on: params.get('patrol') === '1',
    cx: finite(numberParam(params, 'cx')),
    cz: finite(numberParam(params, 'cz')),
    r: Math.min(maxPatrolRadius(load), positive(numberParam(params, 'r')) ?? PATROL_RADIUS),
    warp: Math.min(MAX_WARP, Math.max(1, Math.round(positive(numberParam(params, 'warp')) ?? 1)))
  };
}

const nodeKey = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`;

/** The drivable roads (no footways, nothing narrower than MIN_WIDTH) as a graph: { nodes: [{ x, z, edges: [{ to, length }] }] }, a node wherever roads share a vertex. */
export function roadGraph(roads) {
  const nodes = [];
  const byKey = new Map();
  const nodeAt = ([x, z]) => {
    const key = nodeKey(x, z);
    if (!byKey.has(key)) {
      byKey.set(key, nodes.length);
      nodes.push({ x, z, edges: [] });
    }
    return byKey.get(key);
  };
  for (const road of roads) {
    if (!isDrivable(road) || road.pts.length < 2) continue;
    let previous = nodeAt(road.pts[0]);
    for (let i = 1; i < road.pts.length; i++) {
      const current = nodeAt(road.pts[i]);
      if (current === previous) continue;
      const length = Math.hypot(nodes[current].x - nodes[previous].x, nodes[current].z - nodes[previous].z);
      nodes[previous].edges.push({ to: current, length });
      nodes[current].edges.push({ to: previous, length });
      previous = current;
    }
  }
  return { nodes };
}

// A small binary heap of [cost, node], ordered by cost and then node index, so ties always break the same way.
function createHeap() {
  const items = [];
  const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const swap = (i, j) => ([items[i], items[j]] = [items[j], items[i]]);
  return {
    get size() {
      return items.length;
    },
    push(item) {
      items.push(item);
      for (let i = items.length - 1; i > 0;) {
        const parent = (i - 1) >> 1;
        if (!less(items[i], items[parent])) break;
        swap(i, parent);
        i = parent;
      }
    },
    pop() {
      const top = items[0];
      const last = items.pop();
      if (items.length === 0) return top;
      items[0] = last;
      for (let i = 0; ;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let best = i;
        if (left < items.length && less(items[left], items[best])) best = left;
        if (right < items.length && less(items[right], items[best])) best = right;
        if (best === i) break;
        swap(i, best);
        i = best;
      }
      return top;
    }
  };
}

const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// Dijkstra from `from` to `to`; `cost(a, edge)` weighs an edge. The node path, or null when `to` is out of reach.
function shortestPath(graph, from, to, cost) {
  const best = new Map([[from, 0]]);
  const previous = new Map();
  const heap = createHeap();
  heap.push([0, from]);
  while (heap.size > 0) {
    const [d, node] = heap.pop();
    if (node === to) break;
    if (d > best.get(node)) continue;
    for (const edge of graph.nodes[node].edges) {
      const next = d + cost(node, edge);
      if (next >= (best.get(edge.to) ?? Infinity)) continue;
      best.set(edge.to, next);
      previous.set(edge.to, node);
      heap.push([next, edge.to]);
    }
  }
  if (!best.has(to)) return null;
  const path = [to];
  while (path[path.length - 1] !== from) path.push(previous.get(path[path.length - 1]));
  return path.reverse();
}

// The nodes reachable from `start`.
function componentOf(graph, start) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const edge of graph.nodes[queue.pop()].edges) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      queue.push(edge.to);
    }
  }
  return seen;
}

function networkLength(graph, nodes) {
  let length = 0;
  for (const node of nodes) for (const edge of graph.nodes[node].edges) length += edge.length;
  return length / 2;   // every edge is listed at both of its ends
}

// The node nearest to (x, z) that is joined to at least MIN_NETWORK m of road (2026-12-29: a centre on the Haldenbachplatz,
// a closed pedestrian ring joined to no street, gave a 0 m route); with no such node at all, the nearest one.
function startNode(graph, x, z) {
  const order = graph.nodes.map((node, index) => [Math.hypot(node.x - x, node.z - z), index]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const small = new Set();
  for (const [, index] of order) {
    if (small.has(index)) continue;
    const component = componentOf(graph, index);
    if (networkLength(graph, component) >= MIN_NETWORK) return index;
    for (const node of component) small.add(node);
  }
  return order.length ? order[0][1] : null;
}

function nearestNode(graph, x, z, within, maxDistance = Infinity) {
  let best = null;
  let bestDistance = maxDistance;
  for (const index of within) {
    const node = graph.nodes[index];
    const distance = Math.hypot(node.x - x, node.z - z);
    if (distance < bestDistance || (distance === bestDistance && index < best)) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

// A leg much longer than the straight line (the other bank of the river, a dead-end quarter) is skipped: the next waypoint
// of the loop usually lies on the same side again.
function isDetour(graph, path) {
  const a = graph.nodes[path[0]];
  const b = graph.nodes[path[path.length - 1]];
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += Math.hypot(graph.nodes[path[i]].x - graph.nodes[path[i - 1]].x, graph.nodes[path[i]].z - graph.nodes[path[i - 1]].z);
  }
  return length > DETOUR_FACTOR * Math.hypot(b.x - a.x, b.z - a.z) + DETOUR_SLACK;
}

/** The loop radii: every RING_STEP metres up to `r`, the last one at `r` itself. */
export function ringRadii(r) {
  const radii = [];
  for (let radius = RING_STEP; radius < r; radius += RING_STEP) radii.push(radius);
  radii.push(r);
  return radii;
}

// One loop's waypoints: nodes near points about ARC_STEP apart on the circle, starting due east and going round.
// Only through nodes (two or more edges: no dead end to turn round in) no further out than the outermost loop are candidates.
function loopWaypoints(graph, within, { cx, cz, r }, radius) {
  const count = Math.max(MIN_WAYPOINTS, Math.ceil((2 * Math.PI * radius) / ARC_STEP));
  const reach = Math.max(SNAP_MIN, radius * SNAP_SHARE);
  const candidates = within.filter((index) => {
    const node = graph.nodes[index];
    return node.edges.length >= 2 && Math.hypot(node.x - cx, node.z - cz) <= r;
  });
  const waypoints = [];
  for (let j = 0; j <= count; j++) {
    const angle = (2 * Math.PI * j) / count;
    const node = nearestNode(graph, cx + radius * Math.cos(angle), cz + radius * Math.sin(angle), candidates, reach);
    if (node !== null && node !== waypoints[waypoints.length - 1]) waypoints.push(node);
  }
  return waypoints;
}

/**
 * The patrol route around ({ cx, cz }) out to `r`: { pts: [[x, z], ...] along the roads, ring: the loop index per point,
 * rings: the number of loops, length in metres }. Driven edges cost more the second time, and edges well outside the radius
 * much more, so the car circles instead of shuttling.
 */
export function patrolRoute(roads, { cx, cz, r = PATROL_RADIUS }) {
  const graph = roadGraph(roads);
  const start = startNode(graph, cx, cz);
  const route = { pts: [], ring: [], rings: 0, length: 0 };
  if (start === null) return route;
  const within = [...componentOf(graph, start)].sort((a, b) => a - b);
  const used = new Set();
  const outside = (node) => Math.hypot(graph.nodes[node].x - cx, graph.nodes[node].z - cz) > r + OUTSIDE_SLACK;
  const cost = (from, edge) => edge.length
    * (used.has(edgeKey(from, edge.to)) ? REUSE_COST : 1)
    * (outside(from) || outside(edge.to) ? OUTSIDE_COST : 1);

  let current = start;
  const visit = (node, ring) => {
    const { x, z } = graph.nodes[node];
    const last = route.pts[route.pts.length - 1];
    if (last) route.length += Math.hypot(x - last[0], z - last[1]);
    route.pts.push([x, z]);
    route.ring.push(ring);
  };
  visit(start, 0);
  const radii = ringRadii(r);
  radii.forEach((radius, ring) => {
    for (const waypoint of loopWaypoints(graph, within, { cx, cz, r }, radius)) {
      const path = shortestPath(graph, current, waypoint, cost);
      if (!path || isDetour(graph, path)) continue;
      for (let i = 1; i < path.length; i++) {
        used.add(edgeKey(path[i - 1], path[i]));
        visit(path[i], ring);
      }
      current = waypoint;
    }
  });
  route.rings = radii.length;
  return route;
}
