#!/usr/bin/env node
// #2211 (C7): cell counts, Node load time and the projected raw patch-cell size for each graphics profile (fitN 4 full,
// 2 light), against the 5 MB budget (G4). Reference: the browser reported 922 cut cells and 57,278 fit cells (full).
import { loadHochrheinNode } from './hochrhein-node.mjs';

function projectedBytes(cut, base, flips, fit, cutN, fitN) {
  return cut * (cutN + 1) ** 2 * 2 + base * (cutN + 1) ** 2 * 2 + flips * cutN ** 2 + fit * (fitN + 1) ** 2 * 2 + 16 * (cut + fit);   // 16 bytes/record for the key + bookkeeping
}

for (const [label, fitN] of [['full', 4], ['light', 2]]) {
  const t0 = performance.now();
  const { HW } = await loadHochrheinNode({ fitN });
  const ms = performance.now() - t0;
  const HT = HW.terrain;
  const cut = HT.cutCells.size, base = HT.cutBase.size, flips = HT.cutFlips.size, fit = HT.fitCells.size;
  const bytes = projectedBytes(cut, base, flips, fit, HT.CUT_N, HT.FIT_N);
  const mb = bytes / (1024 * 1024);
  console.log(`${label} (fitN ${fitN}): CUT_N=${HT.CUT_N} FIT_N=${HT.FIT_N} cutCells=${cut} cutBase=${base} cutFlips=${flips} fitCells=${fit} load=${ms.toFixed(0)}ms projected=${mb.toFixed(2)}MB (budget 5MB)`);
}
