// #2735: the Hochrhein game's ground grid (groundgap.js, #2422) in the Zürich PoC debug window -- a wire lattice on the
// ground within RADIUS m of the car (or the flight's viewpoint) and a post per road edge, coloured by how far the edge
// stands over the ground beside it. Reuses groundgap.js's generic raster scan instead of reimplementing it -- #2472's
// zuerich-road-gap.js already did that once, as a ribbon walk tied to the K grid's own checkbox; that module and its
// checkbox are untouched here. This feature gets its own checkbox and storage key (zh-ground-grid, zuerich-debug.js /
// main.js): the K grid (zuerich-metre-grid.js) is a different, purely visual 1 m / 10 m pattern.
import { edgeGaps, stiltSegments, gridSegments, gapStats, gapLine } from '../../../groundgap.js';
import { ROAD_LIFT } from './zuerich-crossing-mesh.js';
import { threeLib } from './zuerich-tile-fade.js';

const RADIUS = 40;          // m: the lattice and the posts reach this far round the viewpoint
const CELL = 2;             // m: the lattice's cell size
const EDGE_STEP = 0.5;      // m: edgeGaps' raster step along and across a road ribbon
const REBUILD_METRES = 8;   // m: the viewpoint must move this far before a rebuild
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

/** The point-sampling height functions groundgap.js's edgeGaps/gridSegments need, wired to the PoC's tiled world. */
export function heightsOf(view) {
  const top = (x, z) => topAt(view, x, z);
  return {
    surf: top,
    top,
    ground: (x, z) => groundAt(view, x, z),
    beside: (x, z, t) => besideAt(view, x, z, t)
  };
}

/**
 * `createGroundGrid({ view, scene, lib })`: the Bodengitter's lattice and posts, hidden and computing nothing until
 * `set(true)`. `update(at, tilesVersion)` rebuilds when `at` ({ x, z }) has moved REBUILD_METRES since the last build,
 * or `tilesVersion` differs from it (a tile loaded or unloaded near the viewpoint) -- `stats` (groundgap's gapStats)
 * always follows `at`, even between rebuilds. `segments`/`posts` are the drawn counts (both 0 while off), for the
 * page's own `__poc.groundGrid` debug hook. `dispose()` removes the meshes from the scene.
 */
export function createGroundGrid({ view, scene, lib = threeLib }) {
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
  let built = null;   // { x, z, tilesVersion } of the last build, or null before the first one / while hidden
  let stats = null;

  function hide() {
    grid.visible = posts.visible = false;
    built = null;
    stats = null;
  }

  function build(x, z, tilesVersion) {
    const h = heightsOf(view);
    edges = edgeGaps(x, z, RADIUS, EDGE_STEP, h);
    const stilts = stiltSegments(edges);
    grid.geometry.dispose();
    grid.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(gridSegments(x, z, RADIUS, CELL, h.ground), 3));
    posts.geometry.dispose();
    posts.geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(stilts.pos, 3))
      .setAttribute('color', new THREE.BufferAttribute(stilts.col, 3));
    built = { x, z, tilesVersion };
    grid.visible = posts.visible = true;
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
      if (!built || !(Math.hypot(at.x - built.x, at.z - built.z) < REBUILD_METRES) || built.tilesVersion !== tilesVersion) {
        build(at.x, at.z, tilesVersion);
      }
      stats = gapStats(edges, at.x, at.z);
    },
    get stats() {
      return stats;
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

export { gapLine };
