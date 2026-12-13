// prepare-wedge.mjs — builds assets/wedge.glb from the Sketchfab "1989 Lamborghini Countach" (SINNIK, CC BY 4.0,
// https://sketchfab.com/3d-models/1989-lamborghini-countach-525b7214f99247758f6532e4e8f79605), taken from Sketchfab's official
// download (the gltf archive). In the game: the Rhy Wedge, no badge, no lettering.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/hprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   cp tools/prepare-wedge.mjs <scratch>/hprep/ && cd <scratch>/hprep
//   systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node prepare-wedge.mjs <scene.gltf> <out.glb>
// The original is 3 MB, about 50k triangles in 19 parts (one per material, no wheel nodes), 5.27 units long. Frame as
// measured on the downloaded file (the plan's +z front / x across holds, but its mapping had a determinant of -1): the front is
// +z, up +y, the car's right side on -x; so new = k * (z - cz, y - y0, -(x - cx)), a rotation about y. The tyre and the rim
// metal each come as ONE part spanning both axles: they are split by quadrant (as in prepare-bulldog.mjs). The lamp material
// "Lights" and the "SignalLights" are shared by both ends: split by end (as in prepare-wedge.mjs). The badge ("Logo") is dropped;
// the textures go (plain role materials instead). Roof geometry: the Black part has 168 triangles above raw y 1.37 (the roof ends
// at 1.361), and the Metal part has 129: together a thin vertical item on the centre line (|x| < 0.02, z -0.80 .. -0.43, up to
// y 1.905) behind the cabin, an aerial with its base. They are cut away (every part above raw y 1.37), so nothing sticks up and the
// car is 1.07 m high. The source has NO rear wing (nothing else is above the roof). Doors are closed in the source. The car is simplified to the triangle budget; normals are rebuilt, smooth below a crease angle.
//
// Output contract (the same as tools/prepare-hatchback.mjs, what index.html relies on):
//   metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase 2.5 m, no node transform left except the wheels'
//   node "wedge"                           the scene root
//     node "body"                          everything that does not turn
//     node "wheel_FL" "wheel_FR" "wheel_RL" "wheel_RR"
//                                          front/rear, left (-z) / right (+z); translation = the tyre centre, vertices centred on it
//   materials: one per role in ROLES; Paint { extras: { paint: true } } (white, the swatch is the colour), Glass { extras: { glass: true } },
//   LampHead { extras: { lamp: 'head' } }, LampTail { extras: { lamp: 'tail' } }
//   extensions: EXT_meshopt_compression only.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, transformMesh, joinPrimitives, cloneDocument } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const WHEELBASE_M = 2.5;
const TARGET_TRIS = { min: 20000, max: 25000, aim: 22000 }, MAX_TRIES = 6;
const CREASE = Math.cos(40 * Math.PI / 180);   // faces meeting at a sharper angle keep a hard edge
const ROOF_Y = 1.37;   // raw units: the roof ends at 1.361; geometry above this (the aerial) is cut away
// the badge
const DROP_MATERIALS = new Set(['Logo']);
// original material name -> role; an unmapped name throws, so a different export cannot slip through
// (Lights: head lamp ahead, Trim behind; SignalLights: tail lamp behind, Black ahead: split by end below)
const MATERIAL_ROLES = {
  BodyMetal: 'Paint', Black: 'Black',
  Undermetal: 'Trim', Metal: 'Trim', WheelMetal: 'Trim', HeadlightMetal: 'Trim', Handles: 'Trim', Mirrors: 'Trim',
  Tires: 'Rubber',
  SteeringWheel: 'Interior', Seating: 'Interior', Interior: 'Interior', DashControls: 'Interior', HoodInterior: 'Interior',
  Windows: 'Glass', HeadlightGlass: 'Glass',
  Lights: 'Lamp', SignalLights: 'Signal',
};
// colours are linear factors; nothing fully metallic, so the car still reads where the style has no sky map
const ROLES = {
  Paint: { base: [1, 1, 1, 1], metal: 0.3, rough: 0.3, extras: { paint: true } },
  Trim: { base: [0.25, 0.25, 0.26, 1], metal: 0.4, rough: 0.45 },
  Black: { base: [0.012, 0.012, 0.012, 1], metal: 0, rough: 0.8 },
  Rubber: { base: [0.02, 0.02, 0.02, 1], metal: 0, rough: 0.9 },
  Interior: { base: [0.03, 0.03, 0.03, 1], metal: 0, rough: 0.85 },
  Glass: { base: [0.05, 0.07, 0.09, 0.3], metal: 0, rough: 0.05, alpha: true, doubleSided: true, extras: { glass: true } },
  // the compact's lamp colours (carMats.lampHead / lampTail) as linear factors, as in prepare-hatchback.mjs
  LampHead: { base: [0.807, 0.807, 0.807, 1], metal: 0, rough: 0.12, emissive: [1, 0.922, 0.631], extras: { lamp: 'head' } },
  LampTail: { base: [0.352, 0.009, 0.005, 1], metal: 0, rough: 0.15, emissive: [0.745, 0.032, 0.026], extras: { lamp: 'tail' } },
};

const [, , input, output] = process.argv;
if (!input || !output) { console.error('usage: node prepare-wedge.mjs <scene.gltf> <out.glb>'); process.exit(1); }

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. bake every node transform into its mesh (meshes used twice are cloned first); keep positions only (normals are rebuilt in 6.)
const meshNodes = root.listNodes().filter(n => n.getMesh());
for (const n of meshNodes) {
  if (n.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) n.setMesh(n.getMesh().clone());
  transformMesh(n.getMesh(), n.getWorldMatrix());
}
let all = [];
for (const n of meshNodes) for (const p of n.getMesh().listPrimitives()) {
  const src = p.getMaterial()?.getName() ?? '';
  if (DROP_MATERIALS.has(src)) continue;
  const role = MATERIAL_ROLES[src];
  if (!role) throw new Error(`prepare-wedge: material "${src}" (node ${n.getName()}) has no role in MATERIAL_ROLES`);
  for (const sem of p.listSemantics()) if (sem !== 'POSITION') p.setAttribute(sem, null);
  for (const t of p.listTargets()) p.removeTarget(t);
  if (!p.getIndices()) p.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, i) => i)).setBuffer(root.listBuffers()[0]));
  all.push({ node: n.getName(), prim: p, role, src });
}
for (const a of all) if (boundsOf([a.prim]).max[1] > ROOF_Y) console.log('cut away from', a.src, 'above raw y', ROOF_Y, ':', cutOut(a.prim, c => c[1] > ROOF_Y, true), 'triangles');

// 2. the frame from the tyres: the tyre part holds all four, so its extent gives the centres;
//    the original faces +z with its right side on -x: new = k * (z - cz, y - y0, -(x - cx)), a rotation about y
const tyrePart = all.find(a => a.src === 'Tires').prim, tb = boundsOf([tyrePart]);
const r0 = (tb.max[1] - tb.min[1]) / 2, cx = (tb.min[0] + tb.max[0]) / 2;
const zFront = tb.max[2] - r0, zRear = tb.min[2] + r0, cz = (zFront + zRear) / 2;
const k = WHEELBASE_M / (zFront - zRear), y0 = tb.min[1];
for (const { prim } of all) mapAttribute(prim, 'POSITION', ([x, y, z]) => [k * (z - cz), k * (y - y0), -k * (x - cx)]);
console.log('scale k', +k.toFixed(4), 'raw wheelbase', +(zFront - zRear).toFixed(3));

// 3. parts shared by both ends or all four wheels are split: lamps by end (ahead of the middle = x > 0), tyres and rim metal by quadrant
const parts = [];
for (const a of all) {
  if (a.src === 'Tires' || a.src === 'WheelMetal') {
    const rear = a.prim, front = cutOut(rear, c => c[0] > 0);
    for (const [half, f] of [[front, 'F'], [rear, 'R']]) {
      const right = cutOut(half, c => c[2] > 0);
      parts.push({ ...a, prim: half, quad: `${f}L` }, { ...a, prim: right, quad: `${f}R` });
    }
  } else if (a.role === 'Lamp' || a.role === 'Signal') {
    const behind = a.prim, ahead = cutOut(behind, c => c[0] > 0);
    const [aheadRole, behindRole] = a.role === 'Lamp' ? ['LampHead', 'Trim'] : ['Black', 'LampTail'];
    parts.push({ ...a, prim: ahead, role: aheadRole }, { ...a, prim: behind, role: behindRole });
  } else parts.push(a);
}

// 4. materials by role
const mats = {};
for (const [name, r] of Object.entries(ROLES)) {
  const m = doc.createMaterial(name).setBaseColorFactor(r.base).setMetallicFactor(r.metal).setRoughnessFactor(r.rough);
  if (r.alpha) m.setAlphaMode('BLEND');
  if (r.doubleSided) m.setDoubleSided(true);
  if (r.emissive) m.setEmissiveFactor(r.emissive);
  if (r.extras) m.setExtras(r.extras);
  mats[name] = m;
}
for (const t of root.listTextures()) t.dispose();
for (const { prim, role } of parts) prim.setMaterial(mats[role]);

// 5. scene: body + four wheels (vertices centred on the tyre's centre)
const scene = doc.createScene('wedge');
const top = doc.createNode('wedge'); scene.addChild(top);
const bodyMesh = doc.createMesh('body');
for (const { prim, quad } of parts) if (!quad) bodyMesh.addPrimitive(prim);
top.addChild(doc.createNode('body').setMesh(bodyMesh));
for (const quad of ['FL', 'FR', 'RL', 'RR']) {
  const prims = parts.filter(p => p.quad === quad).map(p => p.prim);
  const tyre = prims.find(p => p.getMaterial() === mats.Rubber), b = boundsOf([tyre]), c = centreOf(b);
  for (const p of prims) mapAttribute(p, 'POSITION', ([x, y, z]) => [x - c[0], y - c[1], z - c[2]]);
  const mesh = doc.createMesh(`wheel_${quad}`); prims.forEach(p => mesh.addPrimitive(p));
  top.addChild(doc.createNode(`wheel_${quad}`).setTranslation(c).setMesh(mesh));
  console.log(`wheel_${quad}`, 'centre', c.map(v => +v.toFixed(3)), 'r', +((b.max[1] - b.min[1]) / 2).toFixed(3));
}
const keep = new Set([top, ...top.listChildren()]);
for (const s of root.listScenes()) if (s !== scene) s.dispose();
for (const n of root.listNodes()) if (!keep.has(n)) n.dispose();
root.setDefaultScene(scene);
await doc.transform(dedup(), prune());
joinByMaterial(doc);
await doc.transform(weld());

// 6. simplify to the triangle budget, then normals: smooth across edges flatter than the crease angle
const out = await simplifyTo(doc);
for (const m of out.getRoot().listMeshes()) for (const p of m.listPrimitives()) creaseNormals(p);
await out.transform(weld(), prune());
for (const e of out.getRoot().listExtensionsUsed()) e.dispose();
out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
out.getRoot().getAsset().extras = { title: '1989 Lamborghini Countach (modified)', author: 'SINNIK (https://sketchfab.com/sinnik)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/1989-lamborghini-countach-525b7214f99247758f6532e4e8f79605' };
await io.write(output, out);
const bodyB = boundsOf(out.getRoot().listMeshes().find(m => m.getName() === 'body').listPrimitives());
console.log('wrote', output, 'triangles', docTris(out), 'materials', out.getRoot().listMaterials().length, 'body bounds', bodyB.min.map(v => +v.toFixed(3)), bodyB.max.map(v => +v.toFixed(3)));
console.log('length', +(bodyB.max[0] - bodyB.min[0]).toFixed(3), 'width', +(bodyB.max[2] - bodyB.min[2]).toFixed(3), 'height', +(bodyB.max[1] - bodyB.min[1]).toFixed(3), 'textures', out.getRoot().listTextures().length);

const size = [0, 1, 2].map(i => bodyB.max[i] - bodyB.min[i]);
if (docTris(out) < TARGET_TRIS.min || docTris(out) > TARGET_TRIS.max || out.getRoot().listMaterials().length !== 8 || out.getRoot().listTextures().length
  || Math.abs(size[0] - 4.17) > 0.08 || Math.abs(size[2] - 2.05) > 0.08 || Math.abs(bodyB.max[1] - 1.07) > 0.1) throw new Error(`prepare-wedge: the result is out of range: ${size}`);

// ---------- helpers ----------
function centreOf(b) { return [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2); }
function primTris(p) { return (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function docTris(d) { return d.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + primTris(p), 0); }

// indexed vertices only: parts of the original share one vertex buffer
function boundsOf(prims) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) {
    const a = p.getAttribute('POSITION'), idx = p.getIndices()?.getArray() ?? Array.from({ length: a.getCount() }, (_, i) => i), v = [];
    for (const i of idx) { a.getElement(i, v); for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], v[j]); max[j] = Math.max(max[j], v[j]); } }
  }
  return { min, max };
}

// the accessor is detached first so a shared one is mapped once
function mapAttribute(prim, sem, fn) {
  const a = prim.getAttribute(sem); if (!a) return;
  const c = a.clone(); prim.setAttribute(sem, c);
  const v = []; for (let i = 0; i < c.getCount(); i++) c.setElement(i, fn(c.getElement(i, v)));
}

function joinByMaterial(d) {
  for (const m of d.getRoot().listMeshes()) {
    const groups = new Map();
    for (const p of m.listPrimitives()) groups.set(p.getMaterial(), [...(groups.get(p.getMaterial()) ?? []), p]);
    for (const prims of groups.values()) {
      if (prims.length < 2) continue;
      const joined = joinPrimitives(prims);
      for (const p of prims) { m.removePrimitive(p); p.dispose(); }
      m.addPrimitive(joined);
    }
  }
}

async function simplifyTo(d) {
  let ratio = TARGET_TRIS.aim / docTris(d), result = null;
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const attempt = cloneDocument(d);
    await attempt.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01, lockBorder: false }));
    const tris = docTris(attempt);
    console.log(`simplify try ${tries}: ratio ${ratio.toFixed(4)} -> ${tris} triangles`);
    result = attempt;
    if (tris >= TARGET_TRIS.min && tris <= TARGET_TRIS.max) return result;
    ratio = Math.min(1, ratio * TARGET_TRIS.aim / tris);
  }
  throw new Error(`prepare-wedge: ${docTris(result)} triangles after ${MAX_TRIES} tries`);
}

function faceNormal(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}
function unit(n) { const l = Math.hypot(...n) || 1; return n.map(v => v / l); }

// unwelds the primitive (three vertices per face) and gives each corner the area-weighted normal of the faces around its position
// that meet this face flatter than the crease angle; weld() later merges the corners that ended up equal
function creaseNormals(prim) {
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray(), p = [[], [], []];
  const faces = [], byVertex = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    for (let j = 0; j < 3; j++) pos.getElement(idx[t + j], p[j]);
    const n = faceNormal(p[0], p[1], p[2]);
    faces.push({ n, u: unit(n), corners: p.map(v => [...v]) });
    for (let j = 0; j < 3; j++) { const key = p[j].map(v => v.toFixed(5)).join(','); byVertex.set(key, [...(byVertex.get(key) ?? []), faces.length - 1]); }
  }
  const outPos = new Float32Array(faces.length * 9), outNrm = new Float32Array(faces.length * 9);
  faces.forEach((f, i) => f.corners.forEach((c, j) => {
    const sum = [0, 0, 0];
    for (const o of byVertex.get(c.map(v => v.toFixed(5)).join(','))) {
      const g = faces[o];
      if (g.u[0] * f.u[0] + g.u[1] * f.u[1] + g.u[2] * f.u[2] >= CREASE) for (let a = 0; a < 3; a++) sum[a] += g.n[a];
    }
    outPos.set(c, i * 9 + j * 3); outNrm.set(unit(sum), i * 9 + j * 3);
  }));
  const d = prim.getAttribute('POSITION');
  prim.setAttribute('POSITION', d.clone().setArray(outPos));
  prim.setAttribute('NORMAL', d.clone().setArray(outNrm));
  prim.setIndices(prim.getIndices().clone().setArray(new Uint32Array(faces.length * 3).map((_, i) => i)));
}

// moves the faces whose centre passes the test out of the primitive, into a new one that it returns (discard: just removes them, returns their count)
function cutOut(prim, test, discard = false) {
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray(), keep = [], cut = [], v = [];
  for (let t = 0; t < idx.length; t += 3) {
    const c = [0, 0, 0];
    for (let j = 0; j < 3; j++) { pos.getElement(idx[t + j], v); for (let a = 0; a < 3; a++) c[a] += v[a] / 3; }
    (test(c) ? cut : keep).push(idx[t], idx[t + 1], idx[t + 2]);
  }
  if (!keep.length || (!discard && !cut.length)) throw new Error(`prepare-wedge: the split left ${keep.length / 3} / ${cut.length / 3} faces; expected both sides`);
  prim.setIndices(prim.getIndices().clone().setArray(new Uint32Array(keep)));
  if (discard) return cut.length / 3;
  const piece = prim.clone();
  piece.setIndices(piece.getIndices().clone().setArray(new Uint32Array(cut)));
  return piece;
}
