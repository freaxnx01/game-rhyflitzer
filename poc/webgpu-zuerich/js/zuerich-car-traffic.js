// #2787 (stage 1b of #2782): the car traffic of the Zürich PoC, the part that lives in the page -- loads the lane network when the
// traffic is switched on (and not before), spawns cars out of sight round the player, retires them by distance, gives the
// simulation (zuerich-traffic-sim.js) the player's car and the drawn trams as boxes it must not drive into, puts every car on
// the drawn ground and draws it (zuerich-car-mesh.js, loaded on the first switch-on as well). Off, nothing is loaded and nothing
// is computed. The simulation is fixed-step; the drawing interpolates between two steps.
//
// Spawning: a car appears only where the player cannot see it -- at least SPAWN_MIN_METRES away and outside the camera's view,
// or at least SPAWN_VISIBLE_METRES away -- never within SPAWN_CLEAR_METRES of the player's car. Retiring: a car farther than
// RETIRE_METRES that is out of view, one that stood still for STUCK_SECONDS out of view. A car in view never vanishes.
// A jump of the focus (a beam, a flight start) clears the cars: the traffic is rebuilt where the player now is.
import { createTrafficSim, STEP } from './zuerich-traffic-sim.js';
import { KINDS } from './zuerich-car-kinds.js';
import { LEVEL, CLASS } from './zuerich-lanes.js';
import { createHornPlanner } from './zuerich-car-horn.js';

export const SPAWN_MIN_METRES = 45;
export const SPAWN_VISIBLE_METRES = 120;
export const SPAWN_MAX_METRES = 280;
export const SPAWN_CLEAR_METRES = 30;
export const RETIRE_METRES = 330;
export const STUCK_SECONDS = 150;
const JUMP_METRES = 150;
const MANAGE_EVERY = 0.25;          // s between two rounds of spawning and retiring
const SPAWNS_PER_ROUND = 3;
const POOL_RADIUS = SPAWN_MAX_METRES + 30;
const POOL_MOVE = 90;               // m the player moves before the lanes to spawn on are looked up again
const MAX_FRAME = 0.25;             // s: a longer frame is not caught up
const LANE_MIN = 24;                // m: shorter lanes get no new car
const SAME_LEVEL = 2.5;             // m
const PLAYER = { hl: 2.75, hw: 1.0 };   // BULLDOG.collision: r 1.0, hl 1.75 (the capsule's half length is hl + r)
const TRAM_HALF_WIDTH = 1.2;
const TRAM_REACH = 330;

// How willing the spawner is to put a car on a road of a class: main roads carry more traffic than a living street.
const CLASS_WEIGHT = [1, 1, 1, 0.8, 0.6, 0.4, 0.15, 0.12];

const levelHint = (level, ground) => (level === LEVEL.BRIDGE ? ground + 40 : level >= LEVEL.TUNNEL ? ground - 6 : ground + 1);
const angleDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

/**
 * `createCarTraffic({ scene, view, loadNet, clock, trams, visible, count, lib, seed, createMesh })`.
 * `loadNet()` is a promise of the parsed lane network (called once, on the first `set(true)`); `holdsFor(net)` the lanes' stop holds
 * (zuerich-stop-points.js, where the cars wait before their stop lines); `onHorn({ id, x, y, z, variant })` plays the horn of a car the
 * player holds up (zuerich-car-horn.js; the page's sound decides whether it is heard); `clock()` the signals' clock in
 * seconds; `trams()` the drawn tram modules ({ x, y, z, th, length }); `visible(x, y, z)` whether the camera sees a point;
 * `count` the most cars alive at once; `createMesh({ scene, capacity, lib })` the drawing (default: zuerich-car-mesh.js, imported when
 * first needed); `lib` the three.js wrapper. Returns the verbs below.
 */
export function createCarTraffic({ scene, view, loadNet, holdsFor = () => null, onHorn = () => false, clock = () => 0, trams = () => [], visible = () => false, count = 60, lib = null, seed = 1, createMesh = null }) {
  let on = false;
  let net = null;
  let sim = null;
  let mesh = null;
  let loading = null;
  let accumulator = 0;
  let sinceManage = MANAGE_EVERY;
  let pool = null;                    // { x, z, lanes: [id] }: the lanes round the player a car may be put on
  let lastFocus = null;
  const horns = createHornPlanner();
  let elapsed = 0;
  const stats = { cars: 0, spawned: 0, retired: 0, cleared: 0, steps: 0, simMs: 0, renderMs: 0, manageMs: 0, loadMs: 0, parseMs: 0, drawn: 0, jumps: 0, stuckRetired: 0, nearestSpawn: null };   // nearestSpawn: m, the closest to the player any car has appeared

  const groundAt = (x, z, hint) => view.bridges.groundAt(x, z, hint);

  function heightFor(car, hint) {
    const wb = KINDS[car.kind].wheelBase;
    const c = Math.cos(car.th);
    const s = Math.sin(car.th);
    const yf = groundAt(car.x + c * wb / 2, car.z + s * wb / 2, hint);
    const yr = groundAt(car.x - c * wb / 2, car.z - s * wb / 2, hint);
    car.pitch = Math.max(-0.35, Math.min(0.35, Math.atan2(yf - yr, wb)));   // a cliff in the data tilts a car, it does not stand it on end
    return (yf + yr) / 2;
  }

  // The car's height after a step: the surface under the car's own previous height (plus a step of 0.9 m), so a car under a deck stays under
  // it. Never slewed: a limit of half a metre a step left a car 2.7 m above the ground for 7 steps where the data has a 3.6 m cliff
  // within 4 m (A1H, lane 941), which read as floating.
  function settle(car) {
    car.ppitch = car.pitch;
    car.y = heightFor(car, car.y + 0.9);
  }

  // A car whose tiles are not loaded drives on, unseen and unheard: it is hidden, and put on the ground the moment that is there.
  function ground(car) {
    if (!view.groundReady(car.x, car.z)) {
      car.ready = false;
      return;
    }
    if (car.ready) settle(car);
    else {
      place(car);
      car.ready = true;
    }
  }

  function place(car) {
    const lane = net.lane(car.lane);
    const ground = view.heightAt(car.x, car.z);
    car.y = heightFor(car, levelHint(lane.level, ground));
    car.py = car.y;
    car.ppitch = car.pitch;
    car.dx = car.x; car.dz = car.z; car.dy = car.y; car.dth = car.th;
  }

  function refreshPool(focus) {
    const lanes = [];
    for (const edge of net.edgesNear(focus.x, focus.z, POOL_RADIUS)) {
      for (const id of net.lanesOfEdge(edge)) if (net.lane(id).length >= LANE_MIN && !net.lane(id).closed && (net.nextMovements(id).length > 0 || net.lane(id).exit)) lanes.push(id);
    }
    pool = { x: focus.x, z: focus.z, lanes };
  }

  function trySpawn(focus) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const id = pool.lanes[Math.floor(sim.random() * pool.lanes.length)];
      const lane = net.lane(id);
      if (sim.random() > (CLASS_WEIGHT[lane.cls] ?? 0.3)) continue;
      const s = Math.max(KINDS[0].len + 3, 6) + sim.random() * (lane.length - 12);
      const at = net.posAt(id, s);
      const d = Math.hypot(at.x - focus.x, at.z - focus.z);
      if (d < SPAWN_MIN_METRES || d > SPAWN_MAX_METRES || d < SPAWN_CLEAR_METRES) continue;
      if (!view.groundReady(at.x, at.z)) continue;   // no car on ground that is not drawn yet
      const ground = view.heightAt(at.x, at.z);
      if (d < SPAWN_VISIBLE_METRES && visible(at.x, levelHint(lane.level, ground) - 1, at.z)) continue;
      const car = sim.spawn(id, s, Math.min(lane.speed / 3.6 * 0.6, 9));
      if (!car) continue;
      place(car);
      car.ready = true;
      stats.spawned++;
      stats.nearestSpawn = Math.min(stats.nearestSpawn ?? Infinity, d);
      return true;
    }
    return false;
  }

  function manage(focus) {
    if (!pool || Math.hypot(focus.x - pool.x, focus.z - pool.z) > POOL_MOVE) refreshPool(focus);
    for (let i = sim.cars.length - 1; i >= 0; i--) {
      const car = sim.cars[i];
      const d = Math.hypot(car.x - focus.x, car.z - focus.z);
      const seen = visible(car.x, car.y + 1, car.z);
      if (d > RETIRE_METRES && (!seen || d > RETIRE_METRES * 1.6)) { sim.remove(car); stats.retired++; continue; }
      if (car.still > STUCK_SECONDS && !seen && d > SPAWN_CLEAR_METRES) { sim.remove(car); stats.retired++; stats.stuckRetired++; }
    }
    if (pool.lanes.length === 0) return;
    for (let k = 0; k < SPAWNS_PER_ROUND && sim.cars.length < count; k++) if (!trySpawn(focus)) break;
  }

  function setExternals(focus, body) {
    let n = 0;
    sim.setExternal(n++, body.x, body.y, body.z, body.th, PLAYER.hl, PLAYER.hw, body.vx ?? 0, body.vz ?? 0);
    for (const module of trams()) {
      if (n >= sim.maxExternals) break;
      if (Math.hypot(module.x - focus.x, module.z - focus.z) > TRAM_REACH) continue;
      sim.setExternal(n++, module.x, module.y, module.z, module.th, module.length / 2, TRAM_HALF_WIDTH, 0, 0);
    }
    sim.setExternalCount(n);
  }

  function clearCars() {
    for (let i = sim.cars.length - 1; i >= 0; i--) sim.remove(sim.cars[i]);
    stats.cleared++;
    pool = null;
  }

  async function start() {
    const started = performance.now();
    const [made, meshModule] = await Promise.all([loadNet(), createMesh ? null : import('./zuerich-car-mesh.js')]);
    net = made;
    stats.parseMs = net.parseMs ?? 0;
    sim = createTrafficSim(net, { seed, clock, capacity: Math.max(count, 8) + 8, holds: holdsFor(net) });
    mesh = (createMesh ?? meshModule.createCarMesh)({ scene, capacity: Math.max(count, 8) + 8, lib });
    stats.loadMs = performance.now() - started;
  }

  function hide() {
    if (!mesh) return;
    mesh.begin();
    mesh.end();
  }

  return {
    get on() { return on; },
    get ready() { return sim !== null; },
    get net() { return net; },
    get sim() { return sim; },
    stats: () => ({ ...stats, cars: sim?.cars.length ?? 0, count, loaded: net !== null, laneCount: net?.laneCount ?? 0 }),
    /** Switches the traffic on (loading the network and the drawing the first time) or off (the cars go, nothing is computed). */
    set(value) {
      on = Boolean(value);
      if (on && !sim && !loading) {
        loading = start().then(() => { loading = null; }, (error) => {   // a failed load leaves the page as it was, with no traffic
          console.warn('Zürich: the car traffic could not be started.', error);
          on = false;
          loading = null;
        });
      }
      if (!on && sim) {
        clearCars();
        hide();
      }
      return loading ?? Promise.resolve();
    },
    hide,
    /**
     * One frame: `player` is { x, y, z } where the traffic is wanted (the car, or the flight's eye), `camera` is { x, y, z } for the
     * distances, `body` is { x, y, z, th, vx, vz } the player's car (the one the cars must not touch; default `player`).
     * `night` lights the lamps. Steps the simulation as often as the time asks for, manages the cars, draws them.
     */
    update(dt, player, camera, night = false, body = player) {
      if (!on || !sim) return;
      const started = performance.now();
      elapsed += dt;
      if (lastFocus && Math.hypot(player.x - lastFocus.x, player.z - lastFocus.z) > JUMP_METRES) {
        clearCars();
        stats.jumps++;
      }
      lastFocus = { x: player.x, z: player.z };
      accumulator += Math.min(dt, MAX_FRAME);
      let steps = 0;
      while (accumulator >= STEP && steps < 4) {
        setExternals(player, body);
        sim.step();
        for (const car of sim.cars) ground(car);
        accumulator -= STEP;
        steps++;
      }
      if (steps === 4) accumulator = 0;
      stats.steps += steps;
      const horn = horns.update(dt, sim.cars, camera);
      if (horn) onHorn(horn);
      const stepped = performance.now();
      sinceManage += dt;
      if (sinceManage >= MANAGE_EVERY) {
        sinceManage = 0;
        const t0 = performance.now();
        manage(player);
        stats.manageMs = performance.now() - t0;
      }
      this.draw(dt, camera, night);
      stats.simMs = stepped - started;
      stats.renderMs = performance.now() - stepped;
    },
    /** Draws every car at its interpolated pose. */
    draw(dt, camera, night) {
      const alpha = Math.min(1, accumulator / STEP);
      const blink = Math.floor(elapsed * 3) % 2 === 0;
      mesh.begin();
      for (const car of sim.cars) {
        if (!car.ready) continue;
        car.dx = car.px + (car.x - car.px) * alpha;
        car.dz = car.pz + (car.z - car.pz) * alpha;
        car.dy = car.py + (car.y - car.py) * alpha;
        car.dth = car.pth + angleDiff(car.th, car.pth) * alpha;
        const pitch = car.ppitch + (car.pitch - car.ppitch) * alpha;
        car.spin = (car.spin + (car.v * dt) / KINDS[car.kind].wheel) % (Math.PI * 2);
        const distance = Math.hypot(car.dx - camera.x, car.dy - camera.y, car.dz - camera.z);
        mesh.draw(car, car.dx, car.dy, car.dz, car.dth, pitch, car.spin, distance, night, blink);
      }
      mesh.end();
      stats.drawn = mesh.drawn;
    },
    /** The cars' boxes (rings, as the trams') within `r` of (x, z) on level `y`, at their drawn pose: for the player's wall response. */
    ringsNear(x, z, r, y) {
      if (!on || !sim) return [];
      const rings = [];
      for (const car of sim.cars) {
        if (!car.ready || Math.abs(car.dy - y) >= SAME_LEVEL) continue;
        if (Math.hypot(car.dx - x, car.dz - z) > r + car.len / 2 + 1) continue;
        const c = Math.cos(car.dth);
        const s = Math.sin(car.dth);
        const a = car.len / 2;
        const b = car.wid / 2;
        rings.push([[a, b], [a, -b], [-a, -b], [-a, b]].map(([along, across]) => [car.dx + c * along - s * across, car.dz + s * along + c * across]));
      }
      return rings;
    },
    /** A snapshot of the cars for the tests and the checks: position, heading, size, level, speed, lane. */
    snapshot() {
      return (sim?.cars ?? []).map((car) => ({
        id: car.id, ready: car.ready, x: car.dx, y: car.dy, z: car.dz, th: car.dth, len: car.len, wid: car.wid, v: car.v, lane: car.lane, move: car.move,
        s: car.s, why: car.why, still: car.still, kind: KINDS[car.kind].id, brake: car.brake, ind: car.ind,
        level: net.lane(car.move >= 0 ? net.movement(car.move).from : car.lane).level, cls: net.lane(car.lane).cls
      }));
    },
    dispose() {
      mesh?.dispose?.();
    }
  };
}

export { CLASS };
