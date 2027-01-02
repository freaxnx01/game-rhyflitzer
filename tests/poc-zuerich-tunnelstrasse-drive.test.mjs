// #2837: the Tunnelstrasse's underpass from the Alfred-Escher-Strasse to the Ulmbergtunnel over the committed frame. The cutting of a footpath
// tube's portal laid the two carriageways north of it on its own floor, 2.3 and 3 m over the street, with its wing walls across them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { lineSamples } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { joinedRoads } from '../poc/webgpu-zuerich/tools/cuttings.mjs';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => readFileSync(new URL(name, DATA));
const readJson = (name) => JSON.parse(read(name));
const buffer = (name) => { const file = read(name); return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength); };
const under = readJson('underpasses.json');
const view = createTiledWorld({
  index: readJson('index.json'), coarse: buffer('coarse.zth'), global: readJson('global.json'),
  tunnels: [...readJson('tunnels.json').tunnels, ...under.tunnels], portals: [...readJson('portals.json').portals, ...under.portals],
  cuttings: [...readJson('cuttings.json').cuttings, ...under.cuttings], railBed: readJson('rail-bed.json').points, roadBed: readJson('road-bed.json').points
});
const tiles = view.wanted(-780, 670, 260);
for (const id of tiles) view.addTile(id, { json: read(`tiles/${id}.json`).toString(), zth: buffer(`tiles/${id}.zth`), trees: [] });
const roads = joinedRoads(tiles.map((id) => view.tile(id).data));

const LEAD = 60;   // m driven before and after the tube
const STEP = 0.3;  // m the car may rise or fall within a metre

// The way through a tube in its traffic direction, 2.5 m a point: the street into it, its axis and the street out of it.
function wayThrough(into, name, out) {
  const street = (id) => roads.find((road) => road.id === id).pts;
  const start = street(into)[street(into).length - 1];
  const gap = ([x, z]) => Math.hypot(x - start[0], z - start[1]);
  const axis = under.tunnels.filter((tunnel) => tunnel.name === name).sort((a, b) => gap(a.pts[0]) - gap(b.pts[0]))[0].pts;
  const before = lineSamples([...street(into)].reverse(), 2.5).filter((_, k) => k > 0 && k * 2.5 <= LEAD).reverse();
  const after = lineSamples(street(out), 2.5).filter((_, k) => k > 0 && k * 2.5 <= LEAD);
  return [...before.map(({ x, z }) => [x, z]), ...axis.map(([x, z]) => [x, z]), ...after.map(({ x, z }) => [x, z])];
}

function drive(way) {
  const sim = createCarSim(view);
  const P = sim.P;
  sim.setPose({ x: way[0][0], z: way[0][1], th: Math.atan2(way[1][1] - way[0][1], way[1][0] - way[0][0]) });
  const track = [[P.x, P.z, P.y]];
  let next = 1;
  for (let i = 0; i < 60 * 60 && next < way.length; i++) {
    while (next < way.length && Math.hypot(P.x - way[next][0], P.z - way[next][1]) < 3.5) next++;
    if (next === way.length) break;
    let turn = Math.atan2(way[next][1] - P.z, way[next][0] - P.x) - P.th;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    sim.step({ gas: Math.hypot(P.vx, P.vz) < 10 ? 1 : 0, brake: 0, steer: turn > 0.03 ? 1 : turn < -0.03 ? -1 : 0, hb: 0, nitro: 0 });
    track.push([P.x, P.z, P.y]);
  }
  return { track, left: way.length - next };
}

function steepest(track) {
  let worst = { by: 0 };
  track.forEach(([x, z, y], k) => {
    for (let n = k + 1; n < track.length && Math.hypot(track[n][0] - x, track[n][1] - z) <= 1; n++) {
      if (Math.abs(track[n][2] - y) > worst.by) worst = { by: Math.abs(track[n][2] - y), x, z };
    }
  });
  return worst;
}

for (const [name, into, out] of [['towardsTheLake', 24150727, 124885474], ['towardsTheUlmbergtunnel', 374428778, 4708285]]) {
  test(`tunnelstrasse_${name}_drivesThroughWithoutAStep`, () => {
    const { track, left } = drive(wayThrough(into, 'Tunnelstrasse', out));
    assert.equal(left, 0, `stuck at (${track.at(-1).map((value) => value.toFixed(1))})`);
    assert.ok(track.some(([x, z, y]) => view.tunnels.inTube(x, z, y)), 'through the tube');
    const { by, x, z } = steepest(track);
    assert.ok(by <= STEP, `${by.toFixed(2)} m within a metre at (${x?.toFixed(1)}, ${z?.toFixed(1)})`);
  });
}
