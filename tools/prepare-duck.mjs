// prepare-duck.mjs — builds assets/duck.glb from the Sketchfab "Citroen 2cv" (3DDomino, CC BY 4.0,
// https://sketchfab.com/3d-models/citroen-2cv-6da92f7b78414f5a89bccabdb7830a93). In the game: the Ente / Tin Snail,
// the car the 1952 mode puts you in (#1968). No badge, no lettering.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/duckprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   cp tools/prepare-duck.mjs <scratch>/duckprep/ && cd <scratch>/duckprep
//   node prepare-duck.mjs <original.glb> <out.glb>
// The original is 16 MB, 207k triangles in 199 parts with 24 SketchUp materials and 5 tiling textures, the front towards +z
// and the left side towards +x (the one wing mirror sits on the driver's door). The textures go (plain role materials
// instead), the double chevron behind the grille and the lopsided wing mirror are dropped, the wheel parts are found by
// their distance to the four tyres (the source has no wheel nodes), and the car is simplified to the triangle budget.
// Normals are rebuilt, smooth below a crease angle.
//
// Output contract (the same as tools/prepare-mclaren.mjs, what game.js relies on):
//   metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase 2.40 m, no node transform left except the wheels'
//   node "duck"                            the scene root
//     node "body"                          everything that does not turn
//     node "wheel_FL" "wheel_FR" "wheel_RL" "wheel_RR"
//                                          front/rear, left (-z) / right (+z); translation = the tyre centre, vertices centred on it
//   materials: one per role in ROLES; Body { extras: { paint: true } } (white, the swatch is the colour), Glass { extras: { glass: true } },
//   LampHead { extras: { lamp: 'head' } }, LampTail { extras: { lamp: 'tail' } }
//   extensions: EXT_meshopt_compression only.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplifyPrimitive, transformMesh, joinPrimitives, cloneDocument } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const WHEELBASE_M = 2.40;   // the 2CV's 2400 mm
const TARGET_TRIS = { min: 34000, max: 37000, aim: 35500 }, MAX_TRIES = 6;   // under the 40k budget: the many small parts make a big file per triangle
const WHEEL_KEEP = 2.2;     // a wheel keeps this many times the body's share of its triangles, so it stays round
// #2362: the painted panels are single faces with open edges. At an error of 1 % of the car the simplifier deletes whole corners of them
// (the holes behind the rear fenders, the spike at the tail), so paint gets a ten times tighter error and keeps its edges
const PAINT_ERROR = 0.001, OTHER_ERROR = 0.01;
const CREASE = Math.cos(40 * Math.PI / 180);   // faces meeting at a sharper angle keep a hard edge
// the double chevron behind the grille: geometry, and the only part with this material (see assets/src/citroen_2cv.LICENSE.md)
const BADGE_MATERIAL = 'material';
// the one wing mirror, on the left door: it reaches 13 cm past the body side and has no twin, so the car would be lopsided
const MIRROR_BOX = { min: [0.52, 1.00, 0.45], max: [0.90, 1.22, 0.60] };
// original material name -> role; an unmapped name throws, so a different export cannot slip through
const MATERIAL_ROLES = {
  Paint_Matte_Blue_3: 'Body', '0098_DodgerBlue_4': 'Body',
  Cloth_Weave_White_1mm_1: 'Canvas',
  Steel_Rough_4: 'Steel',
  Default_150150150: 'Chrome', '0046_Gold': 'Chrome', '0090_LightCyan': 'Chrome', material_16: 'Chrome',
  LightGray: 'Trim', '0134_DimGray': 'Trim', '0135_DarkGray': 'Trim', '0048_PaleGoldenrod': 'Trim', material_22: 'Trim',
  material_10: 'Black', material_11: 'Black', material_12: 'Black',
  material_13: 'Interior', material_14: 'Seat', '0040_Peru': 'Seat',
  Tire_1: 'Rubber',
  Glass_Basic_Grey_2: 'Glass', Glass_Basic_Orange_1: 'Amber', Glass_Basic_Red_1: 'LampTail',
};
// the head lamp lenses; the side windows share their material, so the lamps are told apart by their node name
const LAMP_HEAD_NODES = /^\*1_Glass Basic Grey/;
// a part turns with a tyre when its centre is near the tyre's axis and inside the tyre, and it does not reach past the rim
const WHEEL_REACH = { axial: 0.20, radial: 0.30, span: 0.40 };
// colours are linear factors; nothing fully metallic, so the car still reads where the style has no sky map
// doubleSided (#2130): the SketchUp source panels are single faces, many facing inward -- single-sided they vanish (doors, side
// panels) and the seats show through the body, as game.js's doubleSidedMaterials applies it anyway via duck.js's gltf.doubleSided
// flag; setting it here too keeps the file honest on its own, so DUCK_Materials_AreDoubleSidedByFileOrByFlag can tell.
const ROLES = {
  Body: { base: [1, 1, 1, 1], metal: 0, rough: 0.35, doubleSided: true, extras: { paint: true } },   // white: the game colours it (charcoal by default)
  Canvas: { base: [0.42, 0.41, 0.37, 1], metal: 0, rough: 0.95, doubleSided: true },                 // the roll-back cloth roof
  Steel: { base: [0.35, 0.35, 0.36, 1], metal: 0.5, rough: 0.35, doubleSided: true },                // the ribbed bumpers, the grille, the chassis
  Chrome: { base: [0.55, 0.55, 0.56, 1], metal: 0.5, rough: 0.3, doubleSided: true },
  Trim: { base: [0.03, 0.03, 0.032, 1], metal: 0, rough: 0.6, doubleSided: true },
  Black: { base: [0.012, 0.012, 0.012, 1], metal: 0, rough: 0.8, doubleSided: true },
  Interior: { base: [0.03, 0.03, 0.03, 1], metal: 0, rough: 0.85, doubleSided: true },
  Seat: { base: [0.28, 0.2, 0.14, 1], metal: 0, rough: 0.9, doubleSided: true },
  Rubber: { base: [0.02, 0.02, 0.02, 1], metal: 0, rough: 0.9, doubleSided: true },
  Amber: { base: [0.6, 0.22, 0.02, 1], metal: 0, rough: 0.2, doubleSided: true },                    // the indicator glass
  Glass: { base: [0.05, 0.07, 0.09, 0.2], metal: 0, rough: 0.05, alpha: true, doubleSided: true, extras: { glass: true } },
  // the compact's lamp colours (carMats.lampHead / lampTail) as linear factors, as in prepare-hatchback.mjs
  LampHead: { base: [0.807, 0.807, 0.807, 1], metal: 0, rough: 0.12, doubleSided: true, emissive: [1, 0.922, 0.631], extras: { lamp: 'head' } },
  LampTail: { base: [0.352, 0.009, 0.005, 1], metal: 0, rough: 0.15, doubleSided: true, emissive: [0.745, 0.032, 0.026], extras: { lamp: 'tail' } },
};

const [, , input, output] = process.argv;
if (!input || !output) { console.error('usage: node prepare-duck.mjs <original.glb> <out.glb>'); process.exit(1); }

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. bake every node transform into its mesh (the source has a 0.001 scale and two axis-swapping matrices); keep positions only
const meshNodes = root.listNodes().filter(n => n.getMesh());
for (const n of meshNodes) {
  if (n.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) n.setMesh(n.getMesh().clone());
  transformMesh(n.getMesh(), n.getWorldMatrix());
}
const all = [], dropped = [];
for (const n of meshNodes) for (const p of n.getMesh().listPrimitives()) {
  for (const sem of p.listSemantics()) if (sem !== 'POSITION') p.setAttribute(sem, null);   // no texture left to need UVs, normals are rebuilt in 7.
  for (const t of p.listTargets()) p.removeTarget(t);
  if (!p.getIndices()) p.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, i) => i)).setBuffer(root.listBuffers()[0]));   // joining needs indices on all
  const src = p.getMaterial()?.getName() ?? '', bounds = boundsOf([p]);
  if (src === BADGE_MATERIAL) { dropped.push({ what: 'badge', node: n.getName(), bounds, prim: p }); continue; }
  if (inside(bounds, MIRROR_BOX)) { dropped.push({ what: 'mirror', node: n.getName(), bounds, prim: p }); continue; }
  const role = MATERIAL_ROLES[src];
  if (!role) throw new Error(`prepare-duck: material "${src}" (node ${n.getName()}) has no role in MATERIAL_ROLES`);
  all.push({ node: n.getName(), prim: p, role: LAMP_HEAD_NODES.test(n.getName()) ? 'LampHead' : role, src, centre: centreOf(bounds), bounds });
}
for (const d of dropped) console.log('dropped', d.what, d.node, primTris(d.prim), 'triangles at', d.bounds.min.map(v => +v.toFixed(3)), d.bounds.max.map(v => +v.toFixed(3)));
for (const what of ['badge', 'mirror']) if (!dropped.some(d => d.what === what)) throw new Error(`prepare-duck: found no ${what} to drop`);

// 2. the tyres, then which parts turn with them
const tyres = all.filter(a => a.src === 'Tire_1').map(a => a.centre);
if (tyres.length !== 4) throw new Error(`prepare-duck: expected 4 tyres, found ${tyres.length}`);
for (const a of all) a.wheel = tyres.some(t => onWheel(a.bounds, t));

// 3. the frame from the tyres; the original faces +z with its left side on +x: new = k * (z - cz, y - y0, -(x - cx)), a rotation about y
const tx = tyres.map(c => c[0]), tz = tyres.map(c => c[2]);
const k = WHEELBASE_M / (Math.max(...tz) - Math.min(...tz));
const cx = (Math.max(...tx) + Math.min(...tx)) / 2, cz = (Math.max(...tz) + Math.min(...tz)) / 2, y0 = boundsOf(all.map(a => a.prim)).min[1];
for (const { prim } of all) mapAttribute(prim, 'POSITION', ([x, y, z]) => [k * (z - cz), k * (y - y0), -k * (x - cx)]);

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
for (const { prim, role } of all) prim.setMaterial(mats[role]);

// 5. scene: body + four wheels (wheel parts sorted to their wheel by quadrant, vertices centred on the tyre's centre)
const scene = doc.createScene('duck');
const top = doc.createNode('duck'); scene.addChild(top);
const bodyMesh = doc.createMesh('body');
const wheels = { wheel_FL: [], wheel_FR: [], wheel_RL: [], wheel_RR: [] };
for (const { prim, wheel } of all) {
  if (!wheel) { bodyMesh.addPrimitive(prim); continue; }
  const c = centreOf(boundsOf([prim]));
  wheels[`wheel_${c[0] > 0 ? 'F' : 'R'}${c[2] < 0 ? 'L' : 'R'}`].push(prim);
}
top.addChild(doc.createNode('body').setMesh(bodyMesh));
for (const [name, prims] of Object.entries(wheels)) {
  const tyre = prims.find(p => p.getMaterial() === mats.Rubber), b = boundsOf([tyre]), c = centreOf(b);
  for (const p of prims) mapAttribute(p, 'POSITION', ([x, y, z]) => [x - c[0], y - c[1], z - c[2]]);
  const mesh = doc.createMesh(name); prims.forEach(p => mesh.addPrimitive(p));
  top.addChild(doc.createNode(name).setTranslation(c).setMesh(mesh));
  console.log(name, 'parts', prims.length, 'centre', c.map(v => +v.toFixed(3)), 'r', +((b.max[1] - b.min[1]) / 2).toFixed(3), 'width', +(b.max[2] - b.min[2]).toFixed(3));
}
for (const c of root.listCameras()) c.dispose();   // "Active Camera" and "sketchup camera"
const keep = new Set([top, ...top.listChildren()]);
for (const s of root.listScenes()) if (s !== scene) s.dispose();
for (const n of root.listNodes()) if (!keep.has(n)) n.dispose();
for (const t of root.listTextures()) t.dispose();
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
out.getRoot().getAsset().extras = { title: 'Citroen 2cv (modified)', author: '3DDomino (https://sketchfab.com/3DDomino)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/citroen-2cv-6da92f7b78414f5a89bccabdb7830a93' };
await io.write(output, out);
const bodyB = boundsOf(out.getRoot().listMeshes().find(m => m.getName() === 'body').listPrimitives());
console.log('wrote', output, 'triangles', docTris(out), 'materials', out.getRoot().listMaterials().length, 'body bounds', bodyB.min.map(v => +v.toFixed(3)), bodyB.max.map(v => +v.toFixed(3)));

// ---------- helpers ----------
function centreOf(b) { return [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2); }
function primTris(p) { return (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function docTris(d) { return d.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + primTris(p), 0); }
function inside(b, box) { return [0, 1, 2].every(i => b.min[i] >= box.min[i] && b.max[i] <= box.max[i]); }

function onWheel(b, tyre) {
  const c = centreOf(b);
  if (Math.abs(c[0] - tyre[0]) > WHEEL_REACH.axial) return false;
  if (Math.hypot(c[1] - tyre[1], c[2] - tyre[2]) > WHEEL_REACH.radial) return false;
  return [1, 2].every(i => Math.abs(b.min[i] - tyre[i]) <= WHEEL_REACH.span && Math.abs(b.max[i] - tyre[i]) <= WHEEL_REACH.span);
}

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

// the body takes `ratio`, a wheel WHEEL_KEEP times that, so the tyres stay round while the budget is met
async function simplifyTo(d) {
  let ratio = TARGET_TRIS.aim / docTris(d), result = null;
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const attempt = cloneDocument(d);
    for (const m of attempt.getRoot().listMeshes()) {
      const r = Math.min(1, m.getName() === 'body' ? ratio : ratio * WHEEL_KEEP);
      for (const p of m.listPrimitives()) {
        const paint = p.getMaterial().getExtras().paint === true;
        simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: r, error: paint ? PAINT_ERROR : OTHER_ERROR, lockBorder: paint });
      }
    }
    const tris = docTris(attempt);
    console.log(`simplify try ${tries}: ratio ${ratio.toFixed(4)} -> ${tris} triangles`);
    result = attempt;
    if (tris >= TARGET_TRIS.min && tris <= TARGET_TRIS.max) return result;
    ratio = Math.min(1, ratio * TARGET_TRIS.aim / tris);
  }
  throw new Error(`prepare-duck: ${docTris(result)} triangles after ${MAX_TRIES} tries`);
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
