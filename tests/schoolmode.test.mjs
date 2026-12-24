// #2618: school mode -- the sun direction behind the two sliders, the flat-colour bookkeeping and the big coordinates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SUN_OFFSET } from '../sunlight.js';
import { translate } from '../strings.js';
import { defaultSunAngles, sunOffset, createFlatColours, coordsText } from '../schoolmode.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const KEYS = ['dbgSchoolTitle', 'dbgSchoolWire', 'dbgSchoolMono', 'dbgSchoolTextures', 'dbgSchoolCoords', 'dbgSchoolSunAz', 'dbgSchoolSunEl', 'dbgSchoolSunReset'];

const texture = (name) => ({ name, image: {} });
const material = (map, colour = { r: 1, g: 1, b: 1 }) => ({ map, color: colour, needsUpdate: false });
// the injected sampler: every texture is half grey, so a flat colour is the material colour halved
const half = () => createFlatColours({ averageOf: (map) => ({ r: 0.5, g: 0.5, b: 0.5, map }) });

test('defaultSunAngles_TurnedBackIntoAnOffset_IsTheOriginalSunPosition', () => {
  const { az, el, dist } = defaultSunAngles();
  assert.deepEqual(sunOffset(az, el, dist), [...SUN_OFFSET]);
  assert.deepEqual([...SUN_OFFSET], [-300, 400, -200]);
  assert.ok(az > 0 && az < 360 && el > 0 && el < 90, `${az} / ${el}`);
});

test('sunOffset_Overhead_StandsStraightAboveTheCar', () => {
  assert.deepEqual(sunOffset(123, 90, 500), [0, 500, 0]);
});

test('sunOffset_AnyAngle_KeepsTheDistance', () => {
  for (const az of [0, 90, 213.7, 359]) {
    for (const el of [5, 30, 47.9]) {
      const [x, y, z] = sunOffset(az, el, 540);
      assert.ok(Math.abs(Math.hypot(x, y, z) - 540) < 1e-3, `${az} / ${el}`);
      assert.ok(y > 0, `${az} / ${el}`);
    }
  }
});

test('sunOffset_WithoutADistance_UsesTheDefaultOne', () => {
  const { az, el } = defaultSunAngles();
  assert.deepEqual(sunOffset(az, el), [...SUN_OFFSET]);
});

test('flatColours_Applied_DropsTheMapsAndDimsTheColoursByTheirAverage', () => {
  const house = material(texture('wall')), road = material(texture('asphalt'), { r: 0.8, g: 0.8, b: 0.8 });
  const flat = half();
  flat.apply([house, road]);
  assert.deepEqual([house.map, road.map], [null, null]);
  assert.deepEqual([house.needsUpdate, road.needsUpdate], [true, true]);
  assert.deepEqual(house.color, { r: 0.5, g: 0.5, b: 0.5 });
  assert.deepEqual(road.color, { r: 0.4, g: 0.4, b: 0.4 });
  assert.equal(flat.count, 2);
});

test('flatColours_Restored_PutsEveryMapAndColourBack', () => {
  const house = material(texture('wall')), road = material(texture('asphalt'), { r: 0.8, g: 0.8, b: 0.8 });
  const flat = half();
  flat.apply([house, road]);
  flat.restore();
  assert.equal(house.map.name, 'wall');
  assert.equal(road.map.name, 'asphalt');
  assert.deepEqual(house.color, { r: 1, g: 1, b: 1 });
  assert.deepEqual(road.color, { r: 0.8, g: 0.8, b: 0.8 });
  assert.deepEqual([house.needsUpdate, road.needsUpdate], [true, true]);
  assert.equal(flat.count, 0);
});

test('flatColours_SweptAgain_TakesOnlyTheNewMaterial', () => {
  const house = material(texture('wall')), tile = material(texture('tile'));
  const seen = [];
  const flat = createFlatColours({ averageOf: (map) => { seen.push(map.name); return { r: 0.5, g: 0.5, b: 0.5 }; } });
  flat.apply([house]);
  flat.apply([house, tile]);   // a streamed tile joins the scene while the textures are off
  assert.deepEqual(seen, ['wall', 'tile']);
  assert.equal(flat.count, 2);
  flat.restore();
  assert.equal(house.map.name, 'wall');
  assert.equal(tile.map.name, 'tile');
});

test('flatColours_MaterialWithoutAMap_IsLeftAlone', () => {
  const paint = material(null, { r: 0.2, g: 0.3, b: 0.4 });
  const flat = half();
  flat.apply([paint, null, undefined]);
  assert.deepEqual(paint.color, { r: 0.2, g: 0.3, b: 0.4 });
  assert.equal(paint.needsUpdate, false);
  assert.equal(flat.count, 0);
});

test('coordsText_WithAnOrigin_ShowsTheCarAndTheLv95Spot', () => {
  assert.deepEqual(coordsText({ x: 1605.4, z: -307.2, E: 2641234.6, N: 1267890.2 }),
    ['x 1605  z -307', 'LV95 2641235 / 1267890']);
});

test('coordsText_WithoutAnOrigin_StillShowsTheCar', () => {
  assert.deepEqual(coordsText({ x: 0, z: 0, E: null, N: null }), ['x 0  z 0', 'LV95 —']);
});

test('schoolStrings_BothLanguages_AreTranslatedAndGermanKeepsItsUmlauts', () => {
  for (const key of KEYS) {
    const en = translate('en', key), de = translate('de', key);
    assert.notEqual(en, key, `en.${key}`);
    assert.notEqual(de, key, `de.${key}`);
    assert.notEqual(de, en, `de.${key} is still the English text`);
    assert.doesNotMatch(de, /ae|oe|ue/, `de.${key} spells an umlaut out`);
  }
});

test('schoolMarkup_DebugPanel_HasTheBlockAndTheCoordinateOverlay', () => {
  for (const key of KEYS) assert.ok(html.includes(`data-i18n="${key}"`), key);
  for (const id of ['debugschool', 'schoolwire', 'schoolmono', 'schooltex', 'schoolcoordsbtn', 'schoolsunaz', 'schoolsunel', 'schoolsunreset']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.ok(html.includes('<div id="schoolcoords" hidden></div>'), 'the coordinate overlay starts empty and hidden');
  assert.ok(html.indexOf('id="debugschool"') > html.indexOf('id="debuggrid" type'), 'the block sits in the debug panel, after the ground grid');
});

test('schoolMarkup_TheFourSwitches_ShowTheirState', () => {
  for (const id of ['schoolwire', 'schoolmono', 'schooltex', 'schoolcoordsbtn']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*aria-pressed="(true|false)"`), id);
  }
});
