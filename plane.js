// #1430: the Super Cub at Flugplatz Schupfart -- flight model and rules, pure (no three.js, no DOM), tested with `node --test tests/plane.test.mjs`.
// Units m, m/s, rad. Same frame as the car and the heli: x east, z south, th = heading (0 = +x; D makes it grow).
// Playful, not a simulator: a stall noses down and recovers by itself, the wings level themselves when the keys are let go.
// Spec: docs/superpowers/specs/2026-12-08-super-cub-flight-design.md
// #1868: docs/superpowers/specs/2026-12-11-plane-road-landing-design.md -- landing on roads, obstacles that damage
import { impactStrength } from './impact.js';
import { impactDamage } from './wreck.js';
export const PLANE = { accel: 5.5, drag: 0.11, throttleRate: 0.6, rollDrag: 0.4, brake: 5, vRotate: 18, vLiftAuto: 23,
  vStall: 16, vFull: 24, groundPitch: 0.19, tailUpV: 10, pitchRate: 0.7, pitchMax: 0.35, pitchDownMax: 1.22, trim: 0.03, levelRate: 0.4,   // #2340: 1.22 rad = 70°, the dive floor
  rollMax: 0.6, rollRate: 2, yawMax: 0.55, taxiTurn: 0.6, gravPath: 0.6, stallSink: 7, stallNose: -0.2, maxAgl: 600,
  softSink: 2.5, crashSink: 5, landRoll: 0.3, noseMin: -0.12, landHalfWidth: 20, overrun: 40, hitMargin: 3,
  reachCar: 12, reachFoot: 5, mass: 1, railTop: 3, topH: 2.7, hitCooldown: 0.5,   // #1868: mass for the car's damage formula, the parapet's height over a bridge deck, s between two hits on the same obstacle
  // #1939: a pull past pitchMax from vLoop is a loop (loopRate rad/s); a bank key held rollHoldS s at full bank from vRoll rolls through (rollSpin rad/s)
  // #2373: the pull has to stay at pitchMax for loopHoldS s first, so a climb is a climb and only a held pull loops
  vLoop: 38, loopRate: 1.0, loopHoldS: 1.5, vRoll: 24, rollHoldS: 0.6, rollSpin: 2.2,   // #2224: 2.2 rad/s = 126°/s, what a Super Cub rolls at
  // #2174/#2224: one continuous roll-rate model — slew-limited aileron → acceleration-limited roll rate → bank as the integral.
  // A tap tilts and latches; a hold ramps the rate up smoothly and rolls past rollHoldS at the soft limit; release levels,
  // or settles on its back when let go upside down (#2580).
  aileronSlew: 4, rollRateMax: 1.4, rollAccel: 5, spinRampS: 1, softBand: 0.3, recoverRate: 1, bankKp: 3,
  rudderYaw: 0.35,   // #2134: the rudder's flat yaw rate (rad/s) in the air
  invertedBand: 1.0 };   // #2580: rad around 180° in which letting go of the bank key keeps the plane on its back

// OSM w18695445 (07/25, grass), projected into the world frame of data/world_hochrhein.json; the stand is on the apron, nose north
export const RUNWAY = { a: [-1523.8, 4700.6], b: [-1014.3, 4556.7], width: 30 };
export const STAND = { x: -1112.0, z: 4676.0, th: -1.8464 };
// the terrain grid of terrain_hochrhein.mmh minus 300 m: past it the plane turns home by itself
export const BOUNDS = { x0: -4396, x1: 4484, z0: -2116, z1: 5356 };

const G = 9.81;
const STALL_EASE = 1.5;   // 1/s: how fast the sink rate settles at -stallSink in a stall
const HOME_CONE = Math.PI / 6;   // boundsTurn levels the wings once the nose is within 30° of home

export const ALT_KEYS = ['AltLeft', 'AltRight'];   // #1955: the plane's throttle-down key

const held = (keys, codes) => codes.some(c => keys[c]);
const axis = (plus, minus) => (plus ? 1 : 0) - (minus ? 1 : 0);
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const unit = (value) => clamp(value, -1, 1);
const settle = (value, target, rate, dt) => value + (target - value) * Math.min(1, rate * dt);
const approach = (value, target, maxStep) => value + clamp(target - value, -maxStep, maxStep);
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };   // #2174: the soft bank limit's scale
const lerp = (a, b, t) => a + (b - a) * t;   // #2224: the blend from the banked rate into the roll-through spin

// #1955: flight-sim stick -- Space/Alt throttle, ↓/S nose up, ↑/W nose down, A/D · ←/→ bank
// #2134: Q/E rudder -- yaw the nose left/right while held (springs back, no latch)
// keys: KeyboardEvent.code → bool; touch: { g, b (▲ ▼ buttons), x, y (stick, y up = nose up) }
export function planeInput(keys, touch) {
  return {
    throttle: unit(axis(held(keys, ['Space']) || touch.g, held(keys, ALT_KEYS) || touch.b)),
    bank: unit(axis(held(keys, ['KeyD', 'ArrowRight']), held(keys, ['KeyA', 'ArrowLeft'])) + (touch.x || 0)),
    pitch: unit(axis(held(keys, ['KeyS', 'ArrowDown']), held(keys, ['KeyW', 'ArrowUp'])) + (touch.y || 0)),
    rudder: unit(axis(held(keys, ['KeyE']), held(keys, ['KeyQ']))),
  };
}

export function planeStart(pose, ground, cfg = PLANE) {
  return { x: pose.x, z: pose.z, y: ground, th: pose.th, v: 0, vy: 0, pitch: cfg.groundPitch, roll: 0, throttle: 0, ground: true, stalled: false };
}

export const planeLoad = (throttle) => 0.3 + 0.6 * throttle;

// #1945: J in the plane puts it in the air over the target, at cruise (28 m/s is steady at throttle 0.6: above vFull, far from the stall)
export const BEAM = { agl: 150, v: 28, throttle: 0.6, minRun: 20 };
export function beamState(x, z, th, ground, cfg = PLANE, beam = BEAM) {
  return { x, z, y: ground + beam.agl, th, v: beam.v, vy: 0, pitch: cfg.trim, roll: 0, throttle: beam.throttle, ground: false, stalled: false };
}
// the bearing from where the plane was to the target; closer than minRun it keeps its heading
export function beamHeading(from, x, z, beam = BEAM) {
  return Math.hypot(x - from.x, z - from.z) < beam.minRun ? from.th : Math.atan2(z - from.z, x - from.x);
}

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

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const TAU = 2 * Math.PI;
// #1939: a loop runs the pitch from pitchMax round to 2π; a roll turns the bank past rollMax while the key is held.
// #2374: a loop runs only while the pull is held -- a release or a bank key leaves it (leaveLoop); `leaving` marks the
// way out, while the nose comes down to pitchMax and the wings roll upright, and is no loop
export const looping = (s, cfg = PLANE) => s.pitch > cfg.pitchMax && !s.leaving;
export const rolling = (s, cfg = PLANE) => Math.abs(s.roll) > cfg.rollMax;
// a stall inside a loop: the attitude folded back into the normal band (on its back → turned round), wings level
function fallOut(s, cfg) {
  const back = s.pitch > Math.PI / 2 && s.pitch < 1.5 * Math.PI;
  const pitch = back ? Math.PI - s.pitch : s.pitch >= 1.5 * Math.PI ? s.pitch - TAU : s.pitch;
  return { ...s, th: back ? s.th + Math.PI : s.th, pitch: Math.max(-cfg.pitchDownMax, Math.min(pitch, cfg.pitchMax)), roll: 0 };
}
// #2374: out of a loop at the same attitude, written so the normal flight model can fly it home. On its back the
// plane is the same as one turned round, the nose folded and the wings at ±π -- the roll then levels it by the
// existing rules (a half roll), towards the side a held bank key asks for. In the climbing quarter the nose eases
// down to pitchMax (leaving), in the diving quarter it is a dive.
const leaveSide = (bank) => (bank > 0 ? -1 : 1) * (Math.PI - 1e-6);   // on the side opposite the key, so the levelling rolls it upright the key's way
function leaveLoop(s, bank, cfg) {
  const done = { ...s, hold: 0 };
  if (s.pitch > Math.PI / 2 && s.pitch < 1.5 * Math.PI) return { ...done, th: s.th + Math.PI, pitch: Math.PI - s.pitch, roll: leaveSide(bank), rollRate: 0, leaving: true };
  if (s.pitch >= 1.5 * Math.PI) return { ...done, pitch: Math.max(-cfg.pitchDownMax, s.pitch - TAU) };
  return { ...done, leaving: true };
}
const leaveDone = (pitch, roll, cfg) => pitch <= cfg.pitchMax && Math.abs(roll) <= cfg.rollMax;
// #2373: seconds the pull has been held at pitchMax at loop speed -- a loop starts once this reaches loopHoldS
function nextPull(s, input, dt, cfg) {
  const atStop = input.pitch > 0 && s.pitch >= cfg.pitchMax - 1e-9 && s.v >= (cfg.vLoop ?? Infinity) && !rolling(s, cfg) && !s.leaving;
  return atStop ? (s.pull ?? 0) + dt : 0;
}
// the stall's nose-down, a loop's next step, the way out of one, the pull (into a loop after loopHoldS), or the settle to trim
// #2580: on its back the pitch key works in the plane's own frame -- a pull lowers the nose towards the ground, a push
// raises it -- and it is not ignored while rolling; the clamp stays in world terms, and no loop starts there
function nextPitch(s, input, stalled, dt, cfg) {
  if (stalled) return settle(s.pitch, cfg.stallNose, cfg.levelRate, dt);
  if (looping(s, cfg)) { const p = s.pitch + cfg.loopRate * dt; return p >= TAU ? p - TAU : p; }
  if (s.leaving && s.pitch > cfg.pitchMax) return Math.max(cfg.pitchMax, s.pitch - cfg.loopRate * dt);
  const pitchIn = s.inverted ? -input.pitch : input.pitch;
  if (pitchIn === 0 || (rolling(s, cfg) && !s.rollOut && !s.inverted)) return settle(s.pitch, cfg.trim, cfg.levelRate, dt);
  const p = s.pitch + pitchIn * cfg.pitchRate * dt;
  if (p > cfg.pitchMax && pitchIn > 0 && (s.pull ?? 0) >= (cfg.loopHoldS ?? 0) && s.v >= (cfg.vLoop ?? Infinity)) return p;
  return clamp(p, -cfg.pitchDownMax, cfg.pitchMax);
}
// #1939: seconds a bank key has been held at full bank (|bank| >= 0.9, roll at 0.9·rollMax on that side, already
// rolling, or already free-spinning past the hold -- the wrapped roll angle passes back through [-rollMax, rollMax]
// once a revolution, where neither of the other two is true). 0 otherwise, on a stall and in a loop.
// `hold` is an optional state field, absent = 0.
function nextHold(s, input, stalled, dt, cfg) {
  const spinning = (s.hold ?? 0) >= cfg.rollHoldS;
  const full = input.bankTo === undefined && Math.abs(input.bank) >= 0.9 && (spinning || input.bank * wrap(s.roll) >= 0.9 * cfg.rollMax || rolling(s, cfg));
  return full && !stalled && !looping(s, cfg) && !s.leaving && !s.rollOut && !s.rollBroken ? (s.hold ?? 0) + dt : 0;   // #2374: righting after a loop is no roll-through; nor is righting out of a roll, nor the same key held on
}
// #2174/#2224: one continuous roll-rate model. The aileron is a slew-limited command (the edge turn steers it
// proportionally towards bankTo·rollMax), the roll rate follows the rate the aileron asks for with a bounded
// acceleration (rollAccel, the plane's roll inertia plus its aerodynamic roll damping), and the bank angle is the
// integral of the rate. Because every step of the rate goes through that limit, nothing downstream of it can jerk --
// neither the break-through nor a release, however abruptly the target itself changes.
// #2374: a bank key leaves a loop (stepAir), so inside one there is no bank input; bankTo (the edge turn) is dropped
// there, it would steer a loop to a flat bank target.
function nextRollState(s, input, hold, stalled, dt, cfg) {
  const inLoop = looping(s, cfg);
  const roll = wrap(s.roll);
  const bankInput = inLoop || ((s.leaving || s.rollOut) && Math.abs(roll) > cfg.rollMax)   // #2374: righting after a loop levels like a release, the key only chose the side; so does righting out of a roll
    ? 0
    : input.bankTo !== undefined
      ? clamp(cfg.bankKp * (input.bankTo * cfg.rollMax - roll) / cfg.rollMax, -1, 1)
      : input.bank;
  const aileron = approach(s.aileron ?? 0, bankInput, cfg.aileronSlew * dt);
  const rate0 = s.rollRate ?? 0;
  const rollRate = approach(rate0, rollRateTarget(roll, aileron, rate0, hold, s.v, s.inverted, cfg), cfg.rollAccel * dt);
  return { roll: wrap(roll + rollRate * dt), rollRate, aileron };
}

// the roll rate the aileron asks for. Inside the free zone |roll| ≤ rollMax it is aileron·rollRateMax, tapered to 0
// over the last softBand before the edge so the bank runs out there; a key held rollHoldS at the limit (from vRoll)
// blends that over spinRampS into aileron·rollSpin, so the plane keeps rolling right through. With no aileron a bank
// past the limit -- or one already on its way back -- levels itself by the shortest way at recoverRate, while a bank
// inside the free zone that is still rolling outwards stays where it is (a tap tilts and the tilt is kept).
// #2580: on its back the rules mirror -- with no aileron the bank settles at 180° instead of 0, and the soft limit
// does not apply (it belongs to upright flight), so either key rolls the plane off its back at once.
function rollRateTarget(roll, aileron, rate0, hold, v, inverted, cfg) {
  const absR = Math.abs(roll);
  if (Math.abs(aileron) < 0.01) {
    if (inverted) return -clamp(wrap(roll - Math.PI) / cfg.rollMax, -1, 1) * cfg.recoverRate;
    const levelling = absR > cfg.rollMax || (rate0 !== 0 && Math.sign(rate0) !== Math.sign(roll));
    return levelling ? -clamp(roll / cfg.rollMax, -1, 1) * cfg.recoverRate : 0;
  }
  const soft = inverted || Math.sign(aileron) !== Math.sign(roll) ? 1 : 1 - smoothstep(cfg.rollMax - cfg.softBand, cfg.rollMax, absR);
  const spin = v >= (cfg.vRoll ?? Infinity) ? smoothstep(cfg.rollHoldS, cfg.rollHoldS + cfg.spinRampS, hold) : 0;
  return lerp(aileron * cfg.rollRateMax * soft, aileron * cfg.rollSpin, spin);
}

// a pull or a push ends a roll, as a bank key ends a loop: the wings level the shortest way like a release, held key
// or not, while the nose already follows the pitch key; `rollOut` marks that way out and clears once upright,
// `rollBroken` keeps the held bank key from rolling again until it is let go. Not on its back (#2580): there the pitch
// key only pitches, until a bank key rolls the plane out of the band
const breaksRoll = (s, input, cfg) => rolling(s, cfg) && !looping(s, cfg) && !s.leaving && !s.inverted && input.pitch !== 0;

// #2580: a bank key let go upside down keeps the plane on its back. Only the angle at the release counts (the hold is
// still set on that step and 0 after it), so a roll that merely coasts past 180° levels. A stall, the edge turn
// (bankTo) and a bank key that rolls it out of the band end it.
const onItsBack = (s, cfg) => Math.abs(wrap(s.roll)) >= Math.PI - cfg.invertedBand;
function keepsInverted(s, input, stalled, cfg) {
  if (stalled || input.bankTo !== undefined || looping(s, cfg) || s.leaving || s.rollOut) return false;
  if (s.inverted) return input.bank === 0 || onItsBack(s, cfg);
  return (s.hold ?? 0) > 0 && Math.abs(input.bank) < 0.9 && onItsBack(s, cfg);
}

function stepAir(s0, input, throttle, dt, ground, cfg) {
  const stalled = s0.v < cfg.vStall;
  const leave = looping(s0, cfg) && (input.pitch <= 0 || input.bank !== 0);   // #2374: a release or a bank key ends the loop
  const s1 = stalled && looping(s0, cfg) ? fallOut(s0, cfg) : leave ? leaveLoop(s0, input.bank, cfg) : s0;
  const s2 = { ...s1, inverted: keepsInverted(s1, input, stalled, cfg) ? true : undefined };
  const s = breaksRoll(s2, input, cfg) ? { ...s2, rollOut: true, rollBroken: true, hold: 0 } : s2;
  const pitch = nextPitch(s, input, stalled, dt, cfg);
  const hold = nextHold(s, input, stalled, dt, cfg);
  const pull = nextPull(s, input, dt, cfg);
  const { roll, rollRate, aileron } = nextRollState(s, input, hold, stalled, dt, cfg);
  const leaving = s.leaving && !leaveDone(pitch, roll, cfg) ? true : undefined;
  const rollOut = s.rollOut && Math.abs(roll) > cfg.rollMax ? true : undefined;
  const rollBroken = s.rollBroken && input.bank !== 0 ? true : undefined;
  // #1946: a cfg with yawV turns as tightly as it would at that speed -- without it (the Cub) the clamp is the stall speed alone
  // #1939: no turn inside a loop or a roll
  // #2134: the rudder yaws the nose flat (no bank change); no airflow below vStall, none in a loop or a roll
  const yaw = looping(s, cfg) || rolling(s, cfg) ? 0 : clamp(G * Math.tan(s.roll) / clamp(s.v, cfg.vStall, cfg.yawV ?? Infinity), -cfg.yawMax, cfg.yawMax);
  const rudder = stalled || looping(s, cfg) || rolling(s, cfg) ? 0 : (input.rudder ?? 0) * cfg.rudderYaw;
  const th = s.th + (yaw + rudder) * dt;
  const v = Math.max(0, s.v + (throttle * cfg.accel - cfg.drag * s.v - cfg.gravPath * G * Math.sin(pitch)) * dt);
  const lift = clamp((v - cfg.vStall) / (cfg.vFull - cfg.vStall), 0, 1);
  const loop = looping({ pitch, leaving }, cfg);
  // in a loop the path follows the nose (full lift: a loop starts well above vFull); below vFull the missing lift sinks
  // the plane, up to the stall's sink rate at vStall, so a throttle-0 glide settles onto the ground
  let vy = loop ? v * Math.sin(pitch) : stalled ? settle(s.vy, -cfg.stallSink, STALL_EASE, dt) : v * Math.sin(pitch) * lift - (1 - lift) * cfg.stallSink;
  let y = s.y + vy * dt;
  if (y > ground + cfg.maxAgl) { y = ground + cfg.maxAgl; vy = Math.min(vy, 0); }
  const touched = y <= ground;   // the step that reaches the ground keeps vy, roll and pitch for touchdown()
  // #2340: outside a loop the path follows the nose below level too, as a loop already does -- otherwise a steep
  // dive would cover more ground than its airspeed allows, visibly disagreeing with the nose
  const groundSpeed = loop ? v * Math.cos(pitch) : v * Math.cos(Math.min(0, pitch));
  return { ...moved(s, th, groundSpeed, dt), y: touched ? ground : y, th, v, vy, pitch, roll, hold, pull, leaving, rollOut, rollBroken, inverted: s.inverted, aileron, rollRate, throttle, ground: touched, stalled: stalled && !touched };
}

// one fixed step; the step on which an airborne plane reaches the ground returns ground: true with the impact vy
export function stepPlane(s, input, dt, ground, cfg = PLANE) {
  const throttle = approach(s.throttle, input.throttle > 0 ? 1 : input.throttle < 0 ? 0 : s.throttle, cfg.throttleRate * dt);
  return s.ground ? stepGround(s, input, throttle, dt, ground, cfg) : stepAir(s, input, throttle, dt, ground, cfg);
}

// past the world's edge: a bank that turns the plane towards home (0 once the nose is within 30° of it); null inside
export function boundsTurn(s, bounds = BOUNDS, home = STAND) {
  if (s.x >= bounds.x0 && s.x <= bounds.x1 && s.z >= bounds.z0 && s.z <= bounds.z1) return null;
  const off = wrap(Math.atan2(home.z - s.z, home.x - s.x) - s.th);
  return Math.abs(off) < HOME_CONE ? 0 : Math.sign(off);
}

// the runway frame: along from threshold 07 (a) towards 25 (b), cross to the right of the centreline (z south), len the measured 529.4 m
export function runwayFrame(x, z) {
  const [ax, az] = RUNWAY.a, [bx, bz] = RUNWAY.b, len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  const dx = x - ax, dz = z - az;
  return { along: dx * ux + dz * uz, cross: -dx * uz + dz * ux, len };
}

// where a touchdown counts: within landHalfWidth of the centreline, from overrun before a to overrun past b
export function onStrip(x, z, cfg = PLANE) {
  const f = runwayFrame(x, z);
  return Math.abs(f.cross) <= cfg.landHalfWidth && f.along >= -cfg.overrun && f.along <= f.len + cfg.overrun;
}

// #1868: every road is a strip too; the wider it is, the more off its direction a touchdown may be
export const ROAD_LAND = { headBase: 0.05, headPerM: 0.015, headMin: 0.08, headMax: 0.35, reach: 2 };
export const headTol = (w, cfg = ROAD_LAND) => clamp(cfg.headBase + cfg.headPerM * w, cfg.headMin, cfg.headMax);

// segs: road-grid entries { r: { pts, w, layer }, i } -- the first one the plane's centre is on, aligned within headTol, else null
export function onRoad(segs, x, z, th, cfg = ROAD_LAND) {
  for (const sg of segs) {
    const { r, i } = sg;
    if (r.layer < 0) continue;   // a tunnel: the plane's ground is what a ray from the sky hits, never a tunnel road
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az);
    if (!len) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len, along = (x - ax) * ux + (z - az) * uz;
    if (along < 0 || along > len) continue;
    if (Math.abs(-(x - ax) * uz + (z - az) * ux) > r.w / 2) continue;
    if (Math.acos(Math.min(1, Math.abs(Math.cos(th) * ux + Math.sin(th) * uz))) <= headTol(r.w, cfg)) return sg;
  }
  return null;
}

const KEEP_STRIP = 5, KEEP_STAND = 12;
// trees and props keep off the drawn strip (+5 m) and the stand (12 m); pad is the prop's own radius
export function inRunwayKeep(x, z, pad = 0) {
  if (Math.hypot(x - STAND.x, z - STAND.z) <= KEEP_STAND + pad) return true;
  const f = runwayFrame(x, z), reach = KEEP_STRIP + pad;
  return Math.abs(f.cross) <= RUNWAY.width / 2 + reach && f.along >= -reach && f.along <= f.len + reach;
}

// #1677: the mown strip -- 2.5 m lanes across the width, the whole strip lighter than the meadow, even lanes brighter
export const STRIP = { lane: 2.5, lighten: 1.1, stripe: 0.04 };
export function laneShades(width = RUNWAY.width, cfg = STRIP) {
  const n = Math.ceil(width / cfg.lane - 1e-9);
  return Array.from({ length: n }, (_, k) => cfg.lighten * (1 + (k % 2 ? -cfg.stripe : cfg.stripe)));
}

// an airborne plane reaching the ground: 'crash' off the strip, too steep, banked or nose down; 'hard' when firm; else 'landed'
export function touchdown(s, strip, cfg = PLANE) {
  // …, nose down or inside a loop (#1939)
  if (!strip || s.vy < -cfg.crashSink || Math.abs(s.roll) > cfg.landRoll || s.pitch < cfg.noseMin || s.pitch > cfg.pitchMax) return 'crash';
  return s.vy < -cfg.softSink ? 'hard' : 'landed';
}

// #1868: a bridge box is its parapet, solid from the deck (y0) up to railTop over it; any other box from the ground to its top
// #2140: and from the deck's underside, where the plane's own top (cfg.topH over its datum) would strike it; under that it flies clear
const solidAt = (o, y, cfg) => o.bridge ? o.y0 !== undefined && y >= o.y0 - cfg.topH && y <= o.y0 + cfg.railTop : y < o.h;

// the first box the plane is inside (footprint + hitMargin, and solid at its height), else null;
// boxes as the OBB grid's { x, z, hw, hd, c, s, h }
export function planeHitBox(boxes, x, z, y, cfg = PLANE) {
  for (const o of boxes) {
    if (o.off || !solidAt(o, y, cfg)) continue;
    const dx = x - o.x, dz = z - o.z, lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
    if (Math.abs(lx) <= o.hw + cfg.hitMargin && Math.abs(lz) <= o.hd + cfg.hitMargin) return o;
  }
  return null;
}

// #1868: what a hit costs -- on the ground any obstacle only damages, in the air the road's own ones do
// (buses, bridge parapets, lamps and hydrants); flying into anything else is still a crash
// #2140: the carrier's island and parked jets (o.carrier) crash it on the ground too
export const hitOutcome = (o, ground) => (!o.carrier && (ground || o.postauto || o.bridge || o.prop) ? 'damage' : 'crash');
// one hit, by the car's formula (wreck.js), with the plane's speed as the closing speed
export const hitDamage = (v, cfg = PLANE) => impactDamage(impactStrength(v), cfg.mass);

// car-only keys that do nothing in the plane (lights, horn, bridge, doors, ...); radio, camera path, F1, Esc, J, T, M, G, Y, X pass;
// B looks back (#1675), C cycles the plane's own camera views (#1676), N is the plane's own nitro boost (#1867)
export const PLANE_BLOCKED = ['KeyF', 'KeyH', 'KeyU', 'KeyO', 'KeyI', 'KeyL', 'KeyQ', 'KeyV',
  'Enter', 'NumpadEnter', 'Comma', 'Period', 'Digit1', 'Digit2', 'Digit3', 'ControlLeft', 'ControlRight'];
export function planeKeyAction(code, grounded = true) {
  if (code === 'KeyE') return grounded ? 'leave' : 'block';
  if (code === 'KeyR') return 'reset';
  if (code === 'KeyK') return 'catapult';   // #2140: on the carrier deck K is the catapult (game.js decides whether it acts)
  return PLANE_BLOCKED.includes(code) ? 'block' : 'pass';
}

// #1955: Firefox/Edge open the menu bar on a lone Alt keyup; Alt+←/→ go back/forward, Alt+D focuses the address bar --
// swallow Alt itself and every Alt combo while flying, so none of it ever reaches the browser
export function planeAltKey(e, flying) {
  return flying && (ALT_KEYS.includes(e.code) || e.altKey === true);
}

// the code-built model's sizes (m, x forward from the main wheels, y up from the ground under them); the datum sits mainY over the
// main wheels and tailY over the tailwheel, so the resting attitude atan(0.92 / 4.8) equals groundPitch
export const CUB = { span: 10.7, len: 6.9, wingY: 1.95, mainX: 0, mainY: 1.2, mainR: 0.4, tailX: -4.8, tailY: 0.28, tailR: 0.1, propX: 2.1, propR: 0.95 };

// #1629: the plane's own chase camera -- closer and lower than the heli's, passed as cfg to heliChaseFrom/heliChaseStep.
// 10 m behind and 3 m over the main wheels, looking 4 m ahead and 2.2 m up (just over the wing), so the plane reads in the lower middle.
export const PLANE_CAM = { camDist: 10, camH: 3, camAhead: 4, camUp: 2.2, camRate: 8.5, camSpeedRate: 3 };

// #1676: C cycles these, like the car's CAM_VIEWS minus the bumper; the one eye view is the cockpit (code-built, cubshape COCKPIT)
export const PLANE_VIEWS = [{ k: 'chase', nameKey: 'camChase' }, { k: 'near', nameKey: 'camNear' },
  { k: 'cockpit', nameKey: 'camCockpit', eye: true }, { k: 'drone', nameKey: 'camDrone' }, { k: 'side', nameKey: 'camSide' }];
// the chase-like views as heliChaseFrom / heliChaseStep configs: close over the tail, the chase cam, and a lazy drone high behind
export const PLANE_CAMS = {
  chase: PLANE_CAM,
  near: { camDist: 6.5, camH: 2.4, camAhead: 4, camUp: 1.8, camRate: 8.5, camSpeedRate: 3 },
  drone: { camDist: 22, camH: 10, camAhead: 6, camUp: 0, camRate: 2.5, camSpeedRate: 3 },
};
// the side view: metres to the plane's left, metres up, the aim point's height over the plane, the ease rate (1/s)
export const PLANE_SIDE = { off: 13, up: 2.4, aimUp: 1.4, rate: 6 };

// #2340: in a steep dive the plane's height changes faster than the eased chase/side cameras can follow (base height
// eased at camRate, the side view at its own rate), so the plane can fall out of frame. game.js clamps the camera's
// height -- and its look point -- to within CAM_LAG metres of the goal height every frame, snapping it closer instead
// of letting it trail further behind.
export const CAM_LAG = 4;
export const lagClamp = (v, target, max) => clamp(v, target - max, target + max);
