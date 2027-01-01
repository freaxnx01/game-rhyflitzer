// #1535: the patrol's measured checks. Each one measures what the page draws -- the terrain mesh (zuerich-ground.js: a vertex
// on the 4 m data, zuerich-terrain.js), the wall foot and facade ground (zuerich-building-facts.js), the water at its
// level, the deck ends (zuerich-bridges.js), the road ribbons (zuerich-roads.js) and the car's own simulation -- and gives a
// finding { kind, id, x, z, value, text } where it is off by more than its threshold. Pure: no three.js, no DOM.
import { makeGrid, gridAdd, gridQuery, bridgeSurfaceAt } from '../../../world.js';
import { heightAt, densified, pointInRing, roadRibbon, lampDepth, LAMP_ON_ROAD, UNDRIVABLE } from './zuerich-geom.js';
import { footprintSamples, groundRange, plinthBase, ringCentre, drawnHeight, streetDatum, streetEdge } from './zuerich-building-facts.js';
import { createGroundRoadIndex } from './zuerich-bridges.js';
import { CEILING, KEEP, UNDERPASS, lineSamples } from './zuerich-tunnels.js';
import { createKeepIndex, waterLevelAt } from './zuerich-water.js';
import { capSurface } from './zuerich-surface.js';
import { surfaceHeightAt } from './zuerich-terrain.js';
import { threeLib } from './zuerich-tile-fade.js';
import { bridgeBuffers } from './zuerich-bridge-mesh.js';
import { SLICE, inSlice } from './zuerich-slice.js';
import { tileLampSpots, lampFeet } from './zuerich-street-lamps.js';
import { lampsClearOfRoofs } from './zuerich-open-roofs.js';
import { openRoofsOfTile } from './zuerich-open-roof-data.js';
import { BULLDOG } from '../../../bulldog.js';
import { WEBGPU_LIMITS, fitsLimits, shownWallSet, datumPiecesOf } from './zuerich-building-plan.js';
import { tubeTopAt, tubeTopUnder } from './zuerich-over-tube.js';
import { CUTTING, DRIVABLE, tubeOwnsGround, wallPoint, standsFree } from './zuerich-cuttings.js';
import { groundOverSeat } from './zuerich-rail-bed.js';
import { isDrivable } from './zuerich-patrol-route.js';
import { createRibbonField, edgeFindings, bumpFindings, overlapFindings, lineHeights } from './zuerich-patrol-uneven.js';
import { edgeViewOf } from './zuerich-ground-grid.js';
import { parseTileId, tileId, tileOf } from './zuerich-tile-grid.js';
import { FACADE, deepestThrough } from './zuerich-road-facade.js';

/** German labels for the panel, one per kind; the order is the panel's counter order. */
export const KIND_LABELS = {
  floating: 'Haus schwebt',
  roof: 'Dach schwebt',
  buried: 'Gelände an der Fassade',
  streetGap: 'Erdgeschoss über der Strasse',
  water: 'Gelände im Wasser',
  houseInWater: 'Haus im Wasser',
  bridgeStep: 'Brückenstufe',
  road: 'Strasse vs. Gelände',
  tunnelRoad: 'Strasse im Tunnel sichtbar',
  lamp: 'Laterne auf der Strasse',
  fall: 'Auto stürzt',
  sunk: 'Auto im Gelände',
  sinking: 'Auto versinkt',
  stuck: 'Auto steckt fest',
  roadThroughBuilding: 'Strasse durch Haus',
  pierTilt: 'Pfeiler schief',
  waterOverRail: 'Wasser über Gleis',
  terrainOverRail: 'Gelände über Gleis',
  waterSliver: 'Wasser auf trockenem Boden',
  landmarkFloat: 'Landmark schwebt',
  landmarkBuried: 'Landmark im Gelände',
  houseInTube: 'Haus ragt in Tunnelröhre',
  cuttingEnd: 'Einschnitt endet mit Stufe',
  wallMissing: 'Stützmauer fehlt',
  terrainOverRoad: 'Gelände über Fahrbahn',
  wallFree: 'Mauer steht frei',
  wallGap: 'Mauer hat Lücke',
  wallEndJump: 'Mauerende springt',
  roadCrossfall: 'Strasse hängt quer',
  roadEdge: 'Strassenrand passt nicht zum Boden',
  roadBump: 'Buckel in der Fahrbahn'
};

export const THRESHOLDS = {
  floating: 0.5,     // m the wall foot stands over the lowest drawn ground under the footprint
  buried: 1.5,       // m the drawn ground rises over the street datum the facade is drawn from since #1576 (1 to 1.5 m: a slope cutting a shop window, #1535 patrol review)
  streetGap: 0.5,    // m the storey grid's origin (the street datum, #1576) stands over the lowest drawn ground along the street wall
  water: 0.3,        // m the drawn ground stands over the water surface
  houseInWater: 0.2, // m a wall foot may stand under the water level of the body its centre is in (#1588: piles bury it a little)
  waterShore: 3,     // m inside the outline before a water sample counts (the mesh makes every shore a slope)
  bridgeStep: 0.4,   // m between a deck end and the road or deck it meets
  road: 1.5,         // m between a road ribbon and the drawn ground
  tunnelRoad: 10,    // m from a portal a drawn line may still run in a tube (#1590: the mouth, where the ribbon belongs)
  lamp: LAMP_ON_ROAD,    // m a lamp foot may stand inside a road ribbon (post foot radius 0.13 m, zuerich-roads.js, #1870; #2057: the shared constant)
  roadThroughBuilding: FACADE.car,  // m a drivable ground road's line may run inside a footprint: the car's collision radius, deeper it cannot follow (#2803)
  fall: 1.0,         // m the car drops between leaving the ground and landing
  sunk: 1.0,         // m the drawn ground stands over the car
  roof: 0.3,         // m the roof's lowest point stands over the walls' lowest top
  sinking: 0.25,     // m the drawn ground stands over a corner of the car's body, down on the wheels' plane
  sinkingBody: 0.05, // m of that corner's drawn bodywork in the ground (it hangs CAR_DRAWN.clearance over the wheels' plane, #2834) ...
  sinkingWheel: 0.2, // m ... or of a wheel (0.63 m tall): one of the two has to be in the ground as well, or nothing shows
  pierTilt: 0.3,     // m a pier's top ring may stand sideways of its bottom ring (#1791 / PR#1916, #1941)
  pierSide: 2.5,     // m the widest side a plan square column may have (a wider one is a slab, #1791 / PR#1916, #1941)
  waterOverRail: 0.05, // m the water level may stand over a ground track's seat (#1589 / PR#1886, #1941)
  terrainOverRail: 0.3,   // m the drawn ground may stand over a ground track's seat at its centre line (#2503)
  terrainOverSleeper: 0.5, // m it may at a sleeper end, 1.3 m beside it (#2503)
  landmarkFloat: 0.5,  // m a landmark's foot may stand over the lowest drawn ground under it (PR#1938, #1941)
  landmarkBuried: 15,  // m the landmark's top may stand under the highest drawn ground under it (PR#1938, #1941)
  cuttingEnd: 1.0,    // m of bench top over the ground per m along the first CUTTING_END_WINDOW m of a free end (#2404)
  wallFree: 6,        // m: a wall peaking this high with less than WALL_PLATEAU of plateau stands free (#2621)
  wallGap: 1.5,       // m between two cuttings' wall feet before the wall between them reads as a hole (#2621)
  wallEndJump: 2,     // m of bench top over the ground per m along the first CUTTING_END_WINDOW m of a DEAD end (#2621)
  wallMissing: 3,     // m of bank over the road, with no wall drawn on it, over a run of CUTTING.minLength m (#2621)
  terrainOverRoad: 0.5,  // m of drawn terrain standing over a road ribbon inside the carriageway (#2621)
  crossfall: 0.1,    // m of the drawn ground's rise across the carriageway per m of width, over a run of 6 m (#1877)
  roadEdge: 1.0,     // m the drawn ribbon's edge stands over the ground beside it AND over the ground under it (the grid's edge gap, #2735; its red limit is 0.3, far too fine for a city of banks and walls, #2746)
  roadBump: 2.0,     // m a drawn ribbon's centre line stands over or under the chord between the points 6 m before and after it (#2746)
  roadOverlap: 1.0   // m a drawn ribbon stands over another ribbon drawn at the same point (#2746)
};

const WALL_PLATEAU = 4;            // m: the part of a wall within WALL_PLATEAU_SHARE of its peak, before it is a spike
const WALL_PLATEAU_SHARE = 0.9;     // of the peak (#2621)
const WALLS_MEET = Object.freeze({ foot: 0.4, top: 0.1 });   // m: two walls whose ends stand this close carry each other on; a coping reaches 0.4 m back (#2837)
const WALL_GAP_WALL = 3;           // m: both walls this tall one sample in from their near ends before it is a hole

const MODE_LABELS = { photo: 'Foto', derived: 'Abgeleitet', procedural: 'Prozedural' };   // main.js FACADE_LABELS
// the bulldog's capsule (bulldog.js): its body ends hl + r ahead and behind the centre and r to each side
const CAR_REACH = BULLDOG.collision.hl + BULLDOG.collision.r;
const CAR_HALF_WIDTH = BULLDOG.collision.r;
// #2834: the car as it is drawn, in m on the wheels' ground: assets/bulldog.glb scaled to TAXI_LENGTH_M (poc-car.js; the test reads the
// model). The bodywork's lowest point hangs CLEARANCE over the ground the wheels stand on, the wheels touch it at WHEEL_ALONG and WHEEL_ACROSS.
export const CAR_DRAWN = Object.freeze({ clearance: 0.278, wheelAlong: 1.342, wheelAcross: 0.816 });

const ROAD_LIFT = 0.06;          // zuerich-roads.js
const FOOT_STEP = 1;             // m between the samples along a footprint
const RIBBON_STEP = 2;           // m between the samples along a road ribbon edge
const SHARD_STEP = 1;            // m at most between the samples along and across a carriageway the terrain is looked for on: a shard of 1.5 m must not fall between them (#2834)
const WATER_SPACING = 6;         // m between the water samples
const CELL = 24;                 // m: water samples and car events in one cell are one finding
const JOINT_GAP = 0.5;           // m: two deck ends this close meet (zuerich-bridges.js)
const AIR = 0.3;                 // m over the ground before the car counts as in the air
const LANDED = 0.05;
const VIEW_DISTANCE = 15;        // m from the object a viewpoint likes to stand
const VIEW_REACH = 45;           // m: roads further away give no viewpoint
const VIEW_STEP = 2;             // m between the road points a viewpoint is picked from
const TUBE_STEP = 10;            // m between the samples of a line that are tested against the tunnels
const TUBE_WINDOW = 10;          // m of the line around a sample whose share in a tube decides
const TUBE_SHARE = 0.5;          // of that window in the tube: the line runs in it (zuerich-rail.js TUNNEL_SHARE)
const RAIL_RUN = 2;              // samples in a row the ground must stand over a track before it is a finding (#2503)
const CUTTING_END_WINDOW = 12;   // m from a cutting's end the patrol measures the bench's rise over (#2404)
const CROSSFALL_RUN = 6;         // m a street must hang across the threshold before it is a finding (#1877)

const m1 = (value) => Math.abs(value).toFixed(1);
const cellId = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/**
 * The height of the terrain mesh zuerich-ground.js draws: since #1541 it is the data's own triangles
 * (zuerich-terrain.js), exactly what heightAt samples, so the mesh is heightAt.
 */
export function terrainMesh(terrain) {
  return (x, z) => heightAt(terrain, x, z);
}

/**
 * A building's wall foot against the drawn ground under its footprint (floating), per wall the drawn ground against where
 * that wall's window rows start (buried: the ground climbs over the windows), and (#1588) its wall foot against the water
 * level of the body its centre stands in, if any (houseInWater: the plinth/pile margin may bury it a little, not drown it).
 * `ground` is the terrain, `mesh` the drawn one, `plan` what zuerich-buildings.js draws the house from
 * (zuerich-building-plan.js): its `base`, `eaves`, `foot` and `walls` [{ from, to, rowStart }] (#1543: the rows start per
 * wall, over the highest ground along it, counted up from the street datum since #1576 -- as the plan and the buried check
 * both do here). A wall whose rows start at or over the eaves has no windows. `waterLevel` is
 * `waterLevelAt(view.water, cx, cz)` (zuerich-water.js), or null on land. `streetPieces` (#1576) are the datum's street
 * pieces (datumPiecesOf): the house's street datum is worked out from them, the buried rows are measured from it, and
 * streetGap checks the storey grid's origin (that datum) against the lowest drawn ground along the street wall.
 */
export function checkBuilding(building, { ground, mesh, plan, waterLevel = null, streetPieces = [] }) {
  const [cx, cz] = ringCentre(building.ring);
  const base = ground(cx, cz);
  const groundUnder = groundRange(building.ring, ground);
  const foot = plinthBase({ base, ground: groundUnder });
  const datum = streetDatum({ ring: building.ring, base, streetPieces, ground, lo: groundUnder.lo });
  const drawn = footprintSamples(building.ring, FOOT_STEP).map(([x, z]) => ({ x, z, y: mesh(x, z) }));
  const lowest = drawn.reduce((a, b) => (b.y < a.y ? b : a));
  const found = [];
  // the finding sits where the wall is worst, so the viewpoint faces that wall
  if (foot - lowest.y > THRESHOLDS.floating) {
    const value = foot - lowest.y;
    found.push({ kind: 'floating', id: building.id, x: lowest.x, z: lowest.z, value, text: `Wandfuss ${m1(value)} m über dem Gelände` });
  }
  const buried = worstBuriedWall(plan, datum, mesh);
  if (buried && buried.value > THRESHOLDS.buried) {
    const text = `Gelände ${m1(buried.value)} m über der Fensterreihe (Traufe ${m1(drawnHeight(building))} m)`;
    found.push({ kind: 'buried', id: building.id, x: buried.x, z: buried.z, value: buried.value, text });
  }
  const gap = streetGap(building, { mesh, streetPieces }, datum);
  if (gap) found.push(gap);
  if (typeof waterLevel === 'number' && plan && plan.foot < waterLevel - THRESHOLDS.houseInWater) {
    const value = waterLevel - plan.foot;
    found.push({ kind: 'houseInWater', id: building.id, x: cx, z: cz, value, text: `Wandfuss ${m1(value)} m unter dem Wasserspiegel` });
  }
  return found;
}

// The wall whose drawn ground rises highest over the start of its window rows, counted up from the datum: { value, x, z } at that point, or null.
function worstBuriedWall(plan, datum, mesh) {
  let worst = null;
  if (!plan) return worst;
  for (const wall of plan.walls) {
    const rows = datum + wall.rowStart;
    if (rows >= plan.eaves) continue;
    const [ax, az] = wall.from;
    const [bx, bz] = wall.to;
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / FOOT_STEP));
    for (let k = 0; k <= parts; k++) {
      const x = ax + ((bx - ax) * k) / parts;
      const z = az + ((bz - az) * k) / parts;
      const value = mesh(x, z) - rows;
      if (!worst || value > worst.value) worst = { value, x, z };
    }
  }
  return worst;
}

/**
 * #1576: the storey grid's origin (`origin`, the street datum the page draws from) over the lowest drawn ground along the
 * wall that faces the street -- the ground storey hanging over the pavement. With the datum as the origin the check is
 * quiet by construction; it exists to flag the old centre origin coming back. `mesh` is the drawn terrain,
 * `streetPieces` the datum's street pieces (datumPiecesOf). Without a usable street wall there is nothing to measure.
 */
export function streetGap(building, { mesh, streetPieces }, origin) {
  const edge = streetEdge(building.ring, streetPieces);
  if (edge < 0) return null;
  const from = building.ring[edge];
  const to = building.ring[(edge + 1) % building.ring.length];
  let lowest = null;
  for (const [x, z] of footprintSamples([from, to], FOOT_STEP)) {
    const y = mesh(x, z);
    if (!lowest || y < lowest.y) lowest = { x, z, y };
  }
  const value = origin - lowest.y;
  if (value <= THRESHOLDS.streetGap) return null;
  return { kind: 'streetGap', id: building.id, x: lowest.x, z: lowest.z, value, text: `Erdgeschoss ${m1(value)} m über der Strasse` };
}

/**
 * PR#1938: a landmark model (`{ id, bounds: { min, max }, ground: { min, max }, inWater }` -- the house rules applied to the
 * model after a re-tile) floating over the drawn ground it replaces, or sitting in it. `ground` is groundUnder(id) (main.js): the
 * range of the terrain along the outlines of the buildings the model replaces. `inWater` is the water exception: a foot legitimately
 * stands under the surface on a quay (the Rathaus), so the deep-burial rule is skipped there; the float and top-clearance rules
 * still apply.
 */
export function checkLandmark({ id, bounds, ground, inWater }) {
  const x = (bounds.min[0] + bounds.max[0]) / 2;
  const z = (bounds.min[2] + bounds.max[2]) / 2;
  const found = [];
  if (bounds.min[1] > ground.min + THRESHOLDS.landmarkFloat) {
    const value = bounds.min[1] - ground.min;
    found.push({ kind: 'landmarkFloat', id: `landmark:${id}`, x, z, value, text: `Landmark ${m1(value)} m über dem Gelände` });
  }
  const underTop = ground.max + THRESHOLDS.landmarkBuried - bounds.max[1];
  const underDepth = !inWater ? ground.min - 20 - bounds.min[1] : -Infinity;
  const buried = Math.max(underTop, underDepth);
  if (buried > 0) {
    found.push({ kind: 'landmarkBuried', id: `landmark:${id}`, x, z, value: buried, text: `Landmark ${m1(buried)} m im Gelände` });
  }
  return found;
}

function shoreGap(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const [bx, bz] = ring[i];
    const dx = bx - ax;
    const dz = bz - az;
    const length2 = dx * dx + dz * dz;
    const u = length2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / length2));
    best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u));
  }
  return best;
}

/**
 * Points every WATER_SPACING metres inside the slice's water, at least THRESHOLDS.waterShore from the shore and not under a road
 * or house (`keep`, zuerich-water.js: the bed is not carved there on purpose): [{ x, z, level, shore }].
 */
export function waterSamples(water, keep, box = SLICE) {
  const steps = waterSampleSteps(water, keep, box, Infinity);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * #1551: waterSamples as a generator: it yields the number of candidate points tested since the last yield after every `perStep`
 * of them (counted work, no clock), and returns the samples.
 */
export function* waterSampleSteps(water, keep, box = SLICE, perStep = 200) {
  const samples = [];
  let tested = 0;
  for (const body of water) {
    for (const ring of body.rings) {
      const xs = ring.map((p) => p[0]);
      const zs = ring.map((p) => p[1]);
      // #1551: only the part of the ring inside `box` is walked (a lake outline is far bigger than a tile)
      const [x0, x1] = [Math.max(Math.min(...xs), box.x0), Math.min(Math.max(...xs), box.x1)];
      const [z0, z1] = [Math.max(Math.min(...zs), box.z0), Math.min(Math.max(...zs), box.z1)];
      for (let x = Math.ceil(x0 / WATER_SPACING) * WATER_SPACING; x <= x1; x += WATER_SPACING) {
        for (let z = Math.ceil(z0 / WATER_SPACING) * WATER_SPACING; z <= z1; z += WATER_SPACING) {
          if (++tested >= perStep) {
            yield tested;
            tested = 0;
          }
          if (!inSlice(x, z, box) || !pointInRing(x, z, ring) || keep(x, z)) continue;
          const shore = shoreGap(ring, x, z);
          if (shore >= THRESHOLDS.waterShore) samples.push({ x, z, level: body.level, shore });
        }
      }
    }
  }
  return samples;
}

/** The drawn ground at a water sample against the water level: a finding when the ground shows through the water. */
export function checkWaterPoint(sample, mesh) {
  const rise = mesh(sample.x, sample.z) - sample.level;
  if (rise <= THRESHOLDS.water) return null;
  return { kind: 'water', id: cellId(sample.x, sample.z), x: sample.x, z: sample.z, value: rise, text: `Gelände ${m1(rise)} m über dem Wasser` };
}

/** The triangle centroids of a surface ({ positions, indices }) that fall outside `ring`: [[x, z], ...]. */
export function triangleCentroidsOutside(ring, positions, indices) {
  const outside = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const x = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3;
    const z = (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3;
    if (!pointInRing(x, z, ring)) outside.push([x, z]);
  }
  return outside;
}

/**
 * #1940: a drawn water cap (capSurface(ring), the flat triangulation zuerich-ground.js's waterMesh draws) with a triangle whose
 * centroid lies outside its own ring -- a blue sliver on dry ground. On healthy data (one ring, flatly triangulated) this never
 * happens; the check guards a bad triangulation. `lib` is three's (or a fake, as the other builders take -- zuerich-bridge-mesh.js).
 */
export function checkWaterTriangles(body, lib = threeLib) {
  if (!lib) return null;   // no three.js to triangulate with (node without a fake lib): nothing to measure against
  for (const ring of body.rings) {
    const { positions, indices } = capSurface(ring, () => body.level, lib);
    const [first] = triangleCentroidsOutside(ring, positions, indices);
    if (!first) continue;
    const [x, z] = first;
    return { kind: 'waterSliver', id: `sliver:${cellId(x, z)}`, x, z, value: 0, text: 'Wasserfläche ausserhalb des Ufers' };
  }
  return null;
}

const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= JOINT_GAP;

function endPoint(piece, index) {
  return index === 0 ? { at: piece.pts[0], t: 0 } : { at: piece.pts[piece.pts.length - 1], t: piece.len };
}

// The surface of another road deck whose end meets this point, or null.
function jointSurface(piece, at, decks) {
  for (const other of decks) {
    if (other === piece) continue;
    for (const index of [0, 1]) {
      const end = endPoint(other, index);
      if (near(end.at, at)) return bridgeSurfaceAt(other, end.t);
    }
  }
  return null;
}

/**
 * The ends of the road decks (footbridges left out: the car never drives them) with what they meet: { piece, index, x, z, y,
 * bank, joint } -- `bank` is the next deck's end height at a joint, else the terrain under a ground road there. An end that meets
 * neither is left out.
 */
export function bridgeEnds(pieces, roads, ground) {
  const decks = pieces.filter((piece) => !piece.foot);
  const groundRoads = createGroundRoadIndex(roads, ground);
  const ends = [];
  for (const piece of decks) {
    for (const index of [0, 1]) {
      const { at, t } = endPoint(piece, index);
      const joint = jointSurface(piece, at, decks);
      const bank = joint ?? (groundRoads.surfaceAt(at[0], at[1]) > -Infinity ? ground(at[0], at[1]) : null);
      if (bank === null) continue;
      ends.push({ piece, index, x: at[0], z: at[1], y: bridgeSurfaceAt(piece, t), bank, joint: joint !== null });
    }
  }
  return ends;
}

/** A deck end that stands over or under what it meets by more than THRESHOLDS.bridgeStep: the car cannot drive on smoothly. */
export function checkBridgeEnd(end) {
  const step = end.y - end.bank;
  if (Math.abs(step) <= THRESHOLDS.bridgeStep) return null;
  const name = end.piece.road.n ? `${end.piece.road.n}: ` : '';
  const text = end.joint
    ? `${name}Stufe ${m1(step)} m zum nächsten Brückenstück`
    : `${name}Deck ${m1(step)} m ${step > 0 ? 'über' : 'unter'} der Strasse`;
  return { kind: 'bridgeStep', id: `${end.piece.road.id}:${end.index}`, x: end.x, z: end.z, value: step, text };
}

// A ring's centre and the lengths of its sides, in the xz plane (ring: [[x, y, z], ...], same y within one ring).
function ringPlan(ring) {
  const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length;
  const cz = ring.reduce((a, p) => a + p[2], 0) / ring.length;
  const sides = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return Math.hypot(q[0] - p[0], q[2] - p[2]);
  });
  return { x: cx, z: cz, sides };
}

/**
 * #1941: a pier (the real corners addColumn drew, `{ top, bottom }`, each a ring of 4 vertices) that is not an upright square
 * column: its top ring stands sideways of its bottom ring by more than THRESHOLDS.pierTilt, or either ring has a plan side
 * over THRESHOLDS.pierSide or over the column's own height -- the pre-#1791 pier drawn as one wide, tilted slab.
 */
export function checkPier(pier) {
  const top = ringPlan(pier.top);
  const bottom = ringPlan(pier.bottom);
  const height = pier.top[0][1] - pier.bottom[0][1];
  const tilt = Math.hypot(top.x - bottom.x, top.z - bottom.z);
  const maxSide = Math.max(...top.sides, ...bottom.sides);
  let value = null;
  if (tilt > THRESHOLDS.pierTilt) value = tilt;
  else if (maxSide > THRESHOLDS.pierSide || maxSide > height) value = maxSide;
  if (value === null) return null;
  const id = `pier:${Math.round(bottom.x)},${Math.round(bottom.z)}`;
  return { kind: 'pierTilt', id, x: bottom.x, z: bottom.z, value, text: `Pfeiler ${m1(value)} m schief` };
}

// The largest gap between one edge of a ribbon (vertex heights from the terrain, straight between) and the drawn ground.
function edgeGap(positions, offset, ground, mesh) {
  let worst = { gap: 0, x: positions[offset], z: positions[offset + 2] };
  const count = positions.length / 6;
  for (let i = 1; i < count; i++) {
    const ax = positions[(i - 1) * 6 + offset];
    const az = positions[(i - 1) * 6 + offset + 2];
    const bx = positions[i * 6 + offset];
    const bz = positions[i * 6 + offset + 2];
    const ay = ground(ax, az);
    const by = ground(bx, bz);
    const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / RIBBON_STEP));
    for (let k = 0; k <= parts; k++) {
      const u = k / parts;
      const x = ax + (bx - ax) * u;
      const z = az + (bz - az) * u;
      const gap = ay + (by - ay) * u + ROAD_LIFT - mesh(x, z);
      if (Math.abs(gap) > Math.abs(worst.gap)) worst = { gap, x, z };
    }
  }
  return worst;
}

/** A ground road's ribbon against the drawn ground (bridges follow their deck and are left out): over or under it by more than 1.5 m. */
export function checkRoad(road, { ground, mesh }) {
  if (road.bridge) return null;
  const { positions } = roadRibbon(road.pts, Math.max(road.w || 4, 2.5));
  if (positions.length === 0) return null;
  const left = edgeGap(positions, 0, ground, mesh);
  const right = edgeGap(positions, 3, ground, mesh);
  const worst = Math.abs(left.gap) >= Math.abs(right.gap) ? left : right;
  if (Math.abs(worst.gap) <= THRESHOLDS.road) return null;
  const name = road.n ? `${road.n}: ` : '';
  return {
    kind: 'road', id: road.id, x: worst.x, z: worst.z, value: worst.gap,
    text: `${name}Strasse ${m1(worst.gap)} m ${worst.gap > 0 ? 'über' : 'unter'} dem Gelände`
  };
}

/**
 * #2803: a drivable ground road whose line runs inside one of `buildings` (the tile's `{ ring }` footprints) deeper than the car's collision
 * radius (THRESHOLDS.roadThroughBuilding): the car reaches the wall and stands, the autopilot reports `stuck`. The page clears such stretches when a
 * tile loads (zuerich-road-facade.js clearRoad), so a finding is a stretch that rule missed (a footprint in the neighbour tile). The deepest run wins.
 */
export function checkRoadThroughBuilding(road, buildings) {
  const worst = deepestThrough(road, buildings);
  if (!worst || worst.run.depth < THRESHOLDS.roadThroughBuilding) return null;
  const { building, run } = worst;
  const samples = densified(road.pts, FACADE.step);
  const [x, z] = samples[run.deepest];
  const name = road.n ? `${road.n}: ` : '';
  return {
    kind: 'roadThroughBuilding', id: `${road.id}:${building.id}`, x, z, value: run.depth,
    text: `${name}Strasse läuft ${m1(run.depth)} m tief durch ein Haus (${run.length.toFixed(0)} m lang)`
  };
}

/**
 * #1870: a lamp post (`spot`, zuerich-geom.js lampSpots) standing on the drawn ribbon of any of `roads` -- not only
 * the road it was placed for (most hits are a lamp beside road A landing on road B at a junction). Bridges and
 * UNDRIVABLE classes (footway, steps, path, cycleway) are not roads here; #2057: the depth itself is lampDepth
 * (zuerich-geom.js), the same rule lampSpots drops spots by, so the check and the placement cannot drift apart.
 * The road whose ribbon reaches deepest wins.
 */
export function checkLamp(spot, roads) {
  const worst = lampDepth(spot, roads);
  if (!worst || worst.depth <= THRESHOLDS.lamp) return null;
  const { depth, road } = worst;
  const name = road.n ? ` (${road.n})` : '';
  const id = `lamp:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`;
  return { kind: 'lamp', id, x: spot.x, z: spot.z, value: depth, text: `Laterne ${m1(depth)} m auf der Fahrbahn${name}` };
}

/**
 * #2404: a cutting's end (`end` 0 or 1, `cutting.pts` as zuerich-cuttings.js bakes them) whose bench steps out of the
 * ground: the steepest rise of the baked top over the ground at the wall foot, per metre, along the first
 * CUTTING_END_WINDOW m in from that end, over THRESHOLDS.cuttingEnd -- the bench jumps out of the ground within one
 * sample at a plain mouth. A FREE end (the road runs on past it on the ground) fades its bench in over CUTTING.runIn;
 * the bake marks it `cutting.free[end]`, and data without the mark falls back to the end sample's own top standing on
 * the ground (a wall under CUTTING.minWall is none at all). A DEAD end stops against something (a tunnel mouth, a
 * house, another road, the end of the road) and is skipped: its step is by design. `ground` is the terrain
 * (view.heightAt).
 */
export function checkCuttingEnd(cutting, end, ground) {
  const pts = cutting.pts;
  const k = end === 0 ? 0 : pts.length - 1;
  const free = cutting.free?.[end] ?? pts[k][3] - ground(...wallPoint(cutting, k)) <= CUTTING.minWall;
  if (!free) return null;
  const worst = endRise(cutting, end, ground);
  if (!worst || worst.slope <= THRESHOLDS.cuttingEnd) return null;
  const [x, z] = pts[k];
  return {
    kind: 'cuttingEnd', id: `cuttingEnd:${x.toFixed(1)},${z.toFixed(1)}`, x, z, value: worst.slope,
    text: `Einschnitt endet mit Stufe: ${m1(worst.slope)} m pro m, ${m1(worst.rise)} m Wand auf ${Math.round(worst.dist)} m`
  };
}

/**
 * #2621: the measure checkCuttingEnd (#2404) and checkWallEndJump share: the steepest rise of a cutting's baked top over
 * the ground at its wall foot, per metre, along the first CUTTING_END_WINDOW m in from `end` (0 or 1) -- { slope, rise,
 * dist } at the steepest step, or null. A free end faded over CUTTING.runIn gives a slope under THRESHOLDS.cuttingEnd; a
 * plain mouth or a dead end against dropped samples steps out of the ground within one sample.
 */
export function endRise(cutting, end, ground) {
  const pts = cutting.pts;
  const n = pts.length;
  const k = end === 0 ? 0 : n - 1;
  let worst = null;
  let dist = 0;
  let prev = pts[k][3] - ground(...wallPoint(cutting, k));
  for (let i = 1; i < n; i++) {
    const a = end === 0 ? i - 1 : n - i;
    const b = end === 0 ? i : n - 1 - i;
    const step = Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]);
    dist += step;
    if (dist > CUTTING_END_WINDOW) break;
    const rise = pts[b][3] - ground(...wallPoint(cutting, b));
    const slope = Math.abs(rise - prev) / (step || 1);
    if (!worst || slope > worst.slope) worst = { slope, rise, dist };
    prev = rise;
  }
  return worst;
}

/**
 * #2621: a cutting's DEAD end -- one that stops against something (dropped tunnel samples, a house, another road, the
 * end of the road), the case checkCuttingEnd skips by design -- whose bench jumps out of the ground: endRise's slope
 * over THRESHOLDS.wallEndJump. The wall ends standing 8.5 m in the air where its run was cut short (#2621 cause A).
 */
export function checkWallEndJump(cutting, end, ground) {
  const pts = cutting.pts;
  const k = end === 0 ? 0 : pts.length - 1;
  const free = cutting.free?.[end] ?? pts[k][3] - ground(...wallPoint(cutting, k)) <= CUTTING.minWall;
  if (free || cutting.wing?.[end]) return null;   // #2858: a hill portal's wing carries the wall on
  const worst = endRise(cutting, end, ground);
  if (!worst || worst.slope <= THRESHOLDS.wallEndJump) return null;
  const [x, z] = pts[k];
  return {
    kind: 'wallEndJump', id: `wallEndJump:${x.toFixed(1)},${z.toFixed(1)}`, x, z, value: worst.slope,
    text: `Mauerende springt: ${m1(worst.slope)} m pro m, ${m1(worst.rise)} m Wand auf ${Math.round(worst.dist)} m`
  };
}

/**
 * #2621: a drawn cutting standing as a free triangle: its wall peaks at THRESHOLDS.wallFree while the part of it within
 * WALL_PLATEAU_SHARE of that peak spans less than WALL_PLATEAU m -- no plateau at all (the Seilergraben 22 m run, both
 * ends free, faded to 0.5 - 9.8 - 0.5 m). #2635: also a wall with both ends free whose peak is over CUTTING.freeRatio of its
 * length (standsFree): the quarter fade leaves a plateau, but it still stands as an arch. One finding per cutting, at its
 * peak; `value` is the peak wall height.
 */
export function checkWallFree(cutting) {
  const walls = cutting.pts.map(([, , floor, top]) => top - floor);
  const peak = Math.max(...walls);
  if (peak < THRESHOLDS.wallFree) return null;
  let first = -1;
  let last = -1;
  walls.forEach((wall, k) => {
    if (wall < WALL_PLATEAU_SHARE * peak) return;
    if (first < 0) first = k;
    last = k;
  });
  // #2858: a peak at the end a hill portal's wing carries on: the wing is the rest of its plateau
  if ((cutting.wing?.[0] && first === 0) || (cutting.wing?.[1] && last === walls.length - 1)) return null;
  let span = 0;
  for (let k = first; k < last; k++) {
    span += Math.hypot(cutting.pts[k + 1][0] - cutting.pts[k][0], cutting.pts[k + 1][1] - cutting.pts[k][1]);
  }
  const tooTall = standsFree(cutting);
  if (span >= WALL_PLATEAU && !tooTall) return null;
  const peakAt = walls.indexOf(peak);
  const [x, z] = cutting.pts[peakAt];
  return {
    kind: 'wallFree', id: `wallFree:${x.toFixed(1)},${z.toFixed(1)}`, x, z, value: peak,
    text: tooTall
      ? `Mauer steht frei: ${m1(peak)} m hoch, beide Enden frei, über ${CUTTING.freeRatio * 100} % ihrer Länge`
      : `Mauer steht frei: ${m1(peak)} m hoch auf ${m1(span)} m Plateau`
  };
}

const lastOf = (cutting, end) => (end === 0 ? 0 : cutting.pts.length - 1);

// Whether two walls meet in one point at the ends `endA` and `endB`, both still standing and equally high there.
function wallsRunOn(a, endA, b, endB) {
  const [[fx, fz], [gx, gz]] = [wallPoint(a, lastOf(a, endA)), wallPoint(b, lastOf(b, endB))];
  const [one, other] = [a.pts[lastOf(a, endA)], b.pts[lastOf(b, endB)]];
  return Math.hypot(fx - gx, fz - gz) < WALLS_MEET.foot && Math.abs(one[3] - other[3]) < WALLS_MEET.top && one[3] - one[2] >= WALL_GAP_WALL;
}

/**
 * #2621: two drawn cuttings whose wall feet at `endA` of `a` and `endB` of `b` lie within THRESHOLDS.wallGap of each
 * other, each carrying WALL_GAP_WALL m of wall one sample in from that end: the wall falls to the ground between them
 * and opens a notch (the 0.36 m V hole at the Weinbergstrasse OSM way change). One finding per pair, between the feet;
 * `value` is the gap. #2837: two walls that meet in one point and are as high there carry each other on: no hole.
 */
export function checkWallGap(a, endA, b, endB) {
  const footOf = (cutting, end) => wallPoint(cutting, end === 0 ? 0 : cutting.pts.length - 1);
  const [fx, fz] = footOf(a, endA);
  const [gx, gz] = footOf(b, endB);
  const gap = Math.hypot(fx - gx, fz - gz);
  if (gap >= THRESHOLDS.wallGap) return null;
  // a wall half a metre long between two others has both its ends near theirs: joined at either, there is no gap between the two
  if (wallsRunOn(a, endA, b, endB) || wallsRunOn(a, 1 - endA, b, endB) || wallsRunOn(a, endA, b, 1 - endB)) return null;
  const wallIn = (cutting, end) => {
    const k = end === 0 ? 1 : cutting.pts.length - 2;
    return cutting.pts[k][3] - cutting.pts[k][2];
  };
  const [one, other] = [wallIn(a, endA), wallIn(b, endB)];
  if (one < WALL_GAP_WALL || other < WALL_GAP_WALL) return null;
  const x = (fx + gx) / 2;
  const z = (fz + gz) / 2;
  return {
    kind: 'wallGap', id: `wallGap:${x.toFixed(1)},${z.toFixed(1)}`, x, z, value: gap,
    text: `Mauer hat Lücke: ${m1(gap)} m breit, Wand ${m1(one)} m und ${m1(other)} m`
  };
}

/**
 * #2621: a drivable road that lies THRESHOLDS.wallMissing m or more under the ground beside it, with no wall drawn
 * there: the bank the generator dropped (over a tube it believed owned the ground, at a house, short of minLength)
 * reads as a missing Stützmauer -- the issue's own case is the Weinbergstrasse over the Hirschengraben rail tube.
 * Per side, every RIBBON_STEP m along the centre line, the bank is read exactly as zuerich-cuttings.js reads it at
 * its own bake: the ground at the probe (hw + CUTTING.probe) over the road's own ground, less the slope that carries
 * on to `far`, so an ordinary hillside street is not taken for a wall (#1989). The wall is looked for at the wall line
 * (hw + kerb): no ring within 2 m (cuttings.wallsNear) and no tube that owns the ground there (tubeOwnsGround).
 * A run of at least CUTTING.minLength m -- a shorter bank the generator drops on purpose, so it is no defect -- is
 * the finding, at its deepest sample. One finding per road.
 */
export function checkWallMissing(road, { ground, cuttings, tunnels = null }) {
  if (!DRIVABLE.has(road.cls) || road.bridge || road.area || (road.pts?.length ?? 0) < 2) return null;
  const hw = Math.max(road.w || 4, 2.5) / 2;
  let worst = null;
  for (const side of [-1, 1]) {
    const at = (lat) => (x, z, ux, uz) => [x - uz * side * lat, z + ux * side * lat];
    let run = 0;
    let depth = null;
    for (const { x, z, ux, uz } of lineSamples(road.pts, RIBBON_STEP)) {
      const centre = ground(x, z);
      const [wx, wz] = at(hw + CUTTING.kerb)(x, z, ux, uz);
      // wallsNear files its rings by 32 m cell, so the answer is one lookup and no allocation -- the coarseness is
      // ours to filter out: a wall counts where one of its rings reaches within the 2 m asked about.
      const walled = [...(cuttings?.wallsNear(wx, wz, 2) ?? [])].some((ring) => shoreGap(ring, wx, wz) <= 2);
      if (!Number.isFinite(centre) || walled || tubeOwnsGround(tunnels, wx, wz, centre)) {
        run = 0;
        depth = null;
        continue;
      }
      const top = ground(...at(hw + CUTTING.probe)(x, z, ux, uz));
      const slope = ground(...at(hw + CUTTING.far)(x, z, ux, uz));
      const bank = top - centre - Math.max(0, slope - top);
      if (!Number.isFinite(bank) || bank < THRESHOLDS.wallMissing) {
        run = 0;
        depth = null;
        continue;
      }
      run += RIBBON_STEP;
      if (!depth || bank > depth.value) depth = { value: bank, x: wx, z: wz };
      if (run >= CUTTING.minLength && (!worst || depth.value > worst.value)) worst = { ...depth, run };
    }
  }
  if (!worst) return null;
  return {
    kind: 'wallMissing', id: `wallMissing:${worst.x.toFixed(1)},${worst.z.toFixed(1)}`, x: worst.x, z: worst.z,
    value: worst.value, text: `Stützmauer fehlt: ${m1(worst.value)} m Böschung auf ${Math.round(worst.run)} m ohne Mauer`
  };
}

/**
 * #2621: drawn terrain standing up through a ground road's carriageway: the drawn surface (`drawnAt`, surfaceHeightAt
 * of the tile's cut terrain, zuerich-terrain.js) over the road AT THE SAME POINT (#2834: `ribbonAt(x, z)`, the drawn ribbon, else the
 * road ground chain), at samples across the carriageway (from edge to edge, SHARD_STEP m apart along and across), over
 * THRESHOLDS.terrainOverRoad. Against the centre line's height a street across a slope read as buried: its ribbon climbs with the ground.
 * A corridor cut short at a dead end leaves its lifted corners standing over the road (#2621 cause B). A point the
 * surface does not cover -- a tube, a corridor -- is skipped, and so is a sample whose ribbon lies inside a road tube (`inTube(x, z, y)`,
 * #2795: an underpass keeps 3.6 m of ground over its floor, which the ribbon under it is not covered by). One finding per road, at the worst sample.
 */
export function checkTerrainOverRoad(road, { drawnAt, ribbonAt, inTube = () => false, hidden = () => false }) {
  if (road.bridge || (road.pts?.length ?? 0) < 2) return null;
  const hw = Math.max(road.w || 4, 2.5) / 2;
  let worst = null;
  const rows = Math.max(2, Math.ceil(hw / SHARD_STEP));
  for (const { x, z, ux, uz } of lineSamples(road.pts, SHARD_STEP)) {
    const centre = ribbonAt(x, z);
    if (!Number.isFinite(centre)) continue;
    if (inTube(x, z, centre)) continue;   // #2795: the ribbon lies on a road tube's floor: the ground that stays over the tube is meant
    for (let row = -rows; row <= rows; row++) {
      const lat = (hw * row) / rows;
      const [px, pz] = [x - uz * lat, z + ux * lat];
      const drawn = hidden(px, pz) ? null : drawnAt(px, pz);
      const value = drawn === null ? NaN : drawn - ribbonAt(px, pz);   // null: the ground is cut open there
      if (!Number.isFinite(value)) continue;
      if (value > THRESHOLDS.terrainOverRoad && (!worst || value > worst.value)) worst = { value, x: px, z: pz };
    }
  }
  if (!worst) return null;
  return {
    kind: 'terrainOverRoad', id: `terrainOverRoad:${worst.x.toFixed(1)},${worst.z.toFixed(1)}`, x: worst.x, z: worst.z,
    value: worst.value, text: `Gelände ${m1(worst.value)} m über der Fahrbahn`
  };
}

/**
 * #1877: a ground road that banks across -- the height difference between its two carriageway edges (`ground(x, z)`: #2834, the drawn
 * ribbon where there is one, as the patrol passes it, else the ground the road lies on) over the road's width, every RIBBON_STEP m along the centre line, the edges at half the drawn ribbon's width out on the sample's
 * normal. A finding when a run of consecutive samples over THRESHOLDS.crossfall spans CROSSFALL_RUN m or more: on such a
 * street the terrain clips the body's corners (the ten cells of the issue, before the road bed levelled them). `value`
 * is the crossfall at the run's worst sample; one finding per road. Bridges, areas and ways the car does not drive
 * (isDrivable, zuerich-patrol-route.js -- the roads the road bed treats) are not measured.
 */
export function checkRoadCrossfall(road, ground) {
  if (road.bridge || road.area || !isDrivable(road) || (road.pts?.length ?? 0) < 2) return null;
  const hw = Math.max(road.w || 4, 2.5) / 2;
  let worst = null;
  let run = [];
  const endRun = () => {
    if (run.length * RIBBON_STEP >= CROSSFALL_RUN) {
      const peak = run.reduce((a, b) => (b.value > a.value ? b : a));
      if (!worst || peak.value > worst.value) worst = peak;
    }
    run = [];
  };
  for (const { x, z, ux, uz } of lineSamples(road.pts, RIBBON_STEP)) {
    const left = ground(x - uz * hw, z + ux * hw);
    const right = ground(x + uz * hw, z - ux * hw);
    if (!Number.isFinite(left) || !Number.isFinite(right)) {
      endRun();
      continue;
    }
    const value = Math.abs(left - right) / (2 * hw);
    if (value > THRESHOLDS.crossfall) run.push({ value, x, z });
    else endRun();
  }
  endRun();
  if (!worst) return null;
  return {
    kind: 'roadCrossfall', id: `roadCrossfall:${road.id}`, x: worst.x, z: worst.z, value: worst.value,
    text: `Strasse hängt quer: ${m1(worst.value)} m pro m Breite`
  };
}

/**
 * #2746: a ground road's drawn ribbon (`tag.road`, its part of the tile's `ribbon`, zuerich-patrol-uneven.js) for uneven spots,
 * measured on what was drawn -- the heights the ribbon took when it was built, so a wedge built before its neighbour had loaded
 * shows. `field` holds the drawn ribbons round it, `view` the ground (edgeViewOf, the ground grid's measure). Three measures, one
 * finding per place (samples within 8 m of one another are one):
 *  - roadEdge: the ribbon's edge over the ground beside it and over the ground under it by more than THRESHOLDS.roadEdge (the grid's edge gap);
 *  - roadBump: the centre line over or under the chord 6 m either side by more than THRESHOLDS.roadBump;
 *  - roadBump: the ribbon more than THRESHOLDS.roadOverlap over another ribbon drawn at the same point.
 * `value` is the gap, the bump or the height difference, positive when the ribbon is the higher.
 */
export function checkRoadUneven({ road, tag }, field, view) {
  if (road.bridge || road.area || !isDrivable(road) || (road.pts?.length ?? 0) < 2) return [];
  const name = road.n ? `${road.n}: ` : '';
  const place = (kind, found, text) => ({
    kind, id: `${kind}:${found.x.toFixed(1)},${found.z.toFixed(1)}`, x: found.x, z: found.z, value: found.value, text: `${name}${text(found.value)}`
  });
  return [
    ...edgeFindings(field, tag, view, THRESHOLDS.roadEdge)
      .map((found) => place('roadEdge', found, (v) => `Strassenrand ${m1(v)} m über dem Boden daneben`)),
    ...bumpFindings(lineHeights(road.pts, field, tag), THRESHOLDS.roadBump, view.excused)
      .map((found) => place('roadBump', found, (v) => `Buckel ${m1(v)} m ${v > 0 ? 'über' : 'unter'} der Fahrbahn davor und dahinter`)),
    ...overlapFindings(field, tag, THRESHOLDS.roadOverlap, view.excused)
      .map((found) => place('roadBump', found, (v) => `zwei Fahrbahnen ${m1(v)} m übereinander`))
  ];
}

const UNEVEN_REACH = 16;   // m of the neighbouring tiles' ribbons the measures see past a tile's box: the 7 m a ribbon reaches over its edge, and more

/**
 * #2746: the drawn ribbons round `tile` as its record keeps them (tile.ribbon: the roads stage's drawn heights): `(road) => { field,
 * ground, tag }` for a road of the tile that is drawn as a ribbon, null for any other and where the record has none (a tile built
 * without its roads stage, or not built yet when the car comes by -- the patrol visits a road when the car is near, and the tile is
 * drawn by then). The field -- the tile's own ribbons and the loaded neighbours' that reach UNEVEN_REACH m into its box -- is made at
 * the first road asked, so a neighbour that loaded since the tile was indexed is in it.
 */
function drawnRibbons(tile, view) {
  const tags = new Map();
  let drawn = null;
  const tagsOf = (record) => {
    const roads = new Map(record.data.roads.map((road) => [road.id, road]));
    return (part) => {
      if (!tags.has(part)) {
        const road = roads.get(part.id);
        tags.set(part, !road || road.bridge || road.area ? null : { road });
      }
      return tags.get(part);
    };
  };
  const build = () => {
    const field = createRibbonField().add(tile.ribbon, tagsOf(tile));
    const { i, j } = tile.id ? parseTileId(tile.id) : { i: NaN, j: NaN };
    const reach = { x0: tile.box.x0 - UNEVEN_REACH, x1: tile.box.x1 + UNEVEN_REACH, z0: tile.box.z0 - UNEVEN_REACH, z1: tile.box.z1 + UNEVEN_REACH };
    for (const [di, dj] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
      const next = view.tile?.(tileId(i + di, j + dj));
      if (next?.ribbon?.parts?.length) field.add(next.ribbon, tagsOf(next), reach);
    }
    return { field, ground: edgeViewOf(view) };
  };
  return (road) => {
    if (!tile.ribbon?.parts?.length) return null;
    const part = tile.ribbon.parts.find((candidate) => candidate.id === road.id);
    const tag = part && tags.get(part) !== null ? (drawn ??= build()) && tags.get(part) : null;
    return tag ? { ...drawn, tag } : null;
  };
}

/**
 * #2834: the heights the page draws a road at, `ribbon` being drawnRibbons' answer for it and `chain(x, z)` the ground its ribbon is
 * laid on, which answers where no ribbon is drawn:
 *  - `top(x, z)` the top of whatever ribbon is drawn there (ground under the crossing street's ribbon is out of sight);
 *  - `across(x, z)` the road's own ribbon alone: a ribbon on the terrace beside it is not this road's edge.
 */
function roadHeights(ribbon, chain) {
  if (!ribbon) return { top: chain, across: chain };
  const { field, tag } = ribbon;
  const or = (y, x, z) => (Number.isFinite(y) ? y : chain(x, z) + ROAD_LIFT);   // a sample on the ribbon's very edge
  const across = (x, z) => or(field.topAt(x, z, tag), x, z);
  // #2837: never under the road's own ribbon: a sample on its very edge missed it and found the street below the wall there
  return { across, top: (x, z) => Math.max(across(x, z), or(field.topAt(x, z), x, z)) };
}

/** #1590: the mouths of the tunnels -- the end of every tube with a real portal. An "edge" end (the frame box cut the tunnel
 * there) and a joint with the next tunnel are no mouths: a line drawn there is inside the tube.
 */
export function portalPoints(tunnels) {
  const mouths = [];
  for (const tunnel of tunnels) {
    if (!tunnel.pts || tunnel.pts.length < 2) continue;
    const ends = [tunnel.pts[0], tunnel.pts[tunnel.pts.length - 1]];
    ends.forEach(([x, z], end) => { if (tunnel.portals?.[end] === true) mouths.push([x, z]); });
  }
  return mouths;
}

// m from the nearest portal mouth; Infinity for a tunnel with none (both its ends cut by the frame box).
const fromMouth = (x, z, mouths) => Math.min(Infinity, ...mouths.map(([mx, mz]) => Math.hypot(x - mx, z - mz)));

// m of ground over a tube's floor from which the terrain is not cut away (zuerich-tunnels.js KEEP, an underpass keeps from less)
const tubeKeep = (tunnel) => (tunnel.underpass ? UNDERPASS.keep : KEEP[tunnel.kind] ?? KEEP.road);

/**
 * #1590: a drawn line of the ground -- a tile road that is not a bridge, a rail track -- that runs inside a tunnel. The terrain
 * over a shallow tube is cut away, so a ribbon left on it hangs over the open cut; deeper down the line is drawn inside the hill.
 * `pts` is the polyline, `tunnels` the tunnel index (zuerich-tunnels.js), `mouths` the portal points a line may reach
 * (portalPoints): a sample within THRESHOLDS.tunnelRoad of one is the tunnel's mouth, where the road belongs. A sample counts
 * when a tube covers it and TUBE_SHARE of the TUBE_WINDOW metres of line around it runs along a tube of that kind -- a road
 * crossing over a tunnel keeps its ribbon. The first sample that counts is the finding.
 * #2795: with `ground` (the drawn ground's height, view.heightAt) a sample where the hill stays over the tube -- the ground over the floor
 * reaches the tube's keep (`tubeKeep`, from which the terrain is not cut) -- is skipped: the line lies on the hill and nothing of the tube
 * is drawn there (13 of the first night's 17 findings were roads over deep rail tubes). Without `ground` the tube alone decides.
 */
export function checkTunnelRoad(pts, tunnels, mouths = [], ground = null) {
  if (!tunnels || !pts || pts.length < 2) return null;
  for (const { x, z, ux, uz } of lineSamples(pts, TUBE_STEP)) {
    const hit = tunnels.at(x, z);
    if (!hit) continue;
    if (ground && ground(x, z) - hit.floor >= tubeKeep(hit.tunnel)) continue;
    const gap = fromMouth(x, z, mouths);
    if (gap <= THRESHOLDS.tunnelRoad) continue;
    const half = TUBE_WINDOW / 2;
    const window = [[x - ux * half, z - uz * half], [x + ux * half, z + uz * half]];
    const share = tunnels.undergroundShare(window, hit.tunnel.kind);
    if (share < TUBE_SHARE) continue;
    const name = hit.tunnel.name || hit.tunnel.cls || 'Tunnel';
    const behind = Number.isFinite(gap) ? `, ${m1(gap)} m vom Portal` : '';
    return { kind: 'tunnelRoad', id: cellId(x, z), x, z, value: share, text: `${name}: Strasse oder Gleis im Tunnel gezeichnet${behind}` };
  }
  return null;
}

/**
 * #1941: a ground track (`kind === 'ground'`, `{ pts, ys, raised, hidden, index }`, zuerich-rail.js) that a water body draws
 * over -- #1589 / PR#1886 drew the HB track field under the Limmat's level. `raised` samples (a slab over water is meant) and
 * `hidden` ones (inside a house) are skipped. One finding per track, at its worst (highest over the seat) sample.
 */
export function checkWaterOverRail(track, water) {
  let worst = null;
  for (let i = 0; i < track.pts.length; i++) {
    if (track.raised[i] || track.hidden[i]) continue;
    const [x, z] = track.pts[i];
    const level = waterLevelAt(water, x, z);
    if (level === null) continue;
    const value = level - track.ys[i];
    if (value > THRESHOLDS.waterOverRail && (!worst || value > worst.value)) worst = { x, z, value };
  }
  if (!worst) return null;
  const id = `rail:${track.index}:${cellId(worst.x, worst.z)}`;
  return { kind: 'waterOverRail', id, x: worst.x, z: worst.z, value: worst.value, text: `Wasser ${m1(worst.value)} m über dem Gleis` };
}

/**
 * #2503: a ground track the drawn ground stands over -- RAIL_RUN samples in a row or more where it rises over the seat by more than
 * THRESHOLDS.terrainOverRail at the centre line or THRESHOLDS.terrainOverSleeper at a sleeper end. `raised` samples (a slab carries
 * them), `hidden` ones (inside a house) and those where `ground(x, z)` is null (no fine ground loaded) end a run. One finding per
 * track, at the sample furthest over its threshold; `value` is the rise there.
 */
export function checkTerrainOverRail(track, ground) {
  let worst = null;
  let run = [];
  const endRun = () => {
    if (run.length >= RAIL_RUN) worst = [worst, ...run].filter(Boolean).reduce((a, b) => (b.excess > a.excess ? b : a));
    run = [];
  };
  for (let i = 0; i < track.pts.length; i++) {
    const over = track.raised[i] || track.hidden[i] ? null : groundOverSeat(track, i, ground);
    const atCentre = over ? over.centre - THRESHOLDS.terrainOverRail : -Infinity;
    const atSleeper = over ? over.sleeper - THRESHOLDS.terrainOverSleeper : -Infinity;
    const excess = Math.max(atCentre, atSleeper);
    if (excess > 0) run.push({ excess, value: atCentre >= atSleeper ? over.centre : over.sleeper, x: track.pts[i][0], z: track.pts[i][1] });
    else endRun();
  }
  endRun();
  if (!worst) return null;
  const { x, z, value } = worst;
  return { kind: 'terrainOverRail', id: `rail:${track.index}:${cellId(x, z)}`, x, z, value, text: `Gelände ${m1(value)} m über dem Gleis` };
}

/**
 * #1590: whether the patrol measures the car against the drawn ground at all. Not on the coarse ground (`view.detailAt` has no
 * fine ground there: what the tile will show is not what is drawn), and not inside a tunnel tube -- the hill over it stands over
 * the car by design, which the sunk and sinking checks would read as the car vanishing into it.
 */
export function carChecksApply({ x, z, y }, view) {
  if (view.detailAt(x, z) === null) return false;
  return !view.tunnels?.inTube(x, z, y);
}

/**
 * #2795: the ground the car's sunk and sinking checks measure against: inside a street cutting's corridor (an underpass's ramp, a baked
 * cutting) the terrain is cut away and the car drives on the floor, which lies under the grid -- the grid there is the level behind the
 * walls (the Bahnhofquai's ramps: the car 1.9 m "under the ground" on a floor 2 m down). So the corridor's floor, else the grid (not the
 * bench's top behind a wall, which a street up there does not lie on).
 * #2868: `drawnAt(x, z)` is the terrain the tile really draws (drawnGroundOf): null where it is cut open -- nothing there to sink into, though
 * the grid still holds the level behind the wall -- and undefined where no tile is drawn yet, which leaves the grid.
 */
export const carGroundOf = (view, drawnAt = () => undefined) => (x, z) => {
  const floor = view.cuttings?.floorAt(x, z) ?? null;
  if (floor !== null) return floor;
  const drawn = drawnAt(x, z);
  return drawn === null ? -Infinity : drawn ?? view.heightAt(x, z);
};

/** #2868: the height of the drawn terrain at (x, z) from the loaded tiles of `world` on `grid`: null where it is cut open, undefined without a drawn tile. */
export const drawnGroundOf = (world, grid) => (x, z) => {
  const cell = tileOf(x, z, grid);
  const surface = cell && world.tile?.(tileId(cell.i, cell.j))?.surface;
  return surface ? surfaceHeightAt(surface, x, z) : undefined;
};

/**
 * Watches the car's height against the ground it stands on (`ground`: the deck or terrain under it): `sample({ x, z, y, ground })`
 * gives a 'fall' finding when the car lands more than THRESHOLDS.fall below where it left the ground, or sinks that far under it.
 */
export function createFallWatch() {
  let air = null;
  return {
    /** The car was put somewhere else on purpose (a snap of the autopilot): the drop to the new ground is no fall. */
    reset() {
      air = null;
    },
    sample({ x, z, y, ground }) {
      if (y < ground - THRESHOLDS.fall) {
        return { kind: 'fall', id: cellId(x, z), x, z, value: ground - y, text: `Auto ${m1(ground - y)} m unter dem Boden` };
      }
      if (y > ground + AIR) {
        air = air ? { top: Math.max(air.top, y) } : { top: y };
        return null;
      }
      if (!air || y > ground + LANDED) return null;
      const drop = air.top - y;
      air = null;
      if (drop <= THRESHOLDS.fall) return null;
      return { kind: 'fall', id: cellId(x, z), x, z, value: drop, text: `Auto stürzte ${m1(drop)} m` };
    }
  };
}

/** The car more than THRESHOLDS.sunk under the drawn ground: it vanishes into the hill it drives through. */
export function checkCarInGround({ x, z, y }, mesh) {
  const depth = mesh(x, z) - y;
  if (depth <= THRESHOLDS.sunk) return null;
  return { kind: 'sunk', id: cellId(x, z), x, z, value: depth, text: `Auto ${m1(depth)} m unter dem gezeichneten Gelände` };
}

/**
 * #1547: a roof with no walls under it. `house` is what zuerich-buildings.js drew for one building: { id, x, z, base, derived,
 * roofBase, wallTop, wallSets } -- the roof's lowest point, the lowest top of its walls, and the size ({ buffers, attributes }) of
 * each wall mesh it is in. In facade `mode` its walls are the set shownWallSet picks; a set missing, or one whose mesh needs more
 * vertex buffers than a WebGPU device has (WebGPU then draws none of it), leaves the roof floating. So does a roof standing more
 * than THRESHOLDS.roof over the walls' top.
 */
export function checkRoof(house, mode, limits = WEBGPU_LIMITS) {
  const set = shownWallSet(house, mode);
  const walls = house.wallSets[set];
  if (!walls || !fitsLimits(walls, limits)) {
    const value = house.roofBase - house.base;
    const why = walls ? `${walls.buffers} Vertex-Buffer, WebGPU erlaubt ${limits.buffers}` : 'keine Wandgruppe';
    return { kind: 'roof', id: house.id, x: house.x, z: house.z, value, text: `Dach ${m1(value)} m hoch, keine Wände darunter (${MODE_LABELS[mode] ?? mode}: ${why})` };
  }
  const gap = house.roofBase - house.wallTop;
  if (gap <= THRESHOLDS.roof) return null;
  return { kind: 'roof', id: house.id, x: house.x, z: house.z, value: gap, text: `Dach ${m1(gap)} m über der Mauerkrone` };
}

/**
 * #2072: a house whose drawn wall foot (`house.foot`) reaches below the top of a road tube under its footprint
 * (`house.ring`) -- the tube's hollow interior is there whether or not the hill over it is drawn cut away, so a foot left
 * under it hangs into the open tube. `ground` is the terrain (view.heightAt), `tunnels` the tunnel index (view.tunnels, or
 * a falsy value for a view without one). `buildingPlan`/`buildTileBuildings` already clip the foot to this same top
 * (zuerich-over-tube.js tubeTopUnder), so this judges a regression, not a design choice.
 * #2108: with `house.footAt` (the foot per point, as zuerich-buildings.js draws it since) the check judges each footprint
 * sample that lies over a road-tube corridor: the worst one whose foot stands under the tube's drawn top there is the
 * finding. A foot that is low beside the corridor is not judged -- no sample over the tube sees it.
 */
export function checkHouseInTube(house, ground, tunnels) {
  if (house.footAt) {
    const tubes = new Map();
    let worst = null;
    for (const [x, z] of footprintSamples(house.ring)) {
      const top = tubeTopAt(x, z, ground, tunnels, tubes);
      if (top === null) continue;
      const value = top - house.footAt(x, z);
      if (worst === null || value > worst.value) worst = { value, x, z };
    }
    if (worst === null || worst.value <= 0) return null;
    return { kind: 'houseInTube', id: house.id, x: worst.x, z: worst.z, value: worst.value, text: `Wandfuss ${m1(worst.value)} m in der Tunnelröhre` };
  }
  const top = tubeTopUnder(house.ring, ground, tunnels);
  if (top === null || house.foot >= top) return null;
  const value = top - house.foot;
  return { kind: 'houseInTube', id: house.id, x: house.x, z: house.z, value, text: `Wandfuss ${m1(value)} m in der Tunnelröhre` };
}

/**
 * #1547: the car's body partly in the ground. Its four corners (the capsule's ends and sides, bulldog.js), turned by the body's
 * pitch (nose up positive) and roll (right side down positive) as zuerich-car.js tilts it, against the drawn ground: a finding
 * when one is more than THRESHOLDS.sinking under it and the drawn car is in the ground there (#2834): the corners lie on the wheels'
 * plane, but the bumpers hang CAR_DRAWN.clearance over it, so where a street dips a corner 0.3 m "under" the ground is a bumper just
 * clear of it. The bodywork or a wheel has to be in as well (sinkingBody, sinkingWheel). `car` is { x, z, y, th, pitch, roll }, where `y` is the height the body is
 * drawn at -- #1864: the wheels' contact plus the ride height (zuerich-body.js RIDE_HEIGHT), as the caller passes it.
 */
export function checkCarBody({ x, z, y, th, pitch = 0, roll = 0 }, mesh) {
  const fx = Math.cos(th);
  const fz = Math.sin(th);
  const deepest = (reach, half) => {
    let worst = { depth: -Infinity };
    for (const along of [-reach, reach]) {
      for (const across of [-half, half]) {
        const cx = x + fx * along - fz * across;   // the right-hand side is (-sin th, cos th)
        const cz = z + fz * along + fx * across;
        const depth = mesh(cx, cz) - (y + along * Math.tan(pitch) - across * Math.tan(roll));
        if (depth > worst.depth) worst = { depth, front: along > 0, right: across > 0 };
      }
    }
    return worst;
  };
  const worst = deepest(CAR_REACH, CAR_HALF_WIDTH);
  if (worst.depth <= THRESHOLDS.sinking) return null;
  const bodyIn = worst.depth - CAR_DRAWN.clearance > THRESHOLDS.sinkingBody;
  if (!bodyIn && deepest(CAR_DRAWN.wheelAlong, CAR_DRAWN.wheelAcross).depth <= THRESHOLDS.sinkingWheel) return null;
  const corner = `${worst.front ? 'vorne' : 'hinten'} ${worst.right ? 'rechts' : 'links'}`;
  return { kind: 'sinking', id: cellId(x, z), x, z, value: worst.depth, text: `Auto ${corner} ${m1(worst.depth)} m im Gelände` };
}

/** The car got nowhere for a while although the autopilot drove (zuerich-autopilot.js): a 'stuck' finding at its spot. */
export function stuckFinding({ x, z, th }) {
  return { kind: 'stuck', id: cellId(x, z), x, z, value: 0, text: 'Auto kommt nicht weiter', view: { x, z, th } };
}

// #2746: the kinds that report the road ribbon and what lies on it -- a place they reported is not reported again as an uneven
// road (roadEdge, roadBump), nor is one uneven finding beside another of its own kind (a road cut at a tile edge is checked per piece)
const UNEVEN_KINDS = new Set(['roadEdge', 'roadBump']);
const ROAD_SPOT_KINDS = new Set(['road', 'terrainOverRoad', 'roadCrossfall', 'bridgeStep', 'tunnelRoad', 'cuttingEnd', 'wallEndJump', 'wallMissing']);
const SAME_PLACE = 10;   // m

/** The findings so far: `add` keeps the first per object and kind (true if new; an uneven road not where one was reported); `list` is newest first; `counts` per kind. */
export function createFindings() {
  const items = [];
  const seen = new Set();
  const counts = Object.fromEntries(Object.keys(KIND_LABELS).map((kind) => [kind, 0]));
  return {
    add(finding) {
      const key = `${finding.kind}:${finding.id}`;
      if (seen.has(key)) return false;
      if (UNEVEN_KINDS.has(finding.kind) && items.some((item) => (ROAD_SPOT_KINDS.has(item.kind) || item.kind === finding.kind)
        && Math.hypot(item.x - finding.x, item.z - finding.z) <= SAME_PLACE)) return false;
      seen.add(key);
      items.push({ ...finding, key, label: KIND_LABELS[finding.kind] ?? finding.kind });
      counts[finding.kind] = (counts[finding.kind] ?? 0) + 1;
      return true;
    },
    get list() {
      return [...items].reverse();
    },
    get size() {
      return items.length;
    },
    counts
  };
}

/** Things to check where they stand, each visited once: `near(x, z, visit)` calls `visit` for every new entry within `radius`. */
export function createScanner(entries, radius) {
  const grid = makeGrid(Math.max(16, radius));
  entries.forEach((entry, index) => gridAdd(grid, entry.x, entry.z, entry.x, entry.z, index));
  const visited = new Set();
  return {
    near(x, z, visit) {
      const found = [...gridQuery(grid, x, z, radius)].filter((index) => !visited.has(index)
        && Math.hypot(entries[index].x - x, entries[index].z - z) <= radius);
      for (const index of found.sort((a, b) => a - b)) {
        visited.add(index);
        visit(entries[index]);
      }
    }
  };
}

/**
 * Where to put the car to look at a point: on a drivable road about VIEW_DISTANCE away (within VIEW_REACH), facing it, so the
 * chase camera behind the car sees it. `(target) => { x, z, th }`, or null with no road near.
 */
export function createViewpoints(roads) {
  const grid = makeGrid(32);
  const points = [];
  for (const road of roads) {
    if (UNDRIVABLE.has(road.cls)) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const [bx, bz] = road.pts[i];
      const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / VIEW_STEP));
      for (let k = 0; k < parts; k++) {
        const point = [ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts];
        gridAdd(grid, point[0], point[1], point[0], point[1], points.length);
        points.push(point);
      }
    }
  }
  return (target) => {
    let best = null;
    let bestScore = Infinity;
    for (const index of gridQuery(grid, target.x, target.z, VIEW_REACH)) {
      const distance = Math.hypot(points[index][0] - target.x, points[index][1] - target.z);
      if (distance > VIEW_REACH) continue;
      const score = Math.abs(distance - VIEW_DISTANCE);
      if (score < bestScore || (score === bestScore && index < best)) {
        best = index;
        bestScore = score;
      }
    }
    if (best === null) return null;
    const [x, z] = points[best];
    return { x, z, th: Math.atan2(target.z - z, target.x - x) };
  };
}

/**
 * #1551: a check that measures the drawn ground only where the fine ground is loaded: `check` gives [] at an entry whose point
 * `detailAt(x, z)` (zuerich-terrain-field.js) has no loaded tile for, so the coarse 20 m ground never produces a finding.
 */
export const whereDetailed = (detailAt, entry) => ({ ...entry, check: () => (detailAt(entry.x, entry.z) === null ? [] : entry.check()) });

/**
 * The scanner entries of the roofs of `houses` (what zuerich-buildings.js drew), each checked in the facade mode shown
 * then, and (#2072) against the tunnels under its footprint -- `ground` and `tunnels` default to never finding one, for a
 * caller without a tunnel index.
 */
export function houseEntries(houses, facadeMode = () => 'procedural', ground = () => 0, tunnels = null) {
  return houses.map((house) => ({
    x: house.x, z: house.z, check: () => [checkRoof(house, facadeMode()), checkHouseInTube(house, ground, tunnels)]
  }));
}

const insideBox = (box, x, z) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;

// The centre of a water body's bounding box, over all its rings (checkWaterTriangles homes on the body whose centre falls
// in the tile, as a bridge piece homes on the middle of its line, halfway below).
function waterBodyCentre(body) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const ring of body.rings) {
    for (const [x, z] of ring) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
  }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
}

// The horizontal centre of a pier's bottom ring (checkPier reports there too).
function pierCentre(pier) {
  const x = pier.bottom.reduce((a, p) => a + p[0], 0) / pier.bottom.length;
  const z = pier.bottom.reduce((a, p) => a + p[2], 0) / pier.bottom.length;
  return { x, z };
}

// The point half way along a polyline (zuerich-tile-cut.js homes a deck by it).
function halfway(pts) {
  const lengths = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let left = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const u = lengths[i] === 0 ? 0 : Math.min(1, left / lengths[i]);
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u];
    }
    left -= lengths[i];
  }
  return pts[0];
}

/**
 * #1551: everything the patrol measures that belongs to one loaded tile (`tile`: the world's record, { box, data }), as scanner
 * entries { x, z, check() -> findings } that give [] where `view.detailAt` has no fine ground: its buildings, the roofs of
 * `houses` whose centre is in the tile, the water samples inside its box, the ends of the bridge decks homed in it (by the middle
 * of their line), its roads (each checked once, from whichever vertex the car comes near first) and, against the tunnels, its
 * ground tracks (#1590). `view` is the world (heightAt, detailAt, water, bridges, roadsNear, tunnels). All at once; the page
 * uses scanEntriesSteps.
 */
export function scanEntriesForTile(tile, view, houses = [], facadeMode = () => 'procedural') {
  const steps = scanEntriesSteps(tile, view, houses, facadeMode, Infinity);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * #1551: scanEntriesForTile as a generator that yields { stage, work } after about `perStep` units of work (a building, a water
 * candidate point, a road, a track, a house or a bridge piece each count one) and at the end of every stage, and returns the
 * entries.
 * `work` is what was done since the last yield, so a test can bound a step without a clock. The bridge stage is one step
 * (bridgeEnds builds one road index for all the pieces): its work is the number of pieces.
 */
export function* scanEntriesSteps(tile, view, houses = [], facadeMode = () => 'procedural', perStep = 100) {
  const { box, data } = tile;
  const ground = view.heightAt;
  // #1576: the datum's street pieces of this tile, computed once -- the same set buildTileBuildings plans its houses with
  const datumPieces = datumPiecesOf(data);
  const plans = new Map(houses.map((house) => [house.id, house]));
  const entries = [];
  let work = 0;
  const count = () => (++work >= perStep ? { stage: null, work } : null);
  const flush = (stage) => {
    const step = { stage, work };
    work = 0;
    return step;
  };
  for (const building of data.buildings) {
    const [x, z] = ringCentre(building.ring);
    const waterLevel = waterLevelAt(view.water, x, z);
    entries.push({ x, z, check: () => checkBuilding(building, { ground, mesh: ground, plan: plans.get(building.id), waterLevel, streetPieces: datumPieces }) });
    if (count()) yield flush('buildings');
  }
  entries.push(...houseEntries(houses.filter((house) => insideBox(box, house.x, house.z)), facadeMode, ground, view.tunnels));
  work += houses.length;
  yield flush('houses');
  const samples = yield* waterStage(waterSampleSteps(view.water, createKeepIndex(data.roads, data.buildings), box, perStep));
  for (const sample of samples) entries.push({ x: sample.x, z: sample.z, check: () => [checkWaterPoint(sample, ground)] });
  // #1941 / #1940: each water body is homed, once, on the tile whose box holds its centre -- as a bridge piece is homed by halfway
  for (const body of view.water) {
    const centre = waterBodyCentre(body);
    if (!insideBox(box, centre.x, centre.z)) continue;
    entries.push({ x: centre.x, z: centre.z, check: () => [checkWaterTriangles(body)] });
  }
  const pieces = view.bridges.pieces.filter((piece) => insideBox(box, ...halfway(piece.pts)));
  const nearby = view.roadsNear((box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, Math.hypot(box.x1 - box.x0, box.z1 - box.z0) / 2 + 60);
  work += pieces.length;
  for (const end of bridgeEnds(pieces, nearby, ground)) entries.push({ x: end.x, z: end.z, check: () => [checkBridgeEnd(end)] });
  // #1941: the piers the mesh actually draws for this tile's pieces (#1791 / PR#1916)
  for (const pier of bridgeBuffers(pieces, [], ground).piers) {
    const { x, z } = pierCentre(pier);
    entries.push({ x, z, check: () => [checkPier(pier)] });
  }
  yield flush('bridges');
  const mouths = portalPoints(view.tunnels?.tunnels ?? []);
  // #2621: the drawn terrain of this tile (the build's own cut surface, kept on the record by the terrain stage)
  // against the road ribbons, and the ground the ribbons lie on (#1940/#1989): the chain zuerich-tile-mesh.js
  // roadGroundOf lays them on.
  const drawnAt = tile.surface ? (x, z) => surfaceHeightAt(tile.surface, x, z) : null;
  // #2762: asked for the road itself, for a street on the hill over a portal or on the bench over a cutting keeps its own level.
  const ribbonOf = (road) => (x, z) => view.tunnels?.roadFloorAt?.(x, z,
    view.cuttings?.roadAt(x, z, view.heightAt, road.id, road) ?? view.heightAt(x, z), road, view.heightAt) ?? view.heightAt(x, z);
  const checkedRoads = new Set();
  const ribbons = drawnRibbons(tile, view);
  for (const road of data.roads) {
    const check = () => {
      if (checkedRoads.has(road)) return [];
      checkedRoads.add(road);
      const ribbon = ribbons(road);
      const drawn = roadHeights(ribbon, ribbonOf(road));
      // #2621: the wall the generator dropped beside a banked road (Stützmauer fehlt), and the drawn terrain
      // standing up through the carriageway (Gelände über Fahrbahn); #1877: the ground banking across it
      // (Strasse hängt quer)
      const walls = [checkWallMissing(road, { ground, cuttings: view.cuttings, tunnels: view.tunnels })];
      if (drawnAt) walls.push(checkTerrainOverRoad(road, { drawnAt, ribbonAt: drawn.top, inTube: (x, z, y) => view.tunnels?.inTube(x, z, y) ?? false,
        hidden: (x, z) => view.cuttings?.behindOwnWall?.(x, z, road.id) ?? false }));   // #2837: its edge under the bench behind its own wall
      return [checkRoad(road, { ground, mesh: ground }), checkRoadThroughBuilding(road, data.buildings), road.bridge ? null : checkTunnelRoad(road.pts, view.tunnels, mouths, ground),
        checkRoadCrossfall(road, drawn.across), ...walls,
        ...(ribbon ? checkRoadUneven({ road, tag: ribbon.tag }, ribbon.field, ribbon.ground) : [])];
    };
    for (const [x, z] of road.pts) entries.push({ x, z, check });
    if (count()) yield flush('roads');
  }
  yield flush('roads');
  // #1590: the tile's tracks against the tunnels as well -- a track the tiler cut before the tunnels were known
  for (const track of (data.rail?.tracks ?? []).filter((piece) => piece.kind === 'ground')) {
    const [x, z] = halfway(track.pts);
    entries.push({ x, z, check: () => [checkTunnelRoad(track.pts, view.tunnels, mouths, ground), checkWaterOverRail(track, view.water),
      checkTerrainOverRail(track, view.detailAt)] });
    if (count()) yield flush('rail');
  }
  yield flush('rail');
  // #1870: the tile's lamp posts against every drivable ground road near them, not only the one they were placed for.
  // #2870: exactly the lamps the roads stage draws (tileLampSpots, zuerich-tile-mesh.js), the city's own where the tile has them.
  const nearRoads = (x, z) => view.roadsNear(x, z, 12);
  const drawnLamps = tileLampSpots(data.roads, { bridges: view.bridges, nearRoads, hidden: new Set(data.squareRoads ?? []),
    realLamps: lampsClearOfRoofs(data.lamps ?? null, openRoofsOfTile(tile.id)) });
  // #2870: a way below ground (`layer` < 0) is a carriageway only where its ramp lies open; elsewhere the lamp stands on the ground over it
  const openRoads = (x, z) => (view.cuttings?.floorAt(x, z) ?? null) !== null ? nearRoads(x, z) : nearRoads(x, z).filter((road) => (road.layer ?? 0) >= 0);
  for (const spot of lampFeet(drawnLamps)) {
    entries.push({ x: spot.x, z: spot.z, check: () => [checkLamp(spot, openRoads(spot.x, spot.z))] });
    if (count()) yield flush('lamps');
  }
  yield flush('lamps');
  // #2404 + #2621: the cutting walls -- a step per end (cuttingEnd, and wallEndJump where the end is dead), a
  // free-standing spike per cutting (wallFree, at its peak) and a notch per pair of near ends (wallGap, the ends
  // bucketed in 4 m cells so each pair is visited once, its entry homed between the two wall feet).
  const cuttings = view.cuttings?.cuttings ?? [];
  const wallEnds = [];
  for (const cutting of cuttings) {
    const mid = cutting.pts[Math.floor((cutting.pts.length - 1) / 2)];
    // every end of every cutting pairs up, whichever tile homes the cutting itself (a pair's entry sits between
    // its two wall feet, in whichever tile holds that)
    for (const end of [0, 1]) wallEnds.push({ cutting, end, foot: wallPoint(cutting, end === 0 ? 0 : cutting.pts.length - 1) });
    if (!insideBox(box, mid[0], mid[1])) continue;
    const peak = cutting.pts.reduce((best, pt) => (pt[3] - pt[2] > best[3] - best[2] ? pt : best));
    entries.push({ x: peak[0], z: peak[1], check: () => [checkWallFree(cutting)] });
    for (const end of [0, 1]) {
      const [x, z] = end === 0 ? cutting.pts[0] : cutting.pts[cutting.pts.length - 1];
      entries.push({ x, z, check: () => [checkCuttingEnd(cutting, end, ground)] });
      if (cutting.free?.[end] === false) entries.push({ x, z, check: () => [checkWallEndJump(cutting, end, ground)] });
    }
    if (count()) yield flush('cuttings');
  }
  const wallPairs = new Map();
  const paired = new Set();
  for (const one of wallEnds) {
    const [ci, cj] = [Math.floor(one.foot[0] / 4), Math.floor(one.foot[1] / 4)];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const other of wallPairs.get(`${ci + di},${cj + dj}`) ?? []) {
        const key = [one.cutting.id, one.end, other.cutting.id, other.end].sort().join('|');
        if (paired.has(key)) continue;
        paired.add(key);
        const x = (one.foot[0] + other.foot[0]) / 2;
        const z = (one.foot[1] + other.foot[1]) / 2;
        if (!insideBox(box, x, z)) continue;
        entries.push({ x, z, check: () => [checkWallGap(one.cutting, one.end, other.cutting, other.end)] });
      }
    }
    const key = `${ci},${cj}`;
    if (!wallPairs.has(key)) wallPairs.set(key, []);
    wallPairs.get(key).push(one);
  }
  yield flush('cuttings');
  return entries.map((entry) => whereDetailed(view.detailAt, entry));
}

// Passes a counted generator's yields on as { stage: 'water', work } and returns its result.
function* waterStage(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    yield { stage: 'water', work: step.value };
  }
}

/**
 * #1551: a scanner over the loaded tiles: `set(id, entries)` adds a tile's entries (replacing an earlier set of that id),
 * `remove(id)` takes them out again, `near(x, z, visit)` visits every entry within `radius` once.
 */
export function createTileScanner(radius) {
  const scanners = new Map();
  return {
    set(id, entries) {
      scanners.set(id, createScanner(entries, radius));
    },
    remove(id) {
      scanners.delete(id);
    },
    has: (id) => scanners.has(id),
    get size() {
      return scanners.size;
    },
    near(x, z, visit) {
      for (const scanner of scanners.values()) scanner.near(x, z, visit);
    }
  };
}
