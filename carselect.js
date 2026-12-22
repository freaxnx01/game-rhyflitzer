// carselect.js — car selection screen pure rules (#7): stats, paints, choice, turntable spin, camera shift.
// Pure module: no DOM, no three.js, no window, so node --test can import it. index.html keeps the glue.

// ---- paints ----
export const PAINTS = [
  { id: 'navy', hex: '#1b2d5e', nameKey: 'paintNavy' },      // default, today's factory colour
  { id: 'sunflower', hex: '#ffc61a', nameKey: 'paintSunflower' },
  { id: 'signal', hex: '#ff7a1a', nameKey: 'paintSignal' },   // mockup's orange
  { id: 'swiss', hex: '#e0322d', nameKey: 'paintSwiss' },
  { id: 'rhine', hex: '#2f6a96', nameKey: 'paintRhine' },
  { id: 'ice', hex: '#7fd1ff', nameKey: 'paintIce' },
  { id: 'meadow', hex: '#5f8a4c', nameKey: 'paintMeadow' },
  { id: 'cream', hex: '#f5efe0', nameKey: 'paintCream' },
  { id: 'charcoal', hex: '#2a2e38', nameKey: 'paintCharcoal' },
  { id: 'plum', hex: '#7b3fa0', nameKey: 'paintPlum' },       // #25: absorbed into #7
  { id: 'flamingo', hex: '#ff6fa8', nameKey: 'paintFlamingo' }, // #25: absorbed into #7
  { id: 'racing', hex: '#2266dd', nameKey: 'paintRacing' },   // the Rhy Hyper's factory blue
  { id: 'silver', hex: '#c3c7cc', nameKey: 'paintSilver', finish: { metalness: 0.55, roughness: 0.3 } },   // silver metallic, the Rhy Estate's
  { id: 'birch', hex: '#c9cbc3', nameKey: 'paintBirch', finish: { metalness: 0.5, roughness: 0.3 } },   // silver birch, the Rhy Tourer's
  { id: 'brg', hex: '#1a5a3a', nameKey: 'paintBrg' },   // British racing green, the Rhy Cat's (#867); a shade lighter than the canonical #004225, which reads near-black under the game's light
];

// the surface a paint gives the body: a paint with its own finish (silver metallic) brings it, every other one keeps the model's
export function paintFinish(paint, base) {
  return paint.finish ? { ...paint.finish } : { metalness: base.metalness, roughness: base.roughness };
}

export const DEFAULT_CHOICE = { id: 'hatchback', paint: 'navy' };   // #830: the hatchback is the start car; navy stays the factory paint paintOnSelect treats as automatic

// #830: built as the stand-in while a glTF car loads and as its load-failure fallback, never offered to the player
export const STAND_IN_IDS = ['compact'];
export const selectableIds = (ids) => ids.filter(id => !STAND_IN_IDS.includes(id));

// ---- stats ----
// Fixed reference ceilings: a new vehicle never moves an existing bar. Compact: 8/8/8/3; tractor 1/3/?/8; bus 3/2/?/10.
export const STAT_REF = { top: 75, accel: 20, handling: 11.25, mass: 3 };
export const STAT_KEYS = ['top', 'accel', 'handling', 'mass'];
export const STAT_LABEL_KEYS = { top: 'statTop', accel: 'statAccel', handling: 'statHandling', mass: 'statMass' };

// carselect.js: statBars(def) — score of each stat (1..10) based on the vehicle def and fixed reference ceilings
export function statBars(def) {
  const drive = def.drive;
  if (!drive || ![drive.top, drive.accel, drive.grip, def.mass].every(Number.isFinite)) throw new Error('statBars: vehicle needs numeric drive.top, drive.accel, drive.grip and mass');
  return {
    top: Math.max(1, Math.min(10, Math.round(drive.top / STAT_REF.top * 10))),
    accel: Math.max(1, Math.min(10, Math.round(drive.accel / STAT_REF.accel * 10))),
    handling: Math.max(1, Math.min(10, Math.round(drive.grip / STAT_REF.handling * 10))),
    mass: Math.max(1, Math.min(10, Math.round(def.mass / STAT_REF.mass * 10))),
  };
}

// barCells(score) — an array of 10 cell states: 'lit', 'tip' (last lit), 'off'
export function barCells(score) {
  const cells = Array(10).fill('off');
  for (let i = 0; i < Math.min(score, 10); i++) cells[i] = i === score - 1 ? 'tip' : 'lit';
  return cells;
}

// ---- choice cycling and validation ----
export function cycle(i, n, step) { return ((i + step) % n + n) % n; }

export function paintable(def) { return def.paint === true || (def.paint !== false && def.model !== 'gltf'); }

// parseChoice: validate a stringified choice object, fall back field by field
export function parseChoice(raw, validIds, validPaintIds) {
  try {
    const obj = raw ? JSON.parse(raw) : null;
    if (!obj || typeof obj !== 'object') return { ...DEFAULT_CHOICE };
    const id = validIds.includes(obj.id) ? obj.id : DEFAULT_CHOICE.id;
    const paint = validPaintIds.includes(obj.paint) ? obj.paint : DEFAULT_CHOICE.paint;
    const out = obj.paintChosen === true ? { id, paint, paintChosen: true } : { id, paint };   // #236: the flag marks a paint the player picked (old stored choices have none)
    // #463: the armchair flag survives only as a real true -- anything else (or nothing, in choices stored before
    // the chair existed) reads as chair off, and the field stays absent so old deep-equals keep holding
    if (obj.chair === true) out.chair = true;
    return out;
  } catch (e) {
    return { ...DEFAULT_CHOICE };
  }
}

// withPaint (#236): the player picked a paint — remember it as chosen, so a vehicle's default paint never overrides it
export function withPaint(choice, paint) { return { ...choice, paint, paintChosen: true }; }

// ---- #463: the armchair option ----
// chairable: only vehicles that declare the option offer the armchair toggle
export const chairable = (def) => def?.options?.chair === true;

// withChair: copy of the choice with the chair flag set (on) or absent (off)
export function withChair(choice, on) { const c = { ...choice }; if (on) c.chair = true; else delete c.chair; return c; }

// initialChoice: merge stored choice with ?vehicle= query param (query wins for this load)
export function initialChoice(stored, search, validIds, validPaintIds) {
  const parsed = parseChoice(stored, validIds, validPaintIds);
  // extract ?vehicle=<id> from the search string
  const vehicleMatch = search.match(/[?&]vehicle=([^&]*)/);
  if (vehicleMatch && validIds.includes(vehicleMatch[1])) {
    return { ...parsed, id: vehicleMatch[1] };
  }
  return parsed;
}

// ---- keys ----
export function carselKeyAction(e) {
  if (e.code === 'Escape') return 'back';
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') return 'spin';
  if (e.code === 'Tab' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') return 'pass';
  // all game keys (T, C, R, H, M, J, F, B, V, G, P, L, etc.) are ignored; browser defaults untouched
  return 'ignore';
}

// ---- turntable spin ----
export const SPIN_AUTO = 0.4;     // rad/s: automatic idle rotation speed
export const SPIN_KEY = 1.2;      // rad/s: arrow key rotation speed
export const SPIN_DRAG = 0.01;    // rad per pixel: drag sensitivity
export const SPIN_RESUME = 2;     // seconds: time to resume auto-rotate after release

// spinStep: accumulate angle and idle timer
export function spinStep(spin, dt, input) {
  let { angle, idle } = spin;
  const { dir, drag } = input;

  if (dir !== 0) {
    idle = 0;
    angle += dir * SPIN_KEY * dt;
  } else if (drag !== 0) {
    idle = 0;
    angle += drag * SPIN_DRAG;
  } else if (idle < SPIN_RESUME) {
    idle += dt;
  } else {
    angle += SPIN_AUTO * dt;
  }

  // wrap angle to [0, 2π)
  angle = ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

  return { angle, idle };
}

// ---- camera ----
// lookShift(ox, oy, dist, fovDeg, aspect) — compute the camera look-target shift so the car sits centred in the stage
// The stage is a rectangular cut-out; if off-centre (ox, oy in NDC), shift the look target so the car ends up in the centre
export function lookShift(ox, oy, dist, fovDeg, aspect) {
  if (![ox, oy, dist, fovDeg, aspect].every(Number.isFinite)) throw new Error('lookShift: every argument must be a finite number');
  const halfH = dist * Math.tan((fovDeg / 2) * Math.PI / 180);
  const halfW = halfH * aspect;
  return [-ox * halfW + 0, -oy * halfH + 0];   // + 0: a centred stage reads [0, 0], not [-0, -0]
}

// ---- text ----
export function vehicleText(tr, id, part) {
  // part: 'name', 'class', 'desc'
  const key = `veh_${id}_${part}`;
  const text = tr(key);
  return text === key ? (part === 'name' ? id : '') : text;
}

// #903: the stage frames the car where the car is -- on foot that is the parked pose, not the walker in P
export function stagePose(parked, p) { const s = parked ?? p; return { x: s.x, y: s.y, z: s.z, th: s.th }; }

// #951: the parked car's pose when the player is not in it: on foot FOOT.car, in the loco TRAIN.car; null when driving (P is the car)
export function parkedCarOf(foot, train) { return foot.on ? foot.car : train.on ? train.car : null; }

// ---- garage gallery (#626): every vehicle at once, each photographed live ----
// the photo: px size, vertical field of view (deg), view from the front-left (yaw from the nose, pitch from level, rad), room around the car
export const THUMB = { w: 320, h: 200, fov: 30, yaw: 0.75, pitch: 0.28, margin: 1.08 };

// thumbView(box) — eye and look target for the photo of a car standing at the origin, nose +x, its right side +z; box: {min, max} [x, y, z] in metres.
// The distance fits the box's bounding sphere into the frame's width (a car seen from the side is long and low), so a 12 m bus and a
// Mini fill the frame alike.
export function thumbView(box, cfg = THUMB) {
  if (![box.min, box.max].every(c => Array.isArray(c) && c.length === 3 && c.every(Number.isFinite))) throw new Error('thumbView: box needs min and max, three finite numbers each');
  const at = box.min.map((lo, i) => (lo + box.max[i]) / 2), r = Math.hypot(...box.min.map((lo, i) => box.max[i] - lo)) / 2;
  const halfW = Math.atan(Math.tan((cfg.fov / 2) * Math.PI / 180) * cfg.w / cfg.h), dist = r * cfg.margin / Math.sin(halfW), cp = Math.cos(cfg.pitch);
  return { eye: [at[0] + dist * cp * Math.cos(cfg.yaw), at[1] + dist * Math.sin(cfg.pitch), at[2] - dist * cp * Math.sin(cfg.yaw)], at };
}

// the photo cache key: a paintable car is photographed once per paint, a car in its own colours once
export function thumbKey(id, paint, canPaint) { return canPaint ? `${id}|${paint}` : id; }

// the next car to photograph: the current one first, then table order; cached (has) and not yet loaded (ready) cars are skipped
export function nextThumb(ids, current, has, ready) { return [current, ...ids].find(id => ids.includes(id) && !has(id) && ready(id)) ?? null; }

// ---- #493: type chips and the power class ----
// a vehicle's type (def.type) is what the gallery's chips filter by; one without a known type shows under all only
export const VEHICLE_TYPES = ['everyday', 'sport', 'utility', 'screen'];

// the top-speed and acceleration bars added up (2..20): the power the class letter and the gallery's order go by
const powerScore = (def) => { const b = statBars(def); return b.top + b.accel; };

// the class letter, computed from the drive values instead of written by hand: A 17+, B 14+, C 10+, D below
export function powerClass(def) {
  const s = powerScore(def);
  return s >= 17 ? 'A' : s >= 14 ? 'B' : s >= 10 ? 'C' : 'D';
}

// the class line under a name: the type name from the strings, then the computed class
export function classLine(tr, id, def) {
  const kind = vehicleText(tr, id, 'class'), cls = tr('powerClass', powerClass(def));
  return kind ? `${kind} · ${cls}` : cls;
}

// the gallery's tiles: the vehicles of one type ('all' for every one), strongest first, table order on a tie
export function galleryOrder(ids, defs, type) {
  if (type !== 'all' && !VEHICLE_TYPES.includes(type)) throw new Error(`galleryOrder: unknown type ${type}`);
  const score = new Map(ids.map(id => [id, powerScore(defs[id])]));
  return ids.filter(id => type === 'all' || defs[id].type === type).sort((a, b) => score.get(b) - score.get(a));
}
