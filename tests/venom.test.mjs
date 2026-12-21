// #1419: the numbers of the de Havilland Venom J-1648 at Flugplatz Schupfart -- its position and heading, the pod's profile,
// the wing outline, the two collider boxes (clear of the Staffelweg, the car park and #1417's jump spot), the three mount
// posts and the decal atlas. venommesh.js builds the meshes from these; only this file is pure enough to unit-test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VENOM, podRadius, wingOutline, venomBoxes, mountPosts, ATLAS, tileUV, boomRadius, boomSurfacePoint } from '../venom.js';

const STAFFELWEG = [[-1014.6, 4716.9], [-1012.8, 4709.7], [-1006.4, 4698.3], [-995.3, 4690.6]], JUMP = STAFFELWEG[0];   // #1417
const segDist = (x, z, [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(ax + t * dx - x, az + t * dz - z); };
const corners = (b) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => [b.x + u * b.d / 2, b.z + v * b.w / 2]);   // rot = π/2: w runs along z

test('VENOM_RealSize_NoseSouth_AtTheMeasuredSpot', () => {
  assert.deepEqual(VENOM.at, [-1020, 4700]); assert.equal(VENOM.rot, Math.PI / 2);
  assert.deepEqual([VENOM.length, VENOM.span, VENOM.belly, VENOM.top], [9.7, 12.7, 2.0, 3.4]);
});
test('podRadius_FullAmidships_PointedNose', () => {
  assert.ok(podRadius(VENOM.pod.x1) < 0.05 && Math.abs(podRadius(1.3) - VENOM.pod.w / 2) < 0.02);
});
test('wingOutline_SweptLeadingEdge_StraightTrailingEdge', () => {
  assert.deepEqual(wingOutline(), [[0.1, -5.85], [1.6, 0], [0.1, 5.85], [-1.3, 5.85], [-1.3, -5.85]]);
});
test('venomBoxes_ClearOfTheStaffelweg_TheCarPark_AndTheJumpSpot', () => {
  const [body, wing] = venomBoxes();
  assert.deepEqual(body, { x: -1020, z: 4700, w: 9.7, d: 3.7, rot: Math.PI / 2 });
  assert.ok(Math.abs(wing.x + 1020) < 1e-9 && Math.abs(wing.z - 4699.85) < 1e-9); assert.deepEqual([wing.w, wing.d], [3.5, 12.7]);
  for (const b of [body, wing]) for (const [x, z] of corners(b)) {
    assert.ok(Math.min(...STAFFELWEG.slice(1).map((p, i) => segDist(x, z, STAFFELWEG[i], p))) >= 2.75 + 1.5, 'off the asphalt');
    assert.ok(z > 4694.9, 'south of the car park'); assert.ok(Math.hypot(x - JUMP[0], z - JUMP[1]) >= 10, 'clear of the J landing');
  }
  assert.ok(Math.hypot(VENOM.at[0] - JUMP[0], VENOM.at[1] + VENOM.plaque.x - JUMP[1]) >= 10, 'plaque');
});
test('mountPosts_ThreePostsUnderTheWheels', () => {
  const P = mountPosts();
  assert.deepEqual(P[0], { kind: 'nose', foot: [2.9, 0], head: [3.5, 1.45, 0] });
  assert.deepEqual(P.slice(1).map(p => p.head), [[-0.2, 1.75, 1.7], [-0.2, 1.75, -1.7]]);
});
test('boomRadius_FrontAndTail_TaperFromR0ToR1', () => {
  assert.ok(Math.abs(boomRadius(VENOM.boom.x0) - VENOM.boom.r0) < 1e-9);
  assert.ok(Math.abs(boomRadius(VENOM.boom.x1) - VENOM.boom.r1) < 1e-9);
  assert.ok(Math.abs(boomRadius(-2.9) - 0.195) < 1e-9);
});
test('boomSurfacePoint_OutwardOfTheBoomAxis_ProudOfTheSurface', () => {
  const B = VENOM.boom;
  for (const side of [1, -1]) for (const a of [-0.7, 0, 0.7]) {
    const [x, y, z] = boomSurfacePoint(B.reg.x, a, side);
    const d = Math.hypot(y - B.y, z - side * B.z);
    assert.ok(Math.abs(d - (boomRadius(x) + 0.01)) < 1e-9, 'on the surface, 0.01 proud');
    assert.ok(side * z > B.z, 'outward of the boom axis');
  }
  assert.deepEqual(boomSurfacePoint(B.reg.x, 0, 1).map(v => Math.round(v * 1000) / 1000), [-2.9, 2.65, 1.705]);
});
test('ATLAS_SixTilesInsideTheCanvas', () => {
  assert.deepEqual(Object.keys(ATLAS.tiles), ['roundel', 'fin', 'reg', 'n48', 'plaque', 'shark']);
  for (const [x, y, w, h] of Object.values(ATLAS.tiles)) assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS.w && y + h <= ATLAS.h);
  assert.deepEqual(tileUV('shark'), { u0: 0, v0: 0, u1: 1, v1: 0.5 });   // canvas y runs down, v up
});

// #2145: the nitro flame ends before the tailplane even at the top of the flicker (scale.y 1.2).
test('VENOM_FlameAtMaxFlicker_EndsForwardOfTailplane', () => {
  const { pod, tailplane, flame } = VENOM;
  assert.ok(flame, 'VENOM.flame is defined');
  assert.ok(flame.core.len < flame.outer.len, 'core shorter than the outer cone');
  const tip = pod.x0 - flame.outer.len * 1.2;   // the jet pipe is at pod.x0 (-0.6), the cone runs aft (-x)
  assert.ok(tip > -4.0, `tip ${tip} forward of x -4.0`);
  assert.ok(tip > tailplane.x + 0.3, `tip ${tip} clear of the tailplane leading edge ${tailplane.x}`);
});
