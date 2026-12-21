// #2074: the video studio's script player ("Drehbuch") -- pure rules only: parse and validate a scene script,
// resolve its place names, the key rule during playback and the step machine. No DOM, no three.js, and no wall
// clock -- step time comes from the frame's dt, so it also runs under __mm.stepped. Unit-tested with
// `node --test tests/studio.test.mjs`.

import { WALKER } from './foot.js';
import { menuHoldInput } from './pause.js';

// the step types a script may use, in the order of the design's table (#2080 adds fly/train, #2081 camera cuts)
export const STEP_TYPES = ['start', 'driveTo', 'camera', 'wait', 'lookAround', 'exit', 'enter', 'walkTo', 'hover', 'record'];

// every limit a script is checked against, in one place
export const STUDIO_LIMITS = { steps: 200, coord: 20000, wait: 120, agl: 100, timeout: [1, 600], lookDeg: 720, lookSecs: [1, 120], maxDegPerSec: 80, radius: [0.5, 10] };

const ANY = ['car', 'foot', 'hover'];
const TITLE_MAX = 80;
const ID_RE = /^[a-z0-9-]{1,40}$/;

// STEPS[type] = { fields: {name: kind}, required, place (the name field), from (allowed contexts),
// to(context, step) (the context after it), timeout (seconds, a function of the step, or null for none) }
export const STEPS = {
  start: { fields: { at: 'name', x: 'coord', z: 'coord', th: 'radians', vehicle: 'vehicle', camera: 'view' }, required: [], place: 'at', from: ['none'], to: () => 'car', timeout: 5 },
  driveTo: { fields: { to: 'name', x: 'coord', z: 'coord' }, required: [], place: 'to', from: ['car'], to: (context) => context, timeout: 300 },
  camera: { fields: { view: 'view' }, required: ['view'], from: ['car'], to: (context) => context, timeout: null },
  wait: { fields: { secs: 'waitSecs' }, required: ['secs'], from: ANY, to: (context) => context, timeout: (step) => step.secs },
  lookAround: { fields: { deg: 'lookDeg', secs: 'lookSecs' }, required: ['deg', 'secs'], from: ['foot', 'hover'], to: (context) => context, timeout: (step) => step.secs + 5 },
  exit: { fields: {}, required: [], from: ['car'], to: () => 'foot', timeout: 10 },
  enter: { fields: {}, required: [], from: ['foot'], to: () => 'car', timeout: 30 },
  walkTo: { fields: { x: 'coord', z: 'coord', r: 'radius' }, required: ['x', 'z'], from: ['foot', 'hover'], to: (context) => context, timeout: 60 },
  hover: { fields: { agl: 'agl' }, required: ['agl'], from: ['foot', 'hover'], to: (context, step) => (step.agl > 0 ? 'hover' : 'foot'), timeout: 30 },
  record: { fields: { on: 'bool' }, required: ['on'], from: ANY, to: (context) => context, timeout: null },
};

const CONTEXT_LABEL = { car: 'the car', foot: 'on foot', hover: 'hovering' };

// the keys that stay live while a scene plays: C cycles the view, B looks back (#2074). Neither is in route.js's
// TAKE_OVER_KEYS, so the autopilot keeps the wheel.
export const STUDIO_LIVE_KEYS = ['KeyC', 'KeyB'];

// → 'abort' (Esc) | 'pass' (the normal key chain runs) | 'swallow' (no key may take over or open a dialog)
export function studioKeyAction(code) {
  if (code === 'Escape') return 'abort';
  return STUDIO_LIVE_KEYS.includes(code) ? 'pass' : 'swallow';
}

// Place names (`at`, `to`) are looked up exactly in the jump list before playback starts, so a name that the
// current era does not have (a modern landmark in 1952) fails with the step named. Entries are
// [{ n, x, z, j? }]; `j` is the spot you are put down at, which is where we drive to as well.
export function resolvePlaces(script, entries, driveEntries = entries) {
  const errors = [];
  const steps = script.steps.map((step, i) => {
    const nameField = STEPS[step.type].place;
    if (!nameField || !(nameField in step)) return { ...step };
    const name = step[nameField];
    const found = (nameField === 'to' ? driveEntries : entries).find((entry) => entry.n === name);
    if (!found) {
      errors.push(`step ${i} (${step.type}): no place "${name}"`);
      return { ...step };
    }
    const [x, z] = found.j || [found.x, found.z];
    return { ...step, x, z, n: found.n };
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, script: { ...script, steps } };
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const inRange = (value, lo, hi) => isNumber(value) && value >= lo && value <= hi;
const list = (values) => values.join(', ');

// a field kind checks one value and returns the error tail, or null when the value is fine
const FIELD_KINDS = {
  name: (value) => (typeof value === 'string' && value.trim() !== '' && value.length <= TITLE_MAX ? null : 'must be a place name'),
  coord: (value) => (inRange(value, -STUDIO_LIMITS.coord, STUDIO_LIMITS.coord) ? null : `must be a number within ±${STUDIO_LIMITS.coord}`),
  radians: (value) => (isNumber(value) ? null : 'must be a number in radians'),
  waitSecs: (value) => (inRange(value, 0, STUDIO_LIMITS.wait) ? null : `secs must be between 0 and ${STUDIO_LIMITS.wait}`),
  lookDeg: (value) => (inRange(value, -STUDIO_LIMITS.lookDeg, STUDIO_LIMITS.lookDeg) && value !== 0 ? null : `deg must be between -${STUDIO_LIMITS.lookDeg} and ${STUDIO_LIMITS.lookDeg} and not 0`),
  lookSecs: (value) => (inRange(value, ...STUDIO_LIMITS.lookSecs) ? null : `secs must be between ${list(STUDIO_LIMITS.lookSecs)}`),
  agl: (value) => (inRange(value, 0, STUDIO_LIMITS.agl) ? null : `agl must be between 0 and ${STUDIO_LIMITS.agl}`),
  radius: (value) => (inRange(value, ...STUDIO_LIMITS.radius) ? null : `r must be between ${list(STUDIO_LIMITS.radius)}`),
  bool: (value) => (typeof value === 'boolean' ? null : 'must be true or false'),
  timeout: (value) => (inRange(value, ...STUDIO_LIMITS.timeout) ? null : `timeout must be between ${list(STUDIO_LIMITS.timeout)} seconds`),
  view: (value, context) => (context.views.includes(value) ? null : `view must be one of ${list(context.views)}`),
  vehicle: (value, context) => (context.vehicles.includes(value) ? null : `vehicle must be one of ${list(context.vehicles)}`),
};

// the car inputs that hold a standing car still: no pedal at all (#2074)
export const HOLD = { gas: 0, brake: 0, steer: 0, blinker: null };
// What a step that is not driveTo feeds the car, from its forward speed. The brake alone is wrong: under walking
// pace stepCar reads it as reverse, so a car that has just arrived accelerates backwards to its reverse top speed
// (seen in the example scene: 14 m/s away from the Plattform). menuHoldInput is the pause menu's rule for exactly
// that (#1391) -- brake while rolling forward, gas while rolling backwards, nothing at rest.
export function holdInput(vf) {
  const hold = menuHoldInput(vf || 0);
  return { ...HOLD, gas: hold.gas, brake: hold.brake };
}
// the foot inputs a step without its own movement returns -- footInput's shape, everything at rest
export const FOOT_IDLE = { fwd: 0, side: 0, turn: 0, lift: 0, nitro: 0 };

const EXIT_SPEED = 0.5;   // m/s: the brake is held until the car stands this still, then getOut
const RESEND = 1;         // seconds between two tries of an action the game may refuse (getOut / getIn / hover)
const WALK_RADIUS = 1.5;  // m: walkTo's default arrive radius
const WALK_SLOW = 3;      // m: the pace eases down over the last metres
const WALK_MIN_FWD = 0.2; // the slowest walk, so the last metre still closes
const WALK_CONE = Math.PI / 3;   // over 60° off the target the walker turns on the spot
const WALK_TURN_GAIN = 2;        // rad⁻¹: how hard a heading error pulls the turn
const ENTER_MARGIN = 0.3; // m inside the walker's reach, so getIn is not refused on the edge
const HOVER_EPS = 0.1;    // m: this close to the wanted height the hover step is done
const HOVER_EASE = 1.5;   // m: the climb rate eases off inside this gap
const HOVER_MIN_LIFT = 0.15;     // the slowest climb, so it always arrives
const LAND_EPS = 0.05;    // m above the ground: low enough to switch the hover off

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const wrapAngle = (a) => { const w = (a + Math.PI) % (2 * Math.PI); return w <= 0 ? w + Math.PI : w - Math.PI; };
const distanceTo = (world, x, z) => Math.hypot(x - world.x, z - world.z);

// a fresh playback state for a parsed and resolved script. `record` false is the Preview: record steps are dropped.
export function newRun(script, { record }) {
  return { steps: script.steps, i: 0, t: 0, total: 0, record: !!record, phase: 'run', error: null, log: [], my: {} };
}

// the seconds a step may take before the scene gives up on it
export function stepTimeout(step) {
  if ('timeout' in step) return step.timeout;
  const limit = STEPS[step.type].timeout;
  return typeof limit === 'function' ? limit(step) : limit;
}

// one frame of playback: the new run state, the actions game.js carries out, and this frame's inputs
// (car `{gas, brake, steer, blinker}` or null, foot `{fwd, side, turn, lift, nitro}` or null).
export function studioNext(run, world, dt) {
  if (run.phase !== 'run') return { run, actions: [], car: null, foot: null };
  const step = run.steps[run.i], actions = [], my = { ...run.my };
  const out = RUNNERS[step.type]({ step, world, my, t: run.t, dt, actions, record: run.record });
  const car = 'car' in out ? out.car : world.inCar ? holdInput(world.vf) : null;
  const foot = 'foot' in out ? out.foot : world.onFoot || world.hover ? FOOT_IDLE : null;
  return { run: advance(run, step, out, my, dt), actions, car, foot };
}

// done beats the timeout, so a step that finishes on its last frame still counts as finished
function advance(run, step, out, my, dt) {
  const t = run.t + dt, total = run.total + dt;
  if (out.error) return ended(run, step, { ...run, my, t, total }, 'error', out.error);
  if (out.done) {
    const i = run.i + 1;
    return { ...run, my: {}, i, t: 0, total, phase: i >= run.steps.length ? 'done' : 'run', log: [...run.log, { i: run.i, type: step.type, t, end: 'done' }] };
  }
  const limit = stepTimeout(step);
  if (limit !== null && run.t > limit) return ended(run, step, { ...run, my, t, total }, 'error', 'timeout');
  return { ...run, my, t, total };
}

function ended(run, step, state, phase, reason) {
  return { ...state, phase, error: `${step.type} ${reason}`, log: [...run.log, { i: run.i, type: step.type, t: state.t, end: phase }] };
}

// RUNNERS[type]({ step, world, my, t, dt, actions, record }) → { done?, error?, car?, foot? }; `t` is the time the
// step has had before this frame, so a step's entry actions go out once, on its first frame (`t === 0`).
const RUNNERS = {
  start: ({ step, t, actions }) => {
    if (t === 0) actions.push({ type: 'place', x: step.x, z: step.z, th: step.th, vehicle: step.vehicle, camera: step.camera, n: step.n, at: step.at });
    return { done: t > 0 };   // one frame after placing, so the world has settled before the next step
  },
  driveTo: ({ step, world, t, actions }) => {
    if (t === 0) {
      actions.push({ type: 'auto', n: step.n || null, x: step.x, z: step.z });
      return { car: null };
    }
    if (world.auto.on) return { car: null };   // the autopilot keeps the wheel
    return world.auto.last === 'arrived' ? { done: true, car: null } : { error: world.auto.last || 'off', car: null };
  },
  camera: ({ step, t, actions }) => {
    if (t === 0) actions.push({ type: 'camera', view: step.view });
    return { done: true };
  },
  wait: ({ step, t, dt }) => ({ done: t + dt >= step.secs }),
  record: ({ step, t, actions, record }) => {
    if (t === 0 && record) actions.push({ type: 'record', on: step.on });
    return { done: true };
  },
  exit: ({ world, my, t, actions }) => {
    if (!world.inCar) return { done: true };
    if (world.speed >= EXIT_SPEED) return {};   // the brake is held until the car stands
    if (my.sent === undefined || t - my.sent >= RESEND) { my.sent = t; actions.push({ type: 'exit' }); }   // getOut can refuse: no room
    return {};
  },
  enter: ({ world, my, t, actions }) => {
    if (world.inCar) return { done: true };
    if (!world.car) return { error: 'no car' };
    const foot = walkInput(world, world.car.x, world.car.z);
    if (distanceTo(world, world.car.x, world.car.z) > world.reach - ENTER_MARGIN) return { foot };
    if (my.sent === undefined || t - my.sent >= RESEND) { my.sent = t; actions.push({ type: 'enter' }); }   // getIn can refuse: still out of reach
    return { foot: FOOT_IDLE };
  },
  walkTo: ({ step, world }) => {
    const radius = step.r === undefined ? WALK_RADIUS : step.r;
    if (distanceTo(world, step.x, step.z) <= radius) return { done: true, foot: FOOT_IDLE };
    return { foot: walkInput(world, step.x, step.z) };
  },
  hover: ({ step, world, my, t, actions }) => (step.agl > 0 ? hoverUp(step, world, my, t, actions) : hoverDown(world, my, t, actions)),
  lookAround: ({ step, world, t, dt }) => ({
    done: t + dt >= step.secs,
    foot: { ...FOOT_IDLE, turn: clamp(lookRate(step.deg, step.secs, t) / WALKER.turnRate, -1, 1) },
  }),
};

// rises or sinks to `agl` metres above the ground and eases off near it, with a floor under the rate so it arrives
function hoverUp(step, world, my, t, actions) {
  const err = step.agl - world.agl;
  if (Math.abs(err) <= HOVER_EPS) return { done: true, foot: FOOT_IDLE };
  if (!world.hover) sendOnce(my, t, actions, { type: 'hover', on: true });
  const rate = Math.max(HOVER_MIN_LIFT, Math.min(1, Math.abs(err) / HOVER_EASE));
  return { foot: { ...FOOT_IDLE, lift: Math.sign(err) * rate } };
}

// `agl` 0 means back down: sink to the ground, then switch the hover off
function hoverDown(world, my, t, actions) {
  if (!world.hover) return { done: true, foot: FOOT_IDLE };
  if (world.agl > LAND_EPS) return { foot: { ...FOOT_IDLE, lift: -1 } };
  sendOnce(my, t, actions, { type: 'hover', on: false });
  return { foot: FOOT_IDLE };
}

function sendOnce(my, t, actions, action) {
  if (my.sent !== undefined && t - my.sent < RESEND) return;
  my.sent = t;
  actions.push(action);
}

// turns towards the target and walks; the pace eases down over the last metres, and a big heading error turns on the spot
function walkInput(world, x, z) {
  const err = wrapAngle(Math.atan2(z - world.z, x - world.x) - world.th);
  const fwd = Math.abs(err) < WALK_CONE ? clamp(distanceTo(world, x, z) / WALK_SLOW, WALK_MIN_FWD, 1) : 0;
  return { ...FOOT_IDLE, fwd, turn: clamp(WALK_TURN_GAIN * err, -1, 1) };
}

// the yaw rate of a lookAround at second `t`: a sine over the whole turn, so it starts slowly and stops slowly.
// Its integral over [0, secs] is exactly `deg` in radians.
export function lookRate(deg, secs, t) {
  if (t < 0 || t > secs) return 0;
  return ((deg * Math.PI) / 180) * (Math.PI / (2 * secs)) * Math.sin((Math.PI * t) / secs);
}

// a script is an object or the JSON text of one
function asObject(input) {
  if (typeof input !== 'string') return typeof input === 'object' && input !== null && !Array.isArray(input) ? { value: input } : { error: 'must be an object' };
  try {
    const value = JSON.parse(input);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? { value } : { error: 'must be an object' };
  } catch (err) {
    return { error: `is not valid JSON (${err.message})` };
  }
}

// → { ok: true, script } | { ok: false, errors: ['script: …' | 'step <i> (<type>): …'] }; every error is collected
export function parseScript(input, context) {
  const read = asObject(input);
  if (read.error) return { ok: false, errors: [`script: ${read.error}`] };
  const errors = [];
  const raw = read.value;
  checkHeader(raw, errors);
  const steps = Array.isArray(raw.steps) ? raw.steps.map((step, i) => checkStep(step, i, errors, context)) : [];
  walkContexts(steps, errors);
  if (errors.length) return { ok: false, errors };
  return { ok: true, script: { id: raw.id, title: { de: raw.title.de, en: raw.title.en }, steps } };
}

function checkHeader(raw, errors) {
  for (const key of Object.keys(raw)) if (!['id', 'title', 'steps'].includes(key)) errors.push(`script: unknown field "${key}"`);
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) errors.push('script: id must match a-z, 0-9 and - (1-40 characters)');
  if (!isTitle(raw.title)) errors.push('script: title needs a de and an en text (1-80 characters)');
  if (!Array.isArray(raw.steps) || raw.steps.length < 1) errors.push('script: steps must be a list with at least one step');
  else if (raw.steps.length > STUDIO_LIMITS.steps) errors.push(`script: steps must not be more than ${STUDIO_LIMITS.steps}`);
}

function isTitle(title) {
  if (typeof title !== 'object' || title === null) return false;
  if (Object.keys(title).some((key) => !['de', 'en'].includes(key))) return false;
  return ['de', 'en'].every((lang) => typeof title[lang] === 'string' && title[lang].length >= 1 && title[lang].length <= TITLE_MAX);
}

// one step's own fields; the context rules come afterwards, over the whole list
function checkStep(step, i, errors, context) {
  const type = step && typeof step === 'object' && !Array.isArray(step) ? step.type : undefined;
  const say = (message) => errors.push(`step ${i} (${type === undefined ? '?' : type}): ${message}`);
  if (!STEPS[type]) {
    say('unknown step type');
    return { type };
  }
  const rules = STEPS[type];
  for (const key of Object.keys(step)) {
    if (key === 'type' || key === 'timeout') continue;
    if (!(key in rules.fields)) say(`unknown field "${key}"`);
  }
  if ('timeout' in step) checkField('timeout', step.timeout, 'timeout', say, context);
  for (const [key, kind] of Object.entries(rules.fields)) if (key in step) checkField(key, step[key], kind, say, context);
  for (const key of rules.required) if (!(key in step)) say(`needs ${key}`);
  if (rules.place) checkPlace(step, rules.place, say);
  if (type === 'lookAround') checkLookSpeed(step, say);
  return { ...step };
}

function checkField(key, value, kind, say, context) {
  const bad = FIELD_KINDS[kind](value, context);
  if (bad) say(bad.startsWith(key) ? bad : `${key} ${bad}`);
}

// start and driveTo take either a place name or coordinates, never both and never neither
function checkPlace(step, nameField, say) {
  const hasName = nameField in step;
  const hasX = 'x' in step, hasZ = 'z' in step;
  if (hasName && (hasX || hasZ)) return say(`needs ${nameField} or x,z, not both`);
  if (!hasName && !hasX && !hasZ) return say(`needs ${nameField} or x,z`);
  if (!hasName && !(hasX && hasZ)) say('needs both x and z');
}

function checkLookSpeed(step, say) {
  if (!isNumber(step.deg) || !isNumber(step.secs) || step.secs <= 0) return;
  const rate = Math.abs(step.deg) / step.secs;
  if (rate > STUDIO_LIMITS.maxDegPerSec) say(`${rate.toFixed(0)} deg/s is too fast (max ${STUDIO_LIMITS.maxDegPerSec})`);
}

// in the car / on foot / hovering: a step that does not fit the context it reaches is rejected here, at load time
function walkContexts(steps, errors) {
  let context = 'none';
  steps.forEach((step, i) => {
    const rules = STEPS[step.type];
    if (!rules) return;
    const say = (message) => errors.push(`step ${i} (${step.type}): ${message}`);
    if (step.type === 'start') {
      if (i !== 0) say('must be the first step');
      context = 'car';
      return;
    }
    if (context === 'none') say('needs a start step first');
    else if (!rules.from.includes(context)) say(`needs ${rules.from.map((name) => CONTEXT_LABEL[name]).join(' or ')}`);
    else context = rules.to(context, step);
  });
}
