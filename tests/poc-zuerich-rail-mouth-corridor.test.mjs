// PoC Zürich (#2502): a rail portal's mouth batter may not raise the ground in front of the mouth. Every batter point lies
// behind the mouth line (batterOfMouth drops the ones in front), but gradedHeightAt interpolates the 4 m cells that straddle
// the line, so points behind it still lift the ground 0-4 m in front -- the regression of #2387 that buried the rail tracks
// (portal 23 ended about 5 m early). Over the committed frame, like poc-zuerich-portals-data.test.mjs: data/index.json's
// tiles, data/tunnels.json and the baked data/portals.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { toWorld } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { tileHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-heights.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', DATA), 'utf8'));
const { portals } = JSON.parse(readFileSync(new URL('portals.json', DATA), 'utf8'));
const raw = tileHeightAt(index, (id) => {
  const file = new URL(`tiles/${id}.zth`, DATA);
  return existsSync(file) ? readFileSync(file) : null;
});

const LATTICE = { x0: index.tile.x0, z0: index.tile.z0, step: index.step };
const SAMPLE = 0.5;      // m between the samples of the corridor, both across and in front
const REACH = 10;        // m in front of the mouth the corridor reaches
const SIDE = 1;          // m either side of the openings' outer edges
const MAX_RAISE = 0.5;   // m the graded ground may stand over the raw one in front of the mouth

/**
 * #2502: the corridor in front of every rail portal's mouth (|lat| <= the openings' outer edges + SIDE, 0-REACH m in front)
 * stays at the raw ground: the mouth batter's points behind the mouth line must not lift it through the cells that straddle
 * the line, or the tracks run into a bank (portal 19 read 5.33 m on the broken data).
 */
test('railMouths_batter_neverRaisesTheGroundInFrontOfTheMouth', () => {
  const raised = [];
  for (const portal of portals.filter((p) => p.kind === 'rail' && p.batter?.length > 0)) {
    const graded = gradedHeightAt(raw, LATTICE, portal.batter);
    const from = portal.openings[0][0] - SIDE;
    const to = portal.openings[portal.openings.length - 1][1] + SIDE;
    let worst = 0;
    for (let lat = from; lat <= to + 1e-9; lat += SAMPLE) {
      for (let d = -REACH; d <= 1e-9; d += SAMPLE) {
        const [x, z] = toWorld(portal, d, lat);
        const here = raw(x, z);
        if (!Number.isFinite(here)) continue;
        worst = Math.max(worst, graded(x, z) - here);
      }
    }
    if (worst > MAX_RAISE) raised.push(`portal ${portal.id} (${portal.name}): ${worst.toFixed(2)} m over the raw ground`);
  }
  assert.deepEqual(raised, [], `rail mouths the mouth batter raises more than ${MAX_RAISE} m in front of the mouth`);
});
