import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WINKELACKER10, WINKELACKER_ROLES, isWinkelacker10, winkelToWorld, winkelackerParts, winkelackerStreetPoint, windowCentres } from '../winkelacker10.js';

const RECT = [1965.18, -323.04, 17.19, 15.48, -1.7484];   // data/world_hochrhein.json, building 1326045746
const parts = winkelackerParts(RECT);
const byName = (name) => parts.find((p) => p.name === name);
const world = (p) => winkelToWorld(RECT[0], RECT[1], RECT[4], p.u, p.v);

test('isWinkelacker10_matchesOnlyTheOsmId', () => {
  assert.equal(isWinkelacker10({ id: 1326045746 }), true);
  assert.equal(isWinkelacker10({ id: 171822634 }), false);
  assert.equal(isWinkelacker10(null), false);
});

test('winkelackerParts_everyPart_hasFiniteSizesAndAKnownRole', () => {
  assert.ok(parts.length >= 12);
  for (const p of parts) {
    for (const k of ['u', 'v', 'y', 'lu', 'lv', 'h']) assert.ok(Number.isFinite(p[k]), `${p.name}.${k}`);
    assert.ok(p.lu > 0 && p.lv > 0 && p.h > 0, p.name);
    assert.ok(WINKELACKER_ROLES.includes(p.role), `${p.name}: ${p.role}`);
  }
});

test('winkelackerParts_concreteSkins_lieOnTheEastSide', () => {
  for (const name of ['concreteBody', 'concreteAttic']) assert.ok(world(byName(name)).x > RECT[0] + 6, name);
});

test('winkelackerParts_topFloor_standsInTheNorthernPart', () => {
  const a = world(byName('attic'));
  assert.ok(a.z < RECT[1] - 2, `attic z ${a.z}`);   // game z grows to the south
  assert.ok(a.x > RECT[0], `attic x ${a.x}: set back from the west edge`);
});

test('winkelackerParts_loggia_isAtTheSouthWestCorner_onTheRoad', () => {
  const b = world(byName('balcony'));
  assert.ok(b.x < RECT[0] - 3 && b.z > RECT[1] + 3, `balcony ${b.x} ${b.z}`);
});

test('winkelackerParts_heights_matchTheStoreys', () => {
  const top = Math.max(...parts.map((p) => p.y + p.h));   // windows sit below the attic roof
  assert.ok(Math.abs(top - WINKELACKER10.top) < 1e-9, `top ${top}`);
  assert.equal(byName('roofSlab').y, WINKELACKER10.bodyTop);
  const body = byName('bodyMain');
  assert.ok(Math.abs(body.y + body.h - WINKELACKER10.bodyTop) < 1e-9);
  assert.ok(Math.abs(WINKELACKER10.floor0 - body.y - 3) < 1e-9, 'the storey grid starts one 3 m tile above the box foot');
});

test('winkelackerParts_noPart_reachesPastTheSlabOverhang', () => {
  const [, , w, d] = RECT, m = WINKELACKER10.overhang + 1e-9;
  for (const p of parts) {
    assert.ok(Math.abs(p.u) + p.lu / 2 <= w / 2 + m, `${p.name} along u`);
    assert.ok(Math.abs(p.v) + p.lv / 2 <= d / 2 + m, `${p.name} along v`);
  }
});

test('winkelackerStreetPoint_liesOnTheWestFront', () => {
  const s = winkelackerStreetPoint(RECT), p = winkelToWorld(RECT[0], RECT[1], RECT[4], s.u, s.v);
  assert.ok(p.x < RECT[0] - 6, `street point x ${p.x}`);
});

test('windowCentres_keepEveryWindowAMetreFromTheFaceEnds', () => {
  for (const len of [3.5, 7.0, 11.48, 12.19, 15.48, 17.19]) {
    for (const c of windowCentres(len)) assert.ok(Math.abs(c) + 0.9 <= len / 2 - 1.0 + 1e-9, `len ${len}, centre ${c}`);
  }
  assert.equal(windowCentres(15.48).length, 3);
});

test('winkelackerParts_windows_sitOnTheStoreysAndClearOfTheCorners', () => {
  const [, , w, d] = RECT, wins = parts.filter((p) => p.role === 'blindWindow');
  assert.ok(wins.length >= 12, `windows ${wins.length}`);
  for (const p of wins) {
    assert.ok(p.y >= WINKELACKER10.floor0 + 0.9 - 1e-9, `${p.name} sill ${p.y}`);
    if (p.lv < p.lu) assert.ok(Math.abs(p.u) + p.lu / 2 <= w / 2 - 1.0 + 1e-9, `${p.name} near a corner`);
    else assert.ok(Math.abs(p.v) + p.lv / 2 <= d / 2 - 1.0 + 1e-9, `${p.name} near a corner`);
  }
});

test('winkelackerParts_cornerPost_staysBehindTheBalconyRails', () => {
  // the post's outer faces in the rails' outer planes z-fought (flicker where post and rail cross)
  const post = byName('cornerPost'), west = byName('balconyRailWest'), south = byName('balconyRailSouth');
  const outer = (c, half) => Math.abs(c) + half;
  assert.ok(outer(west.v, west.lv / 2) - outer(post.v, post.lv / 2) >= 0.1, 'post behind the west rail');
  assert.ok(outer(south.u, south.lu / 2) - outer(post.u, post.lu / 2) >= 0.1, 'post behind the south rail');
});
