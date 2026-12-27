import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newFinds, countFinds, loadFound, saveFound, loadHuntOn, saveHuntOn, miniDots, findText } from '../poc/webgpu-zuerich/js/zuerich-fountain-hunt.js';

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
