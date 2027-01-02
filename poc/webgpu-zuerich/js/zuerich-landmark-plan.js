// PoC Zürich: the landmark models (swissBUILDINGS3D 3.0, assets/landmarks/) -- which OSM buildings they stand in for, how each
// one is coloured, and what every face of a model is (wall, roof or spire). Pure: no three.js, no DOM, so node --test can load it.
import { finish } from './zuerich-surface.js';
import { spend } from './zuerich-step-work.js';

const SANDSTONE = 0xb0957a;   // dressed stone: redder and darker than the plaster of the houses (zuerich-facades.js); a paler one turns to concrete at noon
const TILE = 0x7a4c38;        // old clay tiles, darker than the red of the houses' roofs
const COPPER = 0x5e9683;      // weathered copper

/**
 * Per landmark: the stone of its walls, its roof, and `spire` for the roof faces that start at `spireFrom` (world y) or higher:
 * the helmet of a church tower, a dome. Colours are sRGB hex.
 */
export const LANDMARK_LOOK = {
  hauptbahnhof: { wall: 0xad8e6f, roof: 0x555b60 },                                       // sandstone; zinc and glass over the halls
  landesmuseum: { wall: 0x94836f, roof: 0x664638 },                                       // grey stone, dark tiles
  grossmuenster: { wall: 0xa89076, roof: TILE, spire: 0x7f857c, spireFrom: 55 },          // the two tower tops are stone and lead
  fraumuenster: { wall: 0x9a8a78, roof: TILE, spire: COPPER, spireFrom: 40 },
  'st-peter': { wall: 0xc4b199, roof: TILE, spire: 0x7d6a5a, spireFrom: 48 },             // plastered nave, a shingled helmet
  'eth-hauptgebaeude': { wall: SANDSTONE, roof: 0x575d62, spire: 0x7d8b84, spireFrom: 84 },
  'sternwarte-urania': { wall: 0xa18a72, roof: 0x555b60, spire: COPPER, spireFrom: 48 },
  opernhaus: { wall: 0xc2b59c, roof: 0x5f6b69 },                                          // pale stone, grey-green sheet roofs
  kunsthaus: { wall: 0xa89a80, roof: 0x6b6a66 },                                          // Moser's grey sandstone, flat roofs
  'kunsthaus-erweiterung': { wall: 0xcdc2a7, roof: 0x77756f },                            // Chipperfield's pale Jura limestone
  rathaus: { wall: 0xb0a189, roof: TILE },
  wasserkirche: { wall: 0xc7baa2, roof: TILE, spire: COPPER, spireFrom: 26 },             // the ridge turret
  helmhaus: { wall: 0xbdb19b, roof: TILE },
  'prime-tower': { wall: 0x3f524d, roof: 0x4a4f52 },                                      // `wall` is the spandrel glass between the panes
  'mobimo-tower': { wall: 0x5b5d58, roof: 0x55585a },
  tonhalle: { wall: 0xc4b8a1, roof: 0x6d6f6c },
  'schauspielhaus-pfauen': { wall: 0xd0c4ab, roof: 0x664638 },
  'kirche-enge': { wall: 0xb7a88e, roof: 0x5f6b69, spire: COPPER, spireFrom: 60 },        // the dome over the crossing and the tower's
  liebfrauenkirche: { wall: 0xcec0a4, roof: TILE }
};
export const DEFAULT_LOOK = { wall: SANDSTONE, roof: TILE };

export const FACE = { wall: 0, roof: 1, spire: 2 };
// A face counts as roof when its normal points up by more than this: the helmet of the Fraumünster rises at 82 degrees
// (normal.y 0.13), and a wall is vertical to within the model's 1 cm grid.
const ROOF_NORMAL_Y = 0.04;

/** landmark id -> the buildings of `buildings` it replaces (`replaces` is assets/landmarks/replaces.json), and the rest in `kept`. */
export function splitReplaced(buildings, replaces = {}) {
  const landmarkOf = new Map(Object.entries(replaces).flatMap(([id, buildingIds]) => buildingIds.map((buildingId) => [buildingId, id])));
  const replaced = new Map(Object.keys(replaces).map((id) => [id, []]));
  const kept = [];
  for (const building of buildings) {
    const id = landmarkOf.get(building.id);
    if (id === undefined) kept.push(building);
    else replaced.get(id).push(building);
  }
  return { kept, replaced };
}

/** `index` (assets/landmarks/index.json) with only the models whose bounds reach into `box` ({ x0, x1, z0, z1 }, world metres). */
export function landmarksInBox(index = {}, box) {
  const inside = ([, { bounds }]) => bounds.max[0] >= box.x0 && bounds.min[0] <= box.x1 && bounds.max[2] >= box.z0 && bounds.min[2] <= box.z1;
  return { ...index, landmarks: Object.fromEntries(Object.entries(index.landmarks ?? {}).filter(inside)) };
}

/**
 * landmark id -> the buildings to draw beside its model: per entry of `remainders` (assets/landmarks/remainders.json,
 * { id: [{ of, ring }] }) the building `of` with that ring and a flat grey roof (its own roof belongs to the whole outline).
 */
export function remainderBuildings(buildings, remainders = {}) {
  const byId = new Map(buildings.map((building) => [building.id, building]));
  const out = {};
  for (const [id, parts] of Object.entries(remainders)) {
    const list = parts.filter((part) => byId.has(part.of)).map((part) => ({ ...byId.get(part.of), ring: part.ring, roof: 'flat', palette: 'industrial' }));
    if (list.length > 0) out[id] = list;
  }
  return out;
}

/**
 * What each triangle of a model is. `positions` holds three vertices of (x, y, z) per triangle, unindexed. Returns per vertex
 * `kind` (FACE), `normal` (the triangle's own: the models have hard edges) and `along` (metres along the wall, for the stone courses).
 */
export const classifyFaces = (...args) => finish(classifyFacesSteps(...args));

function* classifyFacesSteps(positions, look = DEFAULT_LOOK) {
  const count = positions.length / 3;
  const kind = new Float32Array(count);
  const along = new Float32Array(count);
  const normal = new Float32Array(positions.length);
  for (let v = 0; v < count; v += 3) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.subarray(v * 3, v * 3 + 9);
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const flat = Math.hypot(nx, nz) || 1;
    const faceKind = ny <= ROOF_NORMAL_Y ? FACE.wall : look.spire !== undefined && Math.min(ay, by, cy) >= look.spireFrom ? FACE.spire : FACE.roof;
    for (let k = 0; k < 3; k++) {
      kind[v + k] = faceKind;
      normal.set([nx, ny, nz], (v + k) * 3);
      along[v + k] = (positions[(v + k) * 3] * nz - positions[(v + k) * 3 + 2] * nx) / flat;
    }
    if (spend('face', 0.25)) yield;
  }
  return { kind, along, normal };
}

/** { min, max } of unindexed positions, each [x, y, z]. */
export function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  return { min, max };
}

/** `positions` (three vertices per triangle) without the triangles that are in it twice: same corners to the centimetre, same winding. */
export const withoutDuplicates = (positions) => finish(withoutDuplicatesSteps(positions));

function* withoutDuplicatesSteps(positions) {
  const seen = new Set();
  const kept = [];
  for (let at = 0; at < positions.length; at += 9) {
    if (spend('face', 1)) yield;
    const corners = [0, 3, 6].map((k) => `${Math.round(positions[at + k] * 100)},${Math.round(positions[at + k + 1] * 100)},${Math.round(positions[at + k + 2] * 100)}`);
    const first = corners.indexOf([...corners].sort()[0]);
    const key = `${corners[first]}|${corners[(first + 1) % 3]}|${corners[(first + 2) % 3]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(at);
  }
  const out = new Float32Array(kept.length * 9);
  kept.forEach((at, i) => out.set(positions.subarray(at, at + 9), i * 9));
  return out;
}

// --- Wall panels: the flat stretches of wall a model is made of, and what openings each one gets ------------------------------

const SAME_PLANE = 0.12;       // m: triangles this close to a panel's plane belong to it
const SAME_FACING = 0.999;     // cosine: ... and face the same way to within 2.5 degrees
const PANEL_GAP = 0.25;        // m: a panel ends where its plane has no wall for this far along it
const SAMPLE_EVERY = 1.0;      // m: how densely a panel's top and bottom edges and its ground are read

const USUAL_SHARE = 0.7;       // of a panel's length: what its `usualTop` and `usualBottom` hold for

/** The value `share` of the sorted `values` lie under. */
function quantile(values, share) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}

/** [lowest, highest] y of triangle `t` on the vertical line at `a` metres along the panel, or null where it does not reach. */
function triangleSpanAt(alongs, ys, a) {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    const [a0, a1] = [alongs[i], alongs[j]];
    if ((a < a0 && a < a1) || (a > a0 && a > a1)) continue;
    const y = a0 === a1 ? [ys[i], ys[j]] : [ys[i] + ((ys[j] - ys[i]) * (a - a0)) / (a1 - a0)];
    low = Math.min(low, ...y);
    high = Math.max(high, ...y);
  }
  return high >= low ? [low, high] : null;
}

/**
 * The wall panels of a model. `positions` and `kind` as in classifyFaces (unindexed), `groundAt(x, z)` the terrain. A panel is
 * every wall triangle in one vertical plane, cut where the plane has no wall: { nx, nz, d, from, length, top, bottom, peak, ground }
 * -- the outward normal, the plane's offset, where it starts along the plane (metres along (nz, -nx)) and how long it is, the
 * height its top edge never drops under (the eaves of a gable wall), the height its bottom edge never rises over, its highest
 * point, and the highest terrain along it; `usualTop` and `usualBottom` are those two edges along 70 % of the wall (a wing, a
 * porch or a buttress in front of a wall notches its bottom edge, a lower part beside it its top edge). Returns { panels, panelOf, along }: per vertex its panel's index (-1 for roof faces)
 * and its metres along the panel from `from`.
 */
export const wallPanels = (...args) => finish(wallPanelSteps(...args));

function* wallPanelSteps(positions, kind, normal, groundAt) {
  const planes = [];
  for (let v = 0; v < kind.length; v += 3) {
    if (kind[v] !== FACE.wall) continue;
    const flat = Math.hypot(normal[v * 3], normal[v * 3 + 2]);
    if (flat < 0.5) continue;   // a floor
    const nx = normal[v * 3] / flat;
    const nz = normal[v * 3 + 2] / flat;
    const d = positions[v * 3] * nx + positions[v * 3 + 2] * nz;
    let plane = planes.find((p) => p.nx * nx + p.nz * nz > SAME_FACING && Math.abs(positions[v * 3] * p.nx + positions[v * 3 + 2] * p.nz - p.d) < SAME_PLANE);
    if (!plane) planes.push(plane = { nx, nz, d, triangles: [] });
    const alongs = [0, 1, 2].map((k) => positions[(v + k) * 3] * plane.nz - positions[(v + k) * 3 + 2] * plane.nx);
    plane.triangles.push({ v, alongs, ys: [0, 1, 2].map((k) => positions[(v + k) * 3 + 1]), from: Math.min(...alongs), to: Math.max(...alongs) });
    if (spend('face', 0.5)) yield;
  }

  const panels = [];
  const panelOf = new Int32Array(kind.length).fill(-1);
  const along = new Float32Array(kind.length);
  for (const plane of planes) {
    plane.triangles.sort((a, b) => a.from - b.from);
    let run = [];
    let runTo = -Infinity;
    const close = () => {
      if (run.length === 0) return;
      const from = run[0].from;
      const length = runTo - from;
      const samples = Math.max(3, Math.ceil(length / SAMPLE_EVERY));
      let top = Infinity;
      let bottom = -Infinity;
      let peak = -Infinity;
      let ground = -Infinity;
      const lows = [];
      const highs = [];
      for (let i = 0; i < samples; i++) {
        const a = from + ((i + 0.5) / samples) * length;
        let low = Infinity;
        let high = -Infinity;
        for (const triangle of run) {
          const span = triangleSpanAt(triangle.alongs, triangle.ys, a);
          if (!span) continue;
          low = Math.min(low, span[0]);
          high = Math.max(high, span[1]);
        }
        if (high < low) continue;
        lows.push(low);
        highs.push(high);
        top = Math.min(top, high);
        bottom = Math.max(bottom, low);
        peak = Math.max(peak, high);
        ground = Math.max(ground, groundAt(a * plane.nz + plane.d * plane.nx, -a * plane.nx + plane.d * plane.nz));
      }
      for (const triangle of run) {
        for (let k = 0; k < 3; k++) {
          panelOf[triangle.v + k] = panels.length;
          along[triangle.v + k] = triangle.alongs[k] - from;
        }
      }
      panels.push({
        nx: plane.nx, nz: plane.nz, d: plane.d, from, length, top, bottom, peak, ground,
        usualTop: quantile(highs, 1 - USUAL_SHARE), usualBottom: quantile(lows, USUAL_SHARE)
      });
      run = [];
    };
    for (const triangle of plane.triangles) {
      if (triangle.from > runTo + PANEL_GAP) close();
      if (run.length === 0) runTo = triangle.to;
      run.push(triangle);
      runTo = Math.max(runTo, triangle.to);
    }
    close();
    if (spend('face', 2 * plane.triangles.length)) yield;
  }
  return { panels, panelOf, along };
}

export const OPENING = { rect: 0, arch: 1, pointed: 3 };   // SHAPE_CODE of zuerich-facade-params.js, and 3 for a Gothic head
const SILL_ROOM = 0.62;        // m the facade shader leaves under a window in a storey 1 m higher than the window
const ROWS_UNDER_EAVES = 0.6;  // m of wall kept free under the top of a panel
const ARCADE_STEP = 0.4;       // m the ground may lie over an arcade's floor
const NO_OPENINGS = { bayWidth: 0, storey: 3, groundTop: 0.01, rowStart: 0.01, rowsTop: 0.01, w: 0.4, h: 0.5, shape: OPENING.rect, louvre: 0, share: 1, rustic: 0, cornice: 0, glass: 0, columns: 0, loggia: 0, openings: 0 };

function ruleFits(when = {}, panel, top, clear) {
  const facing = when.facing ? panel.nx * when.facing[0] + panel.nz * when.facing[1] : 1;
  return panel.length >= (when.minLength ?? 0) && panel.length <= (when.maxLength ?? Infinity)
    && clear >= (when.minHeight ?? 0) && clear <= (when.maxHeight ?? Infinity)
    && top - panel.ground >= (when.minTop ?? 0) && top - panel.ground <= (when.maxTop ?? Infinity)
    && facing >= (when.facing ? 0.8 : 0);
}

/** Whole bays of about `bay` metres on a wall of `length`, none under `minBay`: the bay width, 0 for none. */
function bayWidthFor(length, bay, minBay) {
  let bays = Math.max(1, Math.round(length / bay));
  while (bays > 0 && length / bays < minBay) bays--;
  return bays > 0 ? length / bays : 0;
}

/**
 * The openings of one panel by the landmark's style (LANDMARK_STYLE): the values the facade shader reads, all in metres over
 * `origin` (the world y the wall's `uv.y` counts from). `storeys` rules lay whole storeys from the style's `datum` (so the rows
 * line up around the building); `single` and `belfry` rules put one opening per bay, over the foot of the wall or under its top.
 * Nothing opens under the ground, under the highest point of the wall's bottom edge or over the lowest point of its top edge
 * (with the style's `notched`: under and over where those edges usually are).
 */
export function panelOpenings(panel, style, datum) {
  // `notched`: the wall is read where most of it is; an opening where a wing or a buttress stands in front is behind that
  const [top, bottom] = style.notched ? [panel.usualTop, panel.usualBottom] : [panel.top, panel.bottom];
  const foot = Math.max(panel.ground, bottom);
  const clear = top - foot;
  const rule = (style.rules ?? []).find((candidate) => ruleFits(candidate.when, panel, top, clear));
  const origin = rule?.kind === 'storeys' ? datum : panel.ground;
  const plain = { ...NO_OPENINGS, glass: style.glass ? 1 : 0, origin, wallTop: top - origin };
  if (!rule || rule.kind === 'plain' || !(clear > 0)) return plain;
  // #1653: a `column` rule makes the panel itself one column of `width` of its length, standing in a loggia recess
  if (rule.kind === 'column') return { ...plain, bayWidth: panel.length, columns: rule.width * panel.length, loggia: 1, openings: 0 };
  const bayWidth = bayWidthFor(panel.length, rule.bay, rule.minBay ?? rule.bay * 0.7);
  if (bayWidth === 0) return plain;
  const look = {
    ...plain, bayWidth, shape: OPENING[rule.shape ?? 'rect'], louvre: rule.louvre ? 1 : 0, share: rule.share ?? 1, cornice: rule.cornice ? 1 : 0,
    rustic: rule.rustic ?? 0, openings: Math.round(panel.length / bayWidth), columns: rule.columns ?? 0
  };
  if (rule.kind === 'storeys') {
    const last = Math.floor((top - ROWS_UNDER_EAVES - datum - rule.base) / rule.storey);
    // an arcade under the first row: its floor is `arcade` m under that row, and it is there where the wall reaches down to it
    const arcadeFloor = datum + rule.base - (rule.arcade ?? 0);
    if (rule.arcade && foot <= arcadeFloor + ARCADE_STEP && last >= 1) {
      return {
        ...look, origin: arcadeFloor, wallTop: top - arcadeFloor, storey: rule.storey, groundTop: rule.arcade, rowStart: 0,
        rowsTop: rule.arcade + last * rule.storey, w: rule.w, h: rule.h, openings: look.openings * (last + 1)
      };
    }
    const first = Math.max(0, Math.ceil((foot + (foot > panel.ground ? 0.3 : 0) - datum - rule.base) / rule.storey));
    if (last <= first) return plain;
    const rowStart = rule.base + first * rule.storey;
    return { ...look, storey: rule.storey, groundTop: rule.base, rowStart, rowsTop: rule.base + last * rule.storey, w: rule.w, h: rule.h, openings: look.openings * (last - first) };
  }
  // one opening per bay, from `from` to `to` (world y)
  const to = rule.kind === 'belfry' ? top - rule.drop : Math.min(top - rule.head, foot + rule.sill + rule.maxHeight);
  const from = rule.kind === 'belfry' ? to - rule.height : foot + rule.sill;
  if (to - from < (rule.minHeight ?? 2) || from < foot + 0.5) return plain;
  const storey = to - from + 1;
  const groundTop = from - SILL_ROOM - origin;
  return { ...look, storey, groundTop, rowStart: Math.max(groundTop, 0.01), rowsTop: groundTop + storey, w: Math.min(0.9, rule.width / bayWidth), h: (to - from) / storey };
}

const BAHNHOFPLATZ = [-0.36, 0.93];   // the way the station's front faces
const SECHSELAEUTENPLATZ = [-0.46, -0.89];   // the way the opera's front faces
export const GOTHIC_NAVE = { kind: 'single', when: { minLength: 7, minHeight: 7, maxTop: 24 }, bay: 6, minBay: 3.6, width: 1.5, sill: 2.6, head: 1.4, maxHeight: 9, shape: 'pointed' };
export const ROUND_NAVE = { ...GOTHIC_NAVE, shape: 'arch', width: 1.4, maxHeight: 6 };
export const belfry = (when, width = 1.3, bay = 3.4, shape = 'pointed') => ({ kind: 'belfry', when, bay, minBay: 2.6, width, drop: 1.6, height: 4.2, shape, louvre: true });

/**
 * Per landmark the openings of its walls: `rules`, the first whose `when` fits a panel lays it out. `when` reads the panel's
 * length, its clear height (`minHeight`/`maxHeight`: from its foot to its top), how far its top is over the ground
 * (`minTop`/`maxTop`) and which way it faces (`facing`, a unit (x, z); z grows to the south). Lengths in metres.
 *   storeys  { base, storey, bay, w, h, shape, share, rustic, cornice, arcade }: rows of windows, `base` m of plinth under the
 *            first storey, a window `w` of the bay wide and `h` of the storey high; `share` of the windows are there; the wall
 *            is rusticated up to `rustic` m; `cornice` puts a string course on every floor line; `arcade` m of arches under
 *            the first row, an arch per bay, on the walls that reach down to their floor
 *   single   { bay, width, sill, head, maxHeight, shape }: one tall opening per bay from `sill` m over the foot
 *   belfry   { bay, width, drop, height, shape, louvre }: one opening per bay ending `drop` m under the top
 *   column   { width }: the panel becomes one column of `width` of its length, standing in a loggia recess, with no
 *            openings -- the narrow tall faces of a porch (#1653)
 * `columns` (m) on a `storeys` rule paints that much column shaft at every bay edge, between the rows (#1653).
 * `frame` is the stone of the surrounds (sRGB hex). `notched: true` reads a wall's top and bottom where 70 % of it are (see
 * wallPanels): for the models whose walls stand behind porches, wings and buttresses. `glass: true` makes every wall a curtain wall: a band of glass per storey
 * between thin posts, flush with the wall, and the wall itself (LANDMARK_LOOK `wall`) is the spandrel between the bands.
 */
export const LANDMARK_STYLE = {
  // round-arched windows in regular bays; the triumphal arch on the Bahnhofplatz and the arches of the hall to the Bahnhofquai
  hauptbahnhof: {
    frame: 0xcdbb9c,
    rules: [
      // the triumphal arch to the Bahnhofplatz: the great arch in the middle block, a smaller one in each of its flanks
      { kind: 'single', when: { facing: BAHNHOFPLATZ, minLength: 6, maxLength: 10, minHeight: 13 }, bay: 8, minBay: 6, width: 5.6, sill: 0.6, head: 2.0, maxHeight: 12.5, shape: 'arch' },
      { kind: 'single', when: { facing: BAHNHOFPLATZ, minLength: 2.8, maxLength: 4.5, minHeight: 13 }, bay: 3, minBay: 2.8, width: 1.7, sill: 0.6, head: 5.5, maxHeight: 9, shape: 'arch' },
      { kind: 'single', when: { minLength: 14, maxLength: 60, minHeight: 17 }, bay: 9, minBay: 7, width: 5.6, sill: 0.2, head: 2.6, maxHeight: 13.5, shape: 'arch' },
      { kind: 'single', when: { minLength: 5, minHeight: 9 }, bay: 5.2, minBay: 3.8, width: 2.3, sill: 1.6, head: 1.6, maxHeight: 9, shape: 'arch' },
      { kind: 'single', when: { minLength: 5, minHeight: 4.5 }, bay: 4.4, minBay: 3.2, width: 1.6, sill: 1.1, head: 0.9, maxHeight: 4, shape: 'arch' }
    ]
  },
  // regular window axes on every storey, the ground storey rusticated
  'eth-hauptgebaeude': {
    frame: 0xd0bfa2, datum: true,
    rules: [{ kind: 'storeys', when: { minLength: 5 }, base: 1.1, storey: 5.4, bay: 3.9, minBay: 2.9, w: 0.4, h: 0.6, shape: 'arch', rustic: 6.5, cornice: true }]
  },
  // a castle: few, small windows, not in every bay
  landesmuseum: {
    frame: 0xb9ae9c, datum: true,
    rules: [
      { kind: 'storeys', when: { minLength: 5, maxTop: 30 }, base: 2.2, storey: 4.3, bay: 3.6, minBay: 2.8, w: 0.3, h: 0.42, share: 0.55 },
      { kind: 'belfry', when: { minLength: 3.5, minTop: 30 }, bay: 4, minBay: 3, width: 1.0, drop: 1.4, height: 2.2, shape: 'arch' }
    ]
  },
  // churches: no storey grid. A few tall pointed windows in the nave, louvred sound openings near the top of a tower.
  grossmuenster: { frame: 0xc3b59c, rules: [belfry({ minLength: 5, maxLength: 14, minTop: 34 }, 1.5, 4.2), GOTHIC_NAVE] },
  fraumuenster: { frame: 0xb9ae9a, rules: [belfry({ minLength: 4, maxLength: 14, minTop: 28 }), GOTHIC_NAVE] },
  'st-peter': { frame: 0xa89c88, rules: [belfry({ minLength: 4, maxLength: 14, minTop: 28 }), ROUND_NAVE] },
  // windows on the building; the tower is blank up to the gallery under the dome
  'sternwarte-urania': {
    frame: 0xc2b6a0, datum: true,
    rules: [
      { kind: 'belfry', when: { minLength: 3, maxLength: 14, minTop: 30 }, bay: 3, minBay: 2.2, width: 1.1, drop: 1.5, height: 2.6, shape: 'arch' },
      { kind: 'storeys', when: { minLength: 4.5, maxTop: 30 }, base: 4.6, storey: 3.9, bay: 3.1, minBay: 2.4, w: 0.42, h: 0.56, cornice: true }
    ]
  },
  // neo-baroque: tall round-arched openings in a close rhythm between the columns of the front, arched windows on two tall
  // storeys over a rusticated base around the house. #1653: the porch's shafts are painted -- `columns` between the arches
  // of the front, and the narrow tall faces (the chamfered corners and the facets) stand as one column in a loggia each
  opernhaus: {
    frame: 0xddd2bb, datum: true, notched: true,
    rules: [
      { kind: 'storeys', when: { facing: SECHSELAEUTENPLATZ, minLength: 5, minHeight: 11 }, base: 0.8, storey: 8.2, bay: 3.3, minBay: 2.6, w: 0.56, h: 0.74, shape: 'arch', cornice: true, columns: 0.7 },
      { kind: 'column', when: { minLength: 0.7, maxLength: 2.2, minHeight: 8 }, width: 0.62 },
      { kind: 'storeys', when: { minLength: 2.2 }, base: 1.0, storey: 5.6, bay: 3.6, minBay: 2.2, w: 0.44, h: 0.66, shape: 'arch', rustic: 5.2, cornice: true }
    ]
  },
  // Moser's museum: closed walls of dressed stone over one row of windows
  kunsthaus: {
    frame: 0xc0b49c, notched: true,
    rules: [{ kind: 'single', when: { minLength: 6, minHeight: 6 }, bay: 5.2, minBay: 3.8, width: 1.5, sill: 1.5, head: 2.4, maxHeight: 2.8 }]
  },
  // Chipperfield's extension: narrow slits between stone fins from the base to the eaves, no storeys to read
  'kunsthaus-erweiterung': {
    frame: 0xd9cfb6,
    rules: [{ kind: 'single', when: { minLength: 4, minHeight: 8 }, bay: 1.25, minBay: 0.95, width: 0.42, sill: 1.1, head: 1.2, maxHeight: 24 }]
  },
  // Renaissance: regular rows of windows with string courses; towards the river the house stands on low arches over the water
  rathaus: {
    frame: 0xcfc3ab, datum: true,
    rules: [{ kind: 'storeys', when: { minLength: 4 }, base: 1.6, storey: 4.6, bay: 3.2, minBay: 2.4, w: 0.42, h: 0.6, rustic: 5.8, cornice: true, arcade: 4.2 }]
  },
  // late Gothic: tall pointed windows between the buttresses, nothing else
  wasserkirche: { frame: 0xd3c8b2, notched: true, rules: [{ ...GOTHIC_NAVE, when: { minLength: 3.5, minHeight: 9 }, bay: 4.3, minBay: 3.2, width: 1.7, sill: 3.2, maxHeight: 11 }] },
  // an open hall of round arches on the ground, a storey of windows over it
  helmhaus: {
    frame: 0xd0c5ad, datum: true, notched: true,
    rules: [{ kind: 'storeys', when: { minLength: 2.8 }, base: 5.0, storey: 4.4, bay: 3.2, minBay: 2.6, w: 0.4, h: 0.58, cornice: true, arcade: 5.0 }]
  },
  // glass towers: a curtain wall, storey by storey
  'prime-tower': {
    frame: 0x2d3a38, glass: true, datum: true,
    rules: [{ kind: 'storeys', when: { minLength: 2.5 }, base: 0.6, storey: 3.7, bay: 2.7, minBay: 1.6, w: 1, h: 1 }]
  },
  'mobimo-tower': {
    frame: 0x8a887f, glass: true, datum: true,
    rules: [{ kind: 'storeys', when: { minLength: 2.5 }, base: 0.6, storey: 3.4, bay: 3.0, minBay: 1.8, w: 1, h: 1 }]
  },
  // the concert and congress halls: tall windows in the high walls of the halls, rows of windows on the lower wings
  tonhalle: {
    frame: 0xd6cbb4, datum: true, notched: true,
    rules: [
      { kind: 'single', when: { minLength: 9, minHeight: 13 }, bay: 4.4, minBay: 3.4, width: 2.0, sill: 3.4, head: 2.0, maxHeight: 9 },
      { kind: 'storeys', when: { minLength: 4.5 }, base: 1.0, storey: 4.2, bay: 3.4, minBay: 2.6, w: 0.5, h: 0.58 }
    ]
  },
  'schauspielhaus-pfauen': {
    frame: 0xddd2ba, datum: true, notched: true,
    rules: [{ kind: 'storeys', when: { minLength: 4 }, base: 1.0, storey: 4.0, bay: 3.0, minBay: 2.3, w: 0.42, h: 0.58, cornice: true }]
  },
  // neo-Renaissance and neo-Romanesque: round heads, in the nave as in the sound openings of the towers
  'kirche-enge': { frame: 0xcabda4, notched: true, rules: [belfry({ minLength: 4, maxLength: 14, minTop: 30 }, 1.4, 3.8, 'arch'), ROUND_NAVE] },
  liebfrauenkirche: { frame: 0xdccfb5, notched: true, rules: [belfry({ minLength: 3.5, maxLength: 12, minTop: 26 }, 1.2, 3.2, 'arch'), ROUND_NAVE] }
};

const toLinear = (channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
/** An sRGB hex number as linear [r, g, b] in 0..1. */
export const hexToLinearRgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((channel) => toLinear(channel / 255));

// #1653: the tone of the landmark stone, one transform for every model: pulled towards SANDSTONE's chromaticity and capped in
// luminance, so no landmark reads white at noon. The authored hex values in LANDMARK_LOOK stay as they are.
export const STONE_MAX_LUMINANCE = 0.40;   // the walls
export const FRAME_MAX_LUMINANCE = 0.50;   // the surrounds of the openings
const WARM_SHARE = 0.35;                   // of SANDSTONE's chromaticity
const LUMINANCE = [0.2126, 0.7152, 0.0722];   // linear Rec. 709
const toSrgb = (channel) => (channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055);

/**
 * `hex` as warm landmark stone: in linear RGB its chromaticity moves `WARM_SHARE` towards SANDSTONE's and its luminance is
 * scaled down to `maxLuminance` where it was over. sRGB hex in, sRGB hex out.
 */
export function warmStone(hex, maxLuminance) {
  const [r, g, b] = hexToLinearRgb(hex);
  const luminance = LUMINANCE[0] * r + LUMINANCE[1] * g + LUMINANCE[2] * b;
  if (luminance === 0) return hex;
  const [sr, sg, sb] = hexToLinearRgb(SANDSTONE);
  const sandLuminance = LUMINANCE[0] * sr + LUMINANCE[1] * sg + LUMINANCE[2] * sb;
  const scale = Math.min(luminance, maxLuminance) / luminance;
  const channels = [r, g, b].map((channel, i) =>
    scale * ((1 - WARM_SHARE) * channel + WARM_SHARE * [sr, sg, sb][i] * (luminance / sandLuminance)));
  const hexOf = (channel) => Math.round(Math.min(255, Math.max(0, toSrgb(Math.min(1, channel)) * 255)));
  return channels.reduce((out, channel, i) => out | (hexOf(channel) << ((2 - i) * 8)), 0);
}

/**
 * Everything the page draws of one model, from the triangles of its GLB (`raw`, unindexed positions): duplicates dropped, the
 * faces told apart, the walls cut into panels and each panel given its openings.
 *   walls  the vertex attributes of the facade material (zuerich-facades.js createLandmarkFacadeMaterial), per name { array, size }
 *   roofs  { position, normal, color }: roofs, helmets and the faces that point down
 *   ground 'arcade' when a wall of the model can stand on arches, else 'none': which facade material draws the walls
 *   panels, openings, bounds: for the tests and the README
 * `override` ({ look, style }), when given, replaces the id lookup below: #1717's churches share one look/style rule
 * instead of one hand-written LANDMARK_LOOK/LANDMARK_STYLE entry per model.
 */
export const landmarkGeometry = (...args) => finish(landmarkGeometrySteps(...args));

/** landmarkGeometry as a generator that yields between bounded steps (#2845: a church took up to 50 ms inside its tile's build). */
export function* landmarkGeometrySteps(raw, id, groundAt, override = null) {
  const look = override?.look ?? LANDMARK_LOOK[id] ?? DEFAULT_LOOK;
  const style = override?.style ?? LANDMARK_STYLE[id] ?? {};
  const positions = yield* withoutDuplicatesSteps(raw);
  const faces = yield* classifyFacesSteps(positions, look);
  const walls = yield* wallPanelSteps(positions, faces.kind, faces.normal, groundAt);
  const datum = Math.max(...walls.panels.map((panel) => panel.ground));
  const layouts = walls.panels.map((panel) => panelOpenings(panel, style, datum));
  // #1653: glass towers keep their spandrel and frame as authored; stone walls and frames go warm and capped
  const frameHex = style.frame ?? look.wall;
  const wallHex = style.glass ? look.wall : warmStone(look.wall, STONE_MAX_LUMINANCE);
  const colours = { [FACE.wall]: hexToLinearRgb(wallHex), [FACE.roof]: hexToLinearRgb(look.roof), [FACE.spire]: hexToLinearRgb(look.spire ?? look.roof) };
  const frame = hexToLinearRgb(style.glass ? frameHex : warmStone(frameHex, FRAME_MAX_LUMINANCE));

  const wall = { position: [], normal: [], uv: [], facade: [], wallTop: [], rowStart: [], levels: [], shop: [], dPlaster: [], dFrame: [], dShape: [], dExtra: [] };
  const roof = { position: [], normal: [], color: [] };
  for (let v = 0; v < faces.kind.length; v++) {
    if (spend('face', 0.25)) yield;
    const at = positions.subarray(v * 3, v * 3 + 3);
    const panelIndex = walls.panelOf[v];
    if (panelIndex < 0) {
      roof.position.push(...at);
      roof.normal.push(...faces.normal.subarray(v * 3, v * 3 + 3));
      roof.color.push(...colours[faces.kind[v]]);
      continue;
    }
    const panel = walls.panels[panelIndex];
    const layout = layouts[panelIndex];
    wall.position.push(...at);
    wall.normal.push(panel.nx, 0, panel.nz);
    wall.uv.push(walls.along[v], at[1] - layout.origin);
    wall.facade.push(layout.bayWidth, layout.storey, panelIndex);
    wall.wallTop.push(layout.wallTop);
    wall.rowStart.push(layout.rowStart);
    wall.levels.push(layout.groundTop, layout.rowsTop);
    wall.shop.push(0, 0);
    wall.dPlaster.push(...colours[FACE.wall], layout.cornice);
    wall.dFrame.push(...frame, layout.loggia);
    wall.dShape.push(layout.w, layout.h, layout.shape, layout.columns);
    wall.dExtra.push(layout.louvre, layout.share, layout.rustic, layout.glass);
  }
  const sizes = { position: 3, normal: 3, uv: 2, facade: 3, wallTop: 1, rowStart: 1, levels: 2, shop: 2, dPlaster: 4, dFrame: 4, dShape: 4, dExtra: 4, color: 3 };
  const packed = (group) => Object.fromEntries(Object.entries(group).map(([name, values]) => [name, { array: new Float32Array(values), size: sizes[name] }]));
  return {
    walls: packed(wall), roofs: packed(roof), bounds: boundsOf(positions), triangles: positions.length / 9,
    ground: (style.rules ?? []).some((rule) => rule.arcade) ? 'arcade' : 'none',
    panels: walls.panels.length, openings: layouts.reduce((sum, layout) => sum + layout.openings, 0)
  };
}
