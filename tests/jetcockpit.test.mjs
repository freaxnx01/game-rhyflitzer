// #2132: the Venom's cockpit numbers and the jet's dial scales -- pure, so where the panel, the bow, the gunsight and
// the nose end land in the picture can be asserted without a browser. venomcockpit.js builds the geometry from these.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JET_GAUGE, JET_COCKPIT, CAM_FOV, ndcY, cockpitAt } from '../jetcockpit.js';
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
  assert.ok(ndc.topRail > 0.5 && ndc.topRail < 0.8, `topRail ${ndc.topRail}`);
  assert.ok(ndc.sight > 0 && ndc.sight < 0.2, `sight ${ndc.sight}`);
  assert.ok(ndc.noseEnd > -0.35 && ndc.noseEnd < -0.1, `noseEnd ${ndc.noseEnd}`);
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
  for (const [a, b] of [JET_COCKPIT.bow, JET_COCKPIT.arch, ...JET_COCKPIT.posts, ...JET_COCKPIT.rails, ...JET_COCKPIT.sills]) {
    for (const v of [...a, ...b]) assert.ok(Number.isFinite(v), `${v} is a number`);
    assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 0.1, 'a bar has a length');
  }
  assert.ok(JET_COCKPIT.barR > 0 && JET_COCKPIT.barR < 0.05, 'thin frame tubes');
});

// the canopy frame the exterior measured (venom.js: 0.75 wide, 0.5 high over the pod at x 2.3) is what the cabin is
// scaled to -- the rails stay inside its half width and the bow under its top
test('cockpitAt_theJetsEye_putsTheCabinInsideTheExteriorCanopy', () => {
  const c = cockpitAt(JET_EYE);
  const rail = c.rails[1][0];
  assert.ok(Math.abs(rail[2]) < VENOM.canopy.w / 2, `the rail at z ${rail[2]} is inside the canopy's half width`);
  assert.ok(rail[1] - JET_EYE.y <= 0.2 + 1e-9, 'and the bow is no higher over the eye than the canopy\'s top');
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
