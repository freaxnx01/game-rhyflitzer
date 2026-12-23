// #2499: the Intro take-over -- a double-click or double-tap on the attract tour behind the menu starts Cruise with
// the scene's vehicle at its pose (or on foot at the camera, in the scene's layer). Pure rules only, so node --test
// imports them; game.js owns the side effects (the snapshot, the run start, the pose).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ATTRACT_SCENES, TAKEOVER, TAKEOVER_TAP, takeoverFor, takeoverPhase, tapStep, speedAt } from '../attract.js';
import { ERA_CAR } from '../timelayer.js';
import { PLANE, stepPlane } from '../plane.js';
import { FLYERS } from '../jet.js';

// ---------- the table: every tour vehicle has a rule ----------

test('TAKEOVER_EveryTourVehicle_HasARule', () => {
  for (const scene of ATTRACT_SCENES) {
    assert.ok(TAKEOVER[scene.vehicle], `${scene.id}: no take-over rule for the vehicle '${scene.vehicle}'`);
    assert.deepEqual(takeoverFor(scene), { ...takeoverFor(scene) });   // it answers, it does not throw
  }
  // a scene added without a rule fails here: the new vehicle has no entry yet
  assert.deepEqual([...new Set(ATTRACT_SCENES.map((s) => s.vehicle))].sort(), Object.keys(TAKEOVER).sort());
});

test('TAKEOVER_DrivableScenes_MapsToThePlayerVehicleOfTheTour', () => {
  const wanted = { 'sisseln-car': { kind: 'car', id: 'hatchback' }, 'sportscar-country': { kind: 'car', id: 'etype' },
                   'coupe-drift': { kind: 'car', id: 'coupe' }, 'boxer-nitro': { kind: 'car', id: 'boxer' },
                   'tanker-suedspange': { kind: 'car', id: 'tanker' }, 'harvester-field': { kind: 'car', id: 'harvester' },
                   'postauto-thanks': { kind: 'car', id: 'bus' }, 'planes-rhine': { kind: 'plane', id: 'cub' },
                   'venom-action': { kind: 'plane', id: 'venom' }, 'heli-holzbruecke': { kind: 'heli' } };
  for (const [id, rule] of Object.entries(wanted)) {
    const scene = ATTRACT_SCENES.find((s) => s.id === id);
    assert.ok(scene, `no ${id} scene`);
    assert.deepEqual(takeoverFor(scene), rule, id);
  }
});

test('TAKEOVER_CarIds_EqualATTRACT_CARSInGameJs', () => {
  const game = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  const line = game.match(/^const ATTRACT_CARS = \{([^}]*)\}/m);
  assert.ok(line, 'no ATTRACT_CARS line in game.js');
  const cars = {};
  for (const m of line[1].matchAll(/(\w+):\s*([\w']+)/g)) cars[m[1]] = m[2];
  for (const [vehicle, rule] of Object.entries(TAKEOVER)) {
    if (rule[0] !== 'car') continue;
    assert.equal(cars[vehicle], `'${rule[1]}'`, `${vehicle}: the take-over car is the car the tour drives`);
  }
  // the Ente comes through the 1952 layer (A6), and the tour drives it too: duck -> ERA_CAR in ATTRACT_CARS
  assert.deepEqual(TAKEOVER.duck, ['era']);
  assert.equal(cars.duck, 'ERA_CAR');
  assert.equal(ERA_CAR, 'duck', 'the era car is the Ente');
});

test('TAKEOVER_LayerScenes_Duck1952EraAndCablecarFutureFoot', () => {
  const duck = ATTRACT_SCENES.find((s) => s.id === 'duck-1952');
  const cable = ATTRACT_SCENES.find((s) => s.id === 'cablecar-future');
  assert.deepEqual(takeoverFor(duck), { kind: 'era' });
  assert.equal(duck.layer, '1952', 'the Ente and the 1952 layer belong together');
  assert.deepEqual(takeoverFor(cable), { kind: 'foot' });
  assert.equal(cable.layer, 'future', 'the cable-car scene carries the future layer over');
  // no drivable vehicle: train, cable car, Plattform orbit, landscape and landmark scenes put the player on foot
  for (const scene of ATTRACT_SCENES) {
    if (['train', 'cablecar', 'none'].includes(scene.vehicle)) assert.deepEqual(takeoverFor(scene), { kind: 'foot' }, scene.id);
  }
});

test('takeoverFor_UnknownVehicle_Throws', () => {
  assert.throws(() => takeoverFor({ id: 'x', vehicle: 'ufo' }), /ufo/);
});

// ---------- when: the phase rule ----------

test('takeoverPhase_PlayOrOut_Now', () => {
  assert.equal(takeoverPhase('play', true), 'now');
  assert.equal(takeoverPhase('out', true), 'now');
});

test('takeoverPhase_DipPlaced_First', () => {
  assert.equal(takeoverPhase('dip', true), 'first');
});

test('takeoverPhase_DipNotPlacedOrNull', () => {
  assert.equal(takeoverPhase('dip', false), null);
  assert.equal(takeoverPhase('other', true), null);
  assert.equal(takeoverPhase(null, true), null);
});

// ---------- the gesture: two clicks, the free band only ----------

test('TAKEOVER_TAP_TwoClicksWithin350msAnd40px', () => {
  assert.deepEqual(TAKEOVER_TAP, { seconds: 0.35, radius: 40 });
});

test('tapStep_TwoFreeTapsWithinTimeAndRadius_FiresAndResets', () => {
  const first = tapStep(null, { t: 10, x: 100, y: 200, free: true });
  assert.equal(first.fired, false);
  assert.deepEqual(first.prev, { t: 10, x: 100, y: 200 });
  const second = tapStep(first.prev, { t: 10.34, x: 121, y: 231, free: true });   // 0.34 s and 37 px later
  assert.equal(second.fired, true);
  assert.equal(second.prev, null, 'the counter resets after firing');
});

test('tapStep_NonFreeTap_NeverFiresAndBreaksTheGesture', () => {
  const first = tapStep(null, { t: 10, x: 100, y: 200, free: true });
  const onButton = tapStep(first.prev, { t: 10.1, x: 110, y: 205, free: false });
  assert.equal(onButton.fired, false, 'a tap on a button never fires');
  assert.equal(onButton.prev, null, 'and it breaks the gesture: band then button starts nothing');
  const fromButton = tapStep(null, { t: 10, x: 100, y: 200, free: false });
  assert.equal(fromButton.fired, false);
  assert.equal(fromButton.prev, null, 'a first tap on the menu chrome counts nothing');
});

test('tapStep_SlowSecondTap_DoesNotFire', () => {
  const first = tapStep(null, { t: 10, x: 100, y: 200, free: true });
  const slow = tapStep(first.prev, { t: 10.36, x: 100, y: 200, free: true });   // 0.36 s later
  assert.equal(slow.fired, false);
  assert.deepEqual(slow.prev, { t: 10.36, x: 100, y: 200 }, 'the slow tap is the new first tap');
});

test('tapStep_TwoFarTaps_DoNotFire', () => {
  const first = tapStep(null, { t: 10, x: 100, y: 200, free: true });
  const far = tapStep(first.prev, { t: 10.1, x: 150, y: 240, free: true });   // 64 px away
  assert.equal(far.fired, false);
  assert.deepEqual(far.prev, { t: 10.1, x: 150, y: 240 });
});

test('tapStep_AfterFiring_ThirdTapAloneDoesNotFire', () => {
  let r = tapStep(null, { t: 10, x: 100, y: 200, free: true });
  r = tapStep(r.prev, { t: 10.1, x: 100, y: 200, free: true });
  assert.equal(r.fired, true);
  const third = tapStep(r.prev, { t: 10.2, x: 100, y: 200, free: true });
  assert.equal(third.fired, false, 'no stale first tap survives the fire');
});

// ---------- the tour's momentary speed ----------

// a 10 m/s straight line on [0, 10] s, clamped at both ends like poseAlong clamps at the track duration
const LINE = (t) => ({ x: 10 * Math.min(Math.max(t, 0), 10), y: 0, z: 0 });

test('speedAt_StraightLineAt10mPerS_IsTen', () => {
  assert.ok(Math.abs(speedAt(LINE, 5) - 10) < 1e-9, `${speedAt(LINE, 5)}`);
  assert.ok(Math.abs(speedAt(LINE, 0) - 10) < 1e-9);
});

test('speedAt_TrackEnd_UsesTheBackwardDifferenceAndIsNeverNaN', () => {
  const at = speedAt(LINE, 10);
  assert.ok(Number.isFinite(at), `${at}`);
  assert.ok(Math.abs(at - 10) < 1e-9, `the track end still moves at its own speed: ${at}`);
  assert.ok(speedAt(LINE, 12) === 0, 'past the end the clamped track stands still, without a NaN');
});

// ---------- the plane take-over: the top speed of the clamp, measured here once (#2499 A11) ----------
// game.js clamps the taken plane's speed to the terminal speed of stepPlane at throttle 0.6 (BEAM.throttle):
// dv = 0 at throttle * accel = drag * v. The measurement below pins that number to the model.

const NO_INPUT = { throttle: 0, bank: 0, pitch: 0, rudder: 0 };

function settlesTo(cfg, v0) {
  let s = { x: 0, z: 0, y: 1000, th: 0, v: v0, vy: 0, pitch: 0, roll: 0, throttle: 0.6, ground: false, stalled: false };
  for (let i = 0; i < 600; i++) s = stepPlane(s, NO_INPUT, 0.1, 0, cfg);
  return s.v;
}

test('stepPlane_ThrottleZeroPointSix_SettlesAtTheTakeoverTop', () => {
  for (const [kind, { cfg }] of Object.entries(FLYERS)) {
    const terminal = settlesTo(cfg, cfg.vFull * 4);   // from far above: it falls to the terminal speed
    const level = 0.6 * cfg.accel / cfg.drag;         // the level-flight terminal speed game.js clamps to
    // hands off the plane trims nose up, so it settles a touch under the level-flight terminal speed -- never above it
    assert.ok(level - 2 < terminal && terminal <= level, `${kind}: settles at ${terminal}, the clamp is ${level}`);
    assert.ok(terminal > cfg.vFull, `${kind}: the takeover top ${terminal} is above vFull ${cfg.vFull}`);
  }
});

test('stepPlane_TakeOverStateHandsOff_NoStallForThreeSeconds', () => {
  for (const [kind, { cfg }] of Object.entries(FLYERS)) {
    const top = 0.6 * cfg.accel / cfg.drag;
    // the state game.js builds at the tour pose, spec item 7: the tour's speed clamped to [vFull, top],
    // pitch and roll clamped to the cfg, throttle 0.6, in the air -- here the worst case, vFull at pitchMax
    let s = { x: 0, z: 0, y: 1000, th: 0, v: Math.min(Math.max(120, cfg.vFull), top), vy: 0,
              pitch: cfg.pitchMax, roll: cfg.rollMax, throttle: 0.6, ground: false, stalled: false };
    assert.equal(s.v, top, `${kind}: a 120 m/s tour is clamped to the model's own top speed`);
    s = { ...s, v: cfg.vFull, pitch: cfg.pitchMax };
    for (let i = 0; i < 3 * 60; i++) {
      s = stepPlane(s, NO_INPUT, 1 / 60, 0, cfg);
      assert.equal(s.stalled, false, `${kind}: stalled at ${(i + 1) / 60} s with hands off`);
    }
    assert.ok(s.v > cfg.vStall, `${kind}: still above the stall after 3 s: ${s.v}`);
  }
});

// the helicopter rule, pinned the same way (A11): the taken heli's speed is clamped to HELI.top and there is no
// take-off climb, so hands off it holds its height instead of climbing away
import { HELI, stepHeli } from '../heli.js';

test('stepHeli_TakeOverState_ClampedToTopNoClimbWhileHandsOff', () => {
  let s = { x: 0, z: 0, y: 250, th: 0.4, v: Math.min(120, HELI.top), u: 0, vy: 0, pitch: 0, roll: 0, assist: null };
  assert.equal(s.v, HELI.top, `a 120 m/s tour heli is clamped to HELI.top: ${s.v}`);
  for (let i = 0; i < 3 * 60; i++) {
    s = stepHeli(s, { fwd: 0, yaw: 0, lift: 0, side: 0, nitro: 0 }, 1 / 60, 200, 220);
    assert.ok(Math.abs(s.y - 250) < 1, `the heli holds its height without the take-off assist: y ${s.y.toFixed(1)}`);
  }
  assert.ok(s.v < 1, `hands off the heli slows to a hover instead of racing away: ${s.v}`);
});
