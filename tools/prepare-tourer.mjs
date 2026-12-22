// prepare-tourer.mjs — builds assets/tourer.glb from the Sketchfab "Aston Martin DB5" (AngryBearr, CC BY 4.0,
// https://sketchfab.com/3d-models/aston-martin-db5-bf1fe23e1578417ab11db67dc89fbe32), taken from Sketchfab's official download
// (the gltf archive). In the game: the Rhy Tourer, a 1960s grand tourer look-alike, right-hand drive, paintable, no badge, no
// lettering, no plate.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/hprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   cp tools/prepare-tourer.mjs <scratch>/hprep/ && cd <scratch>/hprep
//   systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node prepare-tourer.mjs <scene.gltf> <out.glb>
// The original is 43 MB with 12 textures, about 52k triangles in 21 parts (the parts mostly go by material), 22.5 units long.
// Frame as measured on the downloaded file, with the root node's matrix (z-up to y-up) applied: the front is +z (head lamps at
// z 9.4), up +y, the car's right side on -x (the dash, wood and instruments, sits on -x: right-hand drive). So
// new = k * (z - cz, y - y0, -(x - cx)), a rotation about y (determinant +1, no mirroring). The tyres come as ONE part spanning both
// axles and the wire wheels (material "chrome") as one part holding the wheels and the exhaust tips: both are split, the tyres by
// quadrant (as in prepare-bulldog.mjs), the rim faces by the nearest wheel. Dropped: the lettering and badges (material
// "Aston_Martin"), the ground plane ("Material"), both number plates (parts "Material.010" and Object_20, the latter is only
// plates), the wire-frame line primitives (not triangles). Material.002 is a texture atlas of lamp lenses used for two tiny
// rear corner lamps: they become LampTail. The head lamp glass covers ("Transparent_Glass") stay Glass. The textures go (plain
// role materials). Scaled so that the whole car is 4.57 m long (the spec's length). Simplified to the triangle budget;
// normals are rebuilt, smooth below a crease angle.
//
// Output contract (the same as tools/prepare-estate.mjs, what index.html relies on):
//   metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, no node transform left except the wheels'
//   node "tourer"                          the scene root
//     node "body"                          everything that does not turn
//     node "wheel_FL" "wheel_FR" "wheel_RL" "wheel_RR"
//                                          front/rear, left (-z) / right (+z); translation = the tyre centre, vertices centred on it
//   materials: one per role in ROLES (at most 8); Paint { extras: { paint: true } } (white, the swatch is the colour),
//   Glass { extras: { glass: true } }, LampHead { extras: { lamp: 'head' } }, LampTail { extras: { lamp: 'tail' } }
//   extensions: EXT_meshopt_compression only.
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, transformMesh, joinPrimitives, cloneDocument } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const LENGTH_M = 4.57;   // the spec's length; the source's wheelbase then comes out near 2.54 m (the real car's is 2.489 m, its overhangs are a little short)
const SPEC = { width: [1.68, 0.08], height: [1.32, 0.1], length: [4.57, 0.05] };   // metres, tolerance
const TARGET_TRIS = { min: 20000, max: 25000, aim: 22000 }, MAX_TRIES = 6, MAX_BYTES = 500 * 1024, MAX_MATERIALS = 8;
const CREASE = Math.cos(40 * Math.PI / 180);   // faces meeting at a sharper angle keep a hard edge
// the badges, the ground plane, the front number plate
const DROP_MATERIALS = new Set(['Aston_Martin', 'Material', 'Material.010']);
// Object_20 (material Material.009) holds only the number plates (the rear plate, two front pieces): checked by connected component
const DROP_NODES = new Set(['Object_20']);
// original material name -> role; an unmapped name throws, so a different export cannot slip through.
// Wood merges into Trim: Paint Trim Rubber Rims LampHead LampTail Glass Black is the budget of eight materials.
const MATERIAL_ROLES = {
  Car_paint_coated: 'Paint',
  Chrome2: 'Trim', 'Material.008': 'Trim', 'Material.012': 'Trim', Wood: 'Trim',
  'Material.005': 'Rubber', chrome: 'Rims',
  Headlight: 'LampHead', backlight: 'LampTail', 'Material.002': 'LampTail',
  Transparent_Glass: 'Glass',
  'Material.006': 'Black', 'Material.009': 'Black',
};
// colours are linear factors; nothing fully metallic, so the car still reads where the style has no sky map
const ROLES = {
  Paint: { base: [1, 1, 1, 1], metal: 0.25, rough: 0.35, extras: { paint: true } },
  Trim: { base: [0.4, 0.4, 0.41, 1], metal: 0.4, rough: 0.35 },
  Rims: { base: [0.5, 0.5, 0.51, 1], metal: 0.4, rough: 0.35 },
  Black: { base: [0.012, 0.012, 0.012, 1], metal: 0, rough: 0.8 },
  Rubber: { base: [0.02, 0.02, 0.02, 1], metal: 0, rough: 0.9 },
  Glass: { base: [0.05, 0.07, 0.09, 0.3], metal: 0, rough: 0.05, alpha: true, doubleSided: true, extras: { glass: true } },
  // the compact's lamp colours (carMats.lampHead / lampTail) as linear factors, as in prepare-hatchback.mjs
  LampHead: { base: [0.807, 0.807, 0.807, 1], metal: 0, rough: 0.12, emissive: [1, 0.922, 0.631], extras: { lamp: 'head' } },
  LampTail: { base: [0.352, 0.009, 0.005, 1], metal: 0, rough: 0.15, emissive: [0.745, 0.032, 0.026], extras: { lamp: 'tail' } },
};

const [, , input, output] = process.argv;
if (!input || !output) { console.error('usage: node prepare-tourer.mjs <scene.gltf> <out.glb>'); process.exit(1); }

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. bake every node transform into its mesh (mirrored ones turned right side out again); keep positions only
const meshNodes = root.listNodes().filter(n => n.getMesh());
for (const n of meshNodes) {
  if (n.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) n.setMesh(n.getMesh().clone());
  transformMesh(n.getMesh(), n.getWorldMatrix());
  if (determinant(n.getWorldMatrix()) < 0) n.getMesh().listPrimitives().forEach(reverseWinding);
}
let parts = [];
for (const n of meshNodes) for (const p of n.getMesh().listPrimitives()) {
  const name = n.getName(), src = p.getMaterial()?.getName() ?? '';
  if (p.getMode() !== 4) continue;   // two wire-frame line primitives, not surfaces
  if (DROP_MATERIALS.has(src) || DROP_NODES.has(name)) continue;
  const role = MATERIAL_ROLES[src];
  if (!role) throw new Error(`prepare-tourer: part ${name} (material "${src}") has no role`);
  for (const sem of p.listSemantics()) if (sem !== 'POSITION') p.setAttribute(sem, null);
  parts.push({ name, prim: p, role });
}

// 2. the tyre part holds all four tyres: split by quadrant (front / rear by z, right / left by x) to get the centres
const tyrePart = parts.find(a => a.role === 'Rubber');
if (!tyrePart || parts.filter(a => a.role === 'Rubber').length !== 1) throw new Error('prepare-tourer: want exactly one tyre part');
parts = parts.filter(a => a !== tyrePart);
const tb0 = boundsOf([tyrePart.prim]), zMid = (tb0.min[2] + tb0.max[2]) / 2;
const rawTyres = {};   // quad -> prim
{
  const front = cutOut(tyrePart.prim, c => c[2] > zMid), rear = tyrePart.prim;
  for (const [half, f] of [[front, 'F'], [rear, 'R']]) {
    const right = cutOut(half, c => c[0] < 0);   // the car's right side is on -x
    rawTyres[`${f}L`] = half; rawTyres[`${f}R`] = right;
  }
}
const rawCentre = Object.fromEntries(Object.entries(rawTyres).map(([q, p]) => [q, centreOf(boundsOf([p]))]));
const rawFront = (rawCentre.FL[2] + rawCentre.FR[2]) / 2, rawRear = (rawCentre.RL[2] + rawCentre.RR[2]) / 2;
const allBounds = boundsOf([...parts.map(a => a.prim), ...Object.values(rawTyres)]);
const k = LENGTH_M / (allBounds.max[2] - allBounds.min[2]);
const y0 = Object.values(rawTyres).reduce((t, p) => t + boundsOf([p]).min[1], 0) / 4, cz = (rawFront + rawRear) / 2, cx = 0;
const toNew = ([x, y, z]) => [k * (z - cz), k * (y - y0), -k * (x - cx)];   // a rotation about y, scaled
for (const prim of [...parts.map(a => a.prim), ...Object.values(rawTyres)]) mapAttribute(prim, 'POSITION', toNew);
const wheelBase = k * (rawFront - rawRear);
console.log('scale', +k.toFixed(5), 'wheelbase', +wheelBase.toFixed(3));

// 3. the wheel centres (output frame); the front and the rear tyre differ by a hair in height: use the mean, symmetric track
const tyreB = Object.fromEntries(Object.entries(rawTyres).map(([q, p]) => [q, boundsOf([p])]));
const wheelR = Object.values(tyreB).reduce((t, b) => t + (b.max[1] - b.min[1]) / 2, 0) / 4;
const meanY = Object.values(tyreB).reduce((t, b) => t + (b.min[1] + b.max[1]) / 2, 0) / 4;
const halfTrack = Object.values(tyreB).reduce((t, b) => t + Math.abs(centreOf(b)[2]), 0) / 4;
const axleX = { F: (centreOf(tyreB.FL)[0] + centreOf(tyreB.FR)[0]) / 2, R: (centreOf(tyreB.RL)[0] + centreOf(tyreB.RR)[0]) / 2 };
const wheelAt = Object.fromEntries(['FL', 'FR', 'RL', 'RR'].map(q => [q, [axleX[q[0]], meanY, (q[1] === 'L' ? -1 : 1) * halfTrack]]));

// 4. the rim part holds the wheels and the exhaust tips: faces inside a tyre's reach go to that wheel, the rest stays on the body
const rimPart = parts.find(a => a.role === 'Rims');
if (!rimPart) throw new Error('prepare-tourer: no rim part');
const wheelPieces = Object.fromEntries(['FL', 'FR', 'RL', 'RR'].map(q => [q, [{ name: 'tyre', prim: rawTyres[q], role: 'Rubber' }]]));
{
  let rest = rimPart.prim;
  for (const q of ['FL', 'FR', 'RL', 'RR']) {
    const c = wheelAt[q], inReach = (f) => Math.hypot(f[0] - c[0], f[1] - c[1]) < wheelR * 1.02 && Math.abs(f[2] - c[2]) < 0.2;
    const piece = cutOut(rest, inReach, true);
    wheelPieces[q].push({ name: 'rim', prim: piece, role: 'Rims' });
  }
  rimPart.prim = rest;
}

// 5. materials by role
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
for (const { prim, role } of [...parts, ...Object.values(wheelPieces).flat()]) prim.setMaterial(mats[role]);

// 6. scene: body + four wheels (vertices centred on the wheel's centre)
const scene = doc.createScene('tourer');
const top = doc.createNode('tourer'); scene.addChild(top);
const bodyMesh = doc.createMesh('body');
for (const { prim } of parts) bodyMesh.addPrimitive(prim);
top.addChild(doc.createNode('body').setMesh(bodyMesh));
for (const q of ['FL', 'FR', 'RL', 'RR']) {
  const c = wheelAt[q], name = `wheel_${q}`, mesh = doc.createMesh(name);
  for (const { prim } of wheelPieces[q]) { mapAttribute(prim, 'POSITION', ([x, y, z]) => [x - c[0], y - c[1], z - c[2]]); mesh.addPrimitive(prim); }
  top.addChild(doc.createNode(name).setTranslation(c).setMesh(mesh));
  console.log(name, 'centre', r3(c), 'r', +wheelR.toFixed(3), 'outward share', +outwardShare(wheelPieces[q].map(p => p.prim)).toFixed(3));
}
const keep = new Set([top, ...top.listChildren()]);
for (const s of root.listScenes()) if (s !== scene) s.dispose();
for (const n of root.listNodes()) if (!keep.has(n)) n.dispose();
root.setDefaultScene(scene);
await doc.transform(dedup(), prune());
joinByMaterial(doc);
await doc.transform(weld());

// 7. simplify to the triangle budget, then normals: smooth across edges flatter than the crease angle
const out = await simplifyTo(doc);
for (const m of out.getRoot().listMeshes()) for (const p of m.listPrimitives()) creaseNormals(p);
await out.transform(weld(), prune());
for (const e of out.getRoot().listExtensionsUsed()) e.dispose();
// FILTER (octahedral normals) rather than QUANTIZE: with the crease normals the file is 330 KB instead of 535 KB, inside the 500 KB budget
out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
out.getRoot().getAsset().extras = { title: 'Aston Martin DB5 (modified)', author: 'AngryBearr (https://sketchfab.com/AngryBearr)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/aston-martin-db5-bf1fe23e1578417ab11db67dc89fbe32' };
await io.write(output, out);

// 8. report and assert
const meshByName = (n) => out.getRoot().listMeshes().find(m => m.getName() === n);
const body = meshByName('body').listPrimitives(), byMat = (n) => boundsOf(body.filter(p => p.getMaterial().getName() === n));
const wheelsOut = out.getRoot().listNodes().filter(n => n.getName().startsWith('wheel_'));
const worldB = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
const grow = (b, t) => { for (let i = 0; i < 3; i++) { worldB.min[i] = Math.min(worldB.min[i], b.min[i] + t[i]); worldB.max[i] = Math.max(worldB.max[i], b.max[i] + t[i]); } };
grow(boundsOf(body), [0, 0, 0]);
for (const w of wheelsOut) grow(boundsOf(w.getMesh().listPrimitives()), w.getTranslation());
const size = [0, 1, 2].map(i => worldB.max[i] - worldB.min[i]), tris = docTris(out), nMat = out.getRoot().listMaterials().length;
const bytes = statSync(output).size, nTex = out.getRoot().listTextures().length;
console.log('wrote', output, 'triangles', tris, 'materials', nMat, 'textures', nTex, 'KB', +(bytes / 1024).toFixed(1));
console.log('body bounds', r3(boundsOf(body).min), r3(boundsOf(body).max));
console.log('whole car length', +size[0].toFixed(3), 'width', +size[2].toFixed(3), 'height', +size[1].toFixed(3), 'wheelbase', +wheelBase.toFixed(3));
for (const n of ['LampHead', 'LampTail']) console.log(n, 'bounds', r3(byMat(n).min), r3(byMat(n).max));
const fail = (msg) => { throw new Error(`prepare-tourer: ${msg}`); };
if (tris < TARGET_TRIS.min || tris > TARGET_TRIS.max) fail(`${tris} triangles, want ${TARGET_TRIS.min}..${TARGET_TRIS.max}`);
if (nMat > MAX_MATERIALS) fail(`${nMat} materials, want at most ${MAX_MATERIALS}`);
if (nTex !== 0) fail(`${nTex} textures, want none`);
if (bytes > MAX_BYTES) fail(`${bytes} bytes, want at most ${MAX_BYTES}`);
for (const [label, v, [want, tol]] of [['length', size[0], SPEC.length], ['width', size[2], SPEC.width], ['height', size[1], SPEC.height]]) {
  if (Math.abs(v - want) > tol) fail(`${label} ${v.toFixed(3)} m, want ${want} +- ${tol}`);
}
if (centreOf(byMat('LampHead'))[0] <= 0 || centreOf(byMat('LampTail'))[0] >= 0) fail('the head lamps must be ahead (+x) and the tail lamps behind');

// ---------- helpers ----------
function r3(v) { return v.map(x => +x.toFixed(3)); }
function centreOf(b) { return [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2); }
function primTris(p) { return (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function docTris(d) { return d.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + primTris(p), 0); }
function determinant(m) { return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]); }

// swaps two corners of every face (on a copy of the indices, which parts may share), so the front side faces out again
function reverseWinding(prim) {
  const idx = Array.from(prim.getIndices().getArray());
  for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
  prim.setIndices(prim.getIndices().clone().setArray(new Uint32Array(idx)));
}

// indexed vertices only: parts of the original may share one vertex buffer
function boundsOf(prims) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) {
    const a = p.getAttribute('POSITION'), idx = p.getIndices()?.getArray() ?? Array.from({ length: a.getCount() }, (_, i) => i), v = [];
    for (const i of idx) { a.getElement(i, v); for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], v[j]); max[j] = Math.max(max[j], v[j]); } }
  }
  return { min, max };
}

// moves the faces whose centre passes the test out of the primitive, into a new one that it returns; with `soft` an empty
// side is allowed (the rim part has faces for some wheels only if the test says so, but a wheel without any is an error too)
function cutOut(prim, test, soft = false) {
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray(), keep = [], cut = [], v = [];
  for (let t = 0; t < idx.length; t += 3) {
    const c = [0, 0, 0];
    for (let j = 0; j < 3; j++) { pos.getElement(idx[t + j], v); for (let a = 0; a < 3; a++) c[a] += v[a] / 3; }
    (test(c) ? cut : keep).push(idx[t], idx[t + 1], idx[t + 2]);
  }
  if (!cut.length || (!keep.length && !soft)) throw new Error(`prepare-tourer: the split left ${keep.length / 3} / ${cut.length / 3} faces; expected both sides`);
  const piece = prim.clone();
  prim.setIndices(prim.getIndices().clone().setArray(new Uint32Array(keep)));
  piece.setIndices(piece.getIndices().clone().setArray(new Uint32Array(cut)));
  return piece;
}

// the share of faces whose normal points away from the wheel's centre (the parts are not yet centred: by the part's own bounds)
function outwardShare(prims) {
  let out = 0, n = 0;
  const c = centreOf(boundsOf(prims.filter(p => p.getMaterial() === mats.Rubber))), p3 = [[], [], []];
  for (const prim of prims) {
    const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray();
    for (let t = 0; t < idx.length; t += 3) {
      for (let j = 0; j < 3; j++) pos.getElement(idx[t + j], p3[j]);
      const f = faceNormal(p3[0], p3[1], p3[2]), m = [0, 1, 2].map(i => (p3[0][i] + p3[1][i] + p3[2][i]) / 3 - c[i]);
      if (f[0] * m[0] + f[1] * m[1] + f[2] * m[2] > 0) out++;
      n++;
    }
  }
  return out / n;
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
  throw new Error(`prepare-tourer: ${docTris(result)} triangles after ${MAX_TRIES} tries`);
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
  for (let f = 0; f < idx.length; f += 3) {
    for (let j = 0; j < 3; j++) pos.getElement(idx[f + j], p[j]);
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
