// #1572: the ground storey's layout -- shops of whole bays with a door and panes between mullions, and the door of a plain
// ground storey. Pure numbers the wall attributes carry; zuerich-facades.js draws them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { parseFacadeParams } from '../poc/webgpu-zuerich/js/zuerich-facade-params.js';
import { streetPiecesOf, buildingPlan } from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';
import { SHOP, shopUnits, shopFront, plainGround, groundLayout } from '../poc/webgpu-zuerich/js/zuerich-shopfront.js';

const read = (path) => fs.readFileSync(new URL(`../poc/webgpu-zuerich/${path}`, import.meta.url));
const readFixture = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const slice = sliceWorld(JSON.parse(readFixture('world.json')));
const terrain = parseMmh(readFixture('terrain.mmh'));
const context = {
  ground: (x, z) => heightAt(terrain, x, z),
  gwr: JSON.parse(readFixture('gwr.json')),
  facadeParams: parseFacadeParams(JSON.parse(read('data/facade-params.json'))),
  streetPieces: streetPiecesOf(slice)
};
const streetWall = (id) => {
  const p = buildingPlan(slice.buildings.find((b) => b.id === id), context);
  const wall = p.walls[p.derivedEdge];
  const length = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
  return { bays: p.streetBays, bayWidth: length / p.streetBays, length };
};

test('shopUnits_285611275_sixBaysOf1m72_areTwoShopsOfThreeBays', () => {
  const { bays, bayWidth } = streetWall(285611275);
  assert.equal(bays, 6);
  const units = shopUnits(bays, bayWidth);
  assert.deepEqual({ unitBays: units.unitBays, units: units.units }, { unitBays: 3, units: 2 });
  assert.ok(Math.abs(units.unitWidth - bayWidth * 3) < 1e-9);
});

test('shopUnits_everyDerivedShopHouse_wholeShopsOfWholeBays_noNarrowerThanADoorAndAPaneWhereTheWallAllows', () => {
  for (const [id, look] of context.facadeParams) {
    if (look.ground !== 'shop') continue;
    const wall = streetWall(Number(id));
    const units = shopUnits(wall.bays, wall.bayWidth);
    assert.equal(units.units * units.unitBays, wall.bays, id);
    assert.ok(Math.abs(units.units * units.unitWidth - wall.length) < 1e-6, id);
    if (wall.length >= SHOP.minUnit) assert.ok(units.unitWidth >= SHOP.minUnit - 1e-9, `${id}: ${units.unitWidth}`);
    assert.ok(units.unitWidth <= 12 || units.unitBays === 1, `${id}: ${units.unitWidth}`);
  }
});

test('shopUnits_noBays_noShop', () => {
  assert.deepEqual(shopUnits(0, 0), { unitBays: 0, units: 0, unitWidth: 0 });
});

test('shopFront_unitOf5m15_doorBesideThePier_threePanesBetweenMullions_allInsideThePiers', () => {
  const front = shopFront(5.15);
  assert.deepEqual(front.door, [SHOP.pier, SHOP.pier + SHOP.door]);
  assert.equal(front.panes, 3);
  assert.ok(front.glazing[0] >= front.door[1] + SHOP.post - 1e-9);
  assert.ok(Math.abs(front.glazing[1] - (5.15 - SHOP.pier)) < 1e-9);
  assert.ok(Math.abs(front.paneWidth * front.panes - (front.glazing[1] - front.glazing[0])) < 1e-9);
});

test('shopFront_everyWidthFromADoorUp_exactlyOneDoor_panesBetweenHalfAMetreAndTwo', () => {
  for (let width = SHOP.minUnit; width <= 14; width += 0.05) {
    const front = shopFront(width);
    assert.ok(front.door[1] - front.door[0] === SHOP.door && front.door[0] >= SHOP.pier, `${width}`);
    assert.ok(front.glazing[1] <= width - SHOP.pier + 1e-9 && front.glazing[0] >= front.door[1], `${width}`);
    if (front.panes > 0) assert.ok(front.paneWidth >= 0.5 && front.paneWidth <= 2.0, `${width}: ${front.paneWidth}`);
    else assert.ok(front.glazing[1] - front.glazing[0] < 0.5 + 1e-9, `${width}`);
  }
});

test('shopFront_narrowerThanADoorAndItsPiers_isAPlainPier', () => {
  assert.deepEqual(shopFront(1.2), { door: null, glazing: null, panes: 0, paneWidth: 0 });
});

test('plainGround_oneDoorInTheMiddleBayOfEveryGroupOfBays_aSingleBayKeepsItsWindow', () => {
  assert.deepEqual(plainGround(1), { unitBays: 1, doorBay: -1 });
  assert.deepEqual(plainGround(3), { unitBays: 3, doorBay: 1 });
  assert.deepEqual(plainGround(4), { unitBays: 4, doorBay: 1 });
  assert.deepEqual(plainGround(8), { unitBays: 4, doorBay: 1 });   // 30067765: eight bays, two doors
  assert.deepEqual(plainGround(0), { unitBays: 0, doorBay: -1 });
});

test('plainGround_everyBayCount_groupsAreWholeAndTheDoorIsInside', () => {
  for (let bays = 2; bays <= 40; bays++) {
    const { unitBays, doorBay } = plainGround(bays);
    assert.equal(bays % unitBays, 0, `${bays}`);
    assert.ok(doorBay >= 0 && doorBay < unitBays, `${bays}`);
  }
});

// what rides in the wall's `shop` vertex attribute: (unit width, panes) for a shop, (unit width, door bay) for a plain ground
test('groundLayout_byGroundKind_isThePairTheWallCarries', () => {
  const shop = groundLayout('shop', 6, 10.3 / 6);
  assert.ok(Math.abs(shop[0] - 5.15) < 1e-9 && shop[1] === 3, JSON.stringify(shop));
  assert.deepEqual(groundLayout('plain', 8, 4.5), [18, 1]);
  assert.deepEqual(groundLayout('arcade', 6, 4.4), [0, 0]);
  assert.deepEqual(groundLayout('shop', 0, 0), [0, 0]);
});
