// #2791 (stage 3a of #2782): the horn of a traffic car that the player holds up. `createHornPlanner` decides which car hoots and when
// (pure: no DOM, no audio); `playCarHorn` plays one horn on a Web Audio context from the car's place in space, through the horn voice of
// the game's sound.js. A car hoots when it has stood HORN.after seconds before the player's standing car, within HORN.range of the
// listener; at most one horn every HORN.gap seconds, and a car again only after HORN.repeat seconds (a short toot first, then a long one).
import { playHorn } from '../../../sound.js';

export const HORN = Object.freeze({
  after: 5,          // s a car has stood behind the player's car before it hoots
  repeat: 12,        // s before the same car hoots again
  gap: 3.5,          // s between any two horns
  range: 70,         // m: farther than this, nobody would hear it
  refDistance: 6,    // m: the distance at which the horn has its full level
  rolloff: 1.3,
  short: { notes: [420, 530], dur: 0.28, gain: 0.2, band: 1100, wave: 'square' },
  long: { notes: [420, 530], dur: 0.7, gain: 0.2, band: 1100, wave: 'square' }
});
const PLAYER = 0;           // the simulation's external 0: the player's car
const WHY_EXTERNAL = 6;     // zuerich-traffic-sim.js WHY.EXTERNAL
const REMEMBER = 64;        // cars the planner remembers

/** `update(dt, cars, listener)` returns the horn to play now, `{ id, x, y, z, variant }` (variant 0 toot, 1 long), or null. */
export function createHornPlanner() {
  let clock = 0;
  let lastAny = -Infinity;
  const last = new Map();   // car id -> clock of its last horn
  const heard = new Map();  // car id -> horns so far

  const waiting = (car) => car.why === WHY_EXTERNAL && car.blockExt === PLAYER && car.still >= HORN.after;
  const near = (car, listener) => Math.hypot(car.x - listener.x, car.y - listener.y, car.z - listener.z) <= HORN.range;
  const ready = (car) => clock - (last.get(car.id) ?? -Infinity) >= HORN.repeat;

  function forget() {
    if (last.size <= REMEMBER) return;
    for (const id of last.keys()) { last.delete(id); heard.delete(id); break; }
  }

  return {
    update(dt, cars, listener) {
      clock += dt;
      if (clock - lastAny < HORN.gap) return null;
      for (const car of cars) {
        if (!waiting(car) || !near(car, listener) || !ready(car)) continue;
        const count = heard.get(car.id) ?? 0;
        last.set(car.id, clock);
        heard.set(car.id, count + 1);
        lastAny = clock;
        forget();
        return { id: car.id, x: car.x, y: car.y, z: car.z, variant: count === 0 ? 0 : 1 };
      }
      return null;
    }
  };
}

/** Plays `event` on `context` into `destination` from the car's place: a panner at (x, y, z), the two-tone horn through it. Returns the time it ends. */
export function playCarHorn(context, destination, event) {
  const panner = context.createPanner();
  panner.panningModel = 'equalpower';
  panner.distanceModel = 'inverse';
  panner.refDistance = HORN.refDistance;
  panner.rolloffFactor = HORN.rolloff;
  panner.maxDistance = HORN.range * 2;
  panner.positionX.value = event.x;
  panner.positionY.value = event.y;
  panner.positionZ.value = event.z;
  panner.connect(destination);
  return playHorn(context, panner, event.variant === 0 ? HORN.short : HORN.long, context.currentTime);
}

/** Puts the audio listener at the camera: `{ x, y, z }` and the direction it looks along `{ x, y, z }`. */
export function placeListener(context, eye, forward) {
  const listener = context.listener;
  if (!listener.positionX) return;
  listener.positionX.value = eye.x; listener.positionY.value = eye.y; listener.positionZ.value = eye.z;
  listener.forwardX.value = forward.x; listener.forwardY.value = forward.y; listener.forwardZ.value = forward.z;
  listener.upX.value = 0; listener.upY.value = 1; listener.upZ.value = 0;
}
