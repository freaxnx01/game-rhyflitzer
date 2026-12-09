// #1430: the Super Cub look-alike and the runway marks, built in code (no file, no credit, no logo, no registration letters).
// Sizes from plane.js CUB (pure, tested). Model frame: x forward, y up, z to the right wing; the origin is the ground point under
// the main wheels, so the group pitched by groundPitch rests on the main wheels and the tailwheel. Five meshes, one material each:
// airframe (vertex colours), glass, metal, tyres, propeller (userData.prop, spun by the game).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CUB, RUNWAY, runwayFrame } from './plane.js';

const CREAM = 0xf3ecd6, RED = 0xc8202a;
const HUB_Y = 1.28;   // the propeller shaft's height in the model frame (the cowling's middle)
const TAIL_HUB_Y = CUB.mainY - CUB.tailY + CUB.tailR;   // in the level frame the tailwheel's contact sits mainY - tailY above the main wheels'

function painted(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
// an axis-aligned box from its x, y, z ranges
function box(x0, x1, y0, y1, w) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, w);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  return g;
}
// the rear fuselage: a box whose tail end (x0) shrinks to the given y range and width
function taper(x0, x1, front, back, w0, w1) {
  const g = box(x0, x1, front[0], front[1], w1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getX(i) > x0 + 1e-6) continue;
    p.setY(i, p.getY(i) > (front[0] + front[1]) / 2 ? back[1] : back[0]);
    p.setZ(i, Math.sign(p.getZ(i)) * w0 / 2);
  }
  g.computeVertexNormals();
  return g;
}
// a round bar from a to b
function bar(a, b, r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
function wheel(x, y, z, r, w) {
  const g = new THREE.CylinderGeometry(r, r, w, 14);
  g.rotateX(Math.PI / 2); g.translate(x, y, z);
  return g;
}
const bare = (g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
const merged = (parts) => mergeGeometries(parts.map(bare), false);

function airframe() {
  const half = CUB.span / 2, wy = CUB.wingY, tip = 0.6, nose = CUB.propX - 0.15, tail = CUB.tailX - 0.2;
  return merged([
    painted(box(-1.0, 1.55, 0.85, wy - 0.05, 0.76), CREAM),                     // cabin under the wing
    painted(box(1.55, nose, 0.95, 1.62, 0.7), CREAM),                           // cowling
    painted(taper(tail, -1.0, [0.85, wy - 0.05], [1.3, 1.62], 0.14, 0.76), CREAM),   // rear fuselage, tapering to the tail post
    painted(box(-1.0, nose, 1.12, 1.26, 0.78), RED),                            // the cheat line along cabin and cowling
    painted(box(-1.1, 0.5, wy - 0.075, wy + 0.075, CUB.span - 2 * tip), CREAM),   // wing
    ...[-1, 1].map(s => painted(box(-1.1, 0.5, wy - 0.075, wy + 0.075, tip).translate(0, 0, s * (half - tip / 2)), RED)),   // red wingtips
    painted(box(tail, tail + 0.85, 1.42, 1.48, 3.2), CREAM),                    // tailplane
    painted(box(tail, tail + 0.7, 1.6, 2.45, 0.06), RED),                       // fin and rudder
  ]);
}
function glass() {
  return merged([box(0.05, 1.25, 1.4, CUB.wingY - 0.1, 0.8), box(1.25, 1.5, 1.45, CUB.wingY - 0.08, 0.7)]);
}
function metal() {
  const wy = CUB.wingY - 0.08, parts = [];
  for (const s of [-1, 1]) {
    parts.push(bar([0.3, 0.9, s * 0.36], [0.25, wy, s * 2.9], 0.035), bar([-0.6, 0.9, s * 0.36], [-0.75, wy, s * 2.9], 0.035));   // wing struts
    parts.push(bar([0.35, 0.88, s * 0.3], [CUB.mainX, CUB.mainR, s * 0.88], 0.04), bar([-0.4, 0.88, s * 0.3], [CUB.mainX, CUB.mainR, s * 0.88], 0.04));   // gear legs
  }
  parts.push(bar([CUB.tailX + 0.25, 1.32, 0], [CUB.tailX, TAIL_HUB_Y, 0], 0.03));   // tailwheel spring
  return merged(parts);
}
function tyres() {
  return merged([wheel(CUB.mainX, CUB.mainR, -0.9, CUB.mainR, 0.3), wheel(CUB.mainX, CUB.mainR, 0.9, CUB.mainR, 0.3), wheel(CUB.tailX, TAIL_HUB_Y, 0, CUB.tailR, 0.08)]);
}
function propeller() {
  const spinner = new THREE.ConeGeometry(0.17, 0.32, 12); spinner.rotateZ(-Math.PI / 2); spinner.translate(0.12, 0, 0);
  return merged([box(-0.03, 0.03, -CUB.propR, CUB.propR, 0.13), spinner]);
}

export function buildCub() {
  const g = new THREE.Group();
  const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05, ...o });
  const frame = new THREE.Mesh(airframe(), mat({ vertexColors: true }));
  const glassMesh = new THREE.Mesh(glass(), mat({ color: 0x334452, roughness: 0.15, metalness: 0.3 }));
  const metalMesh = new THREE.Mesh(metal(), mat({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.4 }));
  const tyreMesh = new THREE.Mesh(tyres(), mat({ color: 0x1b1b1b, roughness: 0.9 }));
  const prop = new THREE.Mesh(propeller(), mat({ color: 0x2a2a2a }));
  prop.position.set(CUB.propX, HUB_Y, 0);
  for (const m of [frame, glassMesh, metalMesh, tyreMesh, prop]) { m.castShadow = true; g.add(m); }
  g.rotation.order = 'YZX';   // heading, then pitch, then roll in the plane's own frame
  g.userData.prop = prop;
  return g;
}

// the mown strip (a lighter ribbon 30 m wide, sampled every 10 m on the terrain) and white edge boards every 50 m plus threshold
// bars at both ends (one InstancedMesh): two draw calls
const LIFT = 0.06, STEP = 10, BOARD_GAP = 50;
export function buildRunwayMarks(terrainH) {
  const [ax, az] = RUNWAY.a, { len } = runwayFrame(...RUNWAY.b), ux = (RUNWAY.b[0] - ax) / len, uz = (RUNWAY.b[1] - az) / len;
  const at = (along, cross) => [ax + ux * along - uz * cross, az + uz * along + ux * cross];
  const half = RUNWAY.width / 2, n = Math.ceil(len / STEP), pos = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const s = Math.min(len, i * STEP);
    for (const c of [-half, 0, half]) { const [x, z] = at(s, c); pos.push(x, terrainH(x, z) + LIFT, z); }
    if (i) for (let k = 0; k < 2; k++) { const a = (i - 1) * 3 + k, b = a + 3; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const strip = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8fb35a, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  strip.receiveShadow = true;
  const spots = [];
  for (let s = 0; s <= len; s += BOARD_GAP) for (const c of [-half, half]) spots.push({ s, c, w: 3, d: 0.4 });
  for (const s of [2, len - 2]) for (let c = -half + 3; c <= half - 3; c += 3) spots.push({ s, c, w: 0.5, d: 2.2, across: true });
  const th = Math.atan2(uz, ux), boards = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.3, 1), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.7 }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -th);
  spots.forEach((p, i) => { const [x, z] = at(p.s, p.c); m.compose(new THREE.Vector3(x, terrainH(x, z) + 0.15, z), q, new THREE.Vector3(p.w, 1, p.d)); boards.setMatrixAt(i, m); });
  const g = new THREE.Group(); g.add(strip, boards);
  return g;
}
