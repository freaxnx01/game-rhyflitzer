// #536: the YouTube scene paths -- valid campaths in hochrhein, 20-40 s, near what they show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCamPath, buildTrack } from '../campath.js';

const BASE = new URL('../marketing/youtube/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('scenes.json', BASE), 'utf8'));
const landmarks = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8')).anchors.landmarks;
const nearPoint = (near) => (typeof near === 'string' ? landmarks[near] : near);

test('manifest_FourScenes_ExpectedIds', () => {
  assert.equal(manifest.region, 'hochrhein');
  assert.deepEqual(manifest.scenes.map(s => s.id).sort(), ['dampflok', 'hideout', 'holzbruecke', 'plattform']);
});
for (const s of manifest.scenes) {
  test(`scene_${s.id}_TextsInDeAndEn`, () => {
    for (const k of ['title', 'description']) for (const l of ['de', 'en']) assert.ok(s[k]?.[l]?.trim(), `${s.id}.${k}.${l}`);
  });
  test(`scene_${s.id}_ParsesAsHochrheinCamPath`, () => {
    const r = parseCamPath(readFileSync(new URL(s.path, BASE), 'utf8'));
    assert.equal(r.error, undefined, `${s.id}: ${r.error}`);
    assert.equal(r.path.region, 'hochrhein');
  });
  test(`scene_${s.id}_Lasts20To40Seconds`, () => {
    const { path } = parseCamPath(readFileSync(new URL(s.path, BASE), 'utf8'));
    const d = buildTrack(path).duration;
    assert.ok(d >= 20 && d <= 40, `${s.id}: ${d.toFixed(1)} s`);
  });
  test(`scene_${s.id}_EveryWaypointNearItsSubject`, () => {
    const c = nearPoint(s.near);
    assert.ok(c && Number.isFinite(c.x) && Number.isFinite(c.z), `${s.id}: unknown near ${JSON.stringify(s.near)}`);
    const { path } = parseCamPath(readFileSync(new URL(s.path, BASE), 'utf8'));
    for (const [i, p] of path.points.entries()) {
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      assert.ok(d <= s.radius, `${s.id} point ${i}: ${d.toFixed(0)} m > ${s.radius} m`);
    }
  });
}
