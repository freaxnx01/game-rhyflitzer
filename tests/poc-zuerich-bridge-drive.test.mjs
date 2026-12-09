// #1511 follow-up: every road bridge over the Limmat can be driven onto from its bank and across, with the page's own car
// simulation (the game's drive step against the decks, terrain and walls the page builds). The Playwright check before only put
// the car onto a deck, it never drove onto one, so a bank end that stopped the car went unnoticed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { pointInRing, heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { markWaterCrossings } from '../poc/webgpu-zuerich/js/zuerich-crossings.js';
import { prepareWater } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { createBridges, isFootbridge } from '../poc/webgpu-zuerich/js/zuerich-bridges.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { FIXTURE_GRID, tileOf } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';

const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const terrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
const slice = sliceWorld(world);
slice.roads = markWaterCrossings(slice.roads, slice.water, (x, z) => heightAt(terrain, x, z));
slice.water = prepareWater(slice, terrain);
const bridges = createBridges(slice.roads, terrain);
const sim = createCarSim(viewFromSlice(slice, terrain, bridges));

const APPROACH = 25;   // m of bank road before the deck end
const PAST = 8;        // m past the far end that count as across
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.5;

// The Limmat crossings, as bank-to-bank lines: each named road bridge's pieces joined end to end (OSM splits a deck at every
// joint), and the unnamed carriageways on their own. Lines of the data, so a new bridge in world.json gets checked too.
function crossings() {
  const limmat = slice.water.filter((b) => b.name === 'Limmat');
  const wet = (x, z) => limmat.some((b) => b.rings.some((ring) => pointInRing(x, z, ring)));
  const roads = slice.roads.filter((r) => r.bridge && !isFootbridge(r) && r.pts.length >= 2);
  const lines = [];
  const used = new Set();
  for (const seed of roads) {
    if (used.has(seed)) continue;
    let pts = [...seed.pts];
    used.add(seed);
    for (let grew = true; grew;) {
      grew = false;
      for (const other of roads) {
        if (used.has(other) || other.n !== seed.n || !seed.n) continue;
        const [a, b] = [other.pts[0], other.pts[other.pts.length - 1]];
        if (near(pts[pts.length - 1], a)) pts = [...pts, ...other.pts.slice(1)];
        else if (near(pts[pts.length - 1], b)) pts = [...pts, ...[...other.pts].reverse().slice(1)];
        else if (near(pts[0], b)) pts = [...other.pts.slice(0, -1), ...pts];
        else if (near(pts[0], a)) pts = [...[...other.pts].reverse().slice(0, -1), ...pts];
        else continue;
        used.add(other);
        grew = true;
      }
    }
    const [a, b] = [pts[0], pts[pts.length - 1]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (length >= 30 && wet(...mid)) lines.push({ name: `${seed.n || seed.cls} ${seed.id}`, a, b, length });
  }
  return lines;
}

// Gas held, the wheel only to keep the line (a look 10 m ahead), as a player keeping to the road would.
function driveAcross(from, to, car = sim) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / length;
  const uz = (to[1] - from[1]) / length;
  const heading = Math.atan2(uz, ux);
  car.setPose({ x: from[0] - ux * APPROACH, z: from[1] - uz * APPROACH, th: heading });
  const P = car.P;
  let furthest = -Infinity;
  let lowestOverWater = Infinity;
  for (let i = 0; i < 60 * 30; i++) {
    const along = (P.x - from[0]) * ux + (P.z - from[1]) * uz;
    const side = (P.x - from[0]) * -uz + (P.z - from[1]) * ux;
    let turn = heading + Math.atan2(-side, 10) - P.th;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    car.step({ gas: 1, brake: 0, steer: turn > 0.02 ? 1 : turn < -0.02 ? -1 : 0, hb: 0, nitro: 0 });
    furthest = Math.max(furthest, along);
    if (along > length * 0.3 && along < length * 0.7) lowestOverWater = Math.min(lowestOverWater, P.y);
    if (along > length + PAST) break;
  }
  return { furthest, lowestOverWater, length };
}

// #1545: the deck areas (squares over the water, the Rathausbrücke) from the end of one bank road to the end of another: of the
// ground roads ending on the outline, the two ends at least 30 m apart whose roads lead most straight onto and off the line.
function areaCrossings() {
  const unit = (dx, dz) => { const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
  return bridges.areas.map((area) => {
    const onOutline = ([x, z]) => area.ring.some((p, i) => {
      const q = area.ring[(i + 1) % area.ring.length];
      const dx = q[0] - p[0], dz = q[1] - p[1], len2 = dx * dx + dz * dz || 1;
      const u = Math.min(1, Math.max(0, ((x - p[0]) * dx + (z - p[1]) * dz) / len2));
      return Math.hypot(x - p[0] - dx * u, z - p[1] - dz * u) <= 2;
    });
    // each road end on the outline with the direction its road leads away from it
    const ends = slice.roads.filter((r) => !r.bridge && r.pts.length >= 2).flatMap((r) => [
      { at: r.pts[0], away: unit(r.pts[1][0] - r.pts[0][0], r.pts[1][1] - r.pts[0][1]) },
      { at: r.pts[r.pts.length - 1], away: unit(r.pts[r.pts.length - 2][0] - r.pts[r.pts.length - 1][0], r.pts[r.pts.length - 2][1] - r.pts[r.pts.length - 1][1]) }
    ]).filter((end) => onOutline(end.at));
    let best = null;
    for (const a of ends) {
      for (const b of ends) {
        const length = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
        if (length < 30) continue;
        const [ux, uz] = unit(b.at[0] - a.at[0], b.at[1] - a.at[1]);
        const score = -(a.away[0] * ux + a.away[1] * uz) + (b.away[0] * ux + b.away[1] * uz);
        if (!best || score > best.score) best = { name: `${area.road.n} ${area.road.id}`, a: a.at, b: b.at, length, score };
      }
    }
    return best;
  }).filter(Boolean);
}

const lines = [...crossings(), ...areaCrossings()];

test('crossings_coverTheLimmatRoadBridges', () => {
  const names = lines.map((l) => l.name).join(' | ');
  for (const name of ['Quaibrücke', 'Münsterbrücke', 'Rudolf-Brun-Brücke', 'Bahnhofbrücke', 'Walchebrücke', 'Hilfsbrücke Süd', 'Rathausbrücke']) {
    assert.ok(names.includes(name), `${name} missing in ${names}`);
  }
});

for (const line of lines) {
  for (const [label, from, to] of [['a to b', line.a, line.b], ['b to a', line.b, line.a]]) {
    test(`driveAcross_${line.name}_${label}_fromTheBankOntoTheDeckAndOver`, () => {
      const run = driveAcross(from, to);
      assert.ok(run.furthest >= run.length + PAST, `stopped ${run.furthest.toFixed(1)} m along a ${run.length.toFixed(1)} m crossing`);
      assert.ok(run.lowestOverWater > 8, `dropped to ${run.lowestOverWater.toFixed(2)} m over the river`);
    });
  }
}

// #1551: the same drive with the car on the tiled world (cutWorld on the fixture, all 16 tiles of FIXTURE_GRID loaded), over a
// crossing whose two ends lie in different tiles.
test('driveAcross_tiledWorld_overATileEdge', () => {
  const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
  const readJson = (name) => JSON.parse(read(name));
  const out = cutWorld({
    world, terrain: parseMmh(read('terrain.mmh')), gwr: readJson('gwr.json'), parks: readJson('parks.json'),
    stations: readJson('stations.json'), districts: readJson('districts.json'), places: [],
    facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
    meta: readJson('meta.json')
  }, FIXTURE_GRID, { landmarks: LANDMARKS });
  const tiled = createTiledWorld({ index: out.index, coarse: out.coarse, global: out.global, grid: FIXTURE_GRID });
  for (const [id, files] of out.tiles) tiled.addTile(id, files);
  const tileKey = ([x, z]) => { const t = tileOf(x, z, FIXTURE_GRID); return `${t.i}_${t.j}`; };
  const line = lines.find((l) => tileKey(l.a) !== tileKey(l.b));
  assert.ok(line, 'a crossing over a tile edge');
  const run = driveAcross(line.a, line.b, createCarSim(tiled));
  assert.ok(run.furthest >= run.length + PAST, `${line.name}: stopped ${run.furthest.toFixed(1)} m along a ${run.length.toFixed(1)} m crossing`);
  assert.ok(run.lowestOverWater > 8, `${line.name}: dropped to ${run.lowestOverWater.toFixed(2)} m over the river`);
});
