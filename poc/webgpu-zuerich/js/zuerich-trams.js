// PoC Zürich (#2685): draws the trams near the focus -- one instanced mesh per module shape (5 meshes for the 7
// modules, and 4 for their see-through panes, #2839; `long` drawn 3 times per tram), each module's own transform computed straight from its two joints
// (zuerich-tram-line.js), so a tram bends through a curve and pitches on a slope without any per-module geometry
// work at draw time. Their displays (line number, destination) are one more instanced mesh (zuerich-tram-displays.js,
// #2766). `update` is called once a frame with the focus point and the tram clock's own seconds
// (zuerich-tram-clock.js); `modules` exposes what actually got drawn for the car's own collision check (#2685 Task 5).
import { tramModules, tramMaterial, tramGlassMaterial } from './zuerich-tram-model.js';
import { TRAM } from './zuerich-tram-marks.js';
import { ROAD_LIFT } from './zuerich-crossing-mesh.js';
import { createLine, jointsAt, modulePoses } from './zuerich-tram-line.js';
import { TRAM_CFG, runTimeline, tramsAt } from './zuerich-tram-run.js';
import { createTimetable } from './zuerich-tram-timetable.js';
import { tripDestination } from './zuerich-tram-display.js';
import { createTramDisplays, NO_LINE_COLOUR } from './zuerich-tram-displays.js';

const SAMPLE_STEP = 3;    // m between the samples a bridge's height profile is read at
const WINDOW = 90;        // m of line read beyond the tram's front and rear joint, so a gap is bridged from both sides
const DECK_PAD = 20;      // m beyond an OSM bridge span in which a deck is still taken (the drawn deck is a little longer)
const ANCHOR = 14;        // m beyond a span before the plain ground counts (the ground falls away at the abutment)

const groundRail = (view, x, z) => view.tunnels.roadFloorAt(x, z, view.cuttings.groundAt(x, z, view.heightAt) ?? view.heightAt(x, z)) + ROAD_LIFT + TRAM.lift;

function deckRail(view, x, z) {
  const deck = view.bridges.surfaceAt(x, z, Infinity);
  return deck === null ? null : deck + TRAM.lift;
}

const bridgeSpans = (line) => line.spans.filter((span) => span.kind === 'bridge');
const within = (s, spans, pad) => spans.some((span) => s >= span.s0 - pad && s <= span.s1 + pad);

// What is known of the rail height at arc length s near a bridge: the deck where one is drawn within DECK_PAD of a span,
// the plain ground beyond ANCHOR from every span, and nothing (null) in between and on a span without a deck. The OSM span
// is only a hint: it is shorter than the drawn deck, has no deck at all where the tram bridge is not in the roads, and
// the ground under an abutment falls to the river bed.
function knownRail(view, line, spans, s) {
  const at = line.at(s);
  if (within(s, spans, DECK_PAD)) {
    const deck = deckRail(view, at.x, at.z);
    if (deck !== null) return deck;
  }
  return within(s, spans, ANCHOR) ? null : groundRail(view, at.x, at.z);
}

// Heights at the samples `from + i * SAMPLE_STEP`, the unknown ones (null) linearly interpolated between the nearest known
// neighbours, held at the nearest known one when only one side is known, the plain ground when none is.
function fillGaps(heights, fallback) {
  let previous = -1;
  for (let i = 0; i < heights.length; i++) {
    if (heights[i] === null) continue;
    if (i - previous > 1) {
      for (let j = previous + 1; j < i; j++) {
        heights[j] = previous < 0 ? heights[i] : heights[previous] + (heights[i] - heights[previous]) * ((j - previous) / (i - previous));
      }
    }
    previous = i;
  }
  for (let j = previous + 1; j < heights.length; j++) heights[j] = previous < 0 ? fallback(j) : heights[previous];
}

/**
 * The rail height at each of a tram's joints (`jointsAt`, front first). Away from bridges the road ground (tunnel floor /
 * cutting floor / terrain) plus `ROAD_LIFT` and `TRAM.lift`. Near a bridge span the rail follows the deck where one is drawn
 * and is interpolated across what is not known (a deck gap, a span without a deck, the abutment where the ground falls to
 * the river), so the tram never dives into the valley or kinks at the end of the OSM span (#2685).
 */
export function railHeights(view, line, joints) {
  const spans = bridgeSpans(line);
  const hi = Math.max(...joints.map((joint) => joint.s)) + WINDOW;
  const lo = Math.min(...joints.map((joint) => joint.s)) - WINDOW;
  if (!spans.some((span) => span.s1 + DECK_PAD >= lo && span.s0 - DECK_PAD <= hi)) {
    return joints.map((joint) => groundRail(view, joint.x, joint.z));
  }
  const count = Math.ceil((hi - lo) / SAMPLE_STEP) + 1;
  const profile = Array.from({ length: count }, (_, i) => knownRail(view, line, spans, lo + i * SAMPLE_STEP));
  fillGaps(profile, (i) => { const at = line.at(lo + i * SAMPLE_STEP); return groundRail(view, at.x, at.z); });
  return joints.map((joint) => {
    if (!within(joint.s, spans, DECK_PAD + ANCHOR)) return groundRail(view, joint.x, joint.z);
    const position = (joint.s - lo) / SAMPLE_STEP;
    const i = Math.min(Math.floor(position), count - 2);
    return profile[i] + (profile[i + 1] - profile[i]) * (position - i);
  });
}

// Distance from (x, z) to the nearest point of an axis-aligned box, 0 when inside.
function boxDistance(box, x, z) {
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dz = Math.max(box.z0 - z, 0, z - box.z1);
  return Math.hypot(dx, dz);
}

// The module's transform as a column-major Matrix4: `xAxis` is the straight line from its rear joint to its front
// joint (3D, so a module on a slope pitches), scaled so the local pivots (±length/2, 0, 0) land exactly on the two
// joints; `zAxis` stays the horizontal direction perpendicular to the heading (the module never rolls), `yAxis`
// completes a right-handed, orthonormal (before the x-scale) basis.
function writeModuleMatrix(elements, front, frontY, rear, rearY, moduleLength) {
  const dx = front.x - rear.x;
  const dy = frontY - rearY;
  const dz = front.z - rear.z;
  const length3 = Math.hypot(dx, dy, dz) || 1e-9;
  const th = Math.atan2(dz, dx);
  const xAxis = { x: dx / length3, y: dy / length3, z: dz / length3 };
  const zAxis = { x: -Math.sin(th), y: 0, z: Math.cos(th) };
  const yAxis = {
    x: -Math.cos(th) * xAxis.y,
    y: Math.cos(th) * xAxis.x + Math.sin(th) * xAxis.z,
    z: -Math.sin(th) * xAxis.y,
  };
  const scaleX = length3 / moduleLength;
  elements[0] = xAxis.x * scaleX; elements[1] = xAxis.y * scaleX; elements[2] = xAxis.z * scaleX; elements[3] = 0;
  elements[4] = yAxis.x; elements[5] = yAxis.y; elements[6] = yAxis.z; elements[7] = 0;
  elements[8] = zAxis.x; elements[9] = zAxis.y; elements[10] = zAxis.z; elements[11] = 0;
  elements[12] = (front.x + rear.x) / 2; elements[13] = (frontY + rearY) / 2; elements[14] = (front.z + rear.z) / 2;
  elements[15] = 1;
}

/**
 * `lines`: the raw `data/tram-lines.json` (TRL1) line records, or `[]` when trams are off/not loaded -- then
 * nothing at all is added to `scene` and `update`/`hide` do nothing. `view`: the world view (`railHeights`'
 * `bridges`/`tunnels`/`cuttings`/`heightAt`). `materials`: the tile material cache (`tramMaterial`). `lib`: the
 * three.js wrapper (`tramModules`, `THREE.InstancedMesh`). `timetable`: the raw `data/tram-timetable.json` (TTT1, #2723) or
 * null; when it is usable every tram runs by it, else the fixed headway of the first cut.
 */
export function createTrams({ lines, timetable = null, view, materials, scene, lib }) {
  if (!lines || lines.length === 0) {
    return { update() {}, hide() {}, get visible() { return 0; }, get modules() { return []; }, get displays() { return []; }, get timetable() { return false; } };
  }

  const THREE = lib.THREE;
  const tram = tramModules(lib);
  const material = tramMaterial(materials);
  const lengths = tram.modules.map((module) => module.length);
  const keysOf = tram.modules.map((module) => [module.key, `glass-${module.glassKey}`]);

  const meshes = new Map();
  function addMesh(key, geometry, paint, perTram) {
    const mesh = new THREE.InstancedMesh(geometry, paint, TRAM_CFG.maxTrams * perTram);
    mesh.count = 0;
    mesh.castShadow = paint === material;   // #2839: the sun shines in through the panes
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = `trams-${key}`;
    scene.add(mesh);
    meshes.set(key, mesh);
  }
  const glass = tramGlassMaterial(materials);
  const perTram = (field, value) => tram.modules.filter((module) => module[field] === value).length;
  for (const module of tram.modules) {
    if (!meshes.has(module.key)) addMesh(module.key, module.geometry, material, perTram('key', module.key));
    const glassKey = `glass-${module.glassKey}`;
    if (!meshes.has(glassKey)) addMesh(glassKey, module.glassGeometry, glass, perTram('glassKey', module.glassKey));
  }

  const displays = createTramDisplays({ trams: TRAM_CFG.maxTrams, materials, lib });
  scene.add(displays.mesh);

  const runs = lines.map((raw) => {
    const line = createLine(raw);
    return { raw, line, timeline: runTimeline(line.stopS, line.length, TRAM_CFG), shown: new Map() };
  });
  const real = createTimetable(timetable, runs.map((run) => run.line));

  const matrix = new THREE.Matrix4();
  let visible = 0;
  let modulesOut = [];
  let displaysOut = [];

  function hide() {
    for (const mesh of meshes.values()) mesh.count = 0;
    displays.begin();
    displays.end();
    visible = 0;
    modulesOut = [];
    displaysOut = [];
  }

  // What a tram of `run` shows, and its row in the display atlas: `last` is the stop its trip ends at (null: the line's end).
  function shownBy(run, last) {
    const key = last ?? -1;
    if (!run.shown.has(key)) {
      const display = { line: String(run.raw.ref ?? ''), colour: run.raw.colour ?? NO_LINE_COLOUR, destination: tripDestination(run.raw, last) };
      run.shown.set(key, { ...display, tram: run.raw.id, row: displays.rowOf(display) });
    }
    return run.shown.get(key);
  }

  function update(focus, seconds, day = 1) {
    const candidates = [];
    for (const run of runs) {
      if (boxDistance(run.line.box, focus.x, focus.z) > TRAM_CFG.radius) continue;
      for (const active of real ? real.tramsAt(run.line.id, seconds, day) : tramsAt(run.line, run.timeline, seconds, TRAM_CFG)) {
        const front = run.line.at(active.s);
        const dist = Math.hypot(front.x - focus.x, front.z - focus.z);
        if (dist > TRAM_CFG.radius) continue;
        candidates.push({ run, s: active.s, last: active.last ?? null, dist });
      }
    }
    candidates.sort((a, b) => a.dist - b.dist);
    const drawn = candidates.slice(0, TRAM_CFG.maxTrams);

    const counts = new Map([...meshes.keys()].map((key) => [key, 0]));
    modulesOut = [];
    displaysOut = [];
    displays.begin();

    for (const { run, s, last } of drawn) {
      const shown = shownBy(run, last);
      displaysOut.push(shown);
      const joints = jointsAt(run.line, s, lengths);
      const poses = modulePoses(joints);
      const heights = railHeights(view, run.line, joints);
      poses.forEach((pose, moduleIndex) => {
        if (run.line.spanAt(pose.s) === 'tunnel') return;
        const frontY = heights[moduleIndex];
        const rearY = heights[moduleIndex + 1];
        const moduleLength = lengths[moduleIndex];
        writeModuleMatrix(matrix.elements, pose.front, frontY, pose.rear, rearY, moduleLength);

        for (const key of keysOf[moduleIndex]) {
          const index = counts.get(key);
          meshes.get(key).setMatrixAt(index, matrix);
          counts.set(key, index + 1);
        }
        displays.add(moduleIndex, matrix.elements, shown.row);

        const y = (frontY + rearY) / 2;
        modulesOut.push({ tram: run.raw.id, x: pose.x, y, z: pose.z, th: pose.th, length: moduleLength });
      });
    }

    for (const [key, mesh] of meshes) {
      mesh.count = counts.get(key);
      mesh.instanceMatrix.needsUpdate = true;   // setMatrixAt only writes the CPU array; without this the GPU keeps the old matrices
    }
    displays.end();
    visible = drawn.length;
  }

  return {
    update,
    hide,
    get visible() { return visible; },
    get modules() { return modulesOut; },
    /** What every drawn tram shows, nearest first: `{ tram, line, colour, destination, row }` (`row` its row in the display atlas). */
    get displays() { return displaysOut; },
    get timetable() { return real !== null; },
  };
}
