// #2787: the shapes of the Zürich PoC's traffic cars (zuerich-car-shape.js) -- pure numbers, so no three.js and no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, PALETTE } from '../poc/webgpu-zuerich/js/zuerich-car-kinds.js';
import { SPECS, specOf, extents, wheelCentres, glassOutlines, bodySections, cabinSections, cargoSections, carLayout } from '../poc/webgpu-zuerich/js/zuerich-car-shape.js';

const area = (points) => Math.abs(points.reduce((sum, [x, y], i) => {
  const [nx, ny] = points[(i + 1) % points.length];
  return sum + x * ny - nx * y;
}, 0)) / 2;

test('specs_everyKind_hasAShape', () => {
  assert.deepEqual(Object.keys(SPECS).sort(), KINDS.map((kind) => kind.id).sort());
  KINDS.forEach((kind, i) => assert.equal(specOf(i).name, kind.id));
  for (const forbidden of ['taxi', 'police', 'pickup']) assert.ok(!(forbidden in SPECS));
});

test('extents_everyKind_bodyLiesInsideTheSimulationsBox', () => {
  for (const kind of KINDS) {
    const spec = SPECS[kind.id];
    const box = extents(spec);
    const front = box.front - spec.centre;
    const rear = spec.centre - box.rear;
    assert.ok(front <= kind.len / 2 + 1e-9 && rear <= kind.len / 2 + 1e-9, `${kind.id}: ${front} / ${rear} within ${kind.len / 2}`);
    assert.ok(front + rear >= kind.len - 0.12, `${kind.id}: the body fills its box's length (${front + rear} of ${kind.len})`);
    assert.ok(box.halfWidth <= kind.wid / 2 + 1e-9, `${kind.id}: ${box.halfWidth} within ${kind.wid / 2}`);
    assert.ok(box.halfWidth >= kind.wid / 2 - 0.03, `${kind.id}: the body fills its box's width`);
    assert.ok(box.top <= kind.hgt + 1e-9 && box.top >= kind.hgt - 0.05, `${kind.id}: roof ${box.top} of ${kind.hgt}`);
  }
});

test('wheelCentres_everyKind_standOnTheRoadAtTheSimulationsAxles', () => {
  for (const kind of KINDS) {
    const spec = SPECS[kind.id];
    const wheels = wheelCentres(spec);
    assert.equal(wheels.length, 4);
    for (const wheel of wheels) {
      assert.equal(wheel.y - wheel.radius, 0, `${kind.id}: the tyre touches the road`);
      assert.equal(wheel.radius, kind.wheel);
      assert.ok(Math.abs(Math.abs(wheel.z) - kind.wheelBase / 2) < 1e-9, `${kind.id}: axle at half the axle distance`);
      assert.ok(Math.abs(wheel.x) + wheel.radius * 0.34 <= kind.wid / 2 + 0.02, `${kind.id}: the tyre stays inside the body's width`);
    }
    const box = extents(spec);
    assert.ok(box.bottom > 0.15 && box.bottom < spec.wheelRadius, `${kind.id}: the sill (${box.bottom}) hangs between the road and the hub`);
    assert.ok(spec.wheelZ + spec.wheelRadius < box.front && -spec.wheelZ - spec.wheelRadius > box.rear, `${kind.id}: the wheels lie inside the length`);
  }
});

test('glassOutlines_everyKind_hasGlassOnAllSidesWithPillars', () => {
  for (const kind of KINDS) {
    const spec = SPECS[kind.id];
    const glass = glassOutlines(spec);
    assert.ok(area(glass.side.points) > 0.25, `${kind.id}: side glass`);
    assert.ok(area(glass.front.points.map(([x, z]) => [Math.max(x, 0), z])) > 0.2, `${kind.id}: windscreen`);
    if (glass.rear) assert.ok(area(glass.rear.points.map(([x, z]) => [Math.max(x, 0), z])) > 0.1, `${kind.id}: rear window`);
    else assert.ok(glass.rearWindows && glass.rearWindows[2] * glass.rearWindows[3] > 0.02, `${kind.id}: windows in the rear doors`);
    for (const margin of [...glass.side.margins, ...glass.front.margins.slice(1)]) assert.ok(margin > 0, `${kind.id}: a frame round the glass`);
    if (kind.id !== 'van') assert.ok(glass.pillars.length >= 1, `${kind.id}: a pillar between the doors`);
    for (const [z, y] of glass.side.points) {
      assert.ok(z < spec.zFront && z > spec.zRear, `${kind.id}: the side glass lies within the length`);
      assert.ok(y > spec.wheelRadius * 2 && y <= kind.hgt, `${kind.id}: the side glass lies above the wheels`);
    }
  }
});

test('glasshouse_everyKind_standsOnTheBodyAndInsideItsWidth', () => {
  for (const kind of KINDS) {
    const spec = SPECS[kind.id];
    const layout = carLayout(spec);
    const sections = spec.cargo ? cargoSections(spec, 1) : cabinSections(spec, 1);
    for (const { right, z } of sections) {
      const body = layout.body(z);
      for (const [x, y] of right) {
        assert.ok(x <= body.W + 1e-9, `${kind.id}: the glasshouse is no wider than the body at z ${z}`);
        assert.ok(y >= body.yE - 0.02, `${kind.id}: the glasshouse stands on the body's edge at z ${z}`);
      }
    }
  }
});

test('bodySections_nearAndFar_areRingsOfOneSizeFromNoseToTail', () => {
  for (const kind of KINDS) {
    const spec = SPECS[kind.id];
    for (const detail of [1, 0]) {
      const sections = bodySections(spec, detail);
      assert.equal(sections[0].z, spec.zFront);
      assert.equal(sections.at(-1).z, spec.zRear);
      for (let i = 1; i < sections.length; i++) {
        assert.ok(sections[i].z < sections[i - 1].z, `${kind.id}: stations run from the nose back`);
        assert.equal(sections[i].right.length, sections[0].right.length);
      }
    }
    assert.ok(bodySections(spec, 0).length < bodySections(spec, 1).length / 2, `${kind.id}: the proxy has far fewer sections`);
  }
});

test('palette_isAMutedMix_notMostlyWhite', () => {
  const total = PALETTE.reduce((sum, entry) => sum + entry.weight, 0);
  const light = PALETTE.filter(({ rgb }) => Math.min((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255) > 200).reduce((sum, entry) => sum + entry.weight, 0);
  assert.ok(light / total < 0.3, `white and light silver are ${Math.round(100 * light / total)} % of the cars`);
  const hue = (test) => PALETTE.some(({ rgb }) => test((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255));
  assert.ok(hue((r, g, b) => b > r + 20 && b > g), 'a blue');
  assert.ok(hue((r, g, b) => r > g + 40 && r > b + 40), 'a red');
  assert.ok(hue((r, g, b) => g > r + 8 && g > b + 8), 'a green');
});
