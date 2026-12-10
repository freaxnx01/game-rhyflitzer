/* Zürich roof colours: the pure rule of zuerich-roof-colours.js -- one style per building from its id, roof shape, OSM
   roof colour and GWR row -- checked on its own and on the buildings the page loads. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { roofStyle, isPitched, yearBand, ROOF_TONES, GREY_KINDS } from '../poc/webgpu-zuerich/js/zuerich-roof-colours.js';

// #1551: the slice the page loads became the test fixture (the same world.json and gwr.json the palette was tuned on)
const read = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url)));
const buildings = read('world.json').buildings;
const gwr = read('gwr.json').buildings;
const styled = buildings.map((building) => ({ building, row: gwr[building.id], style: roofStyle(building, gwr[building.id]) }));
const share = (list, hit) => list.filter(hit).length / list.length;
const counts = (list, key) => list.reduce((map, entry) => map.set(key(entry), (map.get(key(entry)) ?? 0) + 1), new Map());
const saturation = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b);

test('roofStyle_SameBuilding_SameStyle', () => {
  const building = { id: 51445380, roof: 'gable' };
  assert.deepEqual(roofStyle(building, { year: 1880, gkat: 1030, gklas: 1122 }), roofStyle({ ...building }, { year: 1880, gkat: 1030, gklas: 1122 }));
});

test('roofStyle_AnyBuilding_ColourInRangeAndKnownKind', () => {
  const kinds = new Set(['clay', 'eternit', 'sheet', 'copper', 'gravel', 'green', 'bitumen']);
  for (const { style, building } of styled) {
    assert.ok(kinds.has(style.kind), `${building.id}: ${style.kind}`);
    assert.equal(style.base.length, 3);
    for (const channel of style.base) assert.ok(channel >= 0 && channel <= 1, `${building.id}: ${style.base}`);
    assert.ok(style.weather >= 0 && style.weather <= 1);
  }
});

test('roofStyle_WithoutGwrRow_StillStyled', () => {
  assert.equal(roofStyle({ id: 7, roof: 'gable' }, undefined).kind.length > 0, true);
  assert.equal(yearBand(undefined), 'unknown');
  assert.equal(yearBand(1899), 'old');
  assert.equal(yearBand(1900), 'early');
  assert.equal(yearBand(1950), 'postwar');
  assert.equal(yearBand(1980), 'recent');
});

test('isPitched_HippedAndGable_FlatIsNot', () => {
  assert.equal(isPitched({ roof: 'gable' }), true);
  assert.equal(isPitched({ roof: 'hipped' }), true);
  assert.equal(isPitched({ roof: 'flat' }), false);
});

test('roofStyle_Slice_NoToneDominatesThePitchedRoofs', () => {
  const pitched = styled.filter(({ building }) => isPitched(building));
  const byTone = counts(pitched, ({ style }) => style.tone);
  for (const [tone, count] of byTone) assert.ok(count / pitched.length <= 0.45, `${tone}: ${count / pitched.length}`);
  assert.ok(byTone.size >= 8, `only ${byTone.size} tones`);
  const clay = share(pitched, ({ style }) => style.kind === 'clay');
  assert.ok(clay >= 0.8 && clay <= 0.93, `clay ${clay}`);   // from above the Altstadt is a red-brown clay town, but not only
});

test('roofStyle_PostwarPitched_AtLeastFifteenPercentGrey', () => {
  const postwar = styled.filter(({ building, row }) => isPitched(building) && row?.year >= 1950);
  assert.ok(postwar.length > 100);
  const grey = share(postwar, ({ style }) => GREY_KINDS.has(style.kind));
  assert.ok(grey >= 0.15, `grey ${grey}`);
  const old = styled.filter(({ building, row }) => isPitched(building) && row?.year < 1950);
  assert.ok(share(old, ({ style }) => style.kind === 'clay') >= 0.85, 'pitched roofs from before 1950 are clay');
  assert.ok(share(old, ({ style }) => GREY_KINDS.has(style.kind)) < grey, 'roofs from before 1950 must be less grey than post-war ones');
});

test('roofStyle_PostwarFlatRoofs_GravelSomeGreenSomeBitumenNoClay', () => {
  const flat = styled.filter(({ building, row }) => !isPitched(building) && !building.rc && row?.year >= 1950);
  assert.ok(flat.length > 300);
  assert.equal(flat.filter(({ style }) => style.kind === 'clay' || style.kind === 'copper').length, 0);
  assert.ok(share(flat, ({ style }) => style.kind === 'gravel') >= 0.4);
  const green = share(flat, ({ style }) => style.kind === 'green');
  assert.ok(green >= 0.1 && green <= 0.35, `green ${green}`);
  assert.ok(share(flat, ({ style }) => style.kind === 'bitumen') >= 0.1);
});

test('roofStyle_OldFlatRoofs_KeepAShareOfClayButNoMajority', () => {
  // world.json calls a roof flat when OSM names no shape; in the Altstadt most of those are tiled
  const flat = styled.filter(({ building, row }) => !isPitched(building) && !building.rc && row?.year < 1950);
  const clay = share(flat, ({ style }) => style.kind === 'clay');
  assert.ok(clay >= 0.25 && clay <= 0.45, `clay ${clay}`);
  for (const [tone, count] of counts(flat, ({ style }) => style.tone)) assert.ok(count / flat.length <= 0.3, `${tone}: ${count / flat.length}`);
});

test('roofStyle_NoRomanOrange_ClayIsDarkRedBrown', () => {
  for (const [name, tone] of Object.entries(ROOF_TONES)) {
    if (tone.kind !== 'clay') continue;
    const [r, g, b] = tone.rgb;
    // aged red-brown: the old orange (#a6512f) had the hue but was far brighter and louder
    assert.ok(saturation(tone.rgb) <= 0.68, `${name} too saturated`);
    assert.ok(r <= 0.45, `${name} too bright`);
    assert.ok(r > g && g >= b, `${name} is not a red-brown`);
  }
});

test('roofStyle_Neighbours_DifferInTone', () => {
  // the Limmatquai row: the ids the page loads next to each other
  const row = styled.filter(({ building }) => building.st === 'Limmatquai' && isPitched(building));
  assert.ok(row.length >= 10);
  const colours = new Set(row.map(({ style }) => style.base.map((c) => c.toFixed(3)).join()));
  assert.ok(colours.size >= row.length * 0.9, `${colours.size} colours on ${row.length} roofs`);
});

test('roofStyle_OsmRoofColour_ComesFirst', () => {
  const grey = roofStyle({ id: 33806022, roof: 'gable', rc: '#cccccc' }, { year: 1700, gkat: 1030, gklas: 1122 });
  assert.equal(grey.kind, 'eternit');
  assert.equal(grey.tone, 'osm');
  assert.ok(saturation(grey.base) < 0.05);
  assert.equal(roofStyle({ id: 1, roof: 'hipped', rc: '#7a5a3e' }).kind, 'clay');
  assert.equal(roofStyle({ id: 1, roof: 'gable', rc: '#5f9a86' }).kind, 'copper');
  assert.equal(roofStyle({ id: 1, roof: 'flat', rc: '#6f8a4a' }).kind, 'green');
  assert.equal(roofStyle({ id: 1, roof: 'flat', rc: '#9a958c' }).kind, 'gravel');
  assert.equal(roofStyle({ id: 1, roof: 'flat', rc: '#2e2e30' }).kind, 'bitumen');
});

test('roofStyle_OsmRoofColour_IsTamedNotCopied', () => {
  const orange = roofStyle({ id: 1, roof: 'gable', rc: '#d08a4a' });
  assert.equal(orange.kind, 'clay');
  assert.ok(saturation(orange.base) <= 0.46);
  assert.ok(Math.max(...orange.base) <= 0.63);
});

test('roofStyle_InvalidOsmRoofColour_FallsBackToTheRule', () => {
  const building = { id: 51445380, roof: 'gable' };
  assert.deepEqual(roofStyle({ ...building, rc: 'nope' }, { year: 1880 }), roofStyle(building, { year: 1880 }));
});

test('roofStyle_Churches_SomeCopperGreen', () => {
  const churches = Array.from({ length: 400 }, (_, id) => roofStyle({ id: id * 7919 + 13, roof: 'gable' }, { year: 1850, gkat: 1060, gklas: 1272 }));
  const copper = share(churches, (style) => style.kind === 'copper');
  assert.ok(copper >= 0.2 && copper <= 0.5, `copper ${copper}`);
  const houses = Array.from({ length: 400 }, (_, id) => roofStyle({ id: id * 7919 + 13, roof: 'gable' }, { year: 1850, gkat: 1020, gklas: 1122 }));
  assert.equal(houses.filter((style) => style.kind === 'copper').length, 0);
});
