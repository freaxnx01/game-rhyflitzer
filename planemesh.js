// #1430: the Super Cub look-alike and the runway marks, built in code (no file, no credit, no logo, no registration letters).
// #1629: classic Cub yellow with a black lightning stripe; the shape tables and the fuselage loft live in the pure cubshape.js.
// Sizes from plane.js CUB (pure, tested). Model frame: x forward, y up, z to the right wing; the origin is the ground point under
// the main wheels, so the group pitched by groundPitch rests on the main wheels and the tailwheel. Five meshes, one material each:
// airframe (vertex colours), glass, metal, tyres, propeller (userData.prop, spun by the game).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CUB, RUNWAY, runwayFrame, STRIP, laneShades } from './plane.js';
import { PAINT, FIN, WING, TAILPLANE, COCKPIT, loftFuselage, wingStruts } from './cubshape.js';   // #1629: the shape numbers, pure and node-tested; #1676: COCKPIT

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

// the fuselage loft. cubshape.js paints in sRGB channels, the way a hex literal reads; THREE.Color(hex) turns those into the
// renderer's working space for every other part, so the loft's colours take the same step and its yellow matches the wing's.
function fuselage() {
  const { position, color } = loftFuselage(), c = new THREE.Color(), working = new Float32Array(color.length);
  for (let i = 0; i < color.length; i += 3) {
    c.setRGB(color[i], color[i + 1], color[i + 2], THREE.SRGBColorSpace);
    working[i] = c.r; working[i + 1] = c.g; working[i + 2] = c.b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(working, 3));
  g.computeVertexNormals();
  return g;
}
// a panel from the centre out to one side, its outboard end pulled into the chord [back, front] -- the tapered wing and
// tailplane tip. One box per side, not one over the whole span: a box has no vertex row in between, so pulling the
// outboard end would move the centre section with it.
function halfPanel(x0, x1, y0, y1, outer, s, [back, front]) {
  const g = box(x0, x1, y0, y1, outer).translate(0, 0, s * outer / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getZ(i)) < outer - 1e-6) continue;
    p.setX(i, p.getX(i) < (x0 + x1) / 2 ? back : front);
  }
  g.computeVertexNormals();
  return g;
}
function airframe() {
  const half = CUB.span / 2, { x0, x1, t, tip, tipChord } = WING, wy0 = CUB.wingY - t / 2, wy1 = CUB.wingY + t / 2;
  const fin = new THREE.ExtrudeGeometry(new THREE.Shape(FIN.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.07, bevelEnabled: false });
  return merged([
    fuselage(),                                                                   // nose to tail post; it brings its own yellow and stripe black
    painted(box(x0, x1, wy0, wy1, 2 * (half - tip)), PAINT.yellow),               // the wing's rectangular centre section
    ...[-1, 1].map(s => painted(halfPanel(x0, x1, wy0, wy1, tip, s, [x1 - tipChord, x1]).translate(0, 0, s * (half - tip)), PAINT.yellow)),   // its tapered tips
    ...[-1, 1].map(s => painted(halfPanel(TAILPLANE.root[0], TAILPLANE.root[1], TAILPLANE.y0, TAILPLANE.y1, TAILPLANE.halfSpan, s, TAILPLANE.tip), PAINT.yellow)),   // the tailplane
    painted(fin.translate(0, 0, -0.035), PAINT.yellow),                           // fin and rudder, one outline on the centre line
  ]);
}
// the cabin greenhouse: a raked windshield and the sills above the fuselage, a hair wider than it so they show
function glass() {
  const windshield = box(0.6, 1.3, 1.6, 1.92, 0.72), p = windshield.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) - (p.getY(i) - 1.6) / 0.32 * 0.7);   // the top edge comes back to x 0.6
  windshield.computeVertexNormals();
  return merged([windshield, box(-1, 0.9, 1.4, 1.88, 0.8)]);
}
function metal() {
  const parts = [];
  for (const s of [-1, 1]) {
    for (const [a, b] of wingStruts(s)) parts.push(bar(a, b, 0.035));   // #1676: the same lines the cockpit view shows
    parts.push(bar([0.35, 0.88, s * 0.3], [CUB.mainX, CUB.mainR, s * 0.88], 0.04), bar([-0.4, 0.88, s * 0.3], [CUB.mainX, CUB.mainR, s * 0.88], 0.04));   // gear legs
  }
  parts.push(bar([CUB.tailX + 0.25, 1.32, 0], [CUB.tailX, TAIL_HUB_Y, 0], 0.03));   // tailwheel spring
  return merged(parts);
}
function tyres() {
  return merged([wheel(CUB.mainX, CUB.mainR, -0.9, CUB.mainR, 0.34), wheel(CUB.mainX, CUB.mainR, 0.9, CUB.mainR, 0.34), wheel(CUB.tailX, TAIL_HUB_Y, 0, CUB.tailR, 0.08)]);
}
function propeller() {
  const spinner = new THREE.ConeGeometry(0.17, 0.32, 12); spinner.rotateZ(-Math.PI / 2); spinner.translate(0.12, 0, 0);
  return merged([box(-0.03, 0.03, -CUB.propR, CUB.propR, 0.13), spinner]);
}

// #1676: what the cockpit view puts around the eye, one vertex-coloured mesh: the dark panel with two blind dials and its
// coaming, the cabin frame and the wing's edge in the airframe's yellow, the struts in metal grey. The hull itself stays
// hidden in that view (the loft is closed -- cowling and wing would fill the picture), so these shapes are the whole cabin.
function cockpit() {
  const { panel, coaming, wing, gauges, bars, struts, barR } = COCKPIT;
  const disc = (g) => { const c = new THREE.CylinderGeometry(g.r, g.r, 0.012, 12); c.rotateZ(Math.PI / 2); c.translate(g.x, g.y, g.z); return c; };
  return merged([
    painted(box(panel.x0, panel.x1, panel.y0, panel.y1, panel.w), PAINT.prop),
    painted(box(coaming.x0, coaming.x1, coaming.y0, coaming.y1, coaming.w), PAINT.prop),
    ...gauges.map(g => painted(disc(g), PAINT.metal)),
    ...bars.map(([a, b]) => painted(bar(a, b, barR), PAINT.yellow)),
    painted(box(wing.x0, wing.x1, wing.y0, wing.y1, wing.w), PAINT.yellow),
    ...struts.map(([a, b]) => painted(bar(a, b, 0.035), PAINT.metal)),
  ]);
}

export function buildCub() {
  const g = new THREE.Group();
  const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05, ...o });
  const frame = new THREE.Mesh(airframe(), mat({ vertexColors: true }));
  const glassMesh = new THREE.Mesh(glass(), mat({ color: PAINT.glass, roughness: 0.15, metalness: 0.3 }));
  const metalMesh = new THREE.Mesh(metal(), mat({ color: PAINT.metal, metalness: 0.6, roughness: 0.4 }));
  const tyreMesh = new THREE.Mesh(tyres(), mat({ color: PAINT.tyre, roughness: 0.9 }));
  const prop = new THREE.Mesh(propeller(), mat({ color: PAINT.prop }));
  prop.position.set(CUB.propX, HUB_Y, 0);
  for (const m of [frame, glassMesh, metalMesh, tyreMesh, prop]) { m.castShadow = true; g.add(m); }
  const inside = new THREE.Mesh(cockpit(), mat({ vertexColors: true }));   // #1676: drawn only in the cockpit view, in place of the exterior
  inside.visible = false;
  g.add(inside);
  g.rotation.order = 'YZX';   // heading, then pitch, then roll in the plane's own frame
  g.userData.prop = prop;
  g.userData.cockpit = inside;
  g.userData.exterior = [frame, glassMesh, metalMesh, tyreMesh];   // the propeller stays in sight from the seat
  return g;
}

// #1676: the cockpit view swaps the exterior model for the cabin shapes; off again puts the Cub back together
export function showCockpit(group, on) {
  if (!group || !group.userData.cockpit) return;
  group.userData.cockpit.visible = on;
  for (const m of group.userData.exterior) m.visible = !on;
}

// the mown strip (30 m wide, sampled every 10 m on the terrain): one lane per 2.5 m with its own vertex shade, so the mowing
// stripes have crisp edges (the lanes share no vertices), and the terrain's own grass texture through the caller's uv.
// Plus white edge boards every 50 m and threshold bars at both ends (one InstancedMesh): two draw calls, the material from the caller
const LIFT = 0.06, STEP = 10, BOARD_GAP = 50;
export function buildRunwayMarks(terrainH, groundUV, material) {
  const [ax, az] = RUNWAY.a, { len } = runwayFrame(...RUNWAY.b), ux = (RUNWAY.b[0] - ax) / len, uz = (RUNWAY.b[1] - az) / len;
  const at = (along, cross) => [ax + ux * along - uz * cross, az + uz * along + ux * cross];
  const half = RUNWAY.width / 2, n = Math.ceil(len / STEP);
  const shades = laneShades(RUNWAY.width), pos = [], uv = [], colr = [], idx = [];
  shades.forEach((s, k) => {
    const c0 = -half + k * STRIP.lane, c1 = Math.min(half, c0 + STRIP.lane), base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const along = Math.min(len, i * STEP);
      for (const c of [c0, c1]) { const [x, z] = at(along, c); pos.push(x, terrainH(x, z) + LIFT, z); uv.push(...groundUV(x, z)); colr.push(s, s, s); }
      if (i) { const a = base + (i - 1) * 2, b = a + 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const strip = new THREE.Mesh(geo, material); strip.receiveShadow = true;
  const spots = [];
  for (let s = 0; s <= len; s += BOARD_GAP) for (const c of [-half, half]) spots.push({ s, c, w: 3, d: 0.4 });
  for (const s of [2, len - 2]) for (let c = -half + 3; c <= half - 3; c += 3) spots.push({ s, c, w: 0.5, d: 2.2, across: true });
  const th = Math.atan2(uz, ux), boards = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.3, 1), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.7 }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -th);
  spots.forEach((p, i) => { const [x, z] = at(p.s, p.c); m.compose(new THREE.Vector3(x, terrainH(x, z) + 0.15, z), q, new THREE.Vector3(p.w, 1, p.d)); boards.setMatrixAt(i, m); });
  const g = new THREE.Group(); g.add(strip, boards);
  g.userData.strip = strip;
  return g;
}
