// #2055: the Brunau deck joints meet at one height. #1789 brought every deck within 1 m per step along itself, but left the
// 2.2 m step where decks meet each other unmeasured: 137881933 met 78508613 and 438296341 at -1907.8,3142.7, 42.12 vs 44.33.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const BOX = { x0: -2000, x1: -1500, z0: 2780, z1: 3360 };
const JOINT = 4;     // m: two piece ends this close are one joint
const MAX_DY = 1.0;  // m of height between the two ends

const dir = new URL('../poc/webgpu-zuerich/data/tiles/', import.meta.url);
const inBox = ([x, z]) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;

function endsInBox() {
  const ends = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    for (const p of JSON.parse(fs.readFileSync(new URL(name, dir))).bridges.pieces) {
      if (p.road.cls === 'service' || p.foot) continue;
      for (const [pt, [, y]] of [[p.pts[0], p.prof[0]], [p.pts.at(-1), p.prof.at(-1)]]) {
        if (inBox(pt)) ends.push({ id: p.road.id, pt, y });
      }
    }
  }
  return ends;
}

test('brunauDeckJoints_inTheCommittedTiles_meetWithinOneMetre', () => {
  const ends = endsInBox();
  const bad = [];
  let joints = 0;
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i], b = ends[j];
    if (a.id === b.id || Math.hypot(a.pt[0] - b.pt[0], a.pt[1] - b.pt[1]) > JOINT) continue;
    joints++;
    if (Math.abs(a.y - b.y) > MAX_DY) bad.push(`${a.id} / ${b.id} at ${a.pt.map((v) => v.toFixed(1))}: ${a.y} vs ${b.y}`);
  }
  assert.ok(joints >= 8, `${joints} joints measured`);
  assert.deepEqual(bad, []);
});
