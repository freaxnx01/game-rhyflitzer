// Light road gap fix: light's 8 m fit lattice takes full's 4 m road fit at its nodes (terrainpatch.js buildCoarseFit),
// lowered only where an 8 m triangle would stand over a carriageway. Checked on the committed bakes (the drift tests keep
// those equal to the live build): before the fix light used its own 11.8 m band and 11.3 m sag and sat 0.3-0.6 m lower.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeTerrainBake } from '../terrainbake.js';

const ROOT = new URL('../', import.meta.url);
const readBake = (profile) => decodeTerrainBake(new Uint8Array(readFileSync(new URL(`data/bake_hochrhein_${profile}_terrain.bin`, ROOT))));
const CM = 0.02;   // both bakes store whole cm

test('lightFit_atItsNodes_isFullsFitLoweredOnly', () => {
  const light = readBake('light'), full = readBake('full'), fullFit = new Map(full.fit.map((r) => [r.key, r.p]));
  const nL = light.header.fitN, nF = full.header.fitN, step = nF / nL, WL = nL + 1, WF = nF + 1;
  let shared = 0, equal = 0, worstOver = -Infinity;
  for (const { key, p } of light.fit) {
    const q = fullFit.get(key); if (!q) continue;
    for (let b = 0; b < WL; b++) for (let k = 0; k < WL; k++) {
      const d = p[b * WL + k] - q[b * step * WF + k * step];
      shared++; if (Math.abs(d) <= CM) equal++; worstOver = Math.max(worstOver, d);
    }
  }
  assert.ok(shared > 100000, `too few shared fit nodes (${shared})`);
  assert.ok(worstOver <= CM, `a light node stands ${worstOver.toFixed(2)} m over full's fit`);
  // 0.85, not 0.9: since full's band lies at the profile (no sag), an 8 m triangle over a bend or crown stands over it more
  // often; light leaves up to 10 cm (LIGHT_POKE) and lowers the rest -- 88.6 % at the change
  assert.ok(equal / shared >= 0.85, `only ${(100 * equal / shared).toFixed(1)} % of light's nodes are full's fit`);
});
