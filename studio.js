// #2074: the video studio's script player ("Drehbuch") -- pure rules only: parse and validate a scene script,
// resolve its place names, the key rule during playback and the step machine. No DOM, no three.js, and no wall
// clock -- step time comes from the frame's dt, so it also runs under __mm.stepped. Unit-tested with
// `node --test tests/studio.test.mjs`.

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
