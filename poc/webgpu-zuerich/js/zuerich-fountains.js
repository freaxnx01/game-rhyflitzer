// #1720: Zürich's public fountains (Stadt Zürich "Brunnen" WFS, CC0) -- the city's point register turned into frame
// coordinates, classified by kind and material, placed against a tile's roads and buildings, and drawn as four
// simple shapes (trough, column, figure, wall). Pure: no three.js, no DOM, so node --test can load it.
import { pointInRing } from './zuerich-geom.js';
import { linearColour } from './zuerich-ground.js';
import { tileId, parseTileId } from './zuerich-tile-grid.js';

// A4: four generic shapes, since the data carries no size or orientation -- figure beats column beats wall beats
// trough. The wall colour (#2732) is fixed blue-green: the one wall's "grün" must not become a material word.
export const FOUNTAIN_COLOURS = [0x8d8f91, 0xbfae90, 0xa3a29c, 0x5d4a30, 0x7b5a3c];
export const FOUNTAIN_WATER_COLOUR = 0x3d6f86;
export const FOUNTAIN_WALL_COLOUR = 0x4f7f7c;

const hasMaterial = (value) => typeof value === 'string' && value.trim() !== '';

/** `2` figure (`material_figur` set) > `1` column (`material_saeule` set) > `3` wall (`material_trog` names one) >
 * `0` trough. */
export function fountainKind(props) {
  if (hasMaterial(props.material_figur)) return 2;
  if (hasMaterial(props.material_saeule)) return 1;
  if (typeof props.material_trog === 'string' && props.material_trog.toLowerCase().includes('wand')) return 3;
  return 0;
}

// First match wins, in this order: bronze/iron family, wood, concrete/artificial stone, natural stone; else grey.
const MATERIAL_WORDS = [
  [3, ['bronze', 'guss', 'eisen', 'stahl', 'kupfer']],
  [4, ['holz']],
  [2, ['beton', 'kunststein', 'zement']],
  [1, ['sandstein', 'kalk', 'marmor', 'tuff']]
];

/** The material code (0..4) `material_trog` maps to, lower-cased, first word match in `MATERIAL_WORDS`'s order. */
export function fountainMaterial(props) {
  const text = typeof props.material_trog === 'string' ? props.material_trog.toLowerCase() : '';
  for (const [code, words] of MATERIAL_WORDS) {
    if (words.some((word) => text.includes(word))) return code;
  }
  return 0;
}

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * The WFS GeoJSON (`wvz_brunnen`) turned into frame rows `[x, z, kind, mat, water, number]`, x/z rounded to 0.1,
 * sorted by x then z. Drops `Notwasserbrunnen` (emergency fountains) and points outside `frame` ({ x0, x1, z0, z1 }).
 * `origin` is `{ E, N }` (LV95); `x = E - origin.E`, `z = -(N - origin.N)`.
 */
export function fountainsInFrame(geojson, origin, frame) {
  const fountains = [];
  const dropped = { emergency: 0, outside: 0 };
  for (const feature of geojson.features ?? []) {
    const props = feature.properties ?? {};
    if (props.art === 'Notwasserbrunnen') {
      dropped.emergency++;
      continue;
    }
    const [E, N] = feature.geometry.coordinates;
    const x = round1(E - origin.E);
    const z = round1(-(N - origin.N));
    if (x < frame.x0 || x > frame.x1 || z < frame.z0 || z > frame.z1) {
      dropped.outside++;
      continue;
    }
    const kind = fountainKind(props);
    const mat = fountainMaterial(props);
    const water = props.abgestellt === 'ja' ? 0 : 1;
    fountains.push([x, z, kind, mat, water, props.brunnennummer]);
  }
  fountains.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { fountains, dropped };
}

// A street class a fountain never aligns with -- the same non-drivable list the squares' kerb test uses, plus
// pedestrian: no car passes, so no clearance from the carriageway means anything there.
const NON_ALIGN_CLASSES = new Set(['footway', 'path', 'cycleway', 'steps', 'track', 'bridleway', 'corridor', 'platform', 'pedestrian']);

// m: how far a road may stand from a fountain and still have it align with it.
const ALIGN_REACH = 15;

// m a fountain stands off the road ribbon, kind 2 (figure) wider than kinds 0/1/3 (trough, column, wall).
const CLEARANCE = { 0: 1.2, 1: 1.2, 2: 2.3, 3: 1.2 };

// #2732: the direction of a wall-shaped fountain, keyed by its number, measured from the swisstopo aerial image
// (SWISSIMAGE 10 cm, state 2025) -- the register itself carries no direction. A wall without a measurement (none
// today) is placed like a trough instead, never at a guessed angle.
const MEASURED_ANGLES = { 1237: -0.171 };

/** The nearest point of an eligible road's segments to (x, z), within ALIGN_REACH, or null. */
function nearestEligibleSegment(x, z, roads) {
  let best = null;
  for (const road of roads) {
    if (road.bridge || (road.layer ?? 0) !== 0 || NON_ALIGN_CLASSES.has(road.cls)) continue;
    const pts = road.pts;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
      const px = ax + dx * t;
      const pz = az + dz * t;
      const dist = Math.hypot(x - px, z - pz);
      if (!best || dist < best.dist) best = { dist, road, dx, dz, px, pz };
    }
  }
  return best && best.dist <= ALIGN_REACH ? best : null;
}

/**
 * `list` (Task 1 rows `[x, z, kind, mat, water, number]`) placed against `roads` and `buildings`: `{ placed:
 * [[x, z, a, kind, mat, water], ...], dropped: { inBuilding } }`, `placed` sorted by x then z, x/z rounded to 0.1.
 * A point inside a building ring is dropped. A wall with a measured angle (MEASURED_ANGLES, by `number`) stays on
 * the city's own point at that angle. Else aligned with the nearest eligible road segment within ALIGN_REACH
 * (angle `a`, else 0) and, closer than its clearance to the centreline, pushed out to exactly that distance --
 * away from the centreline on its own side, or to the segment's left when it stands exactly on it.
 */
export function placeFountains(list, roads, buildings) {
  const placed = [];
  const dropped = { inBuilding: 0 };
  for (const [x, z, kind, mat, water, number] of list) {
    if (buildings.some((building) => pointInRing(x, z, building.ring))) {
      dropped.inBuilding++;
      continue;
    }
    const measured = MEASURED_ANGLES[number];
    if (measured !== undefined) {
      placed.push([round1(x), round1(z), measured, kind, mat, water]);
      continue;
    }
    const hit = nearestEligibleSegment(x, z, roads);
    if (!hit) {
      placed.push([round1(x), round1(z), 0, kind, mat, water]);
      continue;
    }
    const angle = Math.round(Math.atan2(hit.dz, hit.dx) * 10000) / 10000;
    const hw = Math.max(hit.road.w || 4, 2.5) / 2;
    const clearance = hw + CLEARANCE[kind];
    let px = x;
    let pz = z;
    if (hit.dist < clearance) {
      const len = Math.hypot(hit.dx, hit.dz) || 1;
      let nx = hit.dist === 0 ? -hit.dz / len : (x - hit.px) / hit.dist;
      let nz = hit.dist === 0 ? hit.dx / len : (z - hit.pz) / hit.dist;
      px = hit.px + nx * clearance;
      pz = hit.pz + nz * clearance;
    }
    placed.push([round1(px), round1(pz), angle, kind, mat, water]);
  }
  placed.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { placed, dropped };
}

// The world point of a shape's local (u, v, y): u along the fountain's angle, v across it, y straight up.
function worldPt(cx, cz, angle, u, v, y) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [cx + u * cos - v * sin, y, cz + u * sin + v * cos];
}

function crossNormal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

// Appends one triangle, wound so its normal points roughly towards `desiredNormal` (flipped if the given order faces
// away): the caller does not have to reason about winding per face, only a rough outward direction.
function appendTri(out, p0, p1, p2, desiredNormal, colour) {
  const n = crossNormal(p0, p1, p2);
  const dot = n[0] * desiredNormal[0] + n[1] * desiredNormal[1] + n[2] * desiredNormal[2];
  const tri = dot >= 0 ? [p0, p1, p2] : [p0, p2, p1];
  for (const p of tri) {
    out.positions.push(p[0], p[1], p[2]);
    if (colour) out.colours.push(colour.r, colour.g, colour.b);
  }
}

function appendQuad(out, p0, p1, p2, p3, desiredNormal, colour) {
  appendTri(out, p0, p1, p2, desiredNormal, colour);
  appendTri(out, p0, p2, p3, desiredNormal, colour);
}

/** A box standing from y0 to y1, `along` long (its local u-axis, the fountain's own angle) and `across` wide (v-axis),
 * centred at (cx, cz): 5 faces (top and four sides), no bottom. */
function boxShape(cx, cz, angle, along, across, y0, y1, colour) {
  const out = { positions: [], colours: [] };
  const hu = along / 2;
  const hv = across / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const p = (u, v, y) => worldPt(cx, cz, angle, u, v, y);
  appendQuad(out, p(-hu, -hv, y1), p(hu, -hv, y1), p(hu, hv, y1), p(-hu, hv, y1), [0, 1, 0], colour);
  appendQuad(out, p(hu, -hv, y0), p(hu, hv, y0), p(hu, hv, y1), p(hu, -hv, y1), [cos, 0, sin], colour);
  appendQuad(out, p(-hu, hv, y0), p(-hu, -hv, y0), p(-hu, -hv, y1), p(-hu, hv, y1), [-cos, 0, -sin], colour);
  appendQuad(out, p(hu, hv, y0), p(-hu, hv, y0), p(-hu, hv, y1), p(hu, hv, y1), [-sin, 0, cos], colour);
  appendQuad(out, p(-hu, -hv, y0), p(hu, -hv, y0), p(hu, -hv, y1), p(-hu, -hv, y1), [sin, 0, -cos], colour);
  return out;
}

const OCTAGON_SIDES = 8;

function octagonPoints(cx, cz, angle, r) {
  return Array.from({ length: OCTAGON_SIDES }, (_, k) => {
    const theta = angle + (k * 2 * Math.PI) / OCTAGON_SIDES;
    return [cx + r * Math.cos(theta), cz + r * Math.sin(theta), theta];
  });
}

/** The drawn stone's footprint sizes (m), shared by the meshes and the car's collision (#2681): the trough and column
 * basins are boxes `along` the fountain's angle by `across`, the figure's basin an octagon of `figureRadius`, the
 * wall (#2732) a slab `along` by `across` with four see-through `slots` (centres along its length, `slotWidth` wide)
 * from `foot` up to `slotTop`, a `sill` in each and water at `sill` + 0.02. */
export const FOUNTAIN_SIZE = Object.freeze({
  trough: Object.freeze({ along: 2.4, across: 1.0 }),
  column: Object.freeze({ along: 3.0, across: 1.4 }),
  figureRadius: 2.0,
  wall: Object.freeze({
    along: 7.2, across: 0.5, height: 3.7, foot: -0.3,
    slotWidth: 0.6, slotTop: 1.4, sill: 0.25, slots: Object.freeze([-1.95, -0.4, 1.15, 2.7])
  })
});

/** An octagonal prism standing from y0 to y0 + h, radius r, centred at (cx, cz): 8 side quads and a triangle-fan
 * top, no bottom. */
function octagonPrismShape(cx, cz, angle, r, y0, h, colour) {
  const out = { positions: [], colours: [] };
  const y1 = y0 + h;
  const pts = octagonPoints(cx, cz, angle, r);
  for (let k = 0; k < OCTAGON_SIDES; k++) {
    const [x0, z0, theta0] = pts[k];
    const [x1, z1] = pts[(k + 1) % OCTAGON_SIDES];
    const mid = theta0 + Math.PI / OCTAGON_SIDES;
    const normal = [Math.cos(mid), 0, Math.sin(mid)];
    appendQuad(out, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], normal, colour);
  }
  const centre = [cx, y1, cz];
  for (let k = 0; k < OCTAGON_SIDES; k++) {
    const [x0, z0] = pts[k];
    const [x1, z1] = pts[(k + 1) % OCTAGON_SIDES];
    appendTri(out, centre, [x0, y1, z0], [x1, y1, z1], [0, 1, 0], colour);
  }
  return out;
}

/** #2732: the Aqui-Brunnen wall -- the slab over the four slots, five piers between and beside them (`foot` to
 * `slotTop`), a low sill in each slot in the row's own material colour, and a downward face closing each slot's
 * top (`boxShape` draws no bottom, so a low camera would see through the wall). */
function wallShape(x, z, a, sillColour) {
  const wall = FOUNTAIN_SIZE.wall;
  const stoneColour = linearColour(FOUNTAIN_WALL_COLOUR);
  const out = { positions: [], colours: [] };
  const append = (shape) => {
    out.positions.push(...shape.positions);
    out.colours.push(...shape.colours);
  };
  const at = (u) => [x + Math.cos(a) * u, z + Math.sin(a) * u];

  append(boxShape(x, z, a, wall.along, wall.across, wall.slotTop, wall.height, stoneColour));

  const edges = [-wall.along / 2];
  for (const slot of wall.slots) edges.push(slot - wall.slotWidth / 2, slot + wall.slotWidth / 2);
  edges.push(wall.along / 2);
  for (let k = 0; k < edges.length; k += 2) {
    const [u0, u1] = [edges[k], edges[k + 1]];
    const [px, pz] = at((u0 + u1) / 2);
    append(boxShape(px, pz, a, u1 - u0, wall.across, wall.foot, wall.slotTop, stoneColour));
  }

  for (const slot of wall.slots) {
    const [px, pz] = at(slot);
    append(boxShape(px, pz, a, wall.slotWidth, wall.across, wall.foot, wall.sill, sillColour));
    const [hu, hv] = [wall.slotWidth / 2, wall.across / 2];
    const p = (u, v) => worldPt(x, z, a, slot + u, v, wall.slotTop);
    appendQuad(out, p(-hu, -hv), p(hu, -hv), p(hu, hv), p(-hu, hv), [0, -1, 0], stoneColour);
  }
  return out;
}

function waterQuad(cx, cz, angle, along, across, y) {
  const out = { positions: [] };
  const hu = along / 2;
  const hv = across / 2;
  const p = (u, v) => worldPt(cx, cz, angle, u, v, y);
  appendQuad(out, p(-hu, -hv), p(hu, -hv), p(hu, hv), p(-hu, hv), [0, 1, 0]);
  return out;
}

function waterOctagon(cx, cz, angle, r, y) {
  const out = { positions: [] };
  const pts = octagonPoints(cx, cz, angle, r).map(([px, pz]) => [px, y, pz]);
  const centre = [cx, y, cz];
  for (let k = 0; k < OCTAGON_SIDES; k++) {
    appendTri(out, centre, pts[k], pts[(k + 1) % OCTAGON_SIDES], [0, 1, 0]);
  }
  return out;
}

/**
 * The triangles of one placed fountain (`[x, z, a, kind, mat, water]`, Task 2's `placeFountains` row):
 * `{ stone: { positions, colours }, water: { positions } }`, non-indexed, world x/y/z, linear vertex colours. No
 * water geometry when `water` is 0. The figure's top block is always metal (FOUNTAIN_COLOURS[3]), the basin/trough/
 * column parts and the wall's sills use `mat`'s colour; the wall itself is the fixed FOUNTAIN_WALL_COLOUR.
 */
export function fountainShape([x, z, a, kind, mat, water]) {
  const colour = linearColour(FOUNTAIN_COLOURS[mat]);
  const metal = linearColour(FOUNTAIN_COLOURS[3]);
  const stone = { positions: [], colours: [] };
  const append = (shape) => {
    stone.positions.push(...shape.positions);
    stone.colours.push(...shape.colours);
  };
  let waterShape = { positions: [] };

  if (kind === 0) {
    append(boxShape(x, z, a, FOUNTAIN_SIZE.trough.along, FOUNTAIN_SIZE.trough.across, 0, 0.8, colour));
    const postU = FOUNTAIN_SIZE.trough.along / 2 - 0.1;
    append(boxShape(x + Math.cos(a) * postU, z + Math.sin(a) * postU, a, 0.2, 0.2, 0, 1.2, colour));
    if (water) waterShape = waterQuad(x, z, a, 2.2, 0.8, 0.82);
  } else if (kind === 1) {
    append(boxShape(x, z, a, FOUNTAIN_SIZE.column.along, FOUNTAIN_SIZE.column.across, 0, 0.8, colour));
    const postU = FOUNTAIN_SIZE.column.along / 2 - 0.25;
    append(octagonPrismShape(x + Math.cos(a) * postU, z + Math.sin(a) * postU, a, 0.25, 0, 1.8, colour));
    if (water) waterShape = waterQuad(x, z, a, 2.8, 1.2, 0.82);
  } else if (kind === 3) {
    append(wallShape(x, z, a, colour));
    if (water) {
      const positions = [];
      for (const slot of FOUNTAIN_SIZE.wall.slots) {
        const [px, pz] = [x + Math.cos(a) * slot, z + Math.sin(a) * slot];
        positions.push(...waterQuad(px, pz, a, 0.5, 0.4, 0.27).positions);
      }
      waterShape = { positions };
    }
  } else {
    append(octagonPrismShape(x, z, a, FOUNTAIN_SIZE.figureRadius, 0, 0.75, colour));
    append(octagonPrismShape(x, z, a, 0.3, 0.75, 2.4, colour));
    append(octagonPrismShape(x, z, a, 0.4, 0.75 + 2.4, 1.2, metal));
    if (water) waterShape = waterOctagon(x, z, a, 1.9, 0.77);
  }

  return {
    stone: { positions: new Float32Array(stone.positions), colours: new Float32Array(stone.colours) },
    water: { positions: new Float32Array(waterShape.positions) }
  };
}

/**
 * #2681: the ground footprint a placed fountain row blocks the car with -- a closed ring `[[x, z], ...]` of exactly the
 * drawn basin (trough and column: the box, figure: the octagon, wall: the whole slab, slots closed), from the same
 * sizes `fountainShape` draws.
 */
export function fountainFootprint([x, z, a, kind]) {
  if (kind === 2) return octagonPoints(x, z, a, FOUNTAIN_SIZE.figureRadius).map(([px, pz]) => [px, pz]);
  const { along, across } = kind === 1 ? FOUNTAIN_SIZE.column : kind === 3 ? FOUNTAIN_SIZE.wall : FOUNTAIN_SIZE.trough;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => {
    const [px, , pz] = worldPt(x, z, a, (su * along) / 2, (sv * across) / 2, 0);
    return [px, pz];
  });
}

function tileOfPoint(x, z, grid) {
  return { i: Math.floor((x - grid.x0) / grid.size), j: Math.floor((z - grid.z0) / grid.size) };
}

function inGrid({ i, j }, grid) {
  return i >= 0 && j >= 0 && i < grid.cols && j < grid.rows;
}

/**
 * #2686: `list` (Task 1 rows `[x, z, kind, mat, water, number]`) placed one at a time against its own tile's 3 x 3
 * neighbourhood (`tilesById`, `grid`), so its city `number` stays attached to its placed point -- unlike
 * `fountainsForTiles`, which places a whole tile's rows together and discards the number. Rows that place nothing
 * (drawn geometry, not a game row, so `placeFountains` never drops a single-row list) or whose placed point falls
 * outside the grid are skipped. Returns `[[number, x, z, kind, mat, water, kreis], ...]`, `kreisOf(x, z)` giving the
 * Kreis (0 for none).
 */
export function fountainIndex(list, tilesById, grid, kreisOf) {
  const rows = [];
  for (const row of list) {
    const [x, z, , , , number] = row;
    const spot = tileOfPoint(x, z, grid);
    if (!inGrid(spot, grid)) continue;
    const { roads, buildings } = neighbourhood(spot.i, spot.j, tilesById, grid);
    const { placed } = placeFountains([row.slice(0, 5)], roads, buildings);
    if (!placed.length) continue;
    const [px, pz, , kind, mat, water] = placed[0];
    if (!inGrid(tileOfPoint(px, pz, grid), grid)) continue;
    rows.push([number, px, pz, kind, mat, water, kreisOf(px, pz)]);
  }
  return rows;
}

/** The roads and buildings of the tile `(i, j)` itself and its eight neighbours, from `tilesById` (a missing
 * neighbour contributes nothing). */
function neighbourhood(i, j, tilesById, grid) {
  const roads = [];
  const buildings = [];
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const spot = { i: i + di, j: j + dj };
      if (!inGrid(spot, grid)) continue;
      const tile = tilesById.get(tileId(spot.i, spot.j));
      if (!tile) continue;
      roads.push(...(tile.roads ?? []));
      buildings.push(...(tile.buildings ?? []));
    }
  }
  return { roads, buildings };
}

/**
 * `list` (Task 1 rows) placed against the tile grid: `{ byTile: Map<id, rows>, dropped }`. Each fountain is placed
 * (Task 2's `placeFountains`) against the roads and buildings of the 3 x 3 neighbourhood of the tile its own (x, z)
 * falls in, then filed under the tile its **placed** point lands in (a fountain pushed across an edge still lands in
 * exactly one tile, against the neighbour's roads). A placed point that falls outside the grid is dropped silently
 * (never happens for a frame-cut list; the tests cut a grid smaller than the frame). Deterministic: `placeFountains`
 * sorts its own output, so the input order of `list` never changes a tile's rows.
 */
export function fountainsForTiles(list, tilesById, grid) {
  const byOrigin = new Map();
  for (const row of list) {
    const { i, j } = tileOfPoint(row[0], row[1], grid);
    const id = tileId(i, j);
    if (!byOrigin.has(id)) byOrigin.set(id, []);
    byOrigin.get(id).push(row);
  }

  const byTile = new Map();
  const dropped = { inBuilding: 0 };
  for (const [id, rows] of byOrigin) {
    const { i, j } = parseTileId(id);
    const { roads, buildings } = neighbourhood(i, j, tilesById, grid);
    const { placed, dropped: localDropped } = placeFountains(rows, roads, buildings);
    dropped.inBuilding += localDropped.inBuilding;
    for (const row of placed) {
      const spot = tileOfPoint(row[0], row[1], grid);
      if (!inGrid(spot, grid)) continue;
      const targetId = tileId(spot.i, spot.j);
      if (!byTile.has(targetId)) byTile.set(targetId, []);
      byTile.get(targetId).push(row);
    }
  }
  for (const rows of byTile.values()) rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { byTile, dropped };
}
