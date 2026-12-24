// attract.js (#2071): the attract tour behind the main menu -- which scenes there are, in which order they play and
// when the scheduler places, plays or skips one. Pure: no DOM, no three.js (node --test imports it, game.js owns the
// side effects -- tour vehicles, camera, layer switches).
// A scene is { id, vehicle, layer, seconds, hook? }. The layer names the world layer the scene needs; the hook is the
// one extra thing a scene asks the game for (the Postauto's rear display). A vehicle of 'none' is a scene with no
// vehicle at all -- the camera path alone is the scene (#2316, the Plattform Sisslerfeld orbit).
import { BODY_PITCH, bodySlope } from './bodypitch.js';

export const ATTRACT_SCENES = [
  { id: 'coupe-drift', vehicle: 'coupe', layer: 'modern', seconds: 15 },   // #2393: the tour opens on driving, not flying -- the orange Rhy Coupé, four hard-cut shots around a handbrake turn
  { id: 'sisseln-car', vehicle: 'car', layer: 'modern', seconds: 7 },
  { id: 'postauto-thanks', vehicle: 'postauto', layer: 'modern', seconds: 8, hook: 'thanks' },
  { id: 'planes-rhine', vehicle: 'planes', layer: 'modern', seconds: 8 },
  { id: 'venom-action', vehicle: 'venom', layer: 'modern', seconds: 8 },
  { id: 'heli-holzbruecke', vehicle: 'heli', layer: 'modern', seconds: 7 },
  { id: 'train', vehicle: 'train', layer: 'modern', seconds: 7 },
  { id: 'cablecar-future', vehicle: 'cablecar', layer: 'future', seconds: 7 },
  { id: 'duck-1952', vehicle: 'duck', layer: '1952', seconds: 7 },
  { id: 'sportscar-country', vehicle: 'sportscar', layer: 'modern', seconds: 7 },
  { id: 'plattform-orbit', vehicle: 'none', layer: 'modern', seconds: 8 },
  { id: 'boxer-nitro', vehicle: 'boxer', layer: 'modern', seconds: 7 },
  { id: 'tanker-suedspange', vehicle: 'tanker', layer: 'modern', seconds: 7 },
  { id: 'harvester-field', vehicle: 'harvester', layer: 'modern', seconds: 7 },
  { id: 'venom-valley', vehicle: 'venom', layer: 'modern', seconds: 10 },   // #2399: the Venom low along the Eikerstrasse valley, three hard-cut shots -- the middle one from its cockpit with the green HUD
  { id: 'landscape-views', vehicle: 'none', layer: 'modern', seconds: 15 },   // #2440: the country the tour drives through, three hard-cut drone shots
  { id: 'landmarks-sisseln', vehicle: 'none', layer: 'modern', seconds: 9 },   // #2429: the landmark scenes -- the camera glides around the buildings we modelled ourselves, hard cut to hard cut
  { id: 'landmarks-industrie', vehicle: 'none', layer: 'modern', seconds: 13.5 },
  { id: 'landmarks-stein', vehicle: 'none', layer: 'modern', seconds: 14.5 },
];

// minDip: the shortest dip to black between two scenes -- the real one lasts until the next scene is placed (ready-gated).
// fadeOut: the last stretch of a scene's own seconds spent fading to black, before the dip (#2249); the dip CSS fades
// both ways over the same duration.
// thanksSeconds: how long the Postauto's rear display has to stay readable (#800 shows it for 4 s).
// sceneMax: the bound of every scene's seconds -- the 15 s coupé drift (#2393) sets it; the other scenes stay at 7-8 s.
export const ATTRACT_TIMING = { minDip: 0.5, sceneMin: 6, sceneMax: 15, thanksSeconds: 4, fadeOut: 0.6 };

// #2251: the vehicle kinds whose pose is snapped to the ground -- the ones that drive on the road, and the harvester on
// its field (#2317). The authored y of such a track is only the hint that picks a bridge deck over the river bed --
// everything else keeps its authored pose.
export const ATTRACT_ON_ROAD = new Set(['car', 'sportscar', 'duck', 'postauto', 'boxer', 'tanker', 'harvester', 'coupe']);

// pose = { x, y, z, yaw, pitch } (radians) -> the same pose standing on groundAt, nose along the slope like the player
// car (game.js stepCar: 0.8 * atan(slope), with bodySlope dropping a kerb or deck-edge sample). The authored y goes in
// as the height hint of the centre sample; the two neighbours ask from the snapped height, so a deck stays one deck.
export function snapToGround(pose, groundAt) {
  const reach = BODY_PITCH.reach, fx = Math.cos(pose.yaw), fz = Math.sin(pose.yaw);
  const y = groundAt(pose.x, pose.z, pose.y);
  const slope = bodySlope(y, groundAt(pose.x + fx * reach, pose.z + fz * reach, y), groundAt(pose.x - fx * reach, pose.z - fz * reach, y), reach);
  return { ...pose, y, pitch: Math.atan(slope) * 0.8 };
}

const LAYER_GROUPS = ['modern', 'future', '1952'];   // one loop switches layers three times, the wrap back to modern included

// the playback order: the layer groups in turn, the list order kept inside each group
export function attractOrder(scenes) {
  return LAYER_GROUPS.flatMap((layer) => scenes.filter((s) => s.layer === layer));
}

// #2254: the roll of a scripted manoeuvre at second t, in radians. keys = [[seconds, degrees], ...] sorted by seconds;
// held at the first and last key, smoothstep in between. No keys, no roll.
export function rollAt(keys, t) {
  if (!keys?.length) return 0;
  const rad = (deg) => deg * Math.PI / 180;
  if (t <= keys[0][0]) return rad(keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    const [t0, a0] = keys[i - 1], [t1, a1] = keys[i];
    if (t > t1) continue;
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), s = u * u * (3 - 2 * u);
    return rad(a0 + (a1 - a0) * s);
  }
  return rad(keys[keys.length - 1][1]);
}

// #2393: which of a scene's hard-cut shots the scene clock t is in, and how far into that shot -- the shots play one
// after another, their `seconds` cumulative; past the last one it holds (the track's own samples clamp at their end,
// so the pose freezes instead of running off). shots is never empty -- attractEntryOk asks for at least one shot.
export function shotAt(shots, t) {
  let start = 0;
  for (let i = 0; i < shots.length; i++) {
    if (i === shots.length - 1 || t < start + shots[i].seconds) return { index: i, local: t - start };
    start += shots[i].seconds;
  }
}

// #2393: how fast the rear tyres smoke at a slip angle (radians): nothing up to 10 degrees, the most from 40 degrees
// on -- 24 puffs/s fill the 40-sprite pool while a puff lives 1.6 s -- rising in between. The sign does not matter,
// the tail can come out either way.
export function slipSmokeRate(slipRad) {
  const deg = Math.abs(slipRad) * 180 / Math.PI;
  return deg <= 10 ? 0 : Math.min(24, (deg - 10) * 24 / 30);
}

export function attractInit(scenes) {
  return { order: attractOrder(scenes), index: 0, phase: 'dip', t: 0, placed: false, skipped: new Set() };
}

const advance = (state, index) => ({ ...state, index, skipped: index === 0 ? new Set() : state.skipped });   // a new loop asks the skipped scenes again

// one frame of the scheduler. ctx = { ready, runnable(scene) }: `ready` is the game's word that the current scene is
// placed (layer switched, vehicles there), `runnable` whether a scene can run at all right now.
// -> { state, action }, action = null | { type: 'place' | 'play' | 'skip', scene }
// phase 'play' -> 'out' at scene.seconds - fadeOut (the dip starts fading in, vehicle and camera keep moving),
// 'out' -> 'dip' at scene.seconds (the fade has finished, the next scene can be placed in the black).
export function attractStep(state, dt, ctx) {
  const scene = state.order[state.index];
  const t = state.t + dt;
  if (state.phase === 'play' || state.phase === 'out') {
    if (t < scene.seconds) return { state: { ...state, t, phase: t >= scene.seconds - ATTRACT_TIMING.fadeOut ? 'out' : 'play' }, action: null };
    const next = state.resume ?? (state.index + 1) % state.order.length;
    const owed = state.order.findIndex((s) => state.skipped.has(s.id) && ctx.runnable(s));
    if (owed !== -1) {   // a skipped scene that can run now (its glTF has landed) comes next, then the loop goes on where it was
      const skipped = new Set([...state.skipped].filter((id) => id !== state.order[owed].id));
      return { state: { ...state, index: owed, resume: next, skipped, phase: 'dip', t: 0, placed: false }, action: null };
    }
    return { state: { ...advance(state, next), resume: undefined, phase: 'dip', t: 0, placed: false }, action: null };
  }
  if (!state.placed) {
    if (!ctx.runnable(scene)) {
      const next = (state.index + 1) % state.order.length;
      const skipped = new Set([...state.skipped, scene.id]);
      return { state: { ...advance({ ...state, skipped }, next), t }, action: { type: 'skip', scene } };
    }
    return { state: { ...state, t, placed: true }, action: { type: 'place', scene } };
  }
  if (t < ATTRACT_TIMING.minDip || !ctx.ready) return { state: { ...state, t }, action: null };
  return { state: { ...state, phase: 'play', t: 0 }, action: { type: 'play', scene } };
}

// ---------- stepping through the Intro scenes (#2604) ----------
// A jump one scene forward or back: ←/→ on a PC, a swipe left/right on the free picture on touch. Pure -- game.js owns
// the guards (the open dialog, the stills, the input focus) and applies the state the same way attractGo does.

// the swipe thresholds: touch only, one finger, at least 60 px, at least twice as wide as it is high, within 0.8 s
export const SWIPE = { minPx: 60, ratio: 2, maxSeconds: 0.8 };

// dir = -1 (previous) or +1 (next): from state.index walk dir steps over the order, wrapping at both ends, to the
// first scene runnable accepts (the current scene is not a target; scenes passed over are not marked skipped -- A6).
// No such scene: the state comes back unchanged. Otherwise the target leaves skipped (and a wrap to index 0 empties
// it, as advance does), a pending resume is dropped, and the jump enters the usual dip -- the same state change
// attractGo makes, so placement and the take-over rules need no change (A5).
export function attractJump(state, dir, runnable) {
  const n = state.order.length;
  for (let step = 1; step < n; step++) {
    const index = (((state.index + dir * step) % n) + n) % n;
    if (!runnable(state.order[index])) continue;
    const skipped = new Set(state.skipped);
    skipped.delete(state.order[index].id);
    const wrapped = dir > 0 ? index < state.index : index > state.index;
    return { ...state, index, resume: undefined, phase: 'dip', t: 0, placed: false, skipped: wrapped && index === 0 ? new Set() : skipped };
  }
  return state;
}

// start and end = { x, y, t } in px and seconds: +1 (next) for a swipe to the left, -1 (previous) for one to the
// right, else 0 -- too short, too steep or too slow is no step (A3, A10).
export function swipeDir(start, end) {
  const dx = end.x - start.x, dy = end.y - start.y;
  if (end.t - start.t > SWIPE.maxSeconds || Math.abs(dx) < SWIPE.minPx || Math.abs(dx) < SWIPE.ratio * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

// a tour vehicle out of its scene (#2253): only a borrowed one (the parked helicopter) comes back, and only while the
// the player flies it. Always a real boolean -- three.js skips a node only when visible === false, an undefined one is drawn.
export const parkedTourVisible = (borrowed, flyOn) => borrowed === true && flyOn === true;

// ---------- the Intro take-over (#2499) ----------
// A double-click (mouse) or double-tap (touch) on the free picture band of the menu starts Cruise right where the tour
// is. The rule per tour vehicle: the player vehicle it maps to -- a car id for the drivable scenes, the Ente through the
// 1952 layer ('era', so the layer follows, A6), a plane kind in flight, the helicopter, or on foot at the camera for the
// scenes without a drivable vehicle (train, cable car, Plattform orbit, landscape, landmarks). The car ids are
// ATTRACT_CARS in game.js; the node test pins the two tables together.
export const TAKEOVER = { car: ['car', 'hatchback'], sportscar: ['car', 'etype'], coupe: ['car', 'coupe'], boxer: ['car', 'boxer'],
  tanker: ['car', 'tanker'], harvester: ['car', 'harvester'], postauto: ['car', 'bus'], duck: ['era'], planes: ['plane', 'cub'],
  venom: ['plane', 'venom'], heli: ['heli'], train: ['foot'], cablecar: ['foot'], none: ['foot'] };

// the gesture window: two clicks within this many seconds and this many pixels. A touch thumb needs more room than the
// map's 300 ms / 30 px (game.js), and dblclick alone does not fire on iOS (A14).
export const TAKEOVER_TAP = { seconds: 0.35, radius: 40 };

// scene -> { kind, id? }: what the player takes over with. Throws on a tour vehicle without a rule, so a new scene
// fails its node test until it says what the player gets (A2).
export function takeoverFor(scene) {
  const rule = TAKEOVER[scene?.vehicle];
  if (!rule) throw new Error(`no take-over rule for the tour vehicle '${scene?.vehicle}' (${scene?.id ?? 'unknown scene'})`);
  const [kind, id] = rule;
  return id === undefined ? { kind } : { kind, id };
}

// when a tap takes over: during the scene ('play' and the 'out' fade) from the pose as drawn ('now'); in the dip between
// two scenes from the placed scene's first pose ('first'), else the tap is ignored (A13).
export function takeoverPhase(phase, placed) {
  if (phase === 'play' || phase === 'out') return 'now';
  return phase === 'dip' && placed ? 'first' : null;
}

// the gesture's own counter, fed by one click listener: tap = { t (s), x, y, free }. A tap on the menu chrome (not free)
// never fires and breaks the gesture; a free tap fires on a second free one within TAKEOVER_TAP, and the counter resets
// after firing -- the second tap of the gesture is its last.
export function tapStep(prev, tap) {
  if (!tap.free) return { prev: null, fired: false };
  const close = !!prev && tap.t - prev.t <= TAKEOVER_TAP.seconds
    && Math.hypot(tap.x - prev.x, tap.y - prev.y) <= TAKEOVER_TAP.radius;
  return { prev: close ? null : { t: tap.t, x: tap.x, y: tap.y }, fired: close };
}

// the tour's momentary speed at second t: the distance of two samples dt apart over dt. At the track's end the forward
// difference is 0 (the samples clamp), so it falls back to the backward difference -- a scene taken over in its last
// moments still reports the speed it was moving at (A10). Reduced motion is the caller's rule (speed 0).
export function speedAt(sample, t, dt = 0.1) {
  const a = sample(t), b = sample(t + dt);
  const forward = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (forward > 0) return forward / dt;
  const before = sample(t - dt);
  return Math.hypot(a.x - before.x, a.y - before.y, a.z - before.z) / dt;
}
