// #2735: the Hochrhein game's ground grid (groundgap.js, #2422) in the Zürich PoC debug window -- a wire lattice on the
// ground within RADIUS m of the car (or the flight's viewpoint) and a post per road edge, coloured by how far the edge
// stands over the ground beside it. Reuses groundgap.js's generic raster scan instead of reimplementing it -- #2472's
// zuerich-road-gap.js already did that once, as a ribbon walk tied to the K grid's own checkbox; that module and its
// checkbox are untouched here. This feature gets its own checkbox and storage key (zh-ground-grid, zuerich-debug.js /
// main.js): the K grid (zuerich-metre-grid.js) is a different, purely visual 1 m / 10 m pattern.
import { edgeGaps, stiltSegments, gridSegments, gapStats, gapLine } from '../../../groundgap.js';
import { ROAD_LIFT } from './zuerich-crossing-mesh.js';
import { threeLib } from './zuerich-tile-fade.js';
import { roadRibbon, ribbonStrips } from './zuerich-geom.js';
import { parseTileId, tileBox, boxDistance } from './zuerich-tile-grid.js';

const RADIUS = 40;          // m: the lattice and the posts reach this far round the viewpoint
const CELL = 2;             // m: the lattice's cell size
const EDGE_STEP = 0.5;      // m: edgeGaps' raster step along and across a road ribbon
const REBUILD_METRES = 8;   // m: the viewpoint must move this far before a rebuild
const REBUILD_HEIGHT = 2;   // m: a viewpoint that rose or sank this far (a ramp onto a bridge) also rebuilds -- the lattice follows decks it reaches
const RIBBON_REACH = RADIUS + 20;   // m of roads asked from the view: a longer road still reaches into the radius
const RIBBON_CELL = 4;      // m: the cells of the drawn-ribbon triangle index
const DECK_REACH = 0.5;     // m a deck may stand over the viewpoint's height and still carry the lattice
const BLOCK = 5;            // m: the post raster is scanned in squares of this size, one step each
const LATTICE_BLOCK = 8;    // m: and the lattice in squares of this size
const RENDER_ORDER = 9;     // drawn over the scene, like the K grid and its posts (#2418, #2472)

// The drawn ground at (x, z): the tunnel floor and the cutting floor (behind a wall, its top) win over the terrain
// field -- zuerich-trams.js's groundRail and zuerich-tile-mesh.js's roadGroundAt follow the same formula.
function groundAt(view, x, z) {
  return view.tunnels.roadFloorAt(x, z, view.cuttings.groundAt(x, z, view.heightAt) ?? view.heightAt(x, z));
}

// The road top at (x, z), or NaN off a road ribbon: the ground plus ROAD_LIFT, or a bridge deck's own height where
// the nearest road there is one and a deck is actually drawn within reach of that height.
function topAt(view, x, z) {
  const near = view.nearestRoad(x, z);
  if (near.gap >= 0) return NaN;
  const ground = groundAt(view, x, z) + ROAD_LIFT;
  if (!near.bridge) return ground;
  const deck = view.bridges.surfaceAt(x, z, ground);
  return deck === null ? ground : deck;
}

// What a ribbon edge leaving the road at (x, z) drives onto: a bridge deck within reach of the ribbon's own top
// (`top`), else the ground -- a ribbon running onto a deck is measured against it, not the ground far below.
function besideAt(view, x, z, top) {
  const deck = view.bridges.surfaceAt(x, z, top + 0.5);
  return deck === null ? groundAt(view, x, z) : deck;
}

// The road ribbons the page draws (zuerich-roads.js addRoad): roadRibbon's rows of vertices per 2 m, each lifted onto the ground
// there plus ROAD_LIFT, straight in between -- NOT the ground's height at every point of the road. A hill or a kerb between two
// vertices pokes through it, and that is what the posts must show. Bridge ribbons (their deck profile) and squares' caps
// are not indexed: the deck lookup measures those.
function ribbonIndex(view, x, z) {
  const cells = new Map();
  const roads = view.roadsNear(x, z, RIBBON_REACH).filter((road) => !road.bridge && !view.bridges.areaFor?.(road));
  for (const road of roads) {
    const width = Math.max(road.w || 4, 2.5);
    const { positions, indices } = roadRibbon(road.pts, width, ribbonStrips(width));   // the drawn rows (#2741)
    for (let v = 1; v < positions.length; v += 3) positions[v] = groundAt(view, positions[v - 1], positions[v + 1]) + ROAD_LIFT;
    for (let t = 0; t < indices.length; t += 3) addTriangle(cells, positions, indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3);
  }
  return cells;
}

function addTriangle(cells, p, a, b, c) {
  const tri = [p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]];
  const i0 = Math.floor(Math.min(tri[0], tri[3], tri[6]) / RIBBON_CELL), i1 = Math.floor(Math.max(tri[0], tri[3], tri[6]) / RIBBON_CELL);
  const j0 = Math.floor(Math.min(tri[2], tri[5], tri[8]) / RIBBON_CELL), j1 = Math.floor(Math.max(tri[2], tri[5], tri[8]) / RIBBON_CELL);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const key = i * 100003 + j;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(tri);
    }
  }
}

// The drawn ribbon's height at (x, z): the highest triangle holding it (barycentric, a hair of tolerance for a shared edge), else NaN.
function ribbonTopAt(cells, x, z) {
  const list = cells.get(Math.floor(x / RIBBON_CELL) * 100003 + Math.floor(z / RIBBON_CELL));
  if (!list) return NaN;
  let best = NaN;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of list) {
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (det === 0) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const y = u * ay + v * by + (1 - u - v) * cy;
    if (!(y <= best)) best = y;
  }
  return best;
}

/**
 * The point-sampling height functions groundgap.js's edgeGaps/gridSegments need, wired to the PoC's tiled world. `at`
 * ({ x, z, y }) is the viewpoint: its ribbons are the drawn ones (see ribbonIndex), and the lattice lies on a bridge deck the
 * height `y` reaches, else on the ground. Without `at` every road top is the ground's plus ROAD_LIFT.
 */
export function heightsOf(view, at = null) {
  const cells = at ? ribbonIndex(view, at.x ?? 0, at.z ?? 0) : new Map();
  const top = (x, z) => {
    const drawn = ribbonTopAt(cells, x, z);
    return Number.isNaN(drawn) ? topAt(view, x, z) : drawn;
  };
  return {
    surf: top,
    top,
    ground: (x, z) => groundAt(view, x, z),
    beside: (x, z, t) => besideAt(view, x, z, t),
    lattice: (x, z) => {
      const deck = Number.isFinite(at?.y) ? view.bridges.surfaceAt(x, z, at.y + DECK_REACH) : null;
      return deck === null ? groundAt(view, x, z) : deck;
    }
  };
}

/**
 * #2746: the grid's measure of a road edge without the grid -- the drawn ground, what a car leaving a ribbon drives onto (a deck or
 * the ground) and whether any road's ribbon lies at a point -- for the patrol's edge check (zuerich-patrol-uneven.js).
 */
export function edgeViewOf(view) {
  return {
    ground: (x, z) => groundAt(view, x, z),
    beside: (x, z, top) => besideAt(view, x, z, top),
    onRoad: (x, z) => view.nearestRoad(x, z).gap < 0,
    // a deck over the point, a cutting or a tunnel floor under it: the road is meant to differ from the terrain there
    excused: (x, z, top) => view.bridges.surfaceAt(x, z, top + 0.5) !== null
      || (view.cuttings.groundAt(x, z, view.heightAt) ?? null) !== null
      || Math.abs(view.tunnels.roadFloorAt(x, z, view.heightAt(x, z)) - view.heightAt(x, z)) > 0.01
  };
}

/** Whether a tile in `change` ({ added, removed } ids) lies within `radius` of `at` -- one that does can change what the grid shows. */
export function tileChangeNear(change, at, grid, radius) {
  return [...change.added, ...change.removed].some((id) => {
    const { i, j } = parseTileId(id);
    return boxDistance(tileBox(i, j, grid), at.x, at.z) <= radius;
  });
}

const moved = (at, built) => !(Math.hypot(at.x - built.x, at.z - built.z) < REBUILD_METRES)
  || Math.abs((at.y ?? 0) - (built.y ?? 0)) >= REBUILD_HEIGHT;

/**
 * `createGroundGrid({ view, scene, lib })`: the Bodengitter's lattice and posts, hidden and computing nothing until
 * `set(true)`. `update(at, tilesVersion)` rebuilds -- in slices of at most `budgetMs` per call, the old picture drawn until the new one is ready -- when `at` ({ x, z, y }) has moved REBUILD_METRES (or REBUILD_HEIGHT up or down) since the last build,
 * or `tilesVersion` differs from it (a tile loaded or unloaded near the viewpoint) -- `stats` (groundgap's gapStats)
 * always follows `at`, even between rebuilds. `segments`/`posts` are the drawn counts (both 0 while off), for the
 * page's own `__poc.groundGrid` debug hook. `dispose()` removes the meshes from the scene.
 */
export function createGroundGrid({ view, scene, lib = threeLib, budgetMs = Infinity }) {
  const { THREE } = lib;
  const grid = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x8fd8e8, transparent: true, opacity: 0.55 }));
  const posts = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true }));
  for (const mesh of [grid, posts]) {
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = RENDER_ORDER;
    scene.add(mesh);
  }
  let on = false;
  let edges = [];
  let built = null;   // { x, z, y, tilesVersion } of the last build, or null before the first one / while hidden
  let stats = null;
  let builds = 0;
  let lastBuildMs = 0;
  let maxSliceMs = 0;

  let lastAt = null;  // { x, z } of the last update, to tell a jump from driving
  let job = null;     // the running rebuild: { iterator, target: { at, tilesVersion }, ms }, or null

  function hide() {
    grid.visible = posts.visible = false;
    built = null;
    stats = null;
    job = null;
    edges = [];
  }

  // The rebuild as steps, so a frame only pays for a few of them: the ribbons, then BLOCK-sized squares of the post raster
  // (edgeGaps on each, their rasters abutting exactly) and of the lattice (gridSegments on each, a shared border line is
  // drawn twice), then the buffers. The old picture stays until the last step swaps the new one in.
  function* buildSteps(at, tilesVersion) {
    const h = heightsOf(view, at);
    yield;
    const found = [];
    const x0 = at.x - RADIUS;
    const z0 = at.z - RADIUS;
    const half = BLOCK / 2;
    const blocks = Math.round((2 * RADIUS) / BLOCK);
    for (let a = 0; a < blocks; a++) {
      for (let b = 0; b < blocks; b++) {
        found.push(...edgeGaps(x0 + a * BLOCK + half - EDGE_STEP / 4, z0 + b * BLOCK + half - EDGE_STEP / 4, half - EDGE_STEP / 4, EDGE_STEP, h));
        yield;
      }
    }
    const lines = [];
    const cell = Math.round(at.x / CELL) * CELL;
    const cellZ = Math.round(at.z / CELL) * CELL;
    const span = LATTICE_BLOCK / 2;
    for (let a = 0; a < RADIUS * 2 / LATTICE_BLOCK; a++) {
      for (let b = 0; b < RADIUS * 2 / LATTICE_BLOCK; b++) {
        lines.push(gridSegments(cell - RADIUS + span + a * LATTICE_BLOCK, cellZ - RADIUS + span + b * LATTICE_BLOCK, span, CELL, h.lattice));
        yield;
      }
    }
    const stilts = stiltSegments(found);
    const lattice = new Float32Array(lines.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of lines) {
      lattice.set(part, offset);
      offset += part.length;
    }
    grid.geometry.dispose();
    grid.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(lattice, 3));
    posts.geometry.dispose();
    posts.geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(stilts.pos, 3))
      .setAttribute('color', new THREE.BufferAttribute(stilts.col, 3));
    edges = found;
    built = { x: at.x, z: at.z, y: at.y, tilesVersion };
    grid.visible = posts.visible = true;
    builds++;
  }

  // Runs the job's steps until `budgetMs` is spent (at least one step per call), counting the time in lastBuildMs/maxSliceMs.
  function advance() {
    const started = performance.now();
    let slice = 0;
    while (job) {
      if (job.iterator.next().done) {
        lastBuildMs = job.ms + (performance.now() - started);
        job = null;
        break;
      }
      slice = performance.now() - started;
      if (slice >= budgetMs) {
        job.ms += slice;
        break;
      }
    }
    maxSliceMs = Math.max(maxSliceMs, performance.now() - started);
  }

  return {
    get on() {
      return on;
    },
    set(value) {
      on = Boolean(value);
      if (!on) hide();
    },
    update(at, tilesVersion) {
      if (!on) return;
      // a build under way is finished while the car drives on, or a fast car would restart it for ever; only a jump (more than
      // RADIUS since the last frame) or a tile change makes it worthless
      const jumped = lastAt !== null && Math.hypot(at.x - lastAt.x, at.z - lastAt.z) > RADIUS;
      lastAt = { x: at.x, z: at.z };
      const stale = job
        ? job.target.tilesVersion !== tilesVersion || jumped
        : !built || moved(at, built) || built.tilesVersion !== tilesVersion;
      if (stale) {
        job = { iterator: buildSteps(at, tilesVersion), target: { x: at.x, z: at.z, y: at.y, tilesVersion }, ms: 0 };
      }
      advance();
      stats = built ? gapStats(edges, at.x, at.z) : null;
    },
    get stats() {
      return stats;
    },
    /** How many rebuilds ran, and how long the last one took (ms), for the page's timing checks. */
    get builds() {
      return builds;
    },
    get lastBuildMs() {
      return lastBuildMs;
    },
    /** The longest a single update() spent building so far (ms): the hitch a frame can see. */
    get maxSliceMs() {
      return maxSliceMs;
    },
    /** The lattice's own line-segment count (0 while off or not yet built). */
    get segments() {
      return grid.visible ? grid.geometry.attributes.position.array.length / 3 / 2 : 0;
    },
    /** How many posts are drawn (0 while off or not yet built). */
    get posts() {
      return posts.visible ? edges.length : 0;
    },
    dispose() {
      hide();
      scene.remove(grid, posts);
      grid.geometry.dispose();
      posts.geometry.dispose();
      grid.material.dispose();
      posts.material.dispose();
    }
  };
}

export const GROUND_GRID_KEY = 'zh-ground-grid';

/** Whether the Bodengitter was on at the last visit: absent or blocked storage means off. */
export function loadGroundGrid(storage) {
  try {
    return storage.getItem(GROUND_GRID_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remembers the state; a full or blocked storage must not break the toggle. */
export function saveGroundGrid(storage, on) {
  try {
    storage.setItem(GROUND_GRID_KEY, on ? '1' : '0');
  } catch { /* the toggle works without being remembered */ }
}

const STRINGS = {
  de: { label: 'Bodengitter (Lücke Strasse–Boden)' },
  en: { label: 'Ground grid (road-to-ground gap)' }
};

export const groundGridStrings = (lang) => (lang === 'de' ? STRINGS.de : STRINGS.en);

/** The F3 window's line for the nearest road edges: the game's gap line, or a German note when none is near. */
export function groundGapLine(stats) {
  return stats.n ? `Bodengitter ${gapLine(stats)}` : 'Bodengitter: keine Fahrbahnränder in der Nähe';
}
