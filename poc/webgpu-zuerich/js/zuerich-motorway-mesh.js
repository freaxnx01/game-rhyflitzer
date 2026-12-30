// PoC Zürich (#2809): one tile's share of the motorway's look -- at most three meshes (`motorway-asphalt`, `motorway-lines`,
// `motorway-rails`) in a `motorway` group, and the rails as obstacles for the car. The plan is zuerich-motorway.js's (lines,
// gores and rails from the lane network); this module lays it on what the tile drew: the road ribbon of the roads stage, a
// bridge's deck, a tunnel's floor. three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { emptySurface, surfaceGeometrySteps, finish } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';
import { LEVEL } from './zuerich-lanes.js';
import { MARKING, RAIL } from './zuerich-motorway.js';

const look = await import('./zuerich-motorway-materials.js').catch(nullInNode);

/** The road classes of a tile's roads that are drawn as motorway: the lane network's class 0 (pipeline/lanes_net.py CLASS_CODE). */
export const MOTORWAY_ROADS = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);

const ROAD_LIFT = 0.06;            // ROAD_LIFT in zuerich-roads.js: how high the ribbon lies over its ground
const TUBE_LIFT = 0.02;            // TUBE.lift in zuerich-tunnel-mesh.js: the tunnel floor's ribbon over the floor
export const ASPHALT_LIFT = 0.015; // m the dark asphalt lies over the road ribbon it covers
export const LINE_LIFT = 0.04;     // m the lines lie over the ribbon (MARK_LIFT of the other markings)
const TAPER_DROP = 0.004;          // m under the asphalt: a taper's strip reaches under the drawn road and must not fight it
const TAPER_ROW = 2;               // m: a strip has a row of vertices at least this often across (it follows the ground)
const CELL = 4;                    // m: the grid the asphalt's triangles are sorted into
const JOINT = 1.2;                 // m: ribbons this little over one another are one road at a joint, not a deck over a road
const ON_GROUND = 1.5;             // m: a ribbon triangle this near the road's ground is the ground road, not a deck over it
const WALL = 0.6;                  // m: the collision wall behind a rail's face (WALL_THICK of the bridges' parapets)

// The W beam's section, [towards the traffic, over the road]: two waves standing out of a 31 cm band whose top edge is 75 cm up.
const beamSection = (light) => {
  const top = RAIL.height;
  const d = RAIL.depth;
  if (light) return [[0, top], [d, top - 0.06], [d, top - RAIL.beam + 0.06], [0, top - RAIL.beam]];
  return [[0, top], [d, top - 0.035], [d, top - 0.095], [0.02, top - 0.13], [0.02, top - 0.18], [d, top - 0.215], [d, top - 0.275], [0, top - RAIL.beam]];
};
const POST = Object.freeze({ half: 0.05, back: 0.06, top: RAIL.height - 0.04 });

/**
 * The triangles of the tile's road ribbon (`ribbon`: the roads stage's plain surface with `parts`, a vertex range per road)
 * that belong to motorway roads, lifted ASPHALT_LIFT: `{ positions, indices }`. The very triangles the roads stage drew, so the
 * asphalt lies on bridges, in cuttings and on ramps exactly as the road does and is as wide as the road is drawn.
 */
export function motorwayAsphalt(roads, ribbon) {
  const out = emptySurface();
  out.uvs = null;
  if (!ribbon?.parts) return out;
  const wanted = new Set(roads.filter((road) => MOTORWAY_ROADS.has(road.cls)).map((road) => road.id));
  const remap = new Map();
  const ranges = ribbon.parts.filter((part) => wanted.has(part.id));
  for (const { from, to } of ranges) {
    for (let v = from; v < to; v++) {
      remap.set(v, out.positions.length / 3);
      out.positions.push(ribbon.positions[v * 3], ribbon.positions[v * 3 + 1] + ASPHALT_LIFT, ribbon.positions[v * 3 + 2]);
    }
  }
  if (remap.size === 0) return out;
  for (let t = 0; t < ribbon.indices.length; t += 3) {
    const a = remap.get(ribbon.indices[t]);
    if (a === undefined) continue;
    out.indices.push(a, remap.get(ribbon.indices[t + 1]), remap.get(ribbon.indices[t + 2]));
  }
  return out;
}

/** `surface`'s triangles by grid cell: `heightsAt(x, z)` gives the height of every triangle over the point. */
export function triangleIndex(surface) {
  const { positions: p, indices } = surface;
  const cells = new Map();
  for (let t = 0; t < indices.length; t += 3) {
    const xs = [p[indices[t] * 3], p[indices[t + 1] * 3], p[indices[t + 2] * 3]];
    const zs = [p[indices[t] * 3 + 2], p[indices[t + 1] * 3 + 2], p[indices[t + 2] * 3 + 2]];
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) {
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) {
        const key = `${i},${j}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(t);
      }
    }
  }
  const heightIn = (t, x, z) => {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
    if (Math.abs(d) < 1e-12) return null;
    const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
    const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) return null;
    return l1 * p[a + 1] + l2 * p[b + 1] + l3 * p[c + 1];
  };
  return {
    heightsAt(x, z) {
      const found = [];
      for (const t of cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
        const y = heightIn(t, x, z);
        if (y !== null) found.push(y);
      }
      return found;
    }
  };
}

// Of the ribbons over a point the one a ground lane lies on: the one at the road's ground, or without one there the lowest (the
// road's own, raised on the approach to a bridge) -- and from it up over every ribbon that overlaps it within JOINT (where a
// bridge's ribbon and the ground road's meet they overlap, the upper one is seen); a deck crossing over the road is higher.
function groundRibbon(heights, ground) {
  const sorted = [...heights].sort((a, b) => a - b);
  const near = sorted.filter((y) => Math.abs(y - ground) <= ON_GROUND);
  let chosen = near.length > 0 ? near.reduce((best, y) => (Math.abs(y - ground) < Math.abs(best - ground) ? y : best)) : sorted[0];
  for (const y of sorted) if (y > chosen && y - chosen <= JOINT) chosen = y;
  return chosen;
}

/**
 * The height of the drawn carriageway at a point of a lane on `level`, as `(x, z, level) => y`: the asphalt's own triangle
 * there (the deck for a bridge lane, the one on the road's ground for a ground lane), a road tube's floor for a tunnel
 * lane, at an open tunnel mouth the road into it (#2821), else the road's ground. `asphalt` is motorwayAsphalt's surface, `roadGroundAt` the ground the roads stage laid its
 * ribbon on, `view` the WorldView (its tunnels and decks).
 */
export function carriagewayHeight(asphalt, roadGroundAt, view) {
  const triangles = triangleIndex(asphalt);
  return (x, z, level) => {
    const ground = roadGroundAt(x, z) + ROAD_LIFT;
    if (level >= LEVEL.TUNNEL) {
      const tube = view.tunnels?.at(x, z);
      if (tube && tube.tunnel.kind === 'road') return tube.floor + TUBE_LIFT;
      const floor = tube ? view.tunnels.roadTubeFloorAt?.(x, z) ?? null : null;   // #2821: a rail tube's axis may lie nearer
      if (floor !== null) return floor + TUBE_LIFT;
    }
    const heights = triangles.heightsAt(x, z).map((y) => y - ASPHALT_LIFT);
    if (level === LEVEL.BRIDGE) {
      if (heights.length > 0) return Math.max(...heights);
      const deck = view.bridges?.surfaceAt(x, z, Infinity) ?? null;
      return deck === null ? ground : deck + ROAD_LIFT;
    }
    if (heights.length === 0) {
      const mouth = view.tunnels?.mouthFloorAt?.(x, z, view.heightAt) ?? null;   // #2821: a lane runs on a little past its road's end into a tube
      return mouth === null ? ground : mouth + ROAD_LIFT;
    }
    return groundRibbon(heights, ground);
  };
}

/**
 * The strips of asphalt under the tapers (zuerich-motorway.js `tapers`) as one surface (`{ positions, indices }`): each strip
 * in rows from its `inner` line (under the drawn road) to its `outer` one (the asphalt's edge), every vertex on `heightAt`,
 * a little under the asphalt that covers the road ribbon.
 */
export function taperSurface(strips, heightAt) {
  const out = { positions: [], indices: [], uvs: null };
  for (const { inner, outer, level } of strips) {
    const widest = inner.reduce((most, p, i) => Math.max(most, Math.hypot(outer[i][0] - p[0], outer[i][1] - p[1])), 0);
    const rows = Math.max(1, Math.ceil(widest / TAPER_ROW));
    const base = out.positions.length / 3;
    for (let i = 0; i < inner.length; i++) {
      for (let k = 0; k <= rows; k++) {
        const x = inner[i][0] + (outer[i][0] - inner[i][0]) * k / rows;
        const z = inner[i][1] + (outer[i][1] - inner[i][1]) * k / rows;
        out.positions.push(x, heightAt(x, z, level) + ASPHALT_LIFT - TAPER_DROP, z);
      }
    }
    // facing up whichever side of the road the strip lies on
    const [a, b, c] = [inner[0], inner[1], outer[0]];
    const flip = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0;
    for (let i = 0; i < inner.length - 1; i++) {
      for (let k = 0; k < rows; k++) {
        const p = base + i * (rows + 1) + k;
        const q = p + rows + 1;
        if (flip) out.indices.push(p, p + 1, q, p + 1, q + 1, q);
        else out.indices.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  return out;
}

// The unit vector to the right of the travel direction at point i of `pts` (the mean of the two segments' at a bend).
function rightAt(pts, i) {
  const a = pts[Math.max(i - 1, 0)];
  const b = pts[Math.min(i + 1, pts.length - 1)];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
}

/**
 * The lines (and the gores' bars) as one surface of strips: `{ positions, indices, across, dash }` -- two vertices per line
 * point, half the painted width to each side, LINE_LIFT over `heightAt`; `across` is [unit x, unit z (towards the vertex's
 * side), half width] and `dash` [arc length, stroke, period] per vertex, for the line material. #2858: `depth` per vertex is how
 * deep in a road tube a tunnel lane's line lies (`depthAt(x, z)`, the tunnel index's), 0 on every other lane: the tube's lamps
 * light the paint there as they light its floor.
 */
export const lineSurface = (...args) => finish(lineSurfaceSteps(...args));

/** lineSurface as a generator that yields between lines (#2845). */
export function* lineSurfaceSteps(lines, heightAt, depthAt = () => 0) {
  const out = { positions: [], indices: [], uvs: null, across: [], dash: [], depth: [] };
  for (const line of lines) {
    const { dash: stroke, gap } = MARKING[line.type];
    const period = stroke > 0 ? stroke + gap : 0;
    // the phase only: a float32 keeps millimetres over one piece, not over the whole carriageway's kilometres
    let s = period > 0 ? (line.s0 ?? 0) % period : 0;
    const half = line.width / 2;
    const base = out.positions.length / 3;
    for (let i = 0; i < line.pts.length; i++) {
      const [x, z] = line.pts[i];
      if (i > 0) s += Math.hypot(x - line.pts[i - 1][0], z - line.pts[i - 1][1]);
      const [rx, rz] = rightAt(line.pts, i);
      const y = heightAt(x, z, line.level) + LINE_LIFT;
      out.positions.push(x - rx * half, y, z - rz * half, x + rx * half, y, z + rz * half);
      out.across.push(-rx, -rz, half, rx, rz, half);
      out.dash.push(s, stroke, period, s, stroke, period);
      const depth = line.level >= LEVEL.TUNNEL ? depthAt(x, z) : 0;
      out.depth.push(depth, depth);
      if (i > 0) {
        const k = base + (i - 1) * 2;
        out.indices.push(k, k + 1, k + 3, k, k + 3, k + 2);
      }
      if (spend('sample', 5)) yield;   // the asphalt's triangles, the tubes and the decks there are asked as well as the ground
    }
  }
  return out;
}

/**
 * The rails as one surface (`{ positions, indices }`): the W beam's section swept along every rail, its waves towards the
 * carriageway, and a post every RAIL.post m. The light profile draws a flat-fronted beam and half the posts.
 */
const FOOT_INSIDE = RAIL.clear + 0.4;   // m towards the lanes: where a rail asks for its height, on its own carriageway

// The height of each point of a rail: the carriageway's beside it (a rail may stand a little off the asphalt, where the only
// ribbon over it could be a deck crossing above).
function railFeet(rail, heightAt) {
  const inward = rail.side === 'right' ? -1 : 1;
  return rail.pts.map(([x, z], i) => {
    const [rx, rz] = rightAt(rail.pts, i);
    return heightAt(x + rx * inward * FOOT_INSIDE, z + rz * inward * FOOT_INSIDE, rail.level);
  });
}

export const railSurface = (...args) => finish(railSurfaceSteps(...args));

/** railSurface as a generator that yields between rails (#2845). */
export function* railSurfaceSteps(rails, heightAt, light = false) {
  const out = { positions: [], indices: [], uvs: null };
  const section = beamSection(light);
  const postEvery = Math.max(1, Math.round((light ? 2 * RAIL.post : RAIL.post) / RAIL.step));
  for (const rail of rails) {
    const inward = rail.side === 'right' ? -1 : 1;   // the carriageway lies left of its right rail
    const base = out.positions.length / 3;
    const feet = railFeet(rail, heightAt);
    for (let i = 0; i < rail.pts.length; i++) {
      const [x, z] = rail.pts[i];
      const [rx, rz] = rightAt(rail.pts, i);
      for (const [d, h] of section) out.positions.push(x + rx * inward * d, feet[i] + h, z + rz * inward * d);
      if (i === 0) continue;
      for (let j = 1; j < section.length; j++) {
        const a = base + (i - 1) * section.length + j - 1;
        const b = base + i * section.length + j - 1;
        out.indices.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
    for (let i = 0; i < rail.pts.length; i += postEvery) addPost(out, rail.pts[i], rightAt(rail.pts, i), inward, feet[i]);
    if (spend('sample', 5 * rail.pts.length)) yield;
  }
  return out;
}

// One post: a square tube from the ground to just under the beam's top, behind the beam.
function addPost(out, [x, z], [rx, rz], inward, foot) {
  const base = out.positions.length / 3;
  const cx = x - rx * inward * POST.back;
  const cz = z - rz * inward * POST.back;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + (rx * u - rz * v) * POST.half, cz + (rz * u + rx * v) * POST.half]);
  for (const y of [foot - 0.1, foot + POST.top]) for (const [px, pz] of corners) out.positions.push(px, y, pz);
  for (let k = 0; k < 4; k++) {
    const a = base + k;
    const b = base + (k + 1) % 4;
    out.indices.push(a, b, b + 4, a, b + 4, a + 4);
  }
}

/**
 * The rails as car obstacles (zuerich-props.js): one prop per piece between two rail points, its ring the rail's face and
 * WALL behind it, from the road to the beam's top. `onRoad: false` makes them solid although they stand on the paved width of
 * a carriageway -- no lane runs there (zuerich-motorway.js keeps every rail off the lanes).
 */
export function railProps(rails, heightAt) {
  const props = [];
  for (const rail of rails) {
    const outward = rail.side === 'right' ? 1 : -1;
    const feet = railFeet(rail, heightAt);
    for (let i = 1; i < rail.pts.length; i++) {
      const [ax, az] = rail.pts[i - 1];
      const [bx, bz] = rail.pts[i];
      const [arx, arz] = rightAt(rail.pts, i - 1);
      const [brx, brz] = rightAt(rail.pts, i);
      const corners = [[ax, az], [bx, bz], [bx + brx * outward * WALL, bz + brz * outward * WALL], [ax + arx * outward * WALL, az + arz * outward * WALL]];
      const foot = Math.min(feet[i - 1], feet[i]);
      props.push({ kind: 'guard-rail', x: (ax + bx) / 2, z: (az + bz) / 2, corners, y0: foot, y1: foot + RAIL.height, onRoad: false });
    }
  }
  return props;
}

const meshOf = (name, geometry, material, lib) => {
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
};

/**
 * One tile's motorway: `{ group, props, info }` or null where the tile has none. `tile` the TileRecord, `view` the WorldView
 * with `view.motorway` (createMotorway of the frame's lanes; `view.motorway.light` the light profile), `ribbon` the roads
 * stage's surface, `roadGroundAt` its ground. The group `motorway` holds `motorway-asphalt` (the dark carriageway and the strips
 * that widen it under a taper),
 * `motorway-lines` (every line and gore bar) and `motorway-rails` (beams and posts): three draw calls at most. `props` are the
 * rails for the car's obstacle index, `info` = { lines, rails (m), gores, vertices }. A generator that yields between bounded
 * steps (a carriageway's plan, the heights looked up, the geometries).
 */
export function* motorwayTileSteps({ tile, view, materials, lib = threeLib, ribbon, roadGroundAt }) {
  startStep();
  const motorway = view.motorway;
  const asphalt = motorwayAsphalt(tile.data.roads ?? [], ribbon);
  if (spend('vertex', asphalt.positions.length / 3)) yield;
  const plan = { lines: [], rails: [], gores: [], tapers: [] };
  for (const carriageway of motorway.meeting(tile.box)) {
    yield* motorway.buildSteps(carriageway);   // made on first use (its rails are tested point by point), in steps of its own
    const pieces = motorway.pieces(carriageway, tile.box);
    for (const key of ['lines', 'gores', 'tapers']) plan[key].push(...pieces[key]);
    yield;
  }
  plan.rails = motorway.rails(tile.box);
  yield;
  if (asphalt.indices.length === 0 && plan.lines.length === 0 && plan.rails.length === 0 && plan.tapers.length === 0) return null;

  const heightAt = carriagewayHeight(asphalt, roadGroundAt, view);
  // the asphalt under the tapers joins the road's own: one mesh, the heights read from the road's ribbon before it is added
  const widened = taperSurface(plan.tapers, heightAt);
  const offset = asphalt.positions.length / 3;
  asphalt.positions.push(...widened.positions);
  for (const index of widened.indices) asphalt.indices.push(index + offset);
  if (spend('sample', widened.positions.length / 3)) yield;
  const lines = [...plan.lines, ...plan.gores.flatMap((gore) => gore.bars.map((bar) => ({ ...bar, level: gore.level })))];
  const painted = yield* lineSurfaceSteps(lines, heightAt, (x, z) => view.tunnels?.depthAt?.(x, z) ?? 0);
  const rails = yield* railSurfaceSteps(plan.rails, heightAt, Boolean(motorway.light));
  const props = railProps(plan.rails, heightAt);
  if (spend('sample', props.length)) yield;

  const group = new lib.THREE.Group();
  group.name = 'motorway';
  const asphaltGeometry = yield* surfaceGeometrySteps(asphalt, tile.cell, lib);
  if (asphaltGeometry) group.add(meshOf('motorway-asphalt', asphaltGeometry, materials.get('motorwayAsphalt', 'detail', () => look.createMotorwayAsphaltMaterial()), lib));
  const lineGeometry = yield* surfaceGeometrySteps(painted, tile.cell, lib,
    { mwAcross: [Float32Array.from(painted.across), 3], mwDash: [Float32Array.from(painted.dash), 3], depth: [Float32Array.from(painted.depth), 1] });
  if (lineGeometry) group.add(meshOf('motorway-lines', lineGeometry, materials.get('motorwayLine', 'detail', () => look.createMotorwayLineMaterial()), lib));
  const railGeometry = yield* surfaceGeometrySteps(rails, tile.cell, lib);
  if (railGeometry) {
    const mesh = meshOf('motorway-rails', railGeometry, materials.get('guardRail', 'detail', () => look.createGuardRailMaterial()), lib);
    mesh.castShadow = true;
    group.add(mesh);
  }
  const metres = (pieces) => pieces.reduce((sum, piece) => sum + piece.pts.slice(1).reduce((run, p, i) => run + Math.hypot(p[0] - piece.pts[i][0], p[1] - piece.pts[i][1]), 0), 0);
  const info = {
    lines: plan.lines.length, lineMetres: Math.round(metres(plan.lines)), railMetres: Math.round(metres(plan.rails)), gores: plan.gores.length, tapers: plan.tapers.length,
    vertices: (asphalt.positions.length + painted.positions.length + rails.positions.length) / 3, draws: group.children.length
  };
  return { group, props, info };
}
