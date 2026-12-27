import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newFinds, countFinds, loadFound, saveFound, loadHuntOn, saveHuntOn, miniDots, findText,
  CHURCH_REACH, churchDistance, newChurchFinds, countChurches, kreisRows, churchDots, churchText, huntStrings
} from '../poc/webgpu-zuerich/js/zuerich-fountain-hunt.js';

const rows = [['a', 0, 0, 0, 2, 1, 1], ['b', 20, 0, 2, 3, 1, 1], ['c', 40, 0, 1, 1, 0, 0]];
const storage = (start = {}) => {
  const data = { ...start };
  return { data, getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
};
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };

test('newFinds_WithinReachAndNotFoundYet', () => {
  assert.deepEqual(newFinds(rows, new Set(), 5, 0).map((row) => row[0]), ['a']);
  assert.deepEqual(newFinds(rows, new Set(), 5.1, 0), []);
  assert.deepEqual(newFinds(rows, new Set(['a']), 0, 0), []);
});

test('countFinds_TotalFiguresAndKreise_IgnoresUnknownNumbers', () => {
  assert.deepEqual(countFinds(rows, new Set(['b', 'gone'])), {
    found: 1, total: 3, figures: { found: 1, total: 1 },
    kreise: [{ kreis: 1, found: 1, total: 2 }, { kreis: 0, found: 0, total: 1 }]
  });
});

test('storage_RoundTripBrokenAndBlocked', () => {
  const store = storage();
  saveFound(store, new Set(['880.1', '7']));
  assert.deepEqual([...loadFound(store)].sort(), ['7', '880.1']);
  for (const bad of ['{', '{"a":1}', 'null', '5']) assert.equal(loadFound(storage({ 'zh-fountains': bad })).size, 0, bad);
  saveHuntOn(store, true);
  assert.equal(store.data['zh-fountains-on'], '1');
  assert.equal(loadHuntOn(store), true);
  assert.equal(loadHuntOn(storage()), false);
  assert.doesNotThrow(() => { saveFound(blocked, new Set()); saveHuntOn(blocked, true); });
  assert.equal(loadFound(blocked).size, 0);
  assert.equal(loadHuntOn(blocked), false);
});

test('miniDots_OnlyInsideTheBox_InPixels', () => {
  const box = { x0: -10, x1: 30, z0: -20, z1: 20 };
  assert.deepEqual(miniDots(rows, new Set(['b']), box, 200), [
    { x: 50, y: 100, kind: 0, found: false }, { x: 150, y: 100, kind: 2, found: true }
  ]);
});

test('findText_KindMaterialWater', () => {
  assert.equal(findText([rows[0]], 'de'), '⛲ Trogbrunnen · Beton · Wasser an');
  assert.equal(findText([rows[1]], 'en'), '★ Figure fountain · metal · water on');
  assert.equal(findText([rows[2], rows[0]], 'de'), '⛲ Säulenbrunnen · Naturstein · Wasser aus · +1');
  assert.equal(findText([['d', 0, 0, 0, 0, 1, 1]], 'en'), '⛲ Trough fountain · water on');
});

test('findText_wallFountain_namesItsKind', () => {
  const wall = ['1237', 0, 0, 3, 2, 1, 2];   // #2732: the Aqui-Brunnen
  assert.equal(findText([wall], 'de'), '⛲ Wandbrunnen · Beton · Wasser an');
  assert.equal(findText([wall], 'en'), '⛲ Wall fountain · concrete · water on');
});

// #2763: churches. Row: [id, name|null, cx, cz, kreis, x0, z0, x1, z1, footprint (flat ring) or 0]
const square = ['sq', 'Münster', 50, 50, 1, 40, 40, 60, 60, [40, 40, 60, 40, 60, 60, 40, 60]];
const diamond = ['di', null, 200, 0, 2, 180, -20, 220, 20, [200, -20, 220, 0, 200, 20, 180, 0]];   // rotated: its box is coarser than its outline
const landmark = ['lm', 'Grossmünster', 0, 0, 0, -10, -10, 10, 10, 0];
const churches = [square, diamond, landmark];

test('churchDistance_FootprintBoxAndInside', () => {
  assert.equal(churchDistance(square, 50, 50), 0);
  assert.equal(churchDistance(square, 70, 50), 10);
  assert.equal(churchDistance(square, 70, 70), Math.hypot(10, 10));
  assert.equal(churchDistance(landmark, 25, 0), 15);   // no footprint: the box
  assert.ok(churchDistance(diamond, 220, 20) > 14 && churchDistance(diamond, 220, 20) < 15, 'the diamond corner of its box is 14.1 m off the outline');
});

test('newChurchFinds_WithinReachOfTheFootprint_NotTheCentre', () => {
  assert.equal(CHURCH_REACH, 25);
  assert.deepEqual(newChurchFinds(churches, new Set(), 84.9, 50).map((row) => row[0]), ['sq']);   // 24.9 m from the wall, 34.9 m from the centre
  assert.deepEqual(newChurchFinds(churches, new Set(), 85.1, 50), []);
  assert.deepEqual(newChurchFinds(churches, new Set(['sq']), 50, 50), []);
  assert.deepEqual(newChurchFinds(churches, new Set(), 220, 20).map((row) => row[0]), ['di']);   // the box corner is inside the box, the outline is 14 m away
  assert.deepEqual(newChurchFinds(churches, new Set(), 230, 20).map((row) => row[0]), ['di']);   // 21 m from the outline: found, though 36 m from the centre
  assert.deepEqual(newChurchFinds(churches, new Set(), 240, 30), []);
});

test('countChurches_TotalAndKreise_IgnoresUnknownIds', () => {
  assert.deepEqual(countChurches(churches, new Set(['di', 'gone'])), {
    found: 1, total: 3, kreise: [{ kreis: 1, found: 0, total: 1 }, { kreis: 2, found: 1, total: 1 }, { kreis: 0, found: 0, total: 1 }]
  });
});

test('kreisRows_MergesFountainsAndChurches_OutsideLast', () => {
  const merged = kreisRows(countFinds(rows, new Set(['a'])), countChurches(churches, new Set(['sq'])));
  assert.deepEqual(merged, [
    { kreis: 1, fountains: { found: 1, total: 2 }, churches: { found: 1, total: 1 } },
    { kreis: 2, fountains: { found: 0, total: 0 }, churches: { found: 0, total: 1 } },
    { kreis: 0, fountains: { found: 0, total: 1 }, churches: { found: 0, total: 1 } }
  ]);
});

test('storage_ChurchesInTheirOwnKey_FountainsUntouched', () => {
  const store = storage({ 'zh-fountains': '["a"]' });
  saveFound(store, new Set(['sq']), 'zh-churches');
  assert.deepEqual([...loadFound(store, 'zh-churches')], ['sq']);
  assert.deepEqual([...loadFound(store)], ['a']);   // fountain progress from before #2763 is read as before
  assert.equal(store.data['zh-fountains'], '["a"]');
  assert.equal(loadFound(storage(), 'zh-churches').size, 0);
});

test('churchDots_OnlyInsideTheBox_InPixels', () => {
  const box = { x0: -20, x1: 80, z0: -20, z1: 80 };
  assert.deepEqual(churchDots(churches, new Set(['sq']), box, 100), [
    { x: 70, y: 70, found: true }, { x: 20, y: 20, found: false }
  ]);
});

test('churchText_NamePlaceholderAndExtras_NoYear', () => {
  assert.equal(churchText([square], 'de'), '⛪ Münster');
  assert.equal(churchText([diamond], 'de'), '⛪ Kirche');   // a placeholder name never shows its OSM number
  assert.equal(churchText([diamond], 'en'), '⛪ Church');
  assert.equal(churchText([square, diamond, landmark], 'en'), '⛪ Münster · +2');
});

test('huntStrings_ChurchTexts_DeAndEn', () => {
  assert.equal(huntStrings('en').hint, 'Fountains & churches');
  assert.equal(huntStrings('de').churches, '⛪ Kirchen');
  assert.equal(huntStrings('en').churches, '⛪ Churches');
  assert.equal(huntStrings('de').churchesFailed, 'Kirchen konnten nicht geladen werden');
});
