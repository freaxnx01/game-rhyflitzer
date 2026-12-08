// #1430: the Super Cub at Flugplatz Schupfart -- flight model and rules, pure (no three.js, no DOM), tested with `node --test tests/plane.test.mjs`.
// Units m, m/s, rad. Same frame as the car and the heli: x east, z south, th = heading (0 = +x; D makes it grow).
// Playful, not a simulator: a stall noses down and recovers by itself, the wings level themselves when the keys are let go.
// Spec: docs/superpowers/specs/2026-12-08-super-cub-flight-design.md
export const PLANE = { accel: 5.5, drag: 0.11, throttleRate: 0.6, rollDrag: 0.4, brake: 5, vRotate: 18, vLiftAuto: 23,
  vStall: 16, vFull: 24, groundPitch: 0.19, tailUpV: 10, pitchRate: 0.7, pitchMax: 0.35, trim: 0.03, levelRate: 0.4,
  rollMax: 0.6, rollRate: 2, yawMax: 0.55, taxiTurn: 0.6, gravPath: 0.6, stallSink: 7, stallNose: -0.2, maxAgl: 600,
  softSink: 2.5, crashSink: 5, landRoll: 0.3, noseMin: -0.12, landHalfWidth: 20, overrun: 40, hitMargin: 3,
  reachCar: 12, reachFoot: 5 };

// OSM w18695445 (07/25, grass), projected into the world frame of data/world_hochrhein.json; the stand is on the apron, nose north
export const RUNWAY = { a: [-1523.8, 4700.6], b: [-1014.3, 4556.7], width: 30 };
export const STAND = { x: -1112.0, z: 4676.0, th: -1.8464 };
// the terrain grid of terrain_hochrhein.mmh minus 300 m: past it the plane turns home by itself
export const BOUNDS = { x0: -4396, x1: 4484, z0: -2116, z1: 5356 };

const G = 9.81;
const STALL_EASE = 1.5;   // 1/s: how fast the sink rate settles at -stallSink in a stall
const HOME_CONE = Math.PI / 6;   // boundsTurn levels the wings once the nose is within 30° of home

const held = (keys, codes) => codes.some(c => keys[c]);
const axis = (plus, minus) => (plus ? 1 : 0) - (minus ? 1 : 0);
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const unit = (value) => clamp(value, -1, 1);
const settle = (value, target, rate, dt) => value + (target - value) * Math.min(1, rate * dt);
const approach = (value, target, maxStep) => value + clamp(target - value, -maxStep, maxStep);

// keys: KeyboardEvent.code → bool; touch: { g, b (▲ ▼ buttons), x, y (stick, y up = nose up) }
export function planeInput(keys, touch) {
  return {
    throttle: unit(axis(held(keys, ['KeyW', 'ArrowUp']) || touch.g, held(keys, ['KeyS', 'ArrowDown']) || touch.b)),
    bank: unit(axis(held(keys, ['KeyD', 'ArrowRight']), held(keys, ['KeyA', 'ArrowLeft'])) + (touch.x || 0)),
    pitch: unit(axis(held(keys, ['Space']), held(keys, ['ShiftLeft', 'ShiftRight'])) + (touch.y || 0)),
  };
}

export function planeStart(pose, ground, cfg = PLANE) {
  return { x: pose.x, z: pose.z, y: ground, th: pose.th, v: 0, vy: 0, pitch: cfg.groundPitch, roll: 0, throttle: 0, ground: true, stalled: false };
}

export const planeLoad = (throttle) => 0.3 + 0.6 * throttle;

const moved = (s, th, v, dt) => ({ x: s.x + Math.cos(th) * v * dt, z: s.z + Math.sin(th) * v * dt });

// tailwheel roll: tail down at rest, tail up above tailUpV; lift-off with pull-up from vRotate, or by itself at vLiftAuto
function stepGround(s, input, throttle, dt, ground, cfg) {
  const braking = input.throttle < 0 && throttle === 0;
  const dv = throttle * cfg.accel - cfg.drag * s.v - (s.v > 0 ? cfg.rollDrag : 0) - (braking ? cfg.brake : 0);
  const v = Math.max(0, s.v + dv * dt);
  const th = s.th + input.bank * cfg.taxiTurn * clamp(v / 4, 0.4, 1) * dt;
  const pitch = cfg.groundPitch + (cfg.trim - cfg.groundPitch) * clamp(v / cfg.tailUpV, 0, 1);
  const lifts = (v >= cfg.vRotate && input.pitch > 0) || v >= cfg.vLiftAuto;
  return { ...moved(s, th, v, dt), y: ground, th, v, vy: 0, pitch, roll: 0, throttle, ground: !lifts, stalled: false };
}

function stepAir(s, input, throttle, dt, ground, cfg) {
  const stalled = s.v < cfg.vStall;
  const pitchTarget = stalled ? cfg.stallNose : null;
  const pitch = pitchTarget !== null ? settle(s.pitch, pitchTarget, cfg.levelRate, dt)
    : input.pitch !== 0 ? clamp(s.pitch + input.pitch * cfg.pitchRate * dt, -cfg.pitchMax, cfg.pitchMax)
    : settle(s.pitch, cfg.trim, cfg.levelRate, dt);
  const roll = settle(s.roll, input.bank * cfg.rollMax, cfg.rollRate, dt);
  const yaw = clamp(G * Math.tan(s.roll) / Math.max(s.v, cfg.vStall), -cfg.yawMax, cfg.yawMax);
  const th = s.th + yaw * dt;
  const v = Math.max(0, s.v + (throttle * cfg.accel - cfg.drag * s.v - cfg.gravPath * G * Math.sin(pitch)) * dt);
  const lift = clamp((v - cfg.vStall) / (cfg.vFull - cfg.vStall), 0, 1);
  let vy = stalled ? settle(s.vy, -cfg.stallSink, STALL_EASE, dt) : v * Math.sin(pitch) * lift;
  let y = s.y + vy * dt;
  if (y > ground + cfg.maxAgl) { y = ground + cfg.maxAgl; vy = Math.min(vy, 0); }
  const touched = y <= ground;   // the step that reaches the ground keeps vy, roll and pitch for touchdown()
  return { ...moved(s, th, v, dt), y: touched ? ground : y, th, v, vy, pitch, roll, throttle, ground: touched, stalled: stalled && !touched };
}

// one fixed step; the step on which an airborne plane reaches the ground returns ground: true with the impact vy
export function stepPlane(s, input, dt, ground, cfg = PLANE) {
  const throttle = approach(s.throttle, input.throttle > 0 ? 1 : input.throttle < 0 ? 0 : s.throttle, cfg.throttleRate * dt);
  return s.ground ? stepGround(s, input, throttle, dt, ground, cfg) : stepAir(s, input, throttle, dt, ground, cfg);
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// past the world's edge: a bank that turns the plane towards home (0 once the nose is within 30° of it); null inside
export function boundsTurn(s, bounds = BOUNDS, home = STAND) {
  if (s.x >= bounds.x0 && s.x <= bounds.x1 && s.z >= bounds.z0 && s.z <= bounds.z1) return null;
  const off = wrap(Math.atan2(home.z - s.z, home.x - s.x) - s.th);
  return Math.abs(off) < HOME_CONE ? 0 : Math.sign(off);
}
