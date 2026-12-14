// #1332: the cross-slope helpers for the Fridolinsbrücke's approach (abutment) pieces -- a piece that sits beside a
// road takes its edge heights from that road, so the ramp meets the junction road flush instead of standing over it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPROACH_TILT, edgeDrop, crossOffsetAt, approachSurfaceAt, bridgeSurfaceAt } from '../world.js';
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('edgeDrop_roadLowerWithinCap_dropsToRoad', () => { close(edgeDrop(14.95, 14.43), 14.43 - 14.95); });
test('edgeDrop_noRibbon_isZero', () => { close(edgeDrop(14.95, -Infinity), 0); });
test('edgeDrop_roadHigher_isZero', () => { close(edgeDrop(14.95, 15.2), 0); });
test('edgeDrop_roadBeyondMaxDrop_isZero', () => { close(edgeDrop(14.95, 14.95 - APPROACH_TILT.maxDrop - 0.01), 0); });
test('crossOffsetAt_noCross_isZero', () => { close(crossOffsetAt({ hw: 4.2 }, 3, 2), 0); });
test('crossOffsetAt_interpolatesAlongAndAcross', () => {
  const b = { hw: 4, cross: { step: 1, l: [0, -0.4], r: [0, 0] } };
  close(crossOffsetAt(b, 1, -4), -0.4); close(crossOffsetAt(b, 1, 4), 0); close(crossOffsetAt(b, 1, 0), -0.2); close(crossOffsetAt(b, 0.5, -4), -0.2);
});
test('crossOffsetAt_clampsBeyondEdgeAndEnds', () => {
  const b = { hw: 4, cross: { step: 1, l: [0, -0.4], r: [0, 0] } };
  close(crossOffsetAt(b, 1, -6), -0.4); close(crossOffsetAt(b, 5, -4), -0.4); close(crossOffsetAt(b, -1, -4), 0);
});
test('approachSurfaceAt_withoutCross_equalsBridgeSurfaceAt', () => {
  const b = { len: 20, h0: 1, h1: 3, hw: 4.2, fade0: false, fade1: false };
  close(approachSurfaceAt(b, 7, 3), bridgeSurfaceAt(b, 7));
});
test('approachSurfaceAt_withCross_addsOffset', () => {
  const b = { len: 1, h0: 1, h1: 1, hw: 4, fade0: false, fade1: false, cross: { step: 1, l: [-0.3, -0.3], r: [0, 0] } };
  close(approachSurfaceAt(b, 0.5, -4), bridgeSurfaceAt(b, 0.5) - 0.3);
});
