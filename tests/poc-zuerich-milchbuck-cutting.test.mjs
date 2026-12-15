// PoC Zürich (#2073): what the two Milchbuck ramp mouths draw beside the ground -- the cutting of portal 37 and the closing wall
// of portal 44. Measured before anything was changed (docs/ai-notes/2026-12-14-milchbuck-cutting-measure.md); these are the checks
// the measured numbers turned into. Over the committed frame, like poc-zuerich-portals-data.test.mjs: data/index.json's tiles,
// data/tunnels.json and the baked data/portals.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PORTAL, toWorld } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { tileHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-heights.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const frame = JSON.parse(readFileSync(new URL('index.json', DATA), 'utf8'));
const { portals } = JSON.parse(readFileSync(new URL('portals.json', DATA), 'utf8'));
const groundAt = tileHeightAt(frame, (id) => {
  const file = new URL(`tiles/${id}.zth`, DATA);
  return existsSync(file) ? readFileSync(file) : null;
});

const MOUTH_SAMPLE = PORTAL.bake;   // m between the samples across a closing wall: the grid the bake walks itself
const ROUNDING = 0.005;             // m: half the step the baked heights are rounded to (round2), so a comparison may miss by that

// The ground under the whole width of an open portal's closing wall: the merged openings plus PORTAL.close on each side, at the
// mouth line. NaN (outside the loaded tiles) is left out, the way the bake's Math.min over the same samples skips it.
function groundUnderClosingWall(portal) {
  const from = portal.openings[0][0] - PORTAL.close;
  const to = portal.openings[portal.openings.length - 1][1] + PORTAL.close;
  const ys = [];
  for (let lat = from; lat <= to + 1e-9; lat += MOUTH_SAMPLE) {
    const y = groundAt(...toWorld(portal, 0, lat));
    if (Number.isFinite(y)) ys.push(y);
  }
  return ys;
}

const openPortals = portals.filter((portal) => portal.cls === 'open');

/**
 * #2073: an open portal's closing wall used to stand from the tube's own floor up to `top`, whatever the ground beside the mouth
 * did. At the Milchbuck mouth (portal 44) the ground falls from 35.01 m on the hill side to 30.14 m on the valley side while the
 * floor lies at 31.53 m, so its outer pier -- 2 m wide and 6 m tall -- hung 1.39 m over the ground: the dark plate the issue
 * reports sticking out beside the right portal. The baked `foot` is where the wall really reaches down to.
 */
test('test_openPortal_closingWall_reachesDownToTheGround', () => {
  for (const portal of openPortals) {
    const ys = groundUnderClosingWall(portal);
    assert.ok(ys.length > 0, `portal ${portal.id}: no tile under its mouth`);
    const lowest = Math.min(...ys);
    assert.ok(typeof portal.foot === 'number', `portal ${portal.id}: no baked foot`);
    assert.ok(portal.foot <= lowest + ROUNDING,
      `portal ${portal.id}: the closing wall stands ${(portal.foot - lowest).toFixed(2)} m over the ground (foot ${portal.foot}, lowest ground ${lowest.toFixed(2)})`);
  }
});

// The wall is let into the ground, not sunk to the bottom of the valley: it reaches down to the lowest ground it spans and no
// further, so it is still the tube's floor that the mouth itself stands on.
test('test_openPortal_closingWall_footIsNotBelowTheGroundItSpans', () => {
  for (const portal of openPortals) {
    const lowest = Math.min(...groundUnderClosingWall(portal));
    assert.ok(portal.foot >= Math.min(lowest, portal.floor) - ROUNDING,
      `portal ${portal.id}: foot ${portal.foot} is under both the ground (${lowest.toFixed(2)}) and the floor (${portal.floor})`);
  }
});

// A buried mouth gets no wall at all, and a hill portal's head wall stands on its own cutting's apron: neither has a foot to bake.
test('test_hillAndBuriedPortals_haveNoClosingWallFoot', () => {
  for (const portal of portals.filter((p) => p.cls !== 'open')) {
    assert.equal(portal.foot, null, `portal ${portal.id} (${portal.cls}) has a closing wall foot`);
  }
});
