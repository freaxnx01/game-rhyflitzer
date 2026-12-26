// PoC Zürich (#2685): draws the trams near the focus -- one instanced mesh per module shape (5 meshes for the 7
// modules, `long` drawn 3 times per tram), each module's own transform computed straight from its two joints
// (zuerich-tram-line.js), so a tram bends through a curve and pitches on a slope without any per-module geometry
// work at draw time. `update` is called once a frame with the focus point and the tram clock's own seconds
// (zuerich-tram-clock.js); `modules` exposes what actually got drawn for the car's own collision check (#2685 Task 5).
import { tramModules, tramMaterial } from './zuerich-tram-model.js';
import { TRAM } from './zuerich-tram-marks.js';
import { ROAD_LIFT } from './zuerich-crossing-mesh.js';
import { createLine, jointsAt, modulePoses } from './zuerich-tram-line.js';
import { TRAM_CFG, runTimeline, tramsAt } from './zuerich-tram-run.js';

/**
 * The rail top at (x, z): in a bridge span the deck surface (`view.bridges.surfaceAt`, highest deck there, no
 * `ROAD_LIFT`: the deck itself is the drivable surface) plus `TRAM.lift`; without a deck there (#2685 A6, bridge
 * ways only in `tram-lines.json`, no rails on decks yet) or anywhere else, the road's own ground (tunnel floor /
 * cutting floor / terrain, as `zuerich-tile-mesh.js`'s `roadGroundOf`) plus `ROAD_LIFT` and `TRAM.lift`.
 */
export function railHeight(view, x, z, span) {
  if (span === 'bridge') {
    const deck = view.bridges.surfaceAt(x, z, Infinity);
    if (deck !== null) return deck + TRAM.lift;
  }
  const ground = view.tunnels.roadFloorAt(x, z, view.cuttings.groundAt(x, z, view.heightAt) ?? view.heightAt(x, z));
  return ground + ROAD_LIFT + TRAM.lift;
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
 * nothing at all is added to `scene` and `update`/`hide` do nothing. `view`: the world view (`railHeight`'s
 * `bridges`/`tunnels`/`cuttings`/`heightAt`). `materials`: the tile material cache (`tramMaterial`). `lib`: the
 * three.js wrapper (`tramModules`, `THREE.InstancedMesh`).
 */
export function createTrams({ lines, view, materials, scene, lib }) {
  if (!lines || lines.length === 0) {
    return { update() {}, hide() {}, get visible() { return 0; }, get modules() { return []; } };
  }

  const THREE = lib.THREE;
  const tram = tramModules(lib);
  const material = tramMaterial(materials);
  const lengths = tram.modules.map((module) => module.length);
  const keyOf = tram.modules.map((module) => module.key);

  const slotsByKey = new Map();
  tram.modules.forEach((module) => {
    if (!slotsByKey.has(module.key)) slotsByKey.set(module.key, { geometry: module.geometry, perTram: 0 });
    slotsByKey.get(module.key).perTram += 1;
  });

  const meshes = new Map();
  for (const [key, { geometry, perTram }] of slotsByKey) {
    const mesh = new THREE.InstancedMesh(geometry, material, TRAM_CFG.maxTrams * perTram);
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = `trams-${key}`;
    scene.add(mesh);
    meshes.set(key, mesh);
  }

  const runs = lines.map((raw) => {
    const line = createLine(raw);
    return { raw, line, timeline: runTimeline(line.stopS, line.length, TRAM_CFG) };
  });

  const matrix = new THREE.Matrix4();
  let visible = 0;
  let modulesOut = [];

  function hide() {
    for (const mesh of meshes.values()) mesh.count = 0;
    visible = 0;
    modulesOut = [];
  }

  function update(focus, seconds) {
    const candidates = [];
    for (const run of runs) {
      if (boxDistance(run.line.box, focus.x, focus.z) > TRAM_CFG.radius) continue;
      for (const active of tramsAt(run.line, run.timeline, seconds, TRAM_CFG)) {
        const front = run.line.at(active.s);
        const dist = Math.hypot(front.x - focus.x, front.z - focus.z);
        if (dist > TRAM_CFG.radius) continue;
        candidates.push({ run, s: active.s, dist });
      }
    }
    candidates.sort((a, b) => a.dist - b.dist);
    const drawn = candidates.slice(0, TRAM_CFG.maxTrams);

    const counts = new Map([...meshes.keys()].map((key) => [key, 0]));
    modulesOut = [];

    for (const { run, s } of drawn) {
      const joints = jointsAt(run.line, s, lengths);
      const poses = modulePoses(joints);
      poses.forEach((pose, moduleIndex) => {
        if (run.line.spanAt(pose.s) === 'tunnel') return;
        const frontY = railHeight(view, pose.front.x, pose.front.z, run.line.spanAt(pose.front.s));
        const rearY = railHeight(view, pose.rear.x, pose.rear.z, run.line.spanAt(pose.rear.s));
        const moduleLength = lengths[moduleIndex];
        writeModuleMatrix(matrix.elements, pose.front, frontY, pose.rear, rearY, moduleLength);

        const key = keyOf[moduleIndex];
        const mesh = meshes.get(key);
        const index = counts.get(key);
        mesh.setMatrixAt(index, matrix);
        counts.set(key, index + 1);

        const y = (frontY + rearY) / 2;
        modulesOut.push({ tram: run.raw.id, x: pose.x, y, z: pose.z, th: pose.th, length: moduleLength });
      });
    }

    for (const [key, mesh] of meshes) {
      mesh.count = counts.get(key);
      mesh.instanceMatrix.needsUpdate = true;   // setMatrixAt only writes the CPU array; without this the GPU keeps the old matrices
    }
    visible = drawn.length;
  }

  return {
    update,
    hide,
    get visible() { return visible; },
    get modules() { return modulesOut; },
  };
}
