// #2472: the Zürich metre grid's road-edge gap -- how far the road edge stands over the ground beside it, the main game's
// ground grid (#2422, groundgap.js) ported to the Zürich PoC. The pure parts (classification, stats, the samples along a
// road ribbon's edges, the post transforms and the storage) live here, node-tested; the instanced mesh and the wiring are
// createRoadGapPosts and main.js. Thresholds and colours are taken over from #2422 unchanged (A1).
import { roadRibbon } from './zuerich-geom.js';
import { ROAD_LIFT } from './zuerich-crossing-mesh.js';
import { threeLib } from './zuerich-tile-fade.js';

export const GAP_OK = 0.1, GAP_WARN = 0.3;   // m: up to 10 cm the edge sits on the ground, up to 30 cm it is a step, beyond it floats

// green: on the ground; yellow: a step; red: floating; blue: the ground stands over the road edge
export function gapColor(gap) {
  if (gap < -GAP_OK) return [0.2, 0.5, 1];
  if (gap <= GAP_OK) return [0.2, 0.9, 0.2];
  return gap <= GAP_WARN ? [1, 0.85, 0.1] : [1, 0.15, 0.1];
}

export function gapStats(edges, carX, carZ) {
  if (!edges.length) return { n: 0, mean: null, max: null, near: null };
  let sum = 0, max = -Infinity, near = null, best = Infinity;
  for (const e of edges) {
    sum += e.gap; max = Math.max(max, e.gap);
    const d = Math.hypot(e.x - carX, e.z - carZ);
    if (d < best) { best = d; near = e.gap; }
  }
  return { n: edges.length, mean: sum / edges.length, max, near };
}

export function gapLine(s) {
  if (!s.n) return 'gap — no road edge near';
  return `gap near ${s.near.toFixed(2)} m · mean ${s.mean.toFixed(2)} · max ${s.max.toFixed(2)} · n ${s.n}`;
}

/** The F3 window's road-edge line, German like its other lines: the gap at the car, mean and max within the radius. */
export function roadGapLine(stats) {
  return stats.n ? `Fahrbahnrand ${gapLine(stats)}` : 'Fahrbahnrand: keiner in der Nähe';
}

// m outside the edge the ground is sampled, along the ribbon's cross direction -- patrol checkRoad's convention: what the page
// draws beside the road decides whether the edge floats (#1535)
const EDGE_OUT = 0.5;
// m between the samples along a road ribbon edge (the ribbon's own RIBBON_STEP, zuerich-geom.js)
const EDGE_STEP = 2;
// how many posts the single instanced mesh can draw
const POST_CAP = 3000;
// m wide a post is
const POST_WIDTH = 0.12;
// m an edge sample may stand inside another drivable road's ribbon before it is no road edge (lampSpots' rule, #2057)
const INSIDE_OTHER = 0.3;
// classes drawn as paths, not roads: their ribbons do not hide another road's edge (patrol checkLamp's UNDRIVABLE)
const NOT_A_ROAD = new Set(['footway', 'steps', 'path', 'cycleway']);

function distanceToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

/** Whether (x, z) lies deeper than INSIDE_OTHER inside the ribbon of any drivable ground road of `blockers`. */
function insideOtherRibbon(x, z, blockers) {
  for (const { pts, half } of blockers) {
    if (half - distanceToPolyline(x, z, pts) > INSIDE_OTHER) return true;
  }
  return false;
}

/**
 * A sample every `step` m along both edges of every ground road's ribbon (bridges are skipped: a deck has no ground beside
 * it; so is an edge standing inside another drivable road's ribbon, as at a junction: it is no road edge), each { x, z, top, ground, gap }: the edge's height as the ribbon draws it (its vertices' ground + ROAD_LIFT, straight
 * between them, as patrol checkRoad interpolates) against the ground `EDGE_OUT` m outside the edge, along this edge minus
 * the other one. Samples beyond `r` of (cx, cz) are dropped; at most `cap` remain, the nearest first.
 */
export function roadEdgeSamples(roads, cx, cz, r, ground, step = EDGE_STEP, cap = POST_CAP) {
  const out = [];
  const drivable = roads.filter((road) => !road.bridge && !NOT_A_ROAD.has(road.cls));
  for (const road of roads) {
    if (road.bridge) continue;
    const blockers = drivable.filter((other) => other !== road).map((other) => ({ pts: other.pts, half: Math.max(other.w || 4, 2.5) / 2 }));
    const { positions } = roadRibbon(road.pts, Math.max(road.w || 4, 2.5));
    if (positions.length === 0) continue;
    const count = positions.length / 6;
    for (const [edge, other] of [[0, 3], [3, 0]]) {   // the two vertices of every cross-section, x and z at +0 and +2
      let walked = 0;
      let nextAt = 0;
      for (let i = 1; i < count; i++) {
        const ax = positions[(i - 1) * 6 + edge], az = positions[(i - 1) * 6 + edge + 2];
        const bx = positions[i * 6 + edge], bz = positions[i * 6 + edge + 2];
        const segment = Math.hypot(bx - ax, bz - az);
        while (nextAt <= walked + segment + 1e-9) {
          const u = segment === 0 ? 0 : (nextAt - walked) / segment;
          const x = ax + (bx - ax) * u;
          const z = az + (bz - az) * u;
          const top = ground(ax, az) + (ground(bx, bz) - ground(ax, az)) * u + ROAD_LIFT;
          const oax = positions[(i - 1) * 6 + other], oaz = positions[(i - 1) * 6 + other + 2];
          const obx = positions[i * 6 + other], obz = positions[i * 6 + other + 2];
          const ox = x - (oax + (obx - oax) * u);
          const oz = z - (oaz + (obz - oaz) * u);
          const length = Math.hypot(ox, oz) || 1;
          const beside = ground(x + (ox / length) * EDGE_OUT, z + (oz / length) * EDGE_OUT);
          if (!insideOtherRibbon(x, z, blockers)) out.push({ x, z, top, ground: beside, gap: top - beside });
          nextAt += step;
        }
        walked += segment;
      }
    }
  }
  const kept = out.filter((s) => Math.hypot(s.x - cx, s.z - cz) <= r);
  kept.sort((a, b) => (a.x - cx) ** 2 + (a.z - cz) ** 2 - ((b.x - cx) ** 2 + (b.z - cz) ** 2));
  return kept.slice(0, cap);
}

/**
 * One post per sample for a unit box that spans y 0..1: from the lower of road top and ground to `rise` m over the higher,
 * `POST_WIDTH` m wide, in the gap's colour. The matrices are THREE's column-major 4x4 floats (scale + translate), the
 * colours its per-instance RGB triples.
 */
export function stiltTransforms(edges, rise = 0.3) {
  const matrices = new Float32Array(edges.length * 16);
  const colors = new Float32Array(edges.length * 3);
  edges.forEach((e, i) => {
    const lo = Math.min(e.top, e.ground);
    const hi = Math.max(e.top, e.ground) + rise;
    matrices.set([POST_WIDTH, 0, 0, 0, 0, hi - lo, 0, 0, 0, 0, POST_WIDTH, 0, e.x, lo, e.z, 1], i * 16);
    colors.set(gapColor(e.gap), i * 3);
  });
  return { matrices, colors };
}

// the metre grid's remembered state ('1' on, '0' off), localStorage key zh-grid: read once at load, written on every toggle
const GRID_STORE_KEY = 'zh-grid';

/** Whether the grid was on at the last visit: absent or unreadable storage means off (a private tab is allowed to forget). */
export function loadGrid(storage) {
  try {
    return storage.getItem(GRID_STORE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remembers the grid state; a full or blocked storage must not break the toggle. */
export function saveGrid(storage, on) {
  try {
    storage.setItem(GRID_STORE_KEY, on ? '1' : '0');
  } catch { /* the toggle works without being remembered */}
}

// m from the car a road-edge sample still gets a post
const EDGE_RADIUS = 40;
// m of roads asked from the view: the samples come from within EDGE_RADIUS, a longer road can still reach into it
const ROADS_REACH = 60;
// m the car must move before the posts are rebuilt -- the built ring reaches 40 m out, so the car stays well inside it
const REBUILD_METRES = 8;
// the posts draw over the scene, from a plain material: a high render order, never culled on the instance box's bounds
const POST_RENDER_ORDER = 9;

/**
 * #2472: the posts on the road edges -- one THREE.InstancedMesh (a unit box that spans y 0..1, one draw call, per-instance
 * colours) in `scene`, rebuilt from `view.roadsNear`/`view.heightAt` as the car moves, hidden while the grid is off.
 * `update(x, z, view)` draws them around (x, z); `stats()` the readout's numbers; `colours()` the distinct colours drawn.
 */
export function createRoadGapPosts({ scene, lib = threeLib }) {
  const { THREE } = lib;
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  geometry.translate(0, 0.5, 0);   // y spans 0..1: scale by the post's height, translate to its foot
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), POST_CAP);
  mesh.frustumCulled = false;
  mesh.renderOrder = POST_RENDER_ORDER;
  mesh.visible = false;
  scene.add(mesh);
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  let edges = [];
  let at = null;
  const car = { x: 0, z: 0 };   // where the car is now: the readout's `near` is the gap at the car, not at the last rebuild

  function build(x, z, view) {
    edges = roadEdgeSamples(view.roadsNear(x, z, ROADS_REACH), x, z, EDGE_RADIUS, view.heightAt);
    const { matrices, colors } = stiltTransforms(edges);
    for (let i = 0; i < edges.length; i++) {
      mesh.setMatrixAt(i, matrix.fromArray(matrices, i * 16));
      mesh.setColorAt(i, colour.fromArray(colors, i * 3));
    }
    mesh.count = edges.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    at = { x, z };
    mesh.visible = true;
  }

  return {
    update(x, z, view) {
      car.x = x;
      car.z = z;
      if (mesh.visible && at && Math.hypot(x - at.x, z - at.z) < REBUILD_METRES) return;
      build(x, z, view);
    },
    hide() {
      mesh.visible = false;
    },
    get shown() {
      return mesh.visible;
    },
    get count() {
      return mesh.visible ? mesh.count : 0;
    },
    stats: () => gapStats(edges, car.x, car.z),
    /** The samples the posts stand on, [{ x, z, top, ground, gap }], nearest the last build's centre first (a copy). */
    samples: () => edges.map((edge) => ({ ...edge })),
    /** The distinct colours of the posts drawn, [r, g, b] each, to 3 decimals (Float32 rounding). */
    colours() {
      if (!mesh.instanceColor) return [];
      const out = new Map();
      for (let i = 0; i < mesh.count; i++) {
        const rgb = [0, 1, 2].map((k) => Math.round(mesh.instanceColor.array[i * 3 + k] * 1000) / 1000);
        out.set(rgb.join(','), rgb);
      }
      return [...out.values()];
    }
  };
}
