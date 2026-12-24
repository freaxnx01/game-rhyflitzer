// #2071: the attract tour -- the scene list, the playback order and the scheduler. Pure module, so node --test imports it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTRACT_SCENES, ATTRACT_TIMING, ATTRACT_ON_ROAD, attractOrder, attractInit, attractStep, attractJump, SWIPE, swipeDir, rollAt, parkedTourVisible, snapToGround, shotAt, slipSmokeRate } from '../attract.js';
import { BOXER } from '../boxer.js';

const SCENE_IDS = ['coupe-drift', 'sisseln-car', 'postauto-thanks', 'planes-rhine', 'venom-action', 'heli-holzbruecke', 'train', 'cablecar-future', 'duck-1952', 'sportscar-country', 'plattform-orbit', 'boxer-nitro', 'tanker-suedspange', 'harvester-field', 'venom-valley', 'landscape-views', 'landmarks-sisseln', 'landmarks-industrie', 'landmarks-stein'];
const ctxOf = (ready, runnable = () => true) => ({ ready, runnable });
const stepOn = (state, dt, ctx) => attractStep(state, dt, ctx);

// one step per frame: run the scheduler until it hands back an action, so a test reads the next decision, not a null frame
function nextAction(state, ctx, dt = 0.1, frames = 400) {
  let at = state;
  for (let i = 0; i < frames; i++) {
    const got = stepOn(at, dt, ctx);
    at = got.state;
    if (got.action) return got;
  }
  throw new Error('the scheduler handed back no action');
}

test('ATTRACT_SCENES_EverySceneOfTheSpec_IdsLayersAndLengths', () => {
  assert.deepEqual(ATTRACT_SCENES.map((s) => s.id), SCENE_IDS);
  for (const s of ATTRACT_SCENES) {
    assert.ok(s.seconds >= ATTRACT_TIMING.sceneMin && s.seconds <= ATTRACT_TIMING.sceneMax, `${s.id}: ${s.seconds} s`);
    assert.ok(['modern', 'future', '1952'].includes(s.layer), `${s.id}: ${s.layer}`);
    assert.ok(typeof s.vehicle === 'string' && s.vehicle, `${s.id}: ${s.vehicle}`);
  }
  const thanks = ATTRACT_SCENES.find((s) => s.id === 'postauto-thanks');
  assert.equal(thanks.hook, 'thanks');
  assert.ok(thanks.seconds >= ATTRACT_TIMING.thanksSeconds + 1, `${thanks.seconds} s is too short for the rear display`);
  assert.deepEqual(ATTRACT_SCENES.filter((s) => s.layer === 'future').map((s) => s.id), ['cablecar-future']);
  assert.deepEqual(ATTRACT_SCENES.filter((s) => s.layer === '1952').map((s) => s.id), ['duck-1952']);
});

test('ATTRACT_SCENES_PlattformOrbit_NoVehicleModernEightSeconds', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'plattform-orbit');
  assert.ok(scene, 'no plattform-orbit scene');
  assert.equal(scene.vehicle, 'none');   // #2316: the platform is the subject, no vehicle
  assert.equal(scene.layer, 'modern');
  assert.equal(scene.seconds, 8);
  assert.equal(scene.hook, undefined);
});

test('ATTRACT_SCENES_HarvesterField_ModernSevenSeconds', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'harvester-field');
  assert.ok(scene, 'no harvester-field scene');
  assert.deepEqual([scene.vehicle, scene.layer, scene.seconds], ['harvester', 'modern', 7]);
});

// #2399: the Venom's second scene -- the low pass down the Eikerstrasse valley, with the cockpit cut
test('ATTRACT_SCENES_VenomValley_ModernTenSecondsAfterHarvester', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'venom-valley');
  assert.ok(scene, 'no venom-valley scene');
  assert.deepEqual([scene.vehicle, scene.layer, scene.seconds], ['venom', 'modern', 10]);
  assert.equal(scene.hook, undefined);
  assert.equal(ATTRACT_SCENES[ATTRACT_SCENES.indexOf(scene) - 1].id, 'harvester-field');   // A4: after harvester-field, not next to venom-action
  assert.ok(ATTRACT_SCENES.findIndex((s) => s.id === 'venom-action') < ATTRACT_SCENES.indexOf(scene), 'after venom-action');
  assert.ok(!ATTRACT_ON_ROAD.has('venom'), 'the jet keeps its authored pose, it is not snapped to the road');
});

// #2440: the landscape scene -- the country the tour drives through, seen from three points, no vehicle at all
test('ATTRACT_SCENES_LandscapeViews_ModernFifteenSecondsNoVehicle', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'landscape-views');
  assert.ok(scene, 'no landscape-views scene');
  assert.equal(scene.vehicle, 'none');   // #2440: the landscape is the subject, no vehicle
  assert.equal(scene.layer, 'modern');
  assert.equal(scene.seconds, 15);
  assert.equal(scene.hook, undefined);
  // A9: appended at the end of the modern block, so the known scenes play before it; whatever a parallel issue
  // appends behind it stays behind it, so only the group membership holds then.
  const modern = ATTRACT_SCENES.filter((s) => s.layer === 'modern');
  assert.ok(modern.includes(scene), 'it plays in the modern group');
  for (const id of ['harvester-field', 'venom-valley']) assert.ok(modern.findIndex((s) => s.id === id) < modern.indexOf(scene), `${id} plays before it`);
});

// #2429: the landmark scenes -- camera-only glides around the buildings we modelled ourselves, one orbit per
// building, hard cut to hard cut; no vehicle, no hook, the modern layer (the Stein churches, the LANDI-Turm and
// the Wasserturm are gone in 1952).
test('ATTRACT_SCENES_LandmarkScenes_NoVehicleModernWithTheirSeconds', () => {
  const wanted = [['landmarks-sisseln', 9], ['landmarks-industrie', 13.5], ['landmarks-stein', 14.5]];
  const at = wanted.map(([id]) => ATTRACT_SCENES.findIndex((s) => s.id === id));
  for (const [i, [id, seconds]] of wanted.entries()) {
    assert.ok(at[i] !== -1, `no ${id} scene`);
    const scene = ATTRACT_SCENES[at[i]];
    assert.deepEqual({ vehicle: scene.vehicle, layer: scene.layer, seconds: scene.seconds },
                     { vehicle: 'none', layer: 'modern', seconds }, id);
    assert.equal(scene.hook, undefined, `${id} asks for no hook`);
  }
  // the three play one after another, in this order, behind the scenes that landed before them (#2399, #2440)
  assert.deepEqual(ATTRACT_SCENES.slice(at[0], at[0] + 3).map((s) => s.id), wanted.map(([id]) => id), 'one block, in this order');
  assert.ok(at[0] > ATTRACT_SCENES.findIndex((s) => s.id === 'harvester-field'), 'the block sits behind harvester-field');
});

test('attractOrder_ModernFutureThen1952_ThreeLayerChangesPerLoop', () => {
  const order = attractOrder(ATTRACT_SCENES);
  assert.deepEqual(order.map((s) => s.id).sort(), [...SCENE_IDS].sort());
  const layers = order.map((s) => s.layer);
  assert.deepEqual([...new Set(layers)], ['modern', 'future', '1952']);
  let changes = 0;
  for (let i = 0; i < layers.length; i++) if (layers[i] !== layers[(i + 1) % layers.length]) changes++;   // around the loop, the wrap back to the first scene included
  assert.equal(changes, 3);
  const modern = order.filter((s) => s.layer === 'modern').map((s) => s.id);
  assert.deepEqual(modern, ATTRACT_SCENES.filter((s) => s.layer === 'modern').map((s) => s.id));   // the list order holds inside a group
});

test('attractInit_FreshState_DipOnTheFirstSceneOfTheOrder', () => {
  const state = attractInit(ATTRACT_SCENES);
  assert.deepEqual(state.order.map((s) => s.id), attractOrder(ATTRACT_SCENES).map((s) => s.id));
  assert.equal(state.index, 0);
  assert.equal(state.phase, 'dip');
  assert.equal(state.t, 0);
  assert.equal(state.skipped.size, 0);
});

test('attractStep_DipStart_PlacesTheNextScene', () => {
  const got = stepOn(attractInit(ATTRACT_SCENES), 0.016, ctxOf(false));
  assert.equal(got.action.type, 'place');
  assert.equal(got.action.scene.id, attractOrder(ATTRACT_SCENES)[0].id);
  assert.equal(got.state.phase, 'dip');
});

test('attractStep_ShortDipOrNotReady_NoPlayYet', () => {
  const placed = stepOn(attractInit(ATTRACT_SCENES), 0, ctxOf(true)).state;
  const early = stepOn(placed, 0.4, ctxOf(true));
  assert.equal(early.action, null);
  assert.equal(early.state.phase, 'dip');
  const notReady = stepOn(early.state, 0.6, ctxOf(false));           // past minDip, but the scene is not placed yet
  assert.equal(notReady.action, null);
  assert.equal(notReady.state.phase, 'dip');
});

test('attractStep_ReadyAfterMinDip_PlaysTheScene', () => {
  const placed = stepOn(attractInit(ATTRACT_SCENES), 0, ctxOf(true)).state;
  const played = stepOn(placed, ATTRACT_TIMING.minDip + 0.1, ctxOf(true));
  assert.equal(played.action.type, 'play');
  assert.equal(played.action.scene.id, placed.order[0].id);
  assert.equal(played.state.phase, 'play');
  assert.equal(played.state.t, 0);
});

test('attractStep_SceneNotRunnable_SkipsItAndPlacesTheNextInTheSameDip', () => {
  const ctx = ctxOf(true, (scene) => scene.id !== 'planes-rhine');
  let state = attractInit(ATTRACT_SCENES);
  const order = state.order.map((s) => s.id);
  const planes = order.indexOf('planes-rhine');
  state = { ...state, index: planes };
  const skip = stepOn(state, 0, ctx);
  assert.deepEqual([skip.action.type, skip.action.scene.id], ['skip', 'planes-rhine']);
  assert.equal(skip.state.phase, 'dip');
  assert.ok(skip.state.skipped.has('planes-rhine'));
  const place = stepOn(skip.state, 0, ctx);
  assert.deepEqual([place.action.type, place.action.scene.id], ['place', order[planes + 1]]);
});

test('attractStep_SkippedScene_TriedAgainInTheNextLoop', () => {
  let missing = true;
  const ctx = { ready: true, runnable: (scene) => scene.id !== 'planes-rhine' || !missing };
  let state = attractInit(ATTRACT_SCENES);
  const seen = [];
  const plays = () => seen.filter((s) => s.startsWith('play:')).length;
  while (plays() < state.order.length * 2 - 1) {
    const got = nextAction(state, ctx);
    state = got.state;
    if (got.action.type !== 'place') seen.push(`${got.action.type}:${got.action.scene.id}`);
    if (got.action.type === 'play' && got.action.scene.id === 'duck-1952') missing = false;   // the glTF arrives while the first loop ends
  }
  const firstLoop = seen.slice(0, seen.indexOf('play:duck-1952') + 1);
  assert.ok(firstLoop.includes('skip:planes-rhine'), firstLoop);                       // loop 1: the scene cannot run
  assert.ok(!firstLoop.includes('play:planes-rhine'), firstLoop);
  assert.ok(seen.includes('play:planes-rhine'), seen);                                 // loop 2: asked again and played
  assert.equal(seen.filter((s) => s === 'skip:planes-rhine').length, 1, seen);
});

test('attractStep_SkippedSceneTurnsRunnable_PlaysNextThenTheLoopGoesOn', () => {
  // the coupé opens the tour, but its glTF is often still loading then: skipped, it used to wait a whole loop (~2 min)
  let loading = true;
  const ctx = { ready: true, runnable: (scene) => scene.id !== 'coupe-drift' || !loading };
  let state = attractInit(ATTRACT_SCENES);
  const plays = [];
  while (plays.length < 5) {
    const got = nextAction(state, ctx);
    state = got.state;
    if (got.action.type === 'play') plays.push(got.action.scene.id);
    if (got.action.type === 'play' && got.action.scene.id === 'postauto-thanks') loading = false;   // the model lands during scene 3
  }
  const order = state.order.map((s) => s.id);
  assert.deepEqual(plays, [order[1], order[2], 'coupe-drift', order[3], order[4]]);
  assert.ok(!state.skipped.has('coupe-drift'), 'played, so no longer owed');
});

test('attractStep_SceneOver_WrapsToTheFirstSceneOfTheOrder', () => {
  const ctx = ctxOf(true);
  let state = attractInit(ATTRACT_SCENES);
  const ids = [];
  for (let i = 0; i < state.order.length + 1; i++) {
    const place = nextAction(state, ctx);
    const play = nextAction(place.state, ctx);
    assert.equal(play.action.type, 'play');
    ids.push(play.action.scene.id);
    state = play.state;
    let over = stepOn(state, play.action.scene.seconds + 0.1, ctx);   // the scene runs out
    assert.equal(over.state.phase, 'dip');
    state = over.state;
  }
  assert.deepEqual(ids.slice(0, -1), state.order.map((s) => s.id));
  assert.equal(ids[ids.length - 1], state.order[0].id);
});

test('attractStep_SceneRunning_StaysInPlayUntilItsSecondsAreUp', () => {
  const ctx = ctxOf(true);
  let state = nextAction(nextAction(attractInit(ATTRACT_SCENES), ctx).state, ctx).state;
  const seconds = state.order[0].seconds;
  const mid = stepOn(state, seconds - 1, ctx);
  assert.equal(mid.action, null);
  assert.equal(mid.state.phase, 'play');
  assert.equal(mid.state.index, 0);
});

test('attractStep_SceneRunning_StaysInPlayUntilTheFadeOutStarts', () => {
  const ctx = ctxOf(true);
  let state = nextAction(nextAction(attractInit(ATTRACT_SCENES), ctx).state, ctx).state;
  const seconds = state.order[0].seconds;
  const stillPlaying = stepOn(state, seconds - ATTRACT_TIMING.fadeOut - 0.1, ctx);
  assert.equal(stillPlaying.action, null);
  assert.equal(stillPlaying.state.phase, 'play');
});

test('attractStep_SceneTail_EntersOutPhaseForTheFadeOut', () => {
  const ctx = ctxOf(true);
  let state = nextAction(nextAction(attractInit(ATTRACT_SCENES), ctx).state, ctx).state;
  const seconds = state.order[0].seconds, index = state.index;
  const at = seconds - ATTRACT_TIMING.fadeOut + 0.05;
  const out = stepOn(state, at, ctx);
  assert.equal(out.action, null);
  assert.equal(out.state.phase, 'out');
  assert.equal(out.state.index, index);
  assert.ok(Math.abs(out.state.t - at) < 1e-9, out.state.t);
});

test('attractStep_OutPhase_DipAfterTheSceneSeconds', () => {
  const ctx = ctxOf(true);
  let state = nextAction(nextAction(attractInit(ATTRACT_SCENES), ctx).state, ctx).state;
  const seconds = state.order[0].seconds, index = state.index, orderLength = state.order.length;
  const out = stepOn(state, seconds - ATTRACT_TIMING.fadeOut + 0.05, ctx);
  const over = stepOn(out.state, ATTRACT_TIMING.fadeOut + 0.1, ctx);
  assert.equal(over.state.phase, 'dip');
  assert.equal(over.state.t, 0);
  assert.equal(over.state.placed, false);
  assert.equal(over.state.index, (index + 1) % orderLength);
});

// ---------- stepping through the Intro scenes (#2604) ----------

test('attractJump_Next_MovesToTheNextRunnableSceneInADip', () => {
  const state = attractInit(ATTRACT_SCENES);
  const jumped = attractJump(state, 1, () => true);
  assert.equal(jumped.index, 1);
  assert.equal(jumped.phase, 'dip');   // A5: the same state change attractGo makes, so the dip, placement and take-over rules need no change
  assert.equal(jumped.t, 0);
  assert.equal(jumped.placed, false);
  assert.equal(jumped.resume, undefined);
  assert.deepEqual(jumped.order, state.order);
  assert.equal(jumped.skipped.size, 0);
});

test('attractJump_Previous_WrapsFromIndexZeroToTheLast', () => {
  const state = attractInit(ATTRACT_SCENES);
  const jumped = attractJump(state, -1, () => true);
  assert.equal(jumped.index, state.order.length - 1);
  assert.equal(jumped.phase, 'dip');
  assert.equal(jumped.t, 0);
  assert.equal(jumped.placed, false);
});

test('attractJump_Next_WrapsFromTheLastToIndexZeroAndClearsSkipped', () => {
  let state = attractInit(ATTRACT_SCENES);
  state = { ...state, index: state.order.length - 1, skipped: new Set(['planes-rhine', 'train']) };
  const jumped = attractJump(state, 1, () => true);
  assert.equal(jumped.index, 0);
  assert.equal(jumped.skipped.size, 0, 'a new loop asks the skipped scenes again, as advance does');
});

test('attractJump_UnrunnableNeighbour_IsPassedOverInTheDirection', () => {
  const state = attractInit(ATTRACT_SCENES);
  const runnable = (scene) => scene.id !== state.order[1].id;   // the model of scene 2 is still loading
  const next = attractJump(state, 1, runnable);
  assert.equal(next.index, 2);
  assert.ok(!next.skipped.has(state.order[1].id), 'a scene passed over is not marked skipped');
  const back = attractJump(next, -1, runnable);
  assert.equal(back.index, 0, 'stepping back passes over the same scene in the other direction');
});

test('attractJump_NoOtherRunnableScene_ReturnsTheSameState', () => {
  const state = { ...attractInit(ATTRACT_SCENES), skipped: new Set(['train']) };
  const onlyCurrent = (scene) => scene.id === state.order[0].id;
  assert.deepEqual(attractJump(state, 1, onlyCurrent), state);
  assert.deepEqual(attractJump(state, -1, onlyCurrent), state);
});

test('attractJump_ResumePending_IsDropped', () => {
  const state = { ...attractInit(ATTRACT_SCENES), resume: 3 };
  const jumped = attractJump(state, -1, () => true);
  assert.equal(jumped.resume, undefined, 'a jump drops the catch-up debt');
  assert.equal(jumped.index, state.order.length - 1);
});

test('attractJump_Target_LeavesSkipped', () => {
  const ids = attractOrder(ATTRACT_SCENES).map((s) => s.id);
  const state = { ...attractInit(ATTRACT_SCENES), skipped: new Set([ids[1], ids[3]]) };
  const jumped = attractJump(state, 1, () => true);
  assert.equal(jumped.index, 1);
  assert.ok(!jumped.skipped.has(ids[1]), 'the target leaves skipped');
  assert.ok(jumped.skipped.has(ids[3]), 'the rest of the debt stays');
});

test('swipeDir_LeftSwipe_IsNext', () => {
  assert.equal(swipeDir({ x: 300, y: 400, t: 1 }, { x: 180, y: 405, t: 1.3 }), 1);   // A3: a swipe to the left is next, as in a gallery
  assert.equal(swipeDir({ x: 300, y: 400, t: 1 }, { x: 300 - SWIPE.minPx, y: 400, t: 1.3 }), 1);   // exactly the minimum counts
});

test('swipeDir_RightSwipe_IsPrevious', () => {
  assert.equal(swipeDir({ x: 180, y: 400, t: 1 }, { x: 320, y: 390, t: 1.5 }), -1);
  assert.equal(swipeDir({ x: 0, y: 0, t: 0 }, { x: SWIPE.minPx, y: 0, t: 0.5 }), -1);
});

test('swipeDir_TooShortTooSteepTooSlow_IsZero', () => {
  assert.equal(swipeDir({ x: 0, y: 0, t: 0 }, { x: -SWIPE.minPx + 1, y: 0, t: 0.3 }), 0);   // too short
  assert.equal(swipeDir({ x: 0, y: 0, t: 0 }, { x: -100, y: -80, t: 0.3 }), 0);            // too steep: |dx| < 2 |dy|
  assert.equal(swipeDir({ x: 0, y: 0, t: 0 }, { x: -100, y: 0, t: SWIPE.maxSeconds + 0.1 }), 0);   // too slow
  assert.equal(swipeDir({ x: 0, y: 0, t: 0 }, { x: 0, y: 100, t: 0.3 }), 0);                // a vertical drag is no step
  assert.equal(swipeDir({ x: 0, y: 0, t: 0 }, { x: 100, y: -50, t: 0.3 }), -1);              // the steepness boundary passes
  assert.equal(swipeDir({ x: 0, y: 0, t: 0 }, { x: -100, y: 0, t: SWIPE.maxSeconds }), 1);   // the time boundary passes
});

test('ATTRACT_TIMING_FadeOut_MatchesTheDipCss', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const rule = html.match(/#attractdip\.on\s*\{[^}]*\}/);
  assert.ok(rule, 'no #attractdip.on rule found');
  const transition = rule[0].match(/transition:\s*opacity\s*([\d.]+)s/);
  assert.ok(transition, `no opacity transition duration in: ${rule[0]}`);
  assert.equal(Number(transition[1]), ATTRACT_TIMING.fadeOut);
});

test('rollAt_NoKeys_IsZero', () => {
  assert.equal(rollAt(null, 3), 0);
  assert.equal(rollAt([], 3), 0);
});

test('rollAt_BeforeFirstAndAfterLastKey_HoldsThatKey', () => {
  const keys = [[1, 0], [2, 40]];
  assert.equal(rollAt(keys, 0), 0);
  assert.ok(Math.abs(rollAt(keys, 9) - 40 * Math.PI / 180) < 1e-9);
});

test('rollAt_BetweenKeys_EasesAndHitsTheMiddle', () => {
  const keys = [[0, 0], [2, 40]];
  assert.ok(Math.abs(rollAt(keys, 1) - 20 * Math.PI / 180) < 1e-9);   // smoothstep is 0.5 in the middle
  assert.ok(rollAt(keys, 0.2) < 0.1 * 40 * Math.PI / 180 + 1e-9);     // eased: slow start
});

test('rollAt_SignChange_PassesThroughZero', () => {
  const keys = [[0, 40], [1, -40]];
  assert.ok(Math.abs(rollAt(keys, 0.5)) < 1e-9);
});

test('parkedTourVisible_BuiltCloneOrBorrowedOnGround_StrictFalse', () => {
  // #2253: three.js skips a node only when visible === false -- undefined is drawn
  assert.equal(parkedTourVisible(undefined, false), false);
  assert.equal(parkedTourVisible(undefined, true), false);
  assert.equal(parkedTourVisible(true, false), false);
});

test('parkedTourVisible_BorrowedWhileFlying_True', () => {
  assert.equal(parkedTourVisible(true, true), true);
});

// ---------- the tour cars stand on the road (#2251) ----------

test('ATTRACT_ON_ROAD_ExactlyTheGroundSnappedKinds', () => {
  assert.deepEqual([...ATTRACT_ON_ROAD].sort(), ['boxer', 'car', 'coupe', 'duck', 'harvester', 'postauto', 'sportscar', 'tanker']);   // #2319 Boxer, #2318 tanker, #2317 harvester, #2393 coupé
  assert.ok(ATTRACT_ON_ROAD.has('tanker'), 'the tanker drives on the road, so its pose is snapped to it');
  assert.ok(ATTRACT_ON_ROAD.has('coupe'), 'the coupé drifts on the road, so its pose is snapped to it');
});

test('snapToGround_FlatGround_SnapsYAndLevelsPitch', () => {
  const p = snapToGround({ x: 5, y: 13, z: 7, yaw: 0, pitch: 0.3 }, () => 10.8);
  assert.equal(p.y, 10.8);
  assert.equal(p.pitch, 0);
  assert.deepEqual([p.x, p.z, p.yaw], [5, 7, 0]);   // the authored place and heading are untouched
});

test('snapToGround_RisingAlongHeading_NoseUpByTheBodyRule', () => {
  // 0.1 m rise per metre along +x, heading east (yaw 0)
  const p = snapToGround({ x: 0, y: 5, z: 0, yaw: 0, pitch: 0 }, (x) => 10 + 0.1 * x);
  assert.ok(Math.abs(p.y - 10) < 1e-9);
  assert.ok(Math.abs(p.pitch - Math.atan(0.1) * 0.8) < 1e-9);
});

test('snapToGround_KerbStepOverOneMetreAhead_IgnoredLikeThePlayerCar', () => {
  const p = snapToGround({ x: 0, y: 5, z: 0, yaw: 0, pitch: 0 }, (x) => (x > 1 ? 14 : 10));
  assert.equal(p.y, 10);
  assert.equal(p.pitch, 0);
});

test('snapToGround_PassesTheAuthoredYAsTheDeckHintAndTheSnappedYForTheNeighbours', () => {
  const hints = [];
  snapToGround({ x: 0, y: 11.8, z: 0, yaw: 0, pitch: 0 }, (x, z, y) => { hints.push(y); return 11; });
  assert.equal(hints[0], 11.8);
  assert.deepEqual(hints.slice(1), [11, 11]);
});

// ---------- the coupé drift scene: shots and slip (#2393) ----------

test('ATTRACT_SCENES_CoupeDrift_FirstModernFifteenSeconds', () => {
  assert.deepEqual(ATTRACT_SCENES[0], { id: 'coupe-drift', vehicle: 'coupe', layer: 'modern', seconds: 15 });
  assert.equal(attractOrder(ATTRACT_SCENES)[0].id, 'coupe-drift');   // it opens the tour, before the planes and the Venom
  assert.ok(ATTRACT_TIMING.sceneMax >= 15, `sceneMax ${ATTRACT_TIMING.sceneMax} s cannot hold the 15 s scene`);
});

test('shotAt_Boundaries_PicksTheShotAndLocalTime', () => {
  const shots = [{ seconds: 3.5 }, { seconds: 3.5 }, { seconds: 5 }, { seconds: 3 }];
  assert.deepEqual(shotAt(shots, 0), { index: 0, local: 0 });
  assert.deepEqual(shotAt(shots, 3.49), { index: 0, local: 3.49 });
  assert.deepEqual(shotAt(shots, 3.5), { index: 1, local: 0 });   // the hard cut: shot 2 starts exactly at its second
  assert.equal(shotAt(shots, 7).index, 2);
  const late = shotAt(shots, 14.9);
  assert.equal(late.index, 3);
  assert.ok(Math.abs(late.local - 2.9) < 1e-9, `${late.local} s into the last shot`);
  assert.deepEqual(shotAt(shots, 20), { index: 3, local: 8 });   // past the scene the last shot holds
});

test('slipSmokeRate_BelowTenDegrees_IsZero', () => {
  for (const deg of [0, 5, 9.9, 10, -7]) assert.equal(slipSmokeRate(deg * Math.PI / 180), 0, `${deg} deg slips, nothing smokes`);
});

test('slipSmokeRate_AtFortyDegrees_IsTheMaximum', () => {
  assert.equal(slipSmokeRate(40 * Math.PI / 180), 24);   // the most: 24 puffs/s fit the smoke pool
  assert.equal(slipSmokeRate(-40 * Math.PI / 180), 24);  // the sign of the slip does not matter
  assert.equal(slipSmokeRate(2 * Math.PI), 24);           // and past 40 degrees it stays at the most
  const at40 = slipSmokeRate(40 * Math.PI / 180);
  let previous = 0;
  for (let deg = 10.5; deg <= 40; deg += 0.5) {
    const rate = slipSmokeRate(deg * Math.PI / 180);
    assert.ok(rate >= previous && rate <= 24, `${deg} deg: ${rate} puffs/s`);
    previous = rate;
  }
  assert.equal(previous, at40);   // monotone up to the maximum
});

// ---------- the tracks of data/attract-hochrhein.json (#2071) ----------
import { readFileSync } from 'node:fs';
import { parseCamPath, buildTrack, sampleTrack } from '../campath.js';
import { decodeMmh2 } from '../mmh2.js';

const TRACKS = JSON.parse(readFileSync(new URL('../data/attract-hochrhein.json', import.meta.url), 'utf8'));
// #2399: a camera may also be the cockpit view -- { "cockpit": true } is no path of its own, like a follow rule
const pathsOf = (entry) => ['vehicle', 'vehicle2', 'camera'].map((k) => [k, entry[k]]).filter(([, p]) => p && !p.follow && !p.cockpit);
// #2393: an entry with `shots` plays its hard-cut shots one after another -- each shot is a little scene of its own
// (its own vehicle path, camera and seconds). The track tests read an entry shot by shot; an entry without shots is
// its own one shot.
const unitsOf = (entry) => (entry.shots?.length ? entry.shots : [entry]);

test('attractTracks_File_IsTheHochrheinTrackSetOfTheSceneList', () => {
  assert.equal(TRACKS.format, 'rhyflitzer-attract');
  assert.equal(TRACKS.version, 1);
  assert.equal(TRACKS.region, 'hochrhein');
  assert.deepEqual(Object.keys(TRACKS.scenes).sort(), [...SCENE_IDS].sort());
});

test('attractTracks_EveryScene_HasACameraAndParsesAsACamPath', () => {
  for (const scene of ATTRACT_SCENES) {
    const entry = TRACKS.scenes[scene.id];
    const followsCabin = scene.vehicle === 'cablecar';   // the cable car scene follows one of the line's own cabins: a follow rule and no path of its own
    for (const [i, unit] of unitsOf(entry).entries()) {
      const what = entry.shots ? ` shot ${i + 1}` : '';
      assert.ok(unit.camera, `${scene.id}${what}: no camera`);
      const paths = pathsOf(unit);
      assert.ok(paths.length >= 1 || followsCabin, `${scene.id}${what}: no campath at all`);
      for (const [key, raw] of paths) {
        const read = parseCamPath(raw);
        assert.ok(read.path, `${scene.id}${what}.${key}: ${read.error}`);
        assert.equal(read.path.region, 'hochrhein', `${scene.id}${what}.${key}`);
      }
      if (unit.camera.follow) {
        assert.ok(unit.vehicle || followsCabin, `${scene.id}${what}: a follow camera needs a vehicle to follow`);
        for (const key of ['back', 'up', 'side', 'look']) assert.equal(typeof unit.camera.follow[key], 'number', `${scene.id}${what}.follow.${key}`);
      }
    }
  }
});

test('attractTracks_EveryTrack_LastsTheScenesOwnSeconds', () => {
  for (const scene of ATTRACT_SCENES) {
    const entry = TRACKS.scenes[scene.id];
    if (entry.shots) {
      // #2393: a shot's own track lasts the shot's own seconds -- the hard cuts are the scene's, the motion is the shot's.
      // #2440: a shot without a vehicle (the drone views) is measured by its camera path instead.
      for (const [i, shot] of entry.shots.entries()) {
        const track = buildTrack(parseCamPath(shot.vehicle ?? shot.camera).path);
        assert.ok(Math.abs(track.duration - shot.seconds) <= 0.01, `${scene.id} shot ${i + 1}: ${track.duration} s, the shot lasts ${shot.seconds} s`);
      }
      continue;
    }
    for (const [key, raw] of pathsOf(entry)) {
      const track = buildTrack(parseCamPath(raw).path);
      assert.ok(track.duration >= ATTRACT_TIMING.sceneMin && track.duration <= ATTRACT_TIMING.sceneMax, `${scene.id}.${key}: ${track.duration} s`);
      // #2319: the Boxer runs its straight at a fixed 95 m/s, so its track is a touch longer than the scene and the
      // car never slows down; every other track still matches its scene's seconds.
      const slack = scene.id === 'boxer-nitro' ? 0.45 : 0.01;
      assert.ok(Math.abs(track.duration - scene.seconds) <= slack, `${scene.id}.${key}: ${track.duration} s, the scene lasts ${scene.seconds} s`);
    }
  }
});

test('attractTracks_GroundVehicles_KeepAPlausibleSpeed', () => {
  const topSpeed = { car: 25, postauto: 20, duck: 20, sportscar: 35, train: 30, planes: 60, heli: 40, venom: 120, boxer: 95.5, tanker: 22, harvester: 11 };   // #2319: the Boxer's 95 m/s plus the arc table's float noise; tanker: 80 km/h, the limit for a truck with a trailer
  for (const scene of ATTRACT_SCENES) {
    const raw = TRACKS.scenes[scene.id].vehicle;
    if (!raw) continue;
    const track = buildTrack(parseCamPath(raw).path), metres = track.segs.reduce((sum, s) => sum + s.len, 0);
    assert.ok(metres / track.duration <= topSpeed[scene.vehicle], `${scene.id}: ${(metres / track.duration).toFixed(1)} m/s`);
    assert.ok(metres / track.duration >= 5, `${scene.id} barely moves: ${(metres / track.duration).toFixed(1)} m/s`);
  }
});

// ---------- the coupé drift tracks (#2393) ----------

const COUPE_DRIFT = () => TRACKS.scenes['coupe-drift'];

test('attractTracks_CoupeDrift_FourHardCutShotsSummingToTheScene', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'coupe-drift');
  const shots = COUPE_DRIFT().shots;
  assert.equal(shots.length, 4, 'the approach, the chase, the handbrake turn and the exit');
  assert.deepEqual(shots.map((s) => s.seconds), [3.5, 3.5, 5, 3]);
  assert.equal(shots.reduce((sum, s) => sum + s.seconds, 0), scene.seconds, 'the shot seconds add up to the scene');
  for (const shot of shots) assert.ok(shot.vehicle && shot.camera, 'every shot drives its own car in front of its own camera');
});

test('attractTracks_CoupeDrift_EveryShot_KeepsAPlausibleSpeed', () => {
  const floors = [5, 5, 2, 5];   // the handbrake shot brakes into the hairpin and crawls around the spin -- only the driving shots keep driving speed
  COUPE_DRIFT().shots.forEach((shot, i) => {
    const track = buildTrack(parseCamPath(shot.vehicle).path);
    const metres = track.segs.reduce((sum, s) => sum + s.len, 0);
    const speed = metres / track.duration;
    assert.ok(speed <= 35, `shot ${i + 1}: ${speed.toFixed(1)} m/s is too fast for a road`);
    assert.ok(speed >= floors[i], `shot ${i + 1}: ${speed.toFixed(1)} m/s barely moves`);
  });
});

test('attractTracks_CoupeDrift_HandbrakeTurn_ReachesTheSpinWithASmokeWindow', () => {
  const keys = COUPE_DRIFT().shots[2].slip;   // shot 3: the handbrake turn
  assert.ok(keys?.length >= 2, 'shot 3 carries slip keys');
  assert.ok(Math.max(...keys.map((k) => Math.abs(k[1]))) >= 150, 'the car turns past 150 degrees on the handbrake');
  let smoking = 0;
  for (let t = 0; t <= 5; t += 0.05) if (slipSmokeRate(rollAt(keys, t)) > 0) smoking++;
  assert.ok(smoking * 0.05 >= 1, `the tyres smoke for only ${(smoking * 0.05).toFixed(1)} s of the 5 s shot`);
});

const VENOM = () => TRACKS.scenes['venom-action'];

test('attractTracks_VenomAction_SideCameraThatAimsAtTheVehicle', () => {
  const entry = VENOM();
  assert.ok(!entry.camera.follow, 'a follow camera keeps the jet at one height in the picture');
  assert.equal(entry.camera.aim, 'vehicle');
  assert.ok(parseCamPath(entry.camera).path, 'the camera is a campath');
});

test('attractTracks_VenomAction_PitchRunsThroughAFullLoopWithoutAJump', () => {
  const track = buildTrack(parseCamPath(VENOM().vehicle).path);
  let previous = sampleTrack(track, 0).pitch, top = previous, lowest = Infinity;
  for (let t = 0.05; t <= track.duration + 1e-9; t += 0.05) {
    const at = sampleTrack(track, Math.min(t, track.duration));
    assert.ok(Math.abs(at.pitch - previous) < 20 * Math.PI / 180, `pitch jumps at ${t.toFixed(2)} s`);   // no wrap-around
    previous = at.pitch; top = Math.max(top, at.pitch);
    if (t > 1.8 && t < 4.8) lowest = Math.min(lowest, at.y);
  }
  assert.ok(top >= 2 * Math.PI - 0.1, `the loop turns the nose through ${(top * 180 / Math.PI).toFixed(0)} degrees only`);
  assert.ok(lowest >= 60, `the loop dips to y ${lowest.toFixed(1)}`);
});

test('attractTracks_VenomAction_LoopPeaksWellAboveTheApproach', () => {
  const track = buildTrack(parseCamPath(VENOM().vehicle).path);
  const ys = Array.from({ length: 161 }, (_, i) => sampleTrack(track, i * 0.05).y);
  assert.ok(Math.max(...ys) - ys[0] >= 80);
});

test('attractTracks_VenomAction_ManoeuvreIsOverBeforeTheFadeOut', () => {
  const keys = VENOM().roll, scene = ATTRACT_SCENES.find((s) => s.id === 'venom-action');
  const fade = ATTRACT_TIMING.fadeOut ?? 0.6;   // #2249 adds fadeOut; 0.6 s is its value
  assert.ok(keys.length >= 4, 'the wings rock more than once');
  assert.ok(keys[keys.length - 1][0] <= scene.seconds - fade, 'the last roll key is inside the fade-out');
  assert.equal(rollAt(keys, scene.seconds - fade), 0, 'the wings are level again when the fade starts');
  assert.ok(Math.max(...keys.map((k) => Math.abs(k[1]))) >= 15, 'big enough to see from the side');
  assert.ok(keys[0][0] >= 4.7, 'rocking starts after the loop (4.8 s)');
});

test('attractTracks_VenomAction_RollRocksSlowlyAndSmoothly', () => {
  const keys = VENOM().roll, deg = (t) => rollAt(keys, t) * 180 / Math.PI;
  let peak = 0, maxAngle = 0, signChanges = 0, last = 0;
  for (let t = 0; t < 8; t += 0.02) {
    peak = Math.max(peak, Math.abs(deg(t + 0.02) - deg(t)) / 0.02);
    maxAngle = Math.max(maxAngle, Math.abs(deg(t)));
    const s = Math.sign(Math.round(deg(t)));
    if (s && last && s !== last) signChanges++;
    if (s) last = s;
  }
  assert.ok(peak <= 60, `peak ${peak.toFixed(0)} deg/s is too hectic`);
  assert.ok(maxAngle >= 15 && maxAngle <= 25, `max ${maxAngle.toFixed(1)} deg`);
  assert.ok(signChanges >= 1, 'the wings swing to both sides');
  for (let i = 2; i < keys.length - 1; i++) assert.ok(keys[i][0] - keys[i - 1][0] >= 1.2, `swing ${i} is faster than 1.2 s`);
  assert.equal(deg(7.4), 0);
});

test('attractTracks_VenomAction_CameraStaysCloseToTheJet', () => {
  const jet = buildTrack(parseCamPath(VENOM().vehicle).path), eye = buildTrack(parseCamPath(VENOM().camera).path);
  for (let t = 0; t <= 8; t += 0.05) {
    const a = sampleTrack(jet, t), b = sampleTrack(eye, t);
    const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    assert.ok(d >= 25 && d <= 62, `${t.toFixed(2)} s: ${d.toFixed(0)} m from the jet`);
  }
});

// ---------- the Venom's valley pass, three hard-cut shots (#2399) ----------

const VENOM_VALLEY = () => TRACKS.scenes['venom-valley'];

test('attractTracks_VenomValley_ThreeShotsSummingToTheScene', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'venom-valley');
  const shots = VENOM_VALLEY().shots;
  assert.equal(shots.length, 3, 'the roadside fly-by, the cockpit and the chase out of the valley');
  assert.deepEqual(shots.map((s) => s.seconds), [3, 4, 3]);
  assert.equal(shots.reduce((sum, s) => sum + s.seconds, 0), scene.seconds, 'the shot seconds add up to the scene');
  assert.deepEqual(shots[1].camera, { cockpit: true }, 'shot 2 is the cockpit view, no path of its own');
  for (const key of ['back', 'up', 'side', 'look']) assert.equal(typeof shots[2].camera.follow[key], 'number', `shot 3 chases on the follow rule's ${key}`);
  shots.forEach((shot, i) => {
    const track = buildTrack(parseCamPath(shot.vehicle).path);
    assert.ok(Math.abs(track.duration - shot.seconds) <= 0.01, `shot ${i + 1}: ${track.duration} s, the shot lasts ${shot.seconds} s`);
    const metres = track.segs.reduce((sum, s) => sum + s.len, 0), speed = metres / track.duration;
    assert.ok(speed >= 40 && speed <= 120, `shot ${i + 1}: ${speed.toFixed(1)} m/s is no low pass`);
  });
});

test('attractTracks_VenomValley_JetIsContinuousAcrossTheCuts', () => {
  const shots = VENOM_VALLEY().shots;
  for (let i = 0; i < shots.length - 1; i++) {
    const a = buildTrack(parseCamPath(shots[i].vehicle).path), b = buildTrack(parseCamPath(shots[i + 1].vehicle).path);
    const end = sampleTrack(a, a.duration), start = sampleTrack(b, 0);
    assert.ok(Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z) <= 3, `the cut after shot ${i + 1} moves the jet ${Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z).toFixed(2)} m`);
    const rollGap = Math.abs((shots[i].roll.at(-1) ?? [0, 0])[1] - (shots[i + 1].roll?.[0] ?? [0, (shots[i].roll.at(-1) ?? [0, 0])[1]])[1]);
    assert.ok(rollGap <= 6, `the wings jump ${rollGap.toFixed(1)} degrees at the cut after shot ${i + 1}`);
  }
  for (const [i, shot] of shots.entries()) for (const [t, deg] of shot.roll ?? [])
    assert.ok(Math.abs(deg) <= 65, `shot ${i + 1} banks to ${deg.toFixed(1)} degrees at ${t} s, past the 65 the track allows`);
});

test('attractTracks_EveryScene_ShowsOneAircraftAtMost', () => {
  for (const scene of ATTRACT_SCENES) assert.equal(TRACKS.scenes[scene.id].vehicle2, undefined, `${scene.id} has a second vehicle`);
  assert.equal(ATTRACT_SCENES.find((s) => s.id === 'planes-rhine').vehicle, 'planes');
  assert.equal(TRACKS.scenes['planes-rhine'].roll, undefined, 'the Cub does not rock');
  assert.equal(ATTRACT_SCENES.filter((s) => ['planes', 'venom', 'heli'].includes(s.vehicle)).length, 4);   // #2399: the second Venom scene makes four aircraft scenes
});

// ---------- the Plattform Sisslerfeld orbit (#2316) ----------
// The tower stands at (304.8, 427.1); the ground there was measured once in the browser (window.__mm.ground) as G.
const PLATTFORM = { x: 304.8, z: 427.1, ground: 20.5 };
const angleOf = (p) => Math.atan2(p.z - PLATTFORM.z, p.x - PLATTFORM.x) * 180 / Math.PI;   // seen from the tower, [-180, 180]
const shortTurn = (deg) => ((deg % 360) + 540) % 360 - 180;

test('attractTracks_PlattformOrbit_HalfOrbitAroundTheTowerWithoutVehicle', () => {
  const entry = TRACKS.scenes['plattform-orbit'];
  assert.ok(entry, 'no plattform-orbit entry');
  assert.ok(entry.camera, 'no camera');
  assert.equal(entry.vehicle, undefined, 'the platform is the subject, no vehicle');
  const read = parseCamPath(entry.camera);
  assert.ok(read.path, read.error);
  const track = buildTrack(read.path), points = read.path.points;
  assert.equal(points.length, 7, 'seven waypoints, 30 degrees apart');
  for (const p of points) {
    const d = Math.hypot(p.x - PLATTFORM.x, p.z - PLATTFORM.z);
    assert.ok(Math.abs(d - 16) <= 0.5, `${d.toFixed(2)} m from the tower, not the 16 m orbit`);
    const eye = p.y - PLATTFORM.ground;
    assert.ok(eye >= 3 && eye <= 9, `${eye.toFixed(1)} m over the ground is no eye height`);
    const yawToTower = Math.atan2(PLATTFORM.z - p.z, PLATTFORM.x - p.x) * 180 / Math.PI;
    assert.ok(Math.abs(shortTurn(p.yaw - yawToTower)) <= 3, `yaw ${p.yaw} does not look at the tower (${yawToTower.toFixed(1)})`);
  }
  const sweep = (angleOf(points[points.length - 1]) - angleOf(points[0]) + 360) % 360;
  assert.ok(Math.abs(sweep - 180) <= 5, `the orbit sweeps ${sweep.toFixed(1)} degrees, not half a round`);
  assert.ok(track.duration >= ATTRACT_TIMING.sceneMin && track.duration <= ATTRACT_TIMING.sceneMax, `${track.duration} s`);
});

// ---------- the landmark scenes: camera-only orbits around our own models (#2429) ----------
// A12: the buildings' world x, z and the ground measured once in the browser (window.__mm.ground; the Holzbruecke
// row: the deck, the river bed there is -7.49); R is the orbit radius, eye the eye height over the ground, and
// start/sweep the arc in degrees seen from the building. The points are the scouted, maintainer-approved ones (A8)
// -- the geometry test pins them, it does not tune them.
const LANDMARKS = {
  chapel: { x: 1744, z: -425, ground: 19.75, R: 28, eye: 7, start: 225, sweep: 90 },
  holz: { x: 1965, z: -323, ground: 20.53, R: 24, eye: 5, start: 60, sweep: 90 },
  landi: { x: 1833, z: 628, ground: 21.36, R: 80, eye: 8, start: 300, sweep: 60 },
  kamin: { x: 1065, z: 345, ground: 20.49, R: 135, eye: 15, start: 315, sweep: 60 },
  wasser: { x: 1126, z: -94, ground: 20.81, R: 75, eye: 10, start: 90, sweep: 60 },
  reform: { x: -1178, z: 796, ground: 15.47, R: 42, eye: 7, start: 135, sweep: 90 },
  holzbruecke: { x: -1182.4, z: -83.4, ground: 3.27, R: 60, eye: 12.7, start: 105, sweep: 60 },
};
const LANDMARK_ORBITS = {
  'landmarks-sisseln': ['chapel', 'holz'],
  'landmarks-industrie': ['landi', 'kamin', 'wasser'],
  'landmarks-stein': ['reform', 'holzbruecke'],   // the third Stein shot is the bridge flight, not an orbit
};
const angleFrom = (p, mark) => Math.atan2(p.z - mark.z, p.x - mark.x) * 180 / Math.PI;   // seen from the building, [-180, 180]

test('attractTracks_LandmarkScenes_ShotsAreCameraOnlyAndSumToTheScene', () => {
  const shotCounts = { 'landmarks-sisseln': 2, 'landmarks-industrie': 3, 'landmarks-stein': 3 };
  for (const [id, count] of Object.entries(shotCounts)) {
    const scene = ATTRACT_SCENES.find((s) => s.id === id);
    assert.ok(scene, `no ${id} scene`);
    const shots = TRACKS.scenes[id]?.shots;
    assert.ok(shots, `no ${id} entry`);
    assert.equal(shots.length, count, `${id}: one 4.5 s shot per landmark${id === 'landmarks-stein' ? ', plus the bridge flight' : ''}`);
    for (const [i, shot] of shots.entries()) {
      const seconds = id === 'landmarks-stein' && i === 2 ? 5.5 : 4.5;   // the third Stein shot flies through the bridge
      assert.ok(!shot.vehicle, `${id} shot ${i + 1} drives no vehicle`);
      const read = parseCamPath(shot.camera);
      assert.ok(read.path, `${id} shot ${i + 1}: ${read.error}`);
      assert.equal(read.path.region, 'hochrhein', `${id} shot ${i + 1}`);
      assert.ok(!shot.camera.follow && !shot.camera.aim, `${id} shot ${i + 1}: the camera is its own path, no follow rule, no aim`);
      assert.equal(shot.seconds, seconds, `${id} shot ${i + 1}: ${shot.seconds} s`);
    }
    assert.equal(shots.reduce((sum, s) => sum + s.seconds, 0), scene.seconds, `${id}: the shot seconds add up to the scene`);
  }
});

test('attractTracks_LandmarkOrbits_SitOnTheirCircleAndLookAtTheBuilding', () => {
  for (const [id, orbitIds] of Object.entries(LANDMARK_ORBITS)) {
    for (const [i, key] of orbitIds.entries()) {
      const mark = LANDMARKS[key];
      const read = parseCamPath(TRACKS.scenes[id]?.shots[i]?.camera);
      assert.ok(read.path, `${key}: ${read.error ?? 'no orbit shot'}`);
      const points = read.path.points;
      let previous = null;
      for (const p of points) {
        const d = Math.hypot(p.x - mark.x, p.z - mark.z);
        assert.ok(Math.abs(d - mark.R) <= 0.5, `${key}: ${d.toFixed(2)} m from the building, not the ${mark.R} m orbit`);
        const yawToMark = Math.atan2(mark.z - p.z, mark.x - p.x) * 180 / Math.PI;
        assert.ok(Math.abs(shortTurn(p.yaw - yawToMark)) <= 1, `${key}: yaw ${p.yaw} does not look at the building (${yawToMark.toFixed(1)})`);
        const eye = p.y - mark.ground;
        assert.ok(eye >= 2 && eye <= 20, `${key}: ${eye.toFixed(1)} m over the ground is no eye height`);
        const angle = angleFrom(p, mark);
        if (previous !== null) assert.ok(Math.abs(shortTurn(angle - previous)) <= 31, `${key}: ${Math.abs(shortTurn(angle - previous)).toFixed(1)} deg between two waypoints is a jerk, not a glide`);
        previous = angle;
      }
      const sweep = (angleFrom(points[points.length - 1], mark) - angleFrom(points[0], mark) + 360) % 360;
      assert.ok(Math.abs(sweep - mark.sweep) <= 1, `${key}: the orbit sweeps ${sweep.toFixed(1)} degrees, not the ${mark.sweep} of the plan`);
    }
  }
});

// A17: the bridge's walkway centreline (world x, z), from the Stein end towards Säckingen
const BRIDGE = [[-1079.9, -75], [-1111.5, -79.5], [-1135.8, -81.8], [-1161.9, -81.5], [-1220.4, -86.8], [-1284.7, -94.2]];
const segmentDistance = (x, z, [a, b]) => {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - (a[0] + t * dx), z - (a[1] + t * dz));
};

test('attractTracks_LandmarkScenes_BridgeFlightStaysOnTheDeckCentreline', () => {
  const shots = TRACKS.scenes['landmarks-stein']?.shots;
  assert.ok(shots?.length >= 3, 'no Stein scene with a bridge flight as its third shot');
  const read = parseCamPath(shots[2].camera);
  assert.ok(read.path, read.error);
  const points = read.path.points;
  assert.equal(points.length, 5, 'five waypoints, 15 m apart');
  let previousX = Infinity;
  for (const [i, p] of points.entries()) {
    let best = Infinity, seg = [BRIDGE[0], BRIDGE[1]];
    for (let s = 0; s < BRIDGE.length - 1; s++) {
      const d = segmentDistance(p.x, p.z, [BRIDGE[s], BRIDGE[s + 1]]);
      if (d < best) { best = d; seg = [BRIDGE[s], BRIDGE[s + 1]]; }
    }
    assert.ok(best <= 1.5, `waypoint ${i + 1} stands ${best.toFixed(2)} m off the bridge centreline`);
    assert.ok(p.y >= 4.8 && p.y <= 6.0, `waypoint ${i + 1}: y ${p.y} is not the eye over the deck`);
    assert.ok(Math.abs(p.pitch) <= 3, `waypoint ${i + 1} looks ${p.pitch} degrees, not along the walkway`);
    const heading = Math.atan2(seg[1][1] - seg[0][1], seg[1][0] - seg[0][0]) * 180 / Math.PI;
    assert.ok(Math.abs(shortTurn(p.yaw - heading)) <= 8, `waypoint ${i + 1}: yaw ${p.yaw} against the walkway's ${heading.toFixed(1)}`);
    assert.ok(p.x < previousX, `waypoint ${i + 1} does not fly on towards Säckingen`);
    previousX = p.x;
  }
});

// ---------- the landscape views: three vehicle-less drone shots (#2440) ----------

const LANDSCAPE_VIEWS = () => TRACKS.scenes['landscape-views'];

test('attractTracks_LandscapeViews_ThreeCameraOnlyShotsSummingToTheScene', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'landscape-views');
  const entry = LANDSCAPE_VIEWS();
  assert.ok(entry, 'no landscape-views entry');
  assert.equal(entry.vehicle, undefined, 'the landscape is the subject, no vehicle');
  const shots = entry.shots;
  assert.equal(shots.length, 3, 'the Jura ridge, the Sisslerfeld knoll and the meadow valley');
  assert.deepEqual(shots.map((s) => s.seconds), [5, 5, 5]);
  assert.equal(shots.reduce((sum, s) => sum + s.seconds, 0), scene.seconds, 'the shot seconds add up to the scene');
  for (const [i, shot] of shots.entries()) {
    assert.ok(!shot.vehicle, `shot ${i + 1} drives no vehicle`);
    const read = parseCamPath(shot.camera);
    assert.ok(read.path, `shot ${i + 1}: ${read.error}`);
    assert.equal(read.path.region, 'hochrhein', `shot ${i + 1}`);
    assert.ok(!shot.camera.follow && !shot.camera.aim, `shot ${i + 1}: the camera is its own path, no follow rule, no aim`);
    const track = buildTrack(read.path);
    assert.ok(Math.abs(track.duration - shot.seconds) <= 0.01, `shot ${i + 1}: ${track.duration} s, the shot lasts ${shot.seconds} s`);
  }
});

test('attractTracks_LandscapeViews_EveryShotStaysHighAboveTheTerrain', () => {
  // A11: the path y is absolute, so the clearance is guarded here against the terrain file (the browser test checks
  // __mm.ground): every shot flies at least 25 m over the ground -- the lowest shot clears 39.8 m.
  const { hdr, data } = decodeMmh2(readFileSync(new URL('../data/terrain_hochrhein.mmh', import.meta.url)));
  const terrain = (x, z) => {   // bilinear on the row-major grid, as the game's realH (hochrhein-terrain.js)
    const fx = (x - hdr.x0) / hdr.step, fz = (z - hdr.z0) / hdr.step;
    const i = Math.max(0, Math.min(Math.floor(fx), hdr.w - 2)), j = Math.max(0, Math.min(Math.floor(fz), hdr.h - 2));
    const tx = Math.min(Math.max(fx - i, 0), 1), tz = Math.min(Math.max(fz - j, 0), 1);
    const a = data[j * hdr.w + i], b = data[j * hdr.w + i + 1], c = data[(j + 1) * hdr.w + i], d = data[(j + 1) * hdr.w + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  };
  const inside = (x, z) => x >= hdr.x0 && x <= hdr.x0 + (hdr.w - 1) * hdr.step && z >= hdr.z0 && z <= hdr.z0 + (hdr.h - 1) * hdr.step;
  for (const [i, shot] of LANDSCAPE_VIEWS().shots.entries()) {
    const track = buildTrack(parseCamPath(shot.camera).path);
    for (let k = 0; k <= 20; k++) {
      const t = track.duration * k / 20, at = sampleTrack(track, t);
      assert.ok(inside(at.x, at.z), `shot ${i + 1} at ${t.toFixed(2)} s leaves the terrain grid`);
      const over = at.y - terrain(at.x, at.z);
      assert.ok(over >= 25, `shot ${i + 1} at ${t.toFixed(2)} s: ${over.toFixed(1)} m over the terrain, under the 25 m floor`);
    }
  }
});

test('attractTracks_LandscapeViews_EveryShotLooksDownAndMovesSlowly', () => {
  for (const [i, shot] of LANDSCAPE_VIEWS().shots.entries()) {
    const track = buildTrack(parseCamPath(shot.camera).path);
    const a = sampleTrack(track, 0), b = sampleTrack(track, track.duration);
    for (const p of [a, b]) {
      const deg = p.pitch * 180 / Math.PI;
      assert.ok(deg >= -20 && deg <= -5, `shot ${i + 1} looks ${deg.toFixed(1)} degrees, not 10-17 down`);
    }
    const drift = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / shot.seconds;
    assert.ok(drift >= 3 && drift <= 15, `shot ${i + 1} drifts ${drift.toFixed(1)} m/s, not a slow drone`);
  }
});

// ---------- the Boxer's nitro straight (#2319) ----------

test('ATTRACT_SCENES_BoxerNitro_ModernSevenSecondsOnTheRoad', () => {
  const scene = ATTRACT_SCENES.find((s) => s.id === 'boxer-nitro');
  assert.deepEqual({ vehicle: scene.vehicle, layer: scene.layer, seconds: scene.seconds }, { vehicle: 'boxer', layer: 'modern', seconds: 7 });
  assert.ok(ATTRACT_ON_ROAD.has('boxer'));
});

test('TrackSpeed_BoxerNitro_TopNitroAndLongEnoughForTheScene', () => {
  const tracks = JSON.parse(readFileSync(new URL('../data/attract-hochrhein.json', import.meta.url), 'utf8'));
  const track = buildTrack(parseCamPath(tracks.scenes['boxer-nitro'].vehicle).path);
  const length = track.segs.reduce((sum, s) => sum + s.len, 0);
  assert.ok(Math.abs(length / track.duration - BOXER.drive.topNitro) < 0.5, `${length / track.duration} m/s`);
  assert.ok(track.duration >= 7, `${track.duration} s ends before the scene does`);
});
