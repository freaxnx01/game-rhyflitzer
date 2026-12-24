// #2132: the Venom's cockpit numbers and the jet's dial scales -- pure, so where the panel, the bow, the gunsight and
// the nose end land in the picture can be asserted without a browser. venomcockpit.js builds the geometry from these.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JET_GAUGE, JET_COCKPIT, CAM_FOV, ndcY, cockpitAt, hoopY, hoopPoint } from '../jetcockpit.js';
import { GAUGE, gaugeAngles } from '../cubshape.js';
import { JET_EYE, JET } from '../jet.js';
import { VENOM } from '../venom.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
// every opaque box of the cabin, as { x0, x1, y0, y1, z0, z1 } in the eye-relative frame (w boxes straddle the centre line)
function boxes(c) {
  const span = (b) => (b.w === undefined ? { z0: Math.min(b.z0, b.z1), z1: Math.max(b.z0, b.z1) } : { z0: -b.w / 2, z1: b.w / 2 });
  const parts = [c.panel, c.glare, c.hood, c.sight.housing, c.seat, c.headrest, c.floor, ...c.walls, ...c.consoles, ...c.wingTops,
    { ...c.noseDeck, y1: Math.max(...c.noseDeck.top), w: Math.max(...c.noseDeck.w) }];
  return parts.map(b => ({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, ...span(b) }));
}

test('JET_GAUGE_jetScales_runTo1000kmhAndReadTheThrottleAsAPercentage', () => {
  assert.equal(JET_GAUGE.vMax, 1000);
  assert.equal(JET_GAUGE.sweep, GAUGE.sweep, 'the same 270 degree sweep as the Cub');
  assert.equal(JET_GAUGE.altPerTurn, GAUGE.altPerTurn, 'and the same one turn per 1000 m');
  const at = (o) => gaugeAngles({ v: 0, altitude: 0, throttle: 0, th: 0, ...o }, JET_GAUGE);
  close(at({ v: JET.accel / JET.drag }).airspeed, -135 + 270 * 0.63, 1e-9, 'top speed 175 m/s = 630 km/h');
  assert.equal(at({ v: 0 }).airspeed, -135, 'stopped the needle is at the lower stop');
  assert.equal(at({ throttle: 0 }).rpm, -135, 'the throttle dial has no idle offset');
  assert.equal(at({ throttle: 1 }).rpm, 135, 'and reads full at the upper stop');
  assert.ok(at({ v: 262 }).airspeed < 135, 'even the afterburner stays on the scale');
});

test('ndcY_theCameras62Degrees_putsAPointDyOverTheEyeLineAtDxAhead', () => {
  assert.equal(CAM_FOV, 62, 'the main camera\'s vertical field of view (game.js)');
  assert.equal(ndcY(1, 0), 0, 'the eye line is the middle of the picture');
  close(ndcY(1, Math.tan(31 * Math.PI / 180)), 1, 1e-9, 'half the field of view up is the top edge');
  assert.ok(ndcY(2, -0.3) > ndcY(1, -0.3), 'the further away, the nearer the horizon');
});

test('JET_COCKPIT_panelBowSightAndNose_landWhereTheSpecWantsThem', () => {
  const ndc = Object.fromEntries(Object.entries(JET_COCKPIT.probe).map(([k, [dx, dy]]) => [k, ndcY(dx, dy)]));
  assert.ok(ndc.panelTop > -0.7 && ndc.panelTop < -0.4, `panelTop ${ndc.panelTop}`);
  assert.ok(ndc.topRail > 0.5 && ndc.topRail < 0.8, `topRail ${ndc.topRail}`);   // #2594: the windscreen arch's crown
  assert.ok(ndc.sight > 0 && ndc.sight < 0.2, `sight ${ndc.sight}`);
  assert.ok(ndc.noseEnd > -0.35 && ndc.noseEnd < -0.25, `noseEnd ${ndc.noseEnd}`);   // #2594: lower than #2132's -0.22, more world ahead
  assert.ok(ndcY(JET_COCKPIT.hood.x1, JET_COCKPIT.hood.y1) < -0.34, 'the anti-glare hood sits under the nose end in the picture');
  assert.ok(ndc.topRail > ndc.sight && ndc.sight > ndc.noseEnd && ndc.noseEnd > ndc.panelTop, `top to bottom: ${JSON.stringify(ndc)}`);
});

test('JET_COCKPIT_fourDials_keepTheCubsKeysOnThePanelFace', () => {
  const { gauges, panel } = JET_COCKPIT;
  assert.deepEqual(gauges.map(g => g.k), ['airspeed', 'altitude', 'rpm', 'compass']);
  for (const g of gauges) {
    assert.equal(g.x, panel.x0, 'on the face the pilot looks at');
    assert.ok(g.y - g.r > panel.y0 && g.y + g.r < panel.y1, `dial ${g.k} fits between the panel's edges`);
    assert.ok(Math.abs(g.z) + g.r < panel.w / 2, `dial ${g.k} fits across the panel`);
  }
  for (let i = 1; i < gauges.length; i++) assert.ok(gauges[i].z - gauges[i - 1].z >= 2 * gauges[i].r, 'the dials do not overlap');
});

// the band the horizon runs through in level flight: nothing solid may stand in it, only the gunsight's glass and the
// canopy's bars. The bow itself is a bar at +0.2, right at the top of the band, so this is the boxes' own check.
test('JET_COCKPIT_noOpaqueBox_standsInTheEyesSightLine', () => {
  for (const b of boxes(JET_COCKPIT)) {
    const inLine = b.x1 > 0 && b.x0 < 3 && b.y1 > -0.05 && b.y0 < 0.2 && b.z1 > -0.2 && b.z0 < 0.2;
    assert.ok(!inLine, `a box blocks the horizon: ${JSON.stringify(b)}`);
  }
});

test('JET_COCKPIT_everyNumber_isFiniteAndTheRangesRunLowToHigh', () => {
  for (const b of boxes(JET_COCKPIT)) {
    for (const v of Object.values(b)) assert.ok(Number.isFinite(v), `${v} is a number`);
    assert.ok(b.x1 > b.x0 && b.y1 > b.y0 && b.z1 > b.z0, `ranges run low to high: ${JSON.stringify(b)}`);
  }
  const archBars = JET_COCKPIT.arch.slice(1).map((p, i) => [JET_COCKPIT.arch[i], p]);
  for (const [a, b] of [...JET_COCKPIT.posts, ...archBars]) {
    for (const v of [...a, ...b]) assert.ok(Number.isFinite(v), `${v} is a number`);
    assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 0.05, 'a bar has a length');
  }
  assert.ok(JET_COCKPIT.barR > 0 && JET_COCKPIT.barR <= 0.0125, 'thin frame tubes, half of #2132\'s 0.025 (#2594)');
});

// #2594: the canopy's cross-section -- a flattened half-ellipse on the sill, from the left foot over the crown to the right
test('hoopPoint_aHoop_standsOnTheSillWithItsCrownOnTheCentreLine', () => {
  const h = { x: 0.8, sill: -0.24, top: 0.27, hw: 0.36 };
  assert.deepEqual(hoopPoint(h, 0).map(v => +v.toFixed(9)), [0.8, -0.24, -0.36], 'the left foot on the sill');
  assert.deepEqual(hoopPoint(h, 1).map(v => +v.toFixed(9)), [0.8, -0.24, 0.36], 'the right foot on the sill');
  assert.deepEqual(hoopPoint(h, 0.5).map(v => +v.toFixed(9) + 0), [0.8, 0.27, 0], 'the crown over the centre line');
  close(hoopY(h, 0.2), hoopY(h, -0.2), 1e-12, 'symmetric');
  let last = -Infinity;
  for (let t = 0; t <= 0.5; t += 0.05) { const y = hoopPoint(h, t)[1]; assert.ok(y >= last, 'rising to the crown'); last = y; }
  assert.ok(hoopY(h, 0.3) > -0.24 + 0.51 * Math.sqrt(1 - (0.3 / 0.36) ** 2), 'fuller than a plain half-ellipse: the glass stays high over the shoulders');
});

// #2594: one curved bubble in place of the bow, the rails and the rear arch -- hoops from the windscreen back past the seat,
// each inside the exterior canopy venom.js measured (0.75 wide, 0.5 high with the eye 0.2 over the deck), over the headrest
test('JET_COCKPIT_canopy_isOneBubbleFromTheWindscreenBackPastTheSeat', () => {
  const { canopy, screen, headrest, seat, hood, walls, posts, arch, probe } = JET_COCKPIT;
  for (const k of ['bow', 'rails', 'sills', 'quarters']) assert.equal(JET_COCKPIT[k], undefined, `no ${k} any more`);
  assert.ok(canopy.length >= 5, 'enough hoops for a curve along the jet');
  for (let i = 1; i < canopy.length; i++) assert.ok(canopy[i].x < canopy[i - 1].x, 'the hoops run from the windscreen aft');
  for (const h of canopy) {
    assert.ok(h.hw > 0 && h.hw <= VENOM.canopy.w / 2 + 1e-9, `hoop at ${h.x} inside the canopy's half width`);
    assert.ok(h.top > h.sill && h.top <= VENOM.canopy.h - 0.2 + 1e-9, `hoop at ${h.x} no higher than the canopy's top`);
    assert.equal(h.sill, hood.y1, 'every hoop stands on the sill, the hood\'s top edge');
  }
  const topAt = (x) => { const i = canopy.findIndex(h => h.x <= x); const a = canopy[i - 1], b = canopy[i]; return a.top + (b.top - a.top) * (x - a.x) / (b.x - a.x); };
  for (const x of [headrest.x0, headrest.x1]) assert.ok(topAt(x) > headrest.y1 + 0.02, `the glass clears the headrest at ${x}`);
  assert.ok(canopy[canopy.length - 1].x < seat.x0 - 0.3, 'and reaches back past the seat');
  assert.ok(canopy[canopy.length - 1].top < 0, 'closing down towards the deck behind it');
  assert.equal(screen.hoop, canopy[0], 'the windscreen is lofted from its foot up to the front hoop');
  assert.deepEqual(screen.foot.map(p => p[1]), [hood.y1, hood.y1], 'its foot on the hood');
  assert.deepEqual(posts.map(([foot]) => foot), screen.foot, 'the two posts rise from the foot corners');
  for (const [, top] of posts) close(top[1], hoopY(canopy[0], top[2]), 1e-9, 'to the front hoop');
  assert.deepEqual(arch[0], posts[0][1]); assert.deepEqual(arch[arch.length - 1], posts[1][1]);
  const crown = arch[(arch.length - 1) / 2];
  assert.deepEqual([crown[0], crown[1]], probe.topRail, 'the arch crowns on the centre line, where cockpitNdc reads the top rail');
  assert.ok(crown[1] < canopy[1].top, 'and the bubble rises on behind it');
  for (const w of walls) assert.equal(w.y1, hood.y1, 'the walls end at the sill');
});

// the canopy frame the exterior measured (venom.js: 0.75 wide, 0.5 high over the pod at x 2.3) is what the cabin is
// scaled to -- the bubble's widest hoop stays inside its half width and its crown under the top (#2594)
test('cockpitAt_theJetsEye_putsTheCabinInsideTheExteriorCanopy', () => {
  const c = cockpitAt(JET_EYE);
  const widest = Math.max(...c.canopy.map(h => h.hw)), crown = Math.max(...c.canopy.map(h => h.top));
  assert.ok(widest < VENOM.canopy.w / 2, `the widest hoop (${widest}) is inside the canopy's half width`);
  assert.ok(crown - JET_EYE.y <= 0.3 + 1e-9, 'and the crown is no higher over the eye than the canopy\'s top');
  assert.ok(c.noseDeck.x1 <= VENOM.pod.x1 + 1e-9, 'the nose deck stops at the pod\'s nose');
  for (const [k, [x, y]] of Object.entries(c.probe)) {
    assert.ok(Number.isFinite(x) && Number.isFinite(y), `probe ${k} is a pair of numbers`);
    assert.ok(x > JET_EYE.x, `probe ${k} is ahead of the eye`);
  }
  assert.ok(c.gauges.every(g => Math.hypot(g.x - JET_EYE.x, g.y - JET_EYE.y) > 0.2), 'every dial is outside the camera\'s near plane');
});

test('cockpitAt_withTheEyeAtTheOrigin_isJetCockpitItself', () => {
  assert.deepEqual(cockpitAt({ x: 0, y: 0, z: 0 }), JET_COCKPIT);
});
