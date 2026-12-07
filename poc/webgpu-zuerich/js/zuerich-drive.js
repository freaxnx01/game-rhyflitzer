// Game car handling for the Zürich PoC -- pure, no three.js, no DOM.
// Ported from stepCar, game.js:6110 at commit cb3bb187 (identical drive branch to index.html ~6782 at 8309da31; Advent gifts, menu hold and moon gravity are game-only) (ground/air branch, gravity, landing snap, kerb step) and
// from collide() (game.js:6109, the push-out and bounce). Left out: wreck, tipping, water sinking, autopilot, network,
// damage, sound, lift, LIGHTS, ramp kick. Heading convention as in the game: forward = (cos th, sin th).
import { stepSamples, isKerb, isEdge, launchVy, KERB } from '../../../vehicle.js';
import { rollingDrag } from '../../../world.js';

export const GRAVITY = 22;
export const STEER_FADE = 2;   // m/s, steering fades through zero across a standstill of the forward speed
export const ROLL_DECEL = 0.6;
export const MAX_DT = 0.05;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const has = (down, ...codes) => codes.some(c => down.has(c));

export function driveInput(down) {
  const nitro = down.has('KeyN') ? 1 : 0;
  return {
    gas: has(down, 'KeyW', 'ArrowUp', 'Space', 'KeyN') ? 1 : 0,
    brake: has(down, 'KeyS', 'ArrowDown') ? 1 : 0,
    steer: (has(down, 'KeyD', 'ArrowRight') ? 1 : 0) - (has(down, 'KeyA', 'ArrowLeft') ? 1 : 0),
    hb: has(down, 'ControlLeft', 'ControlRight') ? 1 : 0,
    nitro,
  };
}

function driveOnGround(P, input, env, D, dt, state) {
  const { fx, fz, speed } = state;
  let { vf, vs } = state;
  const top = input.nitro ? D.topNitro : D.top;
  if (input.gas) vf += (input.nitro ? D.accelNitro : D.accel) * (1 - Math.max(0, vf) / top) * dt;
  if (input.brake) {
    if (vf > 0.5) vf -= D.brake * dt;
    else vf -= D.reverse * dt * (vf > -D.reverseMax ? 1 : 0);
  }
  vf -= vf * rollingDrag(false, 0, env.inWood(P.x, P.z), env.roadDist(P.x, P.z), D.drag) * dt + Math.sign(vf) * ROLL_DECEL * dt;
  const sl = (env.groundH(P.x + fx * 3, P.z + fz * 3, P.y) - env.groundH(P.x - fx * 3, P.z - fz * 3, P.y)) / 6;
  vf -= 9.81 * sl / Math.sqrt(1 + sl * sl) * dt;
  if (Math.abs(vf) < 0.3 && !input.gas && !input.brake) vf = 0;
  vs *= Math.exp(-(input.hb ? D.gripHandbrake : D.grip) * dt);
  const sf = clamp(speed / 6, 0, 1) * (1 / (1 + speed / 30));
  P.th += input.steer * D.steerRate * sf * dt * clamp(vf / STEER_FADE, -1, 1)
    + (input.hb ? input.steer * 1.2 * clamp(speed / 20, 0, 1) * dt : 0);
  return { vf, vs };
}

function landOrFall(P, env, dt) {
  const gh = env.groundH(P.x, P.z, P.y);
  P.vy -= GRAVITY * dt;
  P.y += P.vy * dt;
  if (P.y <= gh) return landOn(P, env, gh, dt);
  if (P.y - gh < KERB.snap && P.vy <= 0.5) { P.y = gh; P.vy = 0; }
}

function landOn(P, env, gh, dt) {
  P.y = gh;
  const bx = P.x - P.vx * dt, bz = P.z - P.vz * dt;
  const lift = gh - env.groundH(bx, bz, P.y);
  const heightsAt = samples => samples.map(([sx, sz]) => env.groundH(sx, sz, P.y));
  const kerb = launchVy(lift, dt, false) > 0 && (
    isKerb(heightsAt(stepSamples(bx, bz, P.x, P.z)), Math.hypot(P.x - bx, P.z - bz))
    || isEdge(heightsAt(stepSamples(P.x, P.z, P.x + 2 * P.vx * dt, P.z + 2 * P.vz * dt)), Math.hypot(2 * P.vx * dt, 2 * P.vz * dt)));
  P.vy = lift > 1 ? 0 : launchVy(lift, dt, kerb);   // OSM world: a ground step over 1 m is a kerb or a deck edge, not a jump
}

export function stepDrive(P, input, env, D, dt) {
  dt = Math.min(dt, MAX_DT);
  const fx = Math.cos(P.th), fz = Math.sin(P.th), rx = -fz, rz = fx;
  const state = { fx, fz, vf: P.vx * fx + P.vz * fz, vs: P.vx * rx + P.vz * rz, speed: Math.hypot(P.vx, P.vz) };
  const air = P.y > env.groundH(P.x, P.z, P.y) + 0.15;
  let { vf, vs } = state;
  if (air) P.th += input.steer * D.airSteer * dt;
  else ({ vf, vs } = driveOnGround(P, input, env, D, dt, state));
  P.vx = vf * fx + vs * rx; P.vz = vf * fz + vs * rz;
  P.x += P.vx * dt; P.z += P.vz * dt;
  landOrFall(P, env, dt);
}

// the nearest point of the segment a-b to (px, pz)
function nearestOnSegment(px, pz, ax, az, bx, bz) {
  const ex = bx - ax, ez = bz - az, len2 = ex * ex + ez * ez;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * ex + (pz - az) * ez) / len2, 0, 1);
  return [ax + ex * t, az + ez * t];
}

function insideRing(px, pz, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// the deepest penetration of a circle into a ring: { wx, wz, pen } with (wx, wz) the unit push direction, or null
function ringHit(px, pz, r, ring) {
  let bestD = Infinity, nx = 0, nz = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [cx, cz] = nearestOnSegment(px, pz, ring[j][0], ring[j][1], ring[i][0], ring[i][1]);
    const d = Math.hypot(px - cx, pz - cz);
    if (d < bestD) { bestD = d; nx = px - cx; nz = pz - cz; }
  }
  const inside = insideRing(px, pz, ring);
  if (!inside && bestD >= r) return null;
  const len = bestD || 1;
  const sign = inside ? -1 : 1;   // inside the ring the push runs outwards, towards the nearest edge
  return { wx: sign * nx / len, wz: sign * nz / len, pen: inside ? bestD + r : r - bestD };
}

function bounceOff(P, wx, wz, mass) {
  const vn = P.vx * wx + P.vz * wz;
  if (vn >= 0) return;
  P.vx -= wx * vn * 1.25; P.vz -= wz * vn * 1.25;
  const keep = 1 - Math.min(0.5, -vn * 0.025 / mass);
  P.vx *= keep; P.vz *= keep;
}

export function pushOutOfRings(P, rings, radius, mass) {
  for (const ring of rings) {
    const hit = ringHit(P.x, P.z, radius, ring);
    if (!hit) continue;
    P.x += hit.wx * hit.pen; P.z += hit.wz * hit.pen;
    bounceOff(P, hit.wx, hit.wz, mass);
  }
}

// Sisseln's car faces (sin h, cos h); the game's heading th faces (cos th, sin th)
export const meshYaw = th => Math.PI / 2 - th;
