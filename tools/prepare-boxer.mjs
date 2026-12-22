// prepare-boxer.mjs — builds assets/boxer.glb from the Sketchfab "2006 Subaru Impreza WRX STI" (iammoney45, CC BY 4.0,
// https://sketchfab.com/3d-models/2006-subaru-impreza-wrx-sti-d2a7a11fec074476a797fec81ac4b0e8). In the game: the Rhy Boxer,
// a blue rally saloon with gold wheels and the tall rear wing, no badge, no lettering, no number plate.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/hprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   cp tools/prepare-boxer.mjs <scratch>/hprep/ && cd <scratch>/hprep
//   node prepare-boxer.mjs <original.glb> <out.glb>
// (the knight's systemd-run memory cap is good manners on the maintainer's box; plain node works too)
//
// The input: the Sketchfab model's geometry as a glb, about 18.7k triangles, no textures, plain-colour materials named after
// their role in the uploader's scene (CarPaint, Gold, Tire, Rubber, Plastic, Glass, BlackGlass, Mirror, Headlight, Taillight,
// UnderCar, BrushedMetal, plus three thin "HeadlightInside"/"TurnSignal" plates that the source transform parks in mid-air
// under the nose — they are dropped). The input is the glb from Sketchfab's official download API (a token via
// SKETCHFAB_API_TOKEN: GET /v3/models/d2a7a11fec074476a797fec81ac4b0e8/download, the "glb" link), one mesh per node, the node
// names carrying "<part>_<material>_0".
// The tool maps every mesh by its material name and throws on anything unmapped, so a differently structured export fails
// loudly instead of quietly losing a part.
//
// Output contract (tools/prepare-knight.mjs's, without the scanner):
//   metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase 2.525 m (the 2006 STI's), no
//   node transform left except the wheels'
//   node "boxer"                          the scene root
//     node "body"                        everything that does not turn
//     node "wheel_FL" "wheel_FR" "wheel_RL" "wheel_RR"
//                                          left (-z) / right (+z); translation = the tyre centre, vertices centred on it
//   materials: one per role in ROLES, all double-sided; Body WR blue, Rim gold; the windows stay opaque dark (the source has
//   no interior, so see-through glass would show a hollow shell — that is why Glass carries no alpha and no glass extra here,
//   unlike the estate's); LampHead { extras: { lamp: 'head' } }, LampTail { extras: { lamp: 'tail' } }. No Paint role.
//   extensions: EXT_meshopt_compression only.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, transformMesh, joinPrimitives, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const WHEELBASE_M = 2.525;   // the 2006 WRX STI's 99.4 in
const CREASE = -1;   // fully smooth normals: the saloon's soft panels read fine smooth, and the 250 KB budget needs every
//   corner at a position welded (a 40° crease like the knight's keeps 100 KB of split corners -- the 06 STI has no crisp edge that misses)
// by source material name (the source names every mesh "<part>_<material>_<n>")
const MATERIAL_ROLES = {
  CarPaint: 'Body', Gold: 'Rim', Tire: 'Rubber', Rubber: 'Rubber', Plastic: 'Black', Mirror: 'Black',
  Glass: 'Glass', BlackGlass: 'Glass', Headlight: 'LampHead', Taillight: 'LampTail', UnderCar: 'Black',
  BrushedMetal: 'Black', HeadlightInside: null, TurnSignal: null,   // null: the part is dropped
};
const WHEEL_PART = /^(Front|Back)[LR]$/;   // FrontL, FrontR, BackL, BackR (the four wheels: one rim + one tyre mesh each)
// colours are linear factors; the #368 budget's mild gloss, no chrome
const ROLES = {
  Body: { base: [0.03, 0.09, 0.45, 1], metal: 0.25, rough: 0.35 },   // WR blue
  Rim: { base: [0.6, 0.42, 0.1, 1], metal: 0.5, rough: 0.4 },   // the classic gold wheels
  Rubber: { base: [0.02, 0.02, 0.02, 1], metal: 0, rough: 0.9 },
  Black: { base: [0.012, 0.012, 0.012, 1], metal: 0.3, rough: 0.3 },   // bumpers, mirrors, grille, exhaust, underbody
  Glass: { base: [0.02, 0.025, 0.035, 1], metal: 0, rough: 0.05 },   // opaque dark: the source has no interior to look at
  // the compact's lamp colours (carMats.lampHead / lampTail) as linear factors, as in prepare-knight.mjs
  LampHead: { base: [0.807, 0.807, 0.807, 1], metal: 0, rough: 0.12, emissive: [1, 0.922, 0.631], extras: { lamp: 'head' } },
  LampTail: { base: [0.352, 0.009, 0.005, 1], metal: 0, rough: 0.15, emissive: [0.745, 0.032, 0.026], extras: { lamp: 'tail' } },
};

const [, , input, output] = process.argv;
if (!input || !output) { console.error('usage: node prepare-boxer.mjs <original.glb> <out.glb>'); process.exit(1); }

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. bake every node transform into its mesh (the download keeps the source's per-node matrices), so the frame is
//    rebuilt from the tyres afterwards
const meshNodes = root.listNodes().filter(n => n.getMesh());
for (const n of meshNodes) {
  if (n.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) n.setMesh(n.getMesh().clone());
  transformMesh(n.getMesh(), n.getWorldMatrix());
}
const all = [];
for (const n of meshNodes) for (const p of n.getMesh().listPrimitives()) {
  const part = n.getName().replace(/_\w+_0$/, '');
  const lookups = [n.getName().match(/_(\w+)_0$/)?.[1], p.getMaterial()?.getName()];
  let role;   // null: the part is dropped; undefined: nothing maps it -> fail fast
  for (const key of lookups) if (key != null && Object.hasOwn(MATERIAL_ROLES, key)) { role = MATERIAL_ROLES[key]; break; }
  if (role === null) continue;   // the dropped plates
  if (!role) throw new Error(`prepare-boxer: part ${n.getName()} (material "${lookups.join('/')}") has no role`);
  for (const sem of p.listSemantics()) if (sem !== 'POSITION') p.setAttribute(sem, null);   // no textures: positions only
  if (!p.getIndices()) p.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, i) => i)).setBuffer(root.listBuffers()[0]));
  all.push({ part, prim: p, role, wheel: WHEEL_PART.test(part) });
}

// 2. the frame from the tyres. The download's node transforms park the car with the front at +z, up +y, left +x:
//    new = (k*(z-cz), k*(y-y0), -k*(x-cx)), y0 the tyres' ground
const wheelParts = all.filter(a => a.wheel);
const tyreMeshes = wheelParts.filter(a => a.role === 'Rubber');
if (tyreMeshes.length !== 4) throw new Error(`prepare-boxer: ${tyreMeshes.length} tyres, want 4`);
const tyreCentres = tyreMeshes.map(t => centreOf(boundsOf([t.prim]))), tb = boundsOf(tyreMeshes.map(t => t.prim));
const zs = tyreCentres.map(c => c[2]), mid = (Math.max(...zs) + Math.min(...zs)) / 2, axle = (s) => { const a = zs.filter(z => s * (z - mid) > 0); return a.reduce((t, z) => t + z, 0) / a.length; };
const frontZ = axle(1), rearZ = axle(-1);
const k = WHEELBASE_M / (frontZ - rearZ), y0 = tb.min[1], cz = (frontZ + rearZ) / 2, cx = (tb.min[0] + tb.max[0]) / 2;
const toNew = ([x, y, z]) => [k * (z - cz), k * (y - y0), -k * (x - cx)];
for (const { prim } of all) mapAttribute(prim, 'POSITION', toNew);

// 3. the head-lamp material also covers the two small white rear lamps: front faces stay LampHead, rear faces become Black
for (const lamp of all.filter(a => a.role === 'LampHead')) {
  const { keep, pieces } = splitByFace(lamp.prim, (pos) => pos[0] > 0 ? 'LampHead' : 'Black');
  lamp.prim.setIndices(lamp.prim.getIndices().clone().setArray(Uint32Array.from(keep)));
  for (const piece of pieces) all.push({ ...lamp, prim: piece.prim, role: piece.role });
}

// 4. the tall rear wing and the bonnet scoop, built from boxes (the source models the little trunk lip but neither of the
//    two shapes that make the STI read as the STI; like the knight's scanner segments, the tool adds them as geometry)
const WING = {   // metres, the new frame: the trunk lip tops at 1.32, the roof at 1.445
  blade: ['Body', [-2.05, 1.38, -0.64], [-1.77, 1.44, 0.64]],   // the wing plane, roof height
  strutL: ['Body', [-1.96, 1.24, -0.52], [-1.86, 1.40, -0.40]],   // the two struts off the trunk lip
  strutR: ['Body', [-1.96, 1.24, 0.40], [-1.86, 1.40, 0.52]],
  plateL: ['Black', [-2.05, 1.34, -0.69], [-1.77, 1.49, -0.63]],   // the black end plates, a touch over the roof
  plateR: ['Black', [-2.05, 1.34, 0.63], [-1.77, 1.49, 0.69]],
  scoop: ['Body', [1.00, 0.90, -0.25], [1.45, 1.02, 0.25]],   // the bonnet scoop on the flat hood (its top is 0.96): a low slab, 6 cm proud
  mouth: ['Black', [0.98, 0.94, -0.21], [1.02, 1.005, 0.21]],   // the dark opening across the scoop's nose
};
for (const [name, [role, min, max]] of Object.entries(WING)) {
  all.push({ part: name, prim: boxPrim(min, max), role, wheel: false });
  console.log('added', name, role, r3(min), r3(max));
}

// 5. materials by role
const mats = {};
for (const [name, r] of Object.entries(ROLES)) {
  const m = doc.createMaterial(name).setBaseColorFactor(r.base).setMetallicFactor(r.metal).setRoughnessFactor(r.rough).setDoubleSided(true);
  if (r.emissive) m.setEmissiveFactor(r.emissive);
  if (r.extras) m.setExtras(r.extras);
  mats[name] = m;
}
for (const { prim, role } of all) prim.setMaterial(mats[role]);

// 6. scene: body and four wheels. The wheel parts (rim + tyre) join one node per corner, vertices centred on the tyre centre
const scene = doc.createScene('boxer');
const top = doc.createNode('boxer'); scene.addChild(top);
const bodyMesh = doc.createMesh('body');
for (const { prim, wheel } of all) if (!wheel && prim.getIndices().getCount() > 0) bodyMesh.addPrimitive(prim);
top.addChild(doc.createNode('body').setMesh(bodyMesh));
// the wheel nodes symmetric: the axle's mean x, the mean half track. The tyre centres are already in the new frame
const centres = tyreMeshes.map(t => centreOf(boundsOf([t.prim])));
const halfTrack = centres.reduce((t, c) => t + Math.abs(c[2]), 0) / 4;
const axleX = (s) => centres.filter(c => s * c[0] > 0).reduce((t, c) => t + c[0], 0) / 2;
const tbNew = boundsOf(tyreMeshes.map(t => t.prim)), wheelR = (tbNew.max[1] - tbNew.min[1]) / 2;
for (const t of tyreMeshes) {
  const part = t.part, centre = centreOf(boundsOf([t.prim]));
  if (Math.abs(centre[1] - wheelR) > 0.02) throw new Error(`prepare-boxer: tyre ${part} centre ${r3(centre)} is not at r ${wheelR.toFixed(3)} above the ground`);
  const corner = part[0] === 'F' ? 'F' : 'R', side = part.endsWith('L') ? 'L' : 'R';
  const at = [axleX(Math.sign(centre[0])), centre[1], (side === 'L' ? -1 : 1) * halfTrack];
  const mine = all.filter(a => a.wheel && a.part === part);
  for (const { prim } of mine) mapAttribute(prim, 'POSITION', ([x, y, z]) => [x - centre[0], y - centre[1], z - centre[2]]);
  const mesh = doc.createMesh(`wheel_${corner}${side}`); mine.forEach(a => mesh.addPrimitive(a.prim));
  top.addChild(doc.createNode(`wheel_${corner}${side}`).setTranslation(at).setMesh(mesh));
  console.log(`wheel_${corner}${side}`, 'centre', r3(at), 'r', +wheelR.toFixed(3), 'parts', mine.length);
}

const keep = new Set([top, ...top.listChildren()]);
for (const s of root.listScenes()) if (s !== scene) s.dispose();
for (const n of root.listNodes()) if (!keep.has(n)) n.dispose();
root.setDefaultScene(scene);
await doc.transform(dedup(), prune());
joinByMaterial(doc);
await doc.transform(weld());

// 7. normals: rebuilt (the transform above leaves the source normals meaningless)
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) creaseNormals(p);
await doc.transform(weld(), prune(), reorder({ encoder: MeshoptEncoder }));   // reorder: ~30 KB less after meshopt, keeps the 250 KB budget
for (const e of root.listExtensionsUsed()) e.dispose();
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
root.getAsset().extras = { title: '2006 Subaru Impreza WRX STI (modified)', author: 'iammoney45 (https://sketchfab.com/iammoney45)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/2006-subaru-impreza-wrx-sti-d2a7a11fec074476a797fec81ac4b0e8' };
await io.write(output, doc);
const body = root.listMeshes().find(m => m.getName() === 'body').listPrimitives(), byMat = (n) => boundsOf(body.filter(p => p.getMaterial().getName() === n));
console.log('wrote', output, 'triangles', docTris(doc), 'materials', root.listMaterials().length, 'body bounds', r3(boundsOf(body).min), r3(boundsOf(body).max));
for (const n of ['LampHead', 'LampTail']) console.log(n, 'bounds', r3(byMat(n).min), r3(byMat(n).max));

// ---------- helpers ----------
function r3(v) { return v.map(x => +x.toFixed(3)); }
function centreOf(b) { return [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2); }
function primTris(p) { return (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function docTris(d) { return d.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + primTris(p), 0); }

// indexed vertices only: parts of the original may share one vertex buffer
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

// moves the faces whose roleOf(centroid) returns a role into new primitives (same vertex accessors); returns the kept
// indices and one prim per role
function splitByFace(prim, roleOf) {
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices().getArray(), keep = [], moved = new Map(), a = [], c = [0, 0, 0];
  for (let f = 0; f < idx.length; f += 3) {
    c[0] = c[1] = c[2] = 0;
    for (let j = 0; j < 3; j++) { pos.getElement(idx[f + j], a); for (let i = 0; i < 3; i++) c[i] += a[i] / 3; }
    const role = roleOf(c), list = role ? (moved.get(role) ?? moved.set(role, []).get(role)) : keep;
    list.push(idx[f], idx[f + 1], idx[f + 2]);
  }
  const pieces = [...moved].map(([role, list]) => {
    const p = prim.clone(); p.setIndices(prim.getIndices().clone().setArray(Uint32Array.from(list)));
    console.log('headlight split', role, list.length / 3, 'triangles');
    return { role, prim: p };
  });
  return { keep, pieces };
}

// an axis-aligned box as one primitive, positions only
function boxPrim(min, max) {
  const c = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(b => b.map((s, i) => s ? max[i] : min[i]));
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]];
  const buf = root.listBuffers()[0];
  return doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(c.flat())).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(quads.flatMap(([p, q, r, s]) => [p, q, r, p, r, s]))).setBuffer(buf));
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

function faceNormal(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}
function unit(n) { const l = Math.hypot(...n) || 1; return n.map(v => v / l); }

// unwelds the primitive (three vertices per face) and gives each corner the area-weighted normal of the faces around its
// position that meet this face flatter than the crease angle; weld() later merges the corners that ended up equal.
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
