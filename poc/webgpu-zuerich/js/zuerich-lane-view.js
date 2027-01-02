// #2783: the debug view of the lane network (?lanes=1) -- the lanes, the movements and the controls round the car as coloured
// lines. Nothing here is traffic: no car drives on it yet (stage 1b). `laneSegments` is pure (no three.js, no DOM) so node --test
// loads it; `createLaneView` wraps it in one LineSegments that follows the car and loads lanes.json on its own, so a normal page load
// never fetches the file.
import { threeLib } from './zuerich-tile-fade.js';
import { LEVEL, KIND, CONTROL } from './zuerich-lanes.js';

export const RADIUS = 110;            // m round the car that are drawn
const REBUILD_METRES = 20;            // m the car moves before the picture is rebuilt
const LIFT = 0.35;                    // m over the surface: the lines do not sink into the asphalt
const POST_HEIGHT = 2.6;              // m: the control post at the end of an approach lane
const MAX_SEGMENTS = 60000;
const RENDER_ORDER = 9;

/** Line colours (0xRRGGBB): the lane by level, the movement by turn, the control post by type. */
export const COLOURS = Object.freeze({
  lane: { [LEVEL.GROUND]: 0xffffff, [LEVEL.BRIDGE]: 0xffd24a, [LEVEL.TUNNEL]: 0x7fb0ff, [LEVEL.UNDERPASS]: 0xc58cff },
  movement: { [KIND.LEFT]: 0xff5a4a, [KIND.STRAIGHT]: 0x4adf6a, [KIND.RIGHT]: 0x4a8fff },
  control: { [CONTROL.SIGNAL]: 0xff3b30, [CONTROL.STOP]: 0xff9500, [CONTROL.GIVE_WAY]: 0xffe14a, [CONTROL.PRIORITY_RIGHT]: 0x5ac8fa, [CONTROL.MINOR]: 0xbf5af2 }
});

const levelHint = (level, ground) => (level === LEVEL.BRIDGE ? ground + 40 : level >= LEVEL.TUNNEL ? ground - 6 : ground + 1);

function pushLine(out, line, colour, surfaceAt, level) {
  const { pts } = line;
  const r = ((colour >> 16) & 255) / 255;
  const g = ((colour >> 8) & 255) / 255;
  const b = (colour & 255) / 255;
  let prev = null;
  for (const [x, z] of pts) {
    const y = surfaceAt(x, z, level) + LIFT;
    if (prev) out.push([prev[0], prev[1], prev[2], x, y, z, r, g, b, r, g, b]);
    prev = [x, y, z];
  }
  return prev;
}

/**
 * The line segments of the network within `radius` of (x, z): `{ positions, colours, lanes, movements, posts }` (`positions` 6 and
 * `colours` 6 floats per segment). `surfaceAt(x, z, level)` is the height of the surface lanes of `level` run on.
 */
export function laneSegments(net, x, z, radius, surfaceAt) {
  const flat = [];
  const colourOf = [];
  let lanes = 0;
  let movements = 0;
  let posts = 0;
  const seen = new Set();
  const push = (segment) => {
    for (let i = 0; i < 6; i++) flat.push(segment[i]);
    for (let i = 6; i < 12; i++) colourOf.push(segment[i]);
  };
  for (const { lane: id } of net.lanesNear(x, z, radius)) {
    if (seen.has(id) || flat.length / 6 > MAX_SEGMENTS) continue;
    seen.add(id);
    const lane = net.lane(id);
    const segments = [];
    const end = pushLine(segments, net.rail(id), COLOURS.lane[lane.level] ?? 0xffffff, surfaceAt, lane.level);
    segments.forEach(push);
    lanes++;
    const tail = net.posAt(id, net.rail(id).length);
    if (end) pushArrow(push, tail, end[1], COLOURS.lane[lane.level] ?? 0xffffff);
    for (const movementId of net.nextMovements(id)) {
      const movement = net.movement(movementId);
      const rows = [];
      pushLine(rows, net.curve(movementId), COLOURS.movement[movement.kind] ?? 0xff00ff, surfaceAt, lane.level);
      rows.forEach(push);
      movements++;
    }
    const control = net.controlOf(id);
    if (control.type !== CONTROL.FREE && !lane.exit && net.nextMovements(id).length) {
      const colour = COLOURS.control[control.type] ?? 0xffffff;
      const post = [tail.x, end[1], tail.z, tail.x, end[1] + POST_HEIGHT, tail.z, ...rgb(colour), ...rgb(colour)];
      push(post);
      posts++;
    }
  }
  return { positions: Float32Array.from(flat), colours: Float32Array.from(colourOf), lanes, movements, posts };
}

const rgb = (colour) => [((colour >> 16) & 255) / 255, ((colour >> 8) & 255) / 255, (colour & 255) / 255];

function pushArrow(push, tail, y, colour) {
  const c = rgb(colour);
  for (const side of [-0.45, 0.45]) {
    const th = tail.th + Math.PI + side;
    push([tail.x, y, tail.z, tail.x + Math.cos(th) * 1.4, y, tail.z + Math.sin(th) * 1.4, ...c, ...c]);
  }
}

/**
 * `createLaneView({ scene, view, loadNet, lib })`: the lines, hidden until `set(true)`; the network is loaded by `loadNet()` (a
 * promise of a parsed network) on the first `set(true)`. `update(at)` rebuilds the lines when `at` ({ x, z }) has moved
 * REBUILD_METRES. `stats()` -> { loaded, parseMs, lanes, movements, posts, builds, lastBuildMs } for the page's hook.
 */
export function createLaneView({ scene, view, loadNet, lib = threeLib }) {
  const { THREE } = lib;
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true }));
  lines.visible = false;
  lines.frustumCulled = false;
  lines.renderOrder = RENDER_ORDER;
  scene.add(lines);
  let net = null;
  let loading = null;
  let on = false;
  let built = null;
  let info = { lanes: 0, movements: 0, posts: 0 };
  let builds = 0;
  let lastBuildMs = 0;

  const surfaceAt = (x, z, level) => {
    const ground = view.heightAt(x, z);
    return view.bridges.groundAt(x, z, levelHint(level, ground)) ?? ground;
  };

  function rebuild(at) {
    const started = performance.now();
    const made = laneSegments(net, at.x, at.z, RADIUS, surfaceAt);
    lines.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(made.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(made.colours, 3));
    lines.geometry = geometry;
    info = { lanes: made.lanes, movements: made.movements, posts: made.posts };
    built = { x: at.x, z: at.z };
    builds++;
    lastBuildMs = performance.now() - started;
  }

  return {
    set(value) {
      on = Boolean(value);
      lines.visible = on && net !== null;
      if (on && !net && !loading) loading = loadNet().then((made) => { net = made; loading = null; built = null; lines.visible = on; });
      return loading;
    },
    update(at) {
      if (!on || !net) return;
      if (built && Math.hypot(at.x - built.x, at.z - built.z) < REBUILD_METRES) return;
      rebuild(at);
    },
    stats: () => ({ loaded: net !== null, parseMs: net?.parseMs ?? 0, laneCount: net?.laneCount ?? 0, ...info, builds, lastBuildMs }),
    net: () => net,
    dispose() {
      scene.remove(lines);
      lines.geometry.dispose();
    }
  };
}
