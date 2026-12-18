import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEALED, createRoleSeal, assertOpen } from '../roleseal.js';

const setup = () => { const built = []; return { built, seal: createRoleSeal((role, list) => { built.push(role); return { role, n: list.length }; }) }; };

test('seal_listedRole_builtNowAndSealed', () => {
  const { built, seal } = setup(), a = { grass: [1, 2], road: [3] };
  seal.seal([a], ['grass']);
  assert.deepEqual(built, ['grass']); assert.equal(a.grass, SEALED); assert.deepEqual(a.road, [3]);
});
test('seal_keepsKeyOrder', () => {
  const { seal } = setup(), a = { road: [1], grass: [2], wall: [3] };
  seal.seal([a], ['grass']);
  assert.deepEqual(Object.keys(a), ['road', 'grass', 'wall']);
});
test('seal_null_everyRoleOfEveryLayer', () => {
  const { built, seal } = setup(), a = { grass: [1] }, b = { wall: [2], roof: [3] };
  seal.seal([a, b], null);
  assert.deepEqual(built, ['grass', 'wall', 'roof']); assert.equal(b.roof, SEALED);
});
test('seal_twice_buildsOnce', () => { const { built, seal } = setup(), a = { grass: [1] }; seal.seal([a], ['grass']); seal.seal([a], null); assert.deepEqual(built, ['grass']); });
test('take_sealed_storedMeshNoRebuild', () => {
  const { built, seal } = setup(), a = { grass: [1, 2] };
  seal.seal([a], ['grass']);
  assert.deepEqual(seal.take(a, 'grass'), { role: 'grass', n: 2 });
  assert.deepEqual(built, ['grass']); assert.equal('grass' in a, false);
});
test('take_open_buildsNow', () => {
  const { built, seal } = setup(), a = { road: [1, 2, 3] };
  assert.deepEqual(seal.take(a, 'road'), { role: 'road', n: 3 }); assert.deepEqual(built, ['road']); assert.equal('road' in a, false);
});
test('take_sameRoleTwoLayers_keptApart', () => {
  const { seal } = setup(), a = { wall: [1] }, b = { wall: [1, 2] };
  seal.seal([a, b], ['wall']);
  assert.equal(seal.take(b, 'wall').n, 2); assert.equal(seal.take(a, 'wall').n, 1);
});
test('assertOpen_sealed_throwsNamingRole', () => assert.throws(() => assertOpen(SEALED, 'grass'), /grass/));
test('SEALED_directPush_throws', () => assert.throws(() => SEALED.push(1), TypeError));
