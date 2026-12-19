// #2275: a road disc's triangles, compacted. Today each DISC_GRID item stores its triangles expanded as a plain
// array of 756 doubles (discTris: one [x, y, z] per triangle corner, repeats included). This checks that storing
// instead the disc's 60 unique vertices (Float64Array) plus one shared index (the triangle corners, as
// RingGeometry(0, r, 14, 3) builds it) answers the same height, exactly, as the old expanded-tris path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trisHeightAt, ringHeightAt } from '../world.js';

// three@0.187.0's RingGeometry (src/geometries/RingGeometry.js) index-generation loop, ported verbatim: a
// rotateX() (or any other vertex transform) never touches this, it only rewrites the position attribute.
function ringGeometryIndex(thetaSegments, phiSegments) {
  const indices = [];
  for (let j = 0; j < phiSegments; j++) {
    const thetaSegmentLevel = j * (thetaSegments + 1);
    for (let i = 0; i < thetaSegments; i++) {
      const segment = i + thetaSegmentLevel;
      const a = segment, b = segment + thetaSegments + 1, c = segment + thetaSegments + 2, d = segment + 1;
      indices.push(a, b, d, b, c, d);
    }
  }
  return Uint16Array.from(indices);
}

// three@0.187.0's RingGeometry vertex loop (xy, in the ring's own plane) ported verbatim, then rotateX(-PI/2) and
// translate(x, 0, z) applied by hand -- the same transform ringGeo() (game.js) puts on every road disc -- with an
// arbitrary (but deterministic) height folded in per vertex, to keep every triangle non-degenerate and distinct.
function ringVerts(cx, cz, r, thetaSegments, phiSegments) {
  const verts = [];
  for (let j = 0; j <= phiSegments; j++) {
    const radius = (j * r) / phiSegments;
    for (let i = 0; i <= thetaSegments; i++) {
      const a = (i / thetaSegments) * 2 * Math.PI;
      const vx = radius * Math.cos(a), vz = radius * Math.sin(a);   // rotateX(-PI/2) maps the ring's own y to -z (then translate re-centres it)
      const y = 0.2 * Math.sin(i * 1.7 + j * 0.9) + j * 0.05;
      verts.push(cx + vx, y, cz - vz);
    }
  }
  return Float64Array.from(verts);
}

// discTris (game.js), reimplemented from verts/index: one flat [x, y, z] x 3 per triangle, corners repeated --
// the format every DISC_GRID item stored before #2275.
function expandTris(verts, index) {
  const out = [];
  for (let k = 0; k < index.length; k++) { const v = index[k] * 3; out.push(verts[v], verts[v + 1], verts[v + 2]); }
  return out;
}

const SEG = 14, PHI = 3;

test('ringGeometryIndex(14, 3): 60 vertices, 252 triangle corners, matching RingGeometry(0, r, 14, 3)', () => {
  const index = ringGeometryIndex(SEG, PHI);
  assert.equal(index.length, 252);
  assert.ok(Math.max(...index) < (SEG + 1) * (PHI + 1));   // every index into the 60 vertices
});

test('ringHeightAt: a disc\'s compact verts+index answers the same height as its expanded tris, everywhere', () => {
  const discs = [
    { cx: 0, cz: 0, r: 5 },
    { cx: 120.5, cz: -340.25, r: 2.3 },
    { cx: -8, cz: 50, r: 9.7 },
  ];
  const index = ringGeometryIndex(SEG, PHI);
  for (const { cx, cz, r } of discs) {
    const verts = ringVerts(cx, cz, r, SEG, PHI);
    const tris = expandTris(verts, index);
    const samples = [
      [cx, cz],                                   // centre
      [cx + r - 1e-6, cz],                         // just inside the rim
      [cx + r * 0.999, cz],                        // on the rim
      [cx - r * 0.5, cz + r * 0.5],
      [cx, cz + r * 0.99],
      [cx + r * 10, cz],                           // well outside -- both paths answer -Infinity
    ];
    for (let gx = -1; gx <= 1; gx += 0.3) for (let gz = -1; gz <= 1; gz += 0.3) samples.push([cx + gx * r, cz + gz * r]);
    for (const [x, z] of samples) {
      const expanded = trisHeightAt(tris, x, z), compact = ringHeightAt(verts, index, x, z);
      assert.equal(compact, expanded, `disc (${cx},${cz},r=${r}) at (${x},${z}): expanded ${expanded}, compact ${compact}`);
    }
  }
});
