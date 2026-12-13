// prepare-etype.mjs — builds assets/etype.glb from the Sketchfab "1962 Jaguar XKE Coupe" (tonielpro520, CC BY 4.0,
// https://sketchfab.com/3d-models/1962-jaguar-xke-coupe-2cd3e69ac2244bb8a32199e394bc5f7b), taken from Sketchfab's official download
// (the glb variant). In the game: the Rhy Cat (de: Rhy Katz), a 1960s British sports coupe look-alike, paintable, no badge, no lettering.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/eprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   cp tools/prepare-etype.mjs <scratch>/eprep/ && cd <scratch>/eprep
//   systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node prepare-etype.mjs <model.glb> <out.glb>
//
// The original: 4.1 MB glb, 28 841 triangles in 21 mesh nodes (one per material, "material merged") under one root node that stands
// the model up (-90 degrees about x; its own frame is z-up), 16 plain materials, one texture (the interior's). Units are millimetres
// at scale 1. Frame as measured on the file once the root rotation is baked in: the car's length runs along x with the FRONT at low x
// (head lamp glass at x 209-458 mm, tail lamps at x 4215-4345 mm), up is +y, its lateral axis is z. The game wants (+x forward, +y up,
// +z right), so new = k * (-(x - cx), y - y0, -(z - cz)), a rotation about y by 180 degrees with determinant +1 (checked below).
// There are no wheel nodes: all four tyres are ONE primitive and the wire wheels sit inside the chrome / metal parts with the
// bumpers, so the parts are split per TRIANGLE: a Rubber or Chrome triangle whose centroid lies inside a tyre's cylinder (its side
// view circle, its lateral band) goes to that wheel, the rest stays in the body.
//
// What is left out (the spec's unbranded rule and the triangle budget):
//   - every texture and UV (the interior's texture is dropped, the interior becomes plain dark); the whitewall tyres become black
//   - DROP_BOXES below: triangles inside those boxes (game frame, metres) are cut, see the comment on the set (the tailgate lettering,
//     the round boss on the grille bar)
//
// Output contract (tools/prepare-estate.mjs's):
//   metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase 2.438 m, no node transform left except the wheels'
//   node "etype"                          the scene root
//     node "body"                          everything that does not turn
//     node "wheel_FL" "wheel_FR" "wheel_RL" "wheel_RR"
//                                          left (-z) / right (+z); translation = the tyre centre, vertices centred on it
//   materials: one per role in ROLES; Paint { extras: { paint: true } } (white, the swatch is the colour), Glass { extras: { glass: true } },
//   LampHead { extras: { lamp: 'head' } }, LampTail { extras: { lamp: 'tail' } }
//   extensions: EXT_meshopt_compression only; no texture, no UV.
import { statSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { weld, prune, transformMesh } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const WHEELBASE_M = 2.438;   // the real FHC's 2438 mm; the file measures the same (2437 mm), so the scale is 1 mm -> 1/1000 m within 0.05 %
const TARGET_TRIS = { min: 20000, max: 30000 };
const LIMITS = { length: [4.44, 0.06], width: [1.66, 0.06], height: [1.1, 1.3], maxBytes: 1_000_000 };
const CREASE = Math.cos(40 * Math.PI / 180);   // faces meeting at a sharper angle keep a hard edge
const WHEEL_MARGIN = 0.02, BAND_OUT = 0.04, BAND_IN = 0.03;   // m: the cylinder's radius margin and the lateral band's margin (outside / inside)
// original material name -> role; an unmapped name throws, so a different export cannot slip through
const MATERIAL_ROLES = {
  body_color_xke: 'Paint', chrome: 'Chrome', metal_1: 'Chrome', metal_2: 'Chrome', glass_window: 'Glass',
  glass_lamp: 'LampHead', glass_lamp_rear: 'LampTail', rear_lamp: 'LampTail', rear_signal: 'Amber', light: 'LampSplit',
  interior_1: 'Interior', interior_black_part: 'Interior', internal: 'Black', plastic_black: 'Black',
  rubber___tires: 'Rubber', rubber_white: 'Rubber',
};
const LAMP_HEAD_SHARE = 0.4;   // the mixed lamp part ("light", both ends of the car): its front 40 % is head lamp, the rest tail lamp
// boxes in the game frame {min:[x,y,z], max:[x,y,z]} (metres) whose Chrome triangles are cut; found by looking at the renders:
//   the lettering on the tailgate (three lines, "E TYPE", the maker's name, "4.2": x -2.112..-2.045, y 0.732..0.779, |z| < 0.05)
//   the round boss in the middle of the grille bar (the front badge: x 2.017..2.049, y 0.386..0.442, |z| < 0.05)
const DROP_BOXES = [
  { name: 'tailgate lettering', min: [-2.13, 0.70, -0.12], max: [-2.03, 0.80, 0.12] },
  { name: 'grille badge', min: [2.0, 0.37, -0.052], max: [2.07, 0.46, 0.052] },
];
// a small block of Chrome inside a wheel's cylinder that sits on the INBOARD side of the rim by more than the lateral limit is not a wheel
// part: the rear wheels each hold one (an open box, 14 / 15 triangles, the inboard brake unit seen through the wire spokes). It stays in
// the body, so it does not spin with the wheel.
const STATIC_BLOCK = { maxTriangles: 20, inboard: 0.1 };
// colours are linear factors; nothing fully metallic, so the car still reads where the style has no sky map
const ROLES = {
  Paint: { base: [1, 1, 1, 1], metal: 0.25, rough: 0.35, extras: { paint: true } },
  Black: { base: [0.012, 0.012, 0.012, 1], metal: 0, rough: 0.8 },
  Interior: { base: [0.03, 0.03, 0.03, 1], metal: 0, rough: 0.85 },
  Rubber: { base: [0.02, 0.02, 0.02, 1], metal: 0, rough: 0.9 },
  Chrome: { base: [0.55, 0.55, 0.56, 1], metal: 0.5, rough: 0.3 },
  Amber: { base: [0.8, 0.3, 0.02, 1], metal: 0, rough: 0.2 },
  Glass: { base: [0.05, 0.07, 0.09, 0.3], metal: 0, rough: 0.05, alpha: true, extras: { glass: true } },
  // the compact's lamp colours (carMats.lampHead / lampTail) as linear factors, as in prepare-hatchback.mjs
  LampHead: { base: [0.807, 0.807, 0.807, 1], metal: 0, rough: 0.12, emissive: [1, 0.922, 0.631], extras: { lamp: 'head' } },
  LampTail: { base: [0.352, 0.009, 0.005, 1], metal: 0, rough: 0.15, emissive: [0.745, 0.032, 0.026], extras: { lamp: 'tail' } },
};
const WHEEL_NAMES = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'];

const [, , input, output] = process.argv;
if (!input || !output) { console.error('usage: node prepare-etype.mjs <original.glb> <out.glb>'); process.exit(1); }

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const src = await io.read(input);

// 1. every triangle of every part, node transforms baked in (a mirrored node turned right side out again), with its role
const tris = [];
for (const n of src.getRoot().listNodes().filter(n => n.getMesh())) {
  const mesh = n.getMesh().clone();
  transformMesh(mesh, n.getWorldMatrix());
  const flip = determinant(n.getWorldMatrix()) < 0;
  for (const p of mesh.listPrimitives()) {
    const material = p.getMaterial()?.getName() ?? '', role = MATERIAL_ROLES[material];
    if (!role) throw new Error(`prepare-etype: part ${n.getName()} (material "${material}") has no role`);
    const a = p.getAttribute('POSITION'), idx = p.getIndices()?.getArray() ?? Array.from({ length: a.getCount() }, (_, i) => i);
    for (let t = 0; t < idx.length; t += 3) {
      const c = [0, 1, 2].map(j => a.getElement(idx[t + (flip && j > 0 ? 3 - j : j)], []));
      tris.push({ a: c[0], b: c[1], c: c[2], role, material });
    }
  }
}

// 2. the frame from the tyres: the four tyre clusters by quadrant, centre from each cluster's bounds
const rubber = tris.filter(t => t.material === 'rubber___tires'), tb = boundsOf(rubber), tm = centreOf(tb);
const cluster = (t) => { const c = centroid(t); return `${c[0] < tm[0] ? 'F' : 'R'}${c[2] < tm[2] ? 'R' : 'L'}`; };   // raw frame: front at low x; low z is the car's right (the map below turns z around)
const raw = {};
for (const t of rubber) (raw[cluster(t)] ??= []).push(t);
if (Object.keys(raw).length !== 4) throw new Error(`prepare-etype: ${Object.keys(raw).length} tyres, want 4`);
const rawCentre = Object.fromEntries(Object.entries(raw).map(([k, ts]) => [k, centreOf(boundsOf(ts))]));
const frontX = (rawCentre.FL[0] + rawCentre.FR[0]) / 2, rearX = (rawCentre.RL[0] + rawCentre.RR[0]) / 2;
const k = WHEELBASE_M / Math.abs(rearX - frontX), cx = (frontX + rearX) / 2, cz = tm[2], y0 = tb.min[1];
const map = ([x, y, z]) => [-k * (x - cx), k * (y - y0), -k * (z - cz)];
if (determinant([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]) !== 1) throw new Error('prepare-etype: the frame map is not a pure rotation');
for (const t of tris) { t.a = map(t.a); t.b = map(t.b); t.c = map(t.c); }   // a triangle never shares its vertex arrays
const wheelOf = {};   // key FL | FR | RL | RR -> { c: tyre centre, r, lo, hi: lateral band }
for (const [key, ts] of Object.entries(raw)) {
  const b = boundsOf(ts);   // already in the game frame
  wheelOf[key] = { c: centreOf(b), r: (b.max[1] - b.min[1]) / 2, lo: b.min[2], hi: b.max[2] };
}
const wheelR = Object.values(wheelOf).reduce((s, w) => s + w.r, 0) / 4;

// 3. drop boxes, the mixed lamp part split by end, wheel split per triangle
const kept = tris.filter(t => t.role !== 'Chrome' || !DROP_BOXES.some(b => inBox(centroid(t), b)));
for (const b of DROP_BOXES) console.log('cut', b.name, tris.filter(t => t.role === 'Chrome' && inBox(centroid(t), b)).length, 'triangles');
const frontMost = Math.max(...kept.map(t => Math.max(t.a[0], t.b[0], t.c[0]))), rearMost = Math.min(...kept.map(t => Math.min(t.a[0], t.b[0], t.c[0])));
const headFrom = frontMost - LAMP_HEAD_SHARE * (frontMost - rearMost);
const buckets = {};   // `${target}|${role}` -> triangles; target = body | wheel key
for (const t of kept) {
  const c = centroid(t);
  if (t.role === 'LampSplit') t.role = c[0] >= headFrom ? 'LampHead' : 'LampTail';
  const w = t.role === 'Rubber' || t.role === 'Chrome' ? Object.entries(wheelOf).find(([, w]) => insideWheel(w, c)) : null;
  (buckets[`${w ? w[0] : 'body'}|${t.role}`] ??= []).push(t);
}
for (const key of Object.keys(wheelOf)) keepInboardBlocksInBody(buckets, key, wheelOf[key]);

// 4. the document: materials by role, body and four wheels, symmetric (the axle's mean x, the mean half track)
const doc = new Document();
const buffer = doc.createBuffer();
const mats = {};
for (const [name, r] of Object.entries(ROLES)) {
  const m = doc.createMaterial(name).setBaseColorFactor(r.base).setMetallicFactor(r.metal).setRoughnessFactor(r.rough).setDoubleSided(true);
  if (r.alpha) m.setAlphaMode('BLEND');
  if (r.emissive) m.setEmissiveFactor(r.emissive);
  if (r.extras) m.setExtras(r.extras);
  mats[name] = m;
}
const scene = doc.createScene('etype');
const top = doc.createNode('etype'); scene.addChild(top);
top.addChild(doc.createNode('body').setMesh(meshOf(doc, buffer, 'body', 'body', mats, buckets, [0, 0, 0])));
const halfTrack = Object.values(wheelOf).reduce((s, w) => s + Math.abs(w.c[2]), 0) / 4;
const axleX = (s) => Object.values(wheelOf).filter(w => s * w.c[0] > 0).reduce((s2, w) => s2 + w.c[0], 0) / 2;
for (const key of ['FL', 'FR', 'RL', 'RR']) {
  const w = wheelOf[key], name = `wheel_${key}`, at = [axleX(key[0] === 'F' ? 1 : -1), w.c[1], (key[1] === 'L' ? -1 : 1) * halfTrack];
  top.addChild(doc.createNode(name).setTranslation(at).setMesh(meshOf(doc, buffer, name, key, mats, buckets, w.c)));
  const own = Object.entries(buckets).filter(([k2]) => k2.startsWith(`${key}|`));
  console.log(name, 'centre', r3(at), 'r', +w.r.toFixed(3), 'triangles', own.reduce((n, [, ts]) => n + ts.length, 0), 'roles', own.map(([k2, ts]) => `${k2.split('|')[1]}:${ts.length}`).join(' '));
}
doc.getRoot().setDefaultScene(scene);
await doc.transform(weld());

// 5. normals: smooth across edges flatter than the crease angle; then compress
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) creaseNormals(p);
await doc.transform(weld(), prune());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
doc.getRoot().getAsset().extras = { title: '1962 Jaguar XKE Coupe (modified)', author: 'tonielpro520 (https://sketchfab.com/tonielpro520)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/1962-jaguar-xke-coupe-2cd3e69ac2244bb8a32199e394bc5f7b' };
await io.write(output, doc);
report(doc);

// ---------- output ----------
function meshOf(d, buf, name, key, materials, all, centre) {
  const mesh = d.createMesh(name);
  for (const role of Object.keys(ROLES)) {
    const own = all[`${key}|${role}`];
    if (!own) continue;
    const positions = new Float32Array(own.length * 9);
    own.forEach((t, i) => positions.set([...t.a, ...t.b, ...t.c].map((v, j) => v - centre[j % 3]), i * 9));
    mesh.addPrimitive(d.createPrimitive()
      .setAttribute('POSITION', d.createAccessor().setType('VEC3').setArray(positions).setBuffer(buf))
      .setIndices(d.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: own.length * 3 }, (_, i) => i)).setBuffer(buf))
      .setMaterial(materials[role]));
  }
  return mesh;
}

function report(d) {
  const root = d.getRoot(), body = root.listMeshes().find(m => m.getName() === 'body').listPrimitives(), byMat = (n) => boundsOf(body.filter(p => p.getMaterial().getName() === n).flatMap(offset0));
  const triangles = docTris(d), bytes = statSync(output).size;
  const everything = boundsOf(root.listNodes().filter(n => n.getMesh()).flatMap(n => n.getMesh().listPrimitives().flatMap(p => offset(p, n.getTranslation()))));
  const length = everything.max[0] - everything.min[0], width = everything.max[2] - everything.min[2], height = everything.max[1] - everything.min[1];
  console.log('wrote', output, 'triangles', triangles, 'materials', root.listMaterials().length, 'textures', root.listTextures().length, 'KB', Math.round(bytes / 1024));
  console.log('wheelR', +wheelR.toFixed(3), 'scale k', +k.toFixed(6), 'wheelbase', WHEELBASE_M);
  console.log('body bounds', r3(boundsOf(body.flatMap(offset0)).min), r3(boundsOf(body.flatMap(offset0)).max));
  console.log('overall (with wheels) length', +length.toFixed(3), 'width', +width.toFixed(3), 'height', +height.toFixed(3));
  for (const n of ['LampHead', 'LampTail', 'Amber']) { const b = byMat(n); console.log(n, 'bounds', r3(b.min), r3(b.max)); }
  const [wantLength, tolLength] = LIMITS.length, [wantWidth, tolWidth] = LIMITS.width, [minHeight, maxHeight] = LIMITS.height;
  const problems = [];
  if (triangles < TARGET_TRIS.min || triangles > TARGET_TRIS.max) problems.push(`${triangles} triangles, want ${TARGET_TRIS.min}-${TARGET_TRIS.max}`);
  if (root.listTextures().length) problems.push('a texture is left');
  if (bytes > LIMITS.maxBytes) problems.push(`${bytes} bytes, want <= ${LIMITS.maxBytes}`);
  if (Math.abs(length - wantLength) > tolLength) problems.push(`length ${length.toFixed(3)} m, want ${wantLength} +-${tolLength}`);
  if (Math.abs(width - wantWidth) > tolWidth) problems.push(`width ${width.toFixed(3)} m, want ${wantWidth} +-${tolWidth}`);
  if (height < minHeight || height > maxHeight) problems.push(`height ${height.toFixed(3)} m, want ${minHeight}-${maxHeight}`);
  if (problems.length) throw new Error(`prepare-etype: ${problems.join('; ')}`);
}

// ---------- helpers ----------
// connected blocks (triangles sharing a vertex) of a wheel's Chrome; the small ones that sit inboard of the rim go to the body
function keepInboardBlocksInBody(all, key, w) {
  const own = all[`${key}|Chrome`] ?? [], parent = new Map(), vk = (v) => v.map(x => x.toFixed(4)).join(',');
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const t of own) for (const v of [t.a, t.b, t.c]) if (!parent.has(vk(v))) parent.set(vk(v), vk(v));
  for (const t of own) { parent.set(find(vk(t.b)), find(vk(t.a))); parent.set(find(vk(t.c)), find(vk(t.a))); }
  const blocks = new Map();
  for (const t of own) { const r = find(vk(t.a)); blocks.set(r, [...(blocks.get(r) ?? []), t]); }
  const inward = -Math.sign(w.c[2]), moved = new Set();
  for (const ts of blocks.values()) {
    const reach = Math.min(...ts.flatMap(t => [t.a, t.b, t.c].map(v => inward * (v[2] - w.c[2]))));   // how far inboard even its outermost vertex is
    if (ts.length < STATIC_BLOCK.maxTriangles && reach > STATIC_BLOCK.inboard) ts.forEach(t => moved.add(t));
  }
  if (!moved.size) return;
  console.log('wheel', key, 'inboard block kept in the body:', moved.size, 'triangles');
  all[`${key}|Chrome`] = own.filter(t => !moved.has(t));
  all['body|Chrome'] = [...all['body|Chrome'], ...moved];
}
function insideWheel(w, c) { return Math.hypot(c[0] - w.c[0], c[1] - w.c[1]) <= w.r + WHEEL_MARGIN && c[2] >= w.lo - (w.c[2] < 0 ? BAND_OUT : BAND_IN) && c[2] <= w.hi + (w.c[2] < 0 ? BAND_IN : BAND_OUT); }
function inBox(p, b) { return [0, 1, 2].every(i => p[i] >= b.min[i] && p[i] <= b.max[i]); }
function r3(v) { return v.map(x => +x.toFixed(3)); }
function centreOf(b) { return [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2); }
function centroid(t) { return [0, 1, 2].map(i => (t.a[i] + t.b[i] + t.c[i]) / 3); }
function primTris(p) { return (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function docTris(d) { return d.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + primTris(p), 0); }
function determinant(m) { return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]); }
function offset0(p) { return offset(p, [0, 0, 0]); }

// bounds of triangles ({a, b, c}) or of points
function boundsOf(items) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], grow = (v) => { for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], v[j]); max[j] = Math.max(max[j], v[j]); } };
  for (const it of items) { if (it.a) { grow(it.a); grow(it.b); grow(it.c); } else grow(it); }
  return { min, max };
}

// the vertices of a primitive moved by an offset, as points
function offset(p, by) {
  const a = p.getAttribute('POSITION'), v = [], out = [];
  for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); out.push([v[0] + by[0], v[1] + by[1], v[2] + by[2]]); }
  return out;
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
