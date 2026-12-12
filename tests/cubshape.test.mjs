// #1629: the Super Cub's shape tables and the fuselage loft. Pure module (node cannot import three.js, the importmap is
// browser-only), so the look is asserted here on the numbers and the triangle soup; planemesh.js only turns them into geometry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAINT, SECTIONS, STRIPE, FIN, WING, TAILPLANE, sectionAt, stripeAt, loftFuselage, CUB_EYE, COCKPIT, wingStruts, ROOF, ROOF_LIFT, GAUGE, gaugeAngles, FLAME } from '../cubshape.js';
import { PLANE, CUB } from '../plane.js';

const channels = (hex) => [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255];
const round3 = (v) => Math.round(v * 1000) / 1000;

test('sectionAt_noseAndTail_taperAwayFromTheCabin', () => {
  assert.ok(sectionAt(-4.8).hw < sectionAt(-1).hw / 4, 'the tail post is a quarter of the cabin width');
  assert.ok(sectionAt(2).hw < sectionAt(-1).hw, 'the cowling is narrower than the cabin');
});

test('stripeAt_everyXAlongTheFuselage_staysInsideTheSection', () => {
  for (let x = 2; x >= -4.8; x -= 0.1) {
    const s = sectionAt(x), stripe = stripeAt(x);
    assert.ok(stripe.lo > s.y0 + 0.02, `x ${round3(x)}: lo ${stripe.lo} over the belly ${s.y0}`);
    assert.ok(stripe.hi < s.y1 - 0.02, `x ${round3(x)}: hi ${stripe.hi} under the deck ${s.y1}`);
  }
});

test('FIN_tall_standsOverTheDeckAndUnderTheWingAtRest', () => {
  const top = Math.max(...FIN.map(p => p[1]));
  assert.equal(top, 2.74);
  assert.ok(top >= sectionAt(-3.75).y1 + 1.1, 'at least 1.1 m of fin over the deck');
  const rest = -4.85 * Math.sin(PLANE.groundPitch) + 2.74 * Math.cos(PLANE.groundPitch);
  assert.ok(Math.abs(rest - 1.77) <= 0.05, `fin top at rest ${rest}`);
  assert.ok(rest < CUB.wingY, 'the fin stays under the wing, like the real aeroplane');
});

test('loftFuselage_triangleSoup_isYellowWithOneBlackStripe', () => {
  const { position, color } = loftFuselage();
  assert.equal(position.length % 9, 0, 'whole triangles');
  assert.equal(color.length, position.length);
  const triples = new Set();
  for (let i = 0; i < color.length; i += 3) triples.add([color[i], color[i + 1], color[i + 2]].map(round3).join(','));
  assert.deepEqual([...triples].sort(), [channels(PAINT.yellow), channels(PAINT.black)].map(c => c.map(round3).join(',')).sort());
  const paints = [];
  for (let i = 0; i < color.length; i += 9) paints.push([color[i], color[i + 1], color[i + 2]].map(round3).join(','));
  const black = paints.filter(p => p === channels(PAINT.black).map(round3).join(',')).length;
  assert.ok(black > 0, 'the lightning stripe is painted');
  assert.ok(paints.length - black > black, 'more yellow than black');
});

test('loftFuselage_everyVertex_insideTheSectionTable', () => {
  const { position } = loftFuselage();
  for (let i = 0; i < position.length; i += 3) {
    const [x, y, z] = [position[i], position[i + 1], position[i + 2]];
    assert.ok(x >= -4.8 - 1e-9 && x <= 2 + 1e-9, `x ${x}`);
    assert.ok(y >= 0.86 - 1e-9 && y <= 1.78 + 1e-9, `y ${y}`);
    assert.ok(Math.abs(z) <= 0.38 + 1e-9, `z ${z}`);
  }
});

// the loft is a closed hull, so its signed volume is positive exactly when every triangle faces outwards --
// the one check that catches a mirrored side or a flipped cap, which computeVertexNormals would then light inside out
test('loftFuselage_closedHull_everyTriangleFacesOutwards', () => {
  const p = loftFuselage().position;
  let volume = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [a, b, c] = [p.slice(i, i + 3), p.slice(i + 3, i + 6), p.slice(i + 6, i + 9)];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  assert.ok(volume > 1 && volume < 5, `a fuselage-sized positive volume, got ${volume}`);
});

test('PAINT_cubColours_noCreamOrRedLeftOver', () => {
  assert.equal(PAINT.yellow, 0xf5c518);
  assert.equal(PAINT.black, 0x15161a);
  assert.ok(!('cream' in PAINT) && !('red' in PAINT), 'the #1430 cream and red are gone');
});

test('WING_and_TAILPLANE_sizes_matchTheSpec', () => {
  assert.deepEqual(WING, { x0: -1.1, x1: 0.5, t: 0.18, tip: 0.8, tipChord: 1.0 });
  assert.deepEqual(TAILPLANE, { root: [-5.05, -3.95], tip: [-4.9, -4.1], halfSpan: 1.6, y0: 1.46, y1: 1.52 });
  assert.ok(WING.x1 - WING.x0 > WING.tipChord, 'the tip chord is shorter than the root chord');
  assert.ok(TAILPLANE.halfSpan * 2 < CUB.span / 2, 'the tailplane is well inside the wing span');
});

// #1676: the cockpit view -- the eye on the pilot's seat and the few shapes drawn around it
test('CUB_EYE_pilotsSeat_sitsInTheCabinBehindThePanel', () => {
  const sec = sectionAt(CUB_EYE.x);
  assert.ok(CUB_EYE.y > sec.y1, `the eye ${CUB_EYE.y} is over the deck ${sec.y1}`);
  assert.ok(Math.abs(CUB_EYE.z) < sec.hw, 'the eye is inside the fuselage width');
  assert.ok(CUB_EYE.x < COCKPIT.panel.x0, 'the panel is in front of the eye');
  assert.ok(COCKPIT.panel.y1 <= CUB_EYE.y && COCKPIT.coaming.y1 <= CUB_EYE.y, 'the panel and its coaming stay under the eye line, so the view ahead is clear');
  for (const [a, b] of COCKPIT.bars) for (const p of [a, b]) {
    assert.equal(p.length, 3);
    for (const v of p) assert.ok(Number.isFinite(v), `${v} in a frame bar`);
  }
  assert.ok(COCKPIT.barR > 0);
  for (const g of COCKPIT.gauges) {
    assert.ok(g.x <= COCKPIT.panel.x0 && g.x > CUB_EYE.x, 'a dial sits on the panel face, between the eye and the panel');
    assert.ok(g.y - g.r > COCKPIT.panel.y0 && g.y + g.r < COCKPIT.panel.y1, 'inside the panel height');
    assert.ok(Math.abs(g.z) + g.r < COCKPIT.panel.w / 2, 'inside the panel width');
  }
});

test('COCKPIT_strutsAndWing_frameTheViewWithoutBlockingIt', () => {
  assert.ok(COCKPIT.struts.length === 4, 'two struts per side');
  for (const [a, b] of COCKPIT.struts) {
    assert.ok(Math.abs(a[2]) >= 0.25 && Math.abs(b[2]) >= 0.25, 'beside the eye, not on the centre line');
    assert.ok(b[1] > CUB_EYE.y, `the upper end ${b[1]} is over the eye`);
  }
  assert.ok(COCKPIT.wing.y0 > CUB_EYE.y, 'the wing root is overhead');
  assert.equal(COCKPIT.wing.y0, ROOF, 'the wing root sits on the cabin roof');
  assert.ok(COCKPIT.wing.z0 >= 0.38, 'the root starts outside the cabin, so the centre stays open');
  assert.ok(COCKPIT.wing.x0 < COCKPIT.panel.x0, 'the wing reaches back over the cabin, it does not start in front of the panel');
});

// #1866: a low cream panel well under the eye line -- the old one reached to 1.56, 12 cm under the eye, and filled 40% of the picture
test('COCKPIT_lowPanel_sitsWellUnderTheEye', () => {
  assert.ok(COCKPIT.coaming.y1 <= 1.42, `the glareshield top ${COCKPIT.coaming.y1}`);
  assert.ok(COCKPIT.panel.y1 <= 1.38, `the panel face top ${COCKPIT.panel.y1}`);
  const slope = (CUB_EYE.y - COCKPIT.coaming.y1) / (COCKPIT.coaming.x0 - CUB_EYE.x);
  assert.ok(slope > 0.25, `more than 14° under the eye line, got ${round3(slope)}`);
});

// #1866: the roof over the cabin is a window, not a box: nothing opaque between the skylight's ends over the centre line
test('COCKPIT_skylight_isOpenOverTheCabin', () => {
  assert.ok(ROOF > CUB_EYE.y + 0.25, `the roof ${ROOF} is a good head's height over the eye`);
  assert.equal(round3(ROOF), round3(CUB.wingY - WING.t / 2 + ROOF_LIFT));
  const sky = COCKPIT.skylight;
  assert.ok(sky.x0 <= -0.7 && sky.x1 >= 0.5, `the pane spans ${sky.x0}..${sky.x1}`);
  assert.equal(sky.y, ROOF, 'the pane lies in the roof');
  assert.ok(sky.w / 2 >= 0.37, 'as wide as the cabin');
  for (const rib of COCKPIT.ribs) assert.ok(Math.abs(rib.z) >= COCKPIT.wing.z0, `a rib at z ${rib.z} hangs over the skylight`);
  assert.equal(COCKPIT.spars.length, 2, 'a front and a rear spar');
  for (const [a, b] of COCKPIT.spars) assert.ok(a[1] > ROOF && b[1] > ROOF, 'the spars lie on top of the roof');
  // #1927: seen from 0.76 m the old 6 cm spar was a grey bar across the top of the windshield
  assert.ok(COCKPIT.sparR <= 0.015, `a spar ${COCKPIT.sparR} thick reads as a bar, not a rib`);
  assert.ok(COCKPIT.sparR < COCKPIT.barR, 'thinner than the frame tubes it crosses');
  for (const part of [COCKPIT.cowl, COCKPIT.floor, ...COCKPIT.walls, COCKPIT.panel, COCKPIT.coaming]) {
    const top = Math.max(part.y1 ?? -Infinity, part.topBack ?? -Infinity, part.topFront ?? -Infinity);
    assert.ok(top <= ROOF - 0.1, `a cabin part reaches up to ${top}, into the skylight`);
  }
});

// #1866: the nose deck stops under the spinner, so the propeller and the landscape stay in sight
test('COCKPIT_cowl_endsUnderTheSpinner', () => {
  assert.ok(COCKPIT.cowl.x1 <= CUB.propX, `the cowl ends at ${COCKPIT.cowl.x1}, behind the propeller ${CUB.propX}`);
  assert.ok(COCKPIT.cowl.topFront < 1.28 + 0.17, 'the spinner shows over the cowl');
  assert.ok(COCKPIT.cowl.topFront < COCKPIT.cowl.topBack, 'the deck slopes down towards the nose');
  assert.ok(COCKPIT.cowl.wFront < COCKPIT.cowl.wBack, 'and narrows towards the nose');
});

test('COCKPIT_fourGauges_onThePanelFace', () => {
  assert.deepEqual(COCKPIT.gauges.map(g => g.k), ['airspeed', 'altitude', 'rpm', 'compass']);
});

test('COCKPIT_struts_meetTheLiftedWing', () => {
  for (const [, b] of COCKPIT.struts) assert.ok(Math.abs(b[1] - (CUB.wingY - 0.08 + ROOF_LIFT)) < 1e-9, `the upper end ${b[1]} meets the lifted wing`);
});

// #1866: the needle angles, degrees clockwise from 12 o'clock, pure so the scales can be read off without a browser
test('gaugeAngles_scales_sweep270DegreesAndWrapHonestly', () => {
  const at = (o) => gaugeAngles({ v: 0, altitude: 0, throttle: 0, th: 0, ...o });
  assert.equal(at({ v: 0 }).airspeed, -GAUGE.sweep / 2);
  assert.equal(at({ v: GAUGE.vMax / 3.6 }).airspeed, GAUGE.sweep / 2);
  assert.equal(at({ v: 100 }).airspeed, GAUGE.sweep / 2, 'past the end the needle stops');
  assert.equal(at({ altitude: 0 }).altitude, 0);
  assert.equal(at({ altitude: 250 }).altitude, 90);
  assert.equal(at({ altitude: 1250 }).altitude, 90, 'one turn per 1000 m');
  assert.equal(at({ altitude: -250 }).altitude, 270, 'below the datum it wraps the other way');
  assert.equal(at({ altitude: NaN }).altitude, 0, 'no measured base reads zero, it does not read NaN');
  assert.ok(Math.abs(at({ throttle: 0 }).rpm - -81) < 1e-9, 'idle 600 rpm');
  assert.ok(Math.abs(at({ throttle: 1 }).rpm - 99) < 1e-9, 'full 2600 rpm');
  assert.equal(at({ th: -Math.PI / 2 }).compass, 0, 'flying north the needle points up');
  assert.equal(at({ th: 0 }).compass, -90, 'flying east north is to the left');
  assert.equal(at({ th: Math.PI / 2 }).compass, -180, 'flying south north is behind');
});

test('wingStruts_bothSides_runFromTheBellyOutUnderTheWing', () => {
  for (const s of [-1, 1]) for (const [a, b] of wingStruts(s)) {
    assert.ok(Math.sign(a[2]) === s && Math.sign(b[2]) === s, 'one side at a time');
    assert.ok(Math.abs(b[2]) > Math.abs(a[2]) && b[1] > a[1], 'out and up');
    assert.ok(Math.abs(b[1] - (CUB.wingY - 0.08)) < 1e-9, 'the upper end meets the wing');
  }
});

// #1867: the nitro flame's place on the airframe -- planemesh.js builds the cone from these numbers
test('FLAME_nitroExhaust_sitsOutboardUnderTheCabinAndTrailsAft', () => {
  for (const v of Object.values(FLAME)) assert.ok(Number.isFinite(v), `${v} is a number`);
  assert.ok(FLAME.r > 0 && FLAME.len > 0);
  assert.ok(FLAME.z > sectionAt(FLAME.x).hw, 'outboard of the hull on the right side, so it is not swallowed by it');
  assert.ok(FLAME.y > sectionAt(FLAME.x).y0 && FLAME.y < stripeAt(FLAME.x).lo, 'under the cabin, over the belly line');
  assert.ok(FLAME.x + FLAME.len / 2 < 2 && FLAME.x - FLAME.len / 2 > -4.8, 'the cone stays between the cowling face and the tail post');
  assert.ok(FLAME.z < CUB.span / 2 && FLAME.y < Math.max(...FIN.map(p => p[1])), 'inside the model box');
});
