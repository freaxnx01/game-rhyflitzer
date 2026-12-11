// #1536: the flight mode's controller: the state from zuerich-fly.js, the game's chase camera (heli.js), and a viewpoint
// object the maps and the debug window read in place of the car -- the car itself stays parked where it was.
import { heliChaseFrom, heliChaseStep, heliChaseSnap, chaseHeading } from '../../../heli.js';
import { takeOff, flyStep, flyTo } from './zuerich-fly.js';
import { flightLookBackActive } from './zuerich-lookback.js';

const CAMERA_MIN_CLEAR = 5;   // m over the ground, as flyCamera in the game

/** `view` is the WorldView (zuerich-worldview.js): the flight stays in `view.box` over `view.heightAt`. */
export function createFlight({ car, view }) {
  const groundAt = view.heightAt;
  const idle = new Set();   // what the parked car sees while the keys fly
  let state = null;
  let chase = null;
  let lookBack = false;   // #1780: B held, the camera is in front of the machine looking back

  const viewpoint = {
    root: { get position() { return state ? state : car.root.position; } },
    get heading() { return state ? state.th : car.heading; }
  };

  function start(camera) {
    const at = car.root.position;
    state = takeOff({ x: at.x, z: at.z, y: at.y, th: car.heading }, groundAt);
    chase = heliChaseFrom(camera.position, state, state.th);
  }

  function land() {
    state = null;
    chase = null;
    lookBack = false;
    car.snapCamera();
  }

  return {
    idle,
    viewpoint,
    get lookBack() { return lookBack; },
    get on() { return state !== null; },
    get eye() { return state ? { x: state.x, y: state.y, z: state.z, agl: state.y - groundAt(state.x, state.z) } : null; },
    get speedKmh() { return state ? Math.abs(state.v) * 3.6 : 0; },
    /** F: takes off from the parked car, or lands back at it. Returns whether the flight is on now. */
    toggle(camera) {
      if (state) land();
      else start(camera);
      return state !== null;
    },
    /** #1781: J (or a spot) while flying moves the flying camera to the pose, starting its climb there; the parked car stays put. */
    moveTo(pose) {
      if (!state) return;
      state = flyTo(pose, groundAt, view.box, state.th);
      chase = heliChaseSnap(state, chaseHeading(state.th, lookBack), 0);
    },
    step(dt, down) {
      if (state) state = flyStep(state, down, dt, groundAt, view.box);
    },
    /** `down` is the held-key Set: B turns the camera 180 degrees (snapped on the frame B changes, like the game's flyCamera). */
    applyCamera(camera, dt, down) {
      const back = flightLookBackActive(down);
      const th = chaseHeading(state.th, back);
      if (back !== lookBack) chase = heliChaseSnap(state, th, state.v);
      lookBack = back;
      chase = heliChaseStep(chase, state, th, state.v, dt);
      const { pos, look } = chase;
      camera.position.set(pos.x, Math.max(pos.y, groundAt(pos.x, pos.z) + CAMERA_MIN_CLEAR), pos.z);
      camera.lookAt(look.x, look.y, look.z);
    }
  };
}
