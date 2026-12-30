// #1547: what zuerich-buildings.js draws for one building, worked out before any geometry: the outward ring, the ground and
// heights, the facade group and whether the house gets derived walls (#1504), and which wall set shows in which facade mode.
// The patrol's checks (zuerich-patrol-checks.js) read the same plan. Pure: no three.js, no DOM.
import { facadeLookup, storeyLayout } from './zuerich-facade-rules.js';
import { streetBays } from './zuerich-facade-params.js';
import { drawnHeight, footprintSamples, groundRange, plinthBase, ringCentre, streetDatum, streetEdge, PHOTO_MIN_WALL } from './zuerich-building-facts.js';
import { pointInRing } from './zuerich-geom.js';
import { clipFoot, footAtOf, tubeTopAt } from './zuerich-over-tube.js';

const PHOTO_STREET = 'Limmatquai';
export const WALL_STEP = 1;  // m between the ground samples along a wall
// #1543: m the ground may rise over a storey's floor before that storey's windows give way to plinth: about the height of a
// window sill, under the patrol's 1.5 m (#1535 review: a metre of slope at a shop window is how a street on a hill looks).
// 0.5 m raised a whole storey on 1847 of 3990 houses, Limmatquai fronts included; 1 m does on 1014, the houses on a slope.
export const WINDOW_SILL = 1.0;

/**
 * The limits a WebGPU device has when nothing more is asked for, and three.js asks for nothing more: a pipeline whose vertex
 * state needs more buffers is invalid and its mesh is not drawn at all (#1547: the derived walls needed 9). The WebGL2 test path
 * (`?webgl=1`) allows more, so the walls are held to these limits whichever backend draws them.
 */
export const WEBGPU_LIMITS = { buffers: 8, attributes: 16 };

/**
 * The vertex buffers of the two wall meshes, one inner list per buffer: a list of several names is one interleaved buffer.
 * `facade` = (bay width, upper storey height, seed); `wallTop` = eaves over the facade's ground, `rowStart` where the wall's window
 * rows start (#1543), `levels` = (ground storey height, top of the storeys) and `shop` = the ground storey's layout
 * (zuerich-shopfront.js groundLayout; #1572) share one buffer, all in metres over the facade's ground; the four derived look vectors
 * (zuerich-facades.js) ride in one buffer. #2845: `era` = the house's index in ERAS (zuerich-facade-rules.js), so the walls of all eras
 * are one mesh.
 */
export const WALL_BUFFERS = {
  procedural: [['position'], ['normal'], ['uv'], ['facade'], ['wallTop', 'rowStart', 'levels', 'shop', 'tileCell', 'era']],
  derived: [['position'], ['normal'], ['uv'], ['facade'], ['wallTop', 'rowStart', 'levels', 'shop', 'tileCell'], ['dPlaster', 'dFrame', 'dShutter', 'dShape']],
  // the walls of a landmark model (zuerich-landmarks.js): the derived layout with `dExtra` (louvre, share, rustic) for the shutters
  landmark: [['position'], ['normal'], ['uv'], ['facade'], ['wallTop', 'rowStart', 'levels', 'shop'], ['dPlaster', 'dFrame', 'dShape', 'dExtra']]
};

/** How many vertex buffers and attributes a buffer layout (as WALL_BUFFERS) binds. */
export const layoutSize = (layout) => ({ buffers: layout.length, attributes: layout.flat().length });

/** A mesh with `size` ({ buffers, attributes }) can be drawn within `limits`. */
export const fitsLimits = (size, limits = WEBGPU_LIMITS) => size.buffers <= limits.buffers && size.attributes <= limits.attributes;

/**
 * The wall set of a planned house that shows in facade `mode`: the derived walls replace the procedural ones in 'derived', and in
 * 'photo' too (#1572: the photo band fades to them near the camera).
 */
export const shownWallSet = (plan, mode) => (mode !== 'procedural' && plan.derived ? 'derived' : 'procedural');

/** The polylines of the street the photos were taken on. */
export function streetPiecesOf(slice) {
  return slice.roads.filter((road) => road.n === PHOTO_STREET).map((road) => road.pts);
}

/** #1576: the datum's street pieces -- the polylines of every street around the houses: all roads that are neither a bridge nor on another layer. */
export function datumPiecesOf(slice) {
  return slice.roads.filter((road) => !road.bridge && road.layer === 0).map((road) => road.pts);
}

/** Twice the signed area of a ring in the xz plane; its sign is the winding. */
export function signedArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return sum / 2;
}

/** The ring wound so that walls raised along it face outwards and a cap over it faces up (the ring itself if it already is). */
export function outwardRing(ring) {
  return signedArea(ring) > 0 ? [...ring].reverse() : ring;
}

/** The highest ground along a wall from `from` to `to` ([x, z]): both ends and a point every `step` metres between. */
export function wallHigh(from, to, ground, step = WALL_STEP) {
  const parts = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step));
  let high = -Infinity;
  for (let k = 0; k <= parts; k++) high = Math.max(high, ground(from[0] + ((to[0] - from[0]) * k) / parts, from[1] + ((to[1] - from[1]) * k) / parts));
  return high;
}

/**
 * #1543: metres over the facade's ground `base` where a wall's window rows start: 0, or the floor of the first whole storey that
 * the highest ground along the wall (`high`) rises no more than WINDOW_SILL over. The storeys stay on the house's own grid
 * (`layout`: { ground, upper }, #1572: the ground storey has its own height).
 */
export function rowStart(high, base, layout) {
  const rise = high - base - WINDOW_SILL;
  if (rise <= 0) return 0;
  return layout.ground + Math.max(0, Math.ceil((rise - layout.ground) / layout.upper - 1e-9)) * layout.upper;
}

// #1588: a house standing in water gets a deck over the surface instead of walls reaching under it
export const DECK = 0.35;     // m: the deck stands over the water level
const PILE_FOOT_MARGIN = 0.4; // m: the wall foot (and the piles' top) sits this far under the deck, as a buried plinth would
const PILE_MAX_HEIGHT = 8;    // m: taller houses fully in water keep their ordinary walls (likely not a house)
const PILE_STEP = 4;          // m between piles along a footprint edge
const PILE_MAX_POSTS = 24;    // piles per house at most; more are thinned out evenly

/** `posts` thinned to at most PILE_MAX_POSTS, evenly spread over the list. */
function thinnedPilePosts(posts) {
  if (posts.length <= PILE_MAX_POSTS) return posts;
  return Array.from({ length: PILE_MAX_POSTS }, (_, i) => posts[Math.floor((i * posts.length) / PILE_MAX_POSTS)]);
}

const waterBoxes = new WeakMap();   // a water ring's box, by the ring (#2845: the lake has thousands of points, a house asks every ring)
function boxOfWater(ring) {
  let box = waterBoxes.get(ring);
  if (!box) {
    box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const [x, z] of ring) {
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.z0 = Math.min(box.z0, z);
      box.z1 = Math.max(box.z1, z);
    }
    waterBoxes.set(ring, box);
  }
  return box;
}
const inBox = (box, x, z) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;

/**
 * The level of the water body `building` stands in on piles, or null when it does not: every vertex of its ring and the ring's
 * centre must lie in the same water ring (`waterRings`, as `data/global.json` or zuerich-water.js: [{ level, rings }]), and the
 * house must be no taller than PILE_MAX_HEIGHT -- a taller one fully "in water" is more likely a mapped basin than a house.
 */
export function pileFootprint(building, waterRings) {
  const ring = outwardRing(building.ring);
  if (ring.length < 3 || drawnHeight(building) > PILE_MAX_HEIGHT) return null;
  const [cx, cz] = ringCentre(ring);
  for (const body of waterRings) {
    for (const waterRing of body.rings) {
      if (inBox(boxOfWater(waterRing), cx, cz) && pointInRing(cx, cz, waterRing) && ring.every(([x, z]) => pointInRing(x, z, waterRing))) return { level: body.level };
    }
  }
  return null;
}

/**
 * The plan of one building, or null when its ring has under three points. `ground(x, z)` is the terrain height, `gwr` gwr.json,
 * `facadeParams` the parsed facade-params.json (a Map by id), `streetPieces` streetPiecesOf(slice). `derived` is true when the
 * house has photo-derived values and a street wall to fit them to; otherwise it stays procedural in every mode. `walls` has one
 * entry per ring edge (by index): { from, to, high, rowStart, overTube } (#1543 the rows start per wall, over the highest ground
 * along it, counted up from `plan.datum`; #2108 `overTube` marks an edge a road-tube corridor runs under, the only edges that
 * get refined columns). `datumPieces` (#1576) are the polylines of every street around the house (the roads of the slice or
 * tile that are neither a bridge nor on another layer); `plan.datum` is the origin the storey grid is counted up from -- the
 * street datum on land, the centre height without a usable street edge or on piles.
 * `waterLevelOf(building)` (#1588) gives the level of the water body the house stands on piles in, or null on land (default:
 * always null, so every caller without it is unaffected); on piles the house gets `plan.piles = { bottom, top, posts }`
 * (zuerich-buildings.js draws a timber box per post). `tubeTop` (#2072: zuerich-over-tube.js tubeTopUnder) is the highest drawn
 * top of a cut-away road tube under the footprint, or null -- on land the foot is lifted there instead of hanging down into the
 * tube. `tunnels` (#2108) is the tunnel index (`view.tunnels`): with it `plan.footAt(x, z)` is the wall foot at that point --
 * the tube top inside a road-tube corridor, `plan.plinth` (the unclipped lowest ground under the footprint minus the margin)
 * elsewhere -- so a house at a corridor edge stands on the ground on both sides; `plan.foot` stays the highest foot of the
 * building. On piles `footAt` is that same constant foot, as before.
 */
export function buildingPlan(building, { ground, gwr = {}, facadeParams = new Map(), streetPieces = [], datumPieces = [], waterLevelOf = () => null, tubeTop = null, tunnels = null }) {
  const ring = outwardRing(building.ring);
  if (ring.length < 3) return null;
  const [x, z] = ringCentre(ring);
  const waterLevel = waterLevelOf(building);
  const base = waterLevel === null ? ground(x, z) : waterLevel + DECK;
  // the ground under the footprint, sampled once: the plinth and the datum's clamp share it (#1576)
  const groundUnder = groundRange(ring, ground);
  const datum = waterLevel === null ? streetDatum({ ring, base, streetPieces: datumPieces, ground, lo: groundUnder.lo }) : base;
  const height = drawnHeight(building);
  const { era, category } = facadeLookup(gwr, building.id);
  const look = facadeParams.get(String(building.id)) ?? null;
  const derivedEdge = look ? streetEdge(ring, streetPieces) : -1;
  const layout = storeyLayout(height, era, category);
  // #2108: one prepared-tube cache for the whole plan; `tubeAt` is the corridor test of an edge's samples
  const tubes = new Map();
  const tubeAt = (x, z) => tubeTopAt(x, z, ground, tunnels, tubes);
  const overTube = (from, to) => {
    if (!tunnels) return false;
    const parts = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / WALL_STEP));
    for (let k = 0; k <= parts; k++) {
      if (tubeAt(from[0] + ((to[0] - from[0]) * k) / parts, from[1] + ((to[1] - from[1]) * k) / parts) !== null) return true;
    }
    return false;
  };
  const walls = ring.map((from, i) => {
    const to = ring[(i + 1) % ring.length];
    const high = wallHigh(from, to, ground);
    return { from, to, high, rowStart: rowStart(high, datum, layout), overTube: overTube(from, to) };
  });
  const street = derivedEdge >= 0 ? walls[derivedEdge] : null;
  // #1531/#1588: the walls reach down to the lowest ground under the footprint (on land), or stop a plinth's margin under the
  // deck (on piles) -- neither floats where the terrain falls away or the water stands over the floor. #2072: on land, a foot
  // that would hang into a cut-away road tube is lifted to the tube's drawn top instead. #2108: that lift is per point --
  // `foot` stays the highest foot of the building, `footAt` is the foot where a wall column really stands.
  const plinth = plinthBase({ base, ground: groundUnder });
  const foot = waterLevel === null ? clipFoot(plinth, tubeTop) : base - PILE_FOOT_MARGIN;
  const footAt = waterLevel === null ? footAtOf(plinth, ground, tunnels) : () => foot;
  const plan = {
    id: building.id, ring, x, z, base, datum, height, eaves: base + height,
    foot, plinth, footAt,
    // #1572: the storeys -- `groundHeight`, then whole storeys of `storeyHeight` up to `rowsTop` (storeyLayout)
    era, category, layout, groundHeight: layout.ground, storeyHeight: layout.upper, rowsTop: layout.rowsTop, seed: building.id % 997,
    // #1572: `streetBays` is how many of the photo's bays the street wall really has room for
    look, derivedEdge, derived: derivedEdge >= 0, walls,
    streetBays: street ? streetBays(look.bays, Math.hypot(street.to[0] - street.from[0], street.to[1] - street.from[1])) : 0
  };
  if (waterLevel !== null) plan.piles = { bottom: groundUnder.lo, top: foot, posts: thinnedPilePosts(footprintSamples(ring, PILE_STEP)) };
  return plan;
}

/**
 * #1547: which houses of facade-params.json get the derived facade, and why the others do not: { derived: [id], skipped:
 * [{ id, why }] }. `rawIds` are the ids in the file, `facadeParams` the parsed Map (an entry parseFacadeParams dropped is
 * 'Werte ungültig'), `buildings` the slice's, `streetPieces` streetPiecesOf(slice).
 */
export function derivedSelection({ rawIds, facadeParams, buildings, streetPieces }) {
  const byId = new Map(buildings.map((building) => [String(building.id), building]));
  const derived = [];
  const skipped = [];
  for (const id of rawIds.map(String)) {
    const building = byId.get(id);
    if (!facadeParams.has(id)) skipped.push({ id, why: 'Werte ungültig' });
    else if (!building) skipped.push({ id, why: 'nicht im Ausschnitt' });
    else if (outwardRing(building.ring).length < 3) skipped.push({ id, why: 'Grundriss unbrauchbar' });
    else if (streetEdge(outwardRing(building.ring), streetPieces) < 0) skipped.push({ id, why: `keine Wand ≥ ${PHOTO_MIN_WALL} m zur Strasse` });
    else derived.push(Number(id));
  }
  return { derived, skipped };
}
