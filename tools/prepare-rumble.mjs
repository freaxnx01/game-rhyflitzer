// prepare-rumble.mjs — builds assets/rumble.glb from the Sketchfab "Ford Model A downloadable" (Libau Media / robinmikart,
// CC BY 4.0, https://sketchfab.com/3d-models/ford-model-a-downloadable-a47c505c928c4706b32231ac4c8f802a), taken from Sketchfab's
// official download (the glb variant). Issue #864. In the game: the Rhy Rumble, a 1930 Model A ROADSTER look-alike, paintable,
// no badge, no plate. The source is a closed Tudor sedan by the Tin Lizzie's author (tools/prepare-modelt.mjs); this tool cuts it
// down to a roadster: the roof, the rear cabin and the door window frames go, the shell is clipped at the beltline, the
// windscreen is shortened, a rear deck with a rumble-lid seam and a folded top bundle are added, the hollow wall tops are capped.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/rprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   cp tools/prepare-rumble.mjs <scratch>/rprep/ && cd <scratch>/rprep
//   systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node prepare-rumble.mjs <model.glb> <out.glb>
//
// The original: 1.5 MB glb, 38 048 triangles in 60 mesh nodes named "<part>_<material>_0", 15 plain materials and one texture
// (the number plate). Frame as measured on the file: the front is +z (bumper front at z +106, the head lamps at z +86, the
// spare and the plate at z -110), up +y (ground = the tyre bottoms at y -17.7), the car's left side on +x (left-hand drive:
// the steering wheel sits at x +2..+29). 1 unit is about 1.66 cm: the wheel centres z +76.8 / -81.3 are 158.1 units apart, the
// Model A's 2.629 m (103.5 in) wheelbase. The game wants (+x forward, +y up, +z right), so
// new = k * (z - cz, y - y0, -(x - cx)), a rotation about y with determinant +1 (the winding stays right).
//
// The roadster cut, in the original units (the plan's numbers, measured on the file):
//   - dropped whole: the rear seat, the rear window, the body's rear/side glass, the door window frames (door * body 1 / metal /
//     Glass), the number plate (the only textured part), the Ford oval (body_Material.002_0)
//   - clipped at the beltline plane y = BELT (56, about 1.23 m above the ground, just above the sill moulding): the body shell
//     (body 1, body 2), the interior liner, the body's metal trim and the door shells; straddling triangles are split on the plane
//     so the edge is straight. Ahead of z = COWL_Z (10) the cowl and the windscreen posts stay up to WS_TOP (78) and the roof
//     header above that goes; the windscreen pane is clipped at WS_TOP as well (the Tudor's windscreen is a sedan's; a roadster's
//     is shorter, and the body's highest point must stay under 1.65 m for the game's car box).
//   - added: a rear deck lid (Paint) that follows the shell's outline at the belt, the rumble lid's seam, the wall-top caps along
//     the cockpit (the shell is a hollow double skin: outer shell at x ±42, liner at x ±37), a windscreen top rail (Chrome) and the
//     folded top bundle (Hood) behind the front seat.
//
// Output contract (the same as tools/prepare-modelt.mjs, what index.html relies on):
//   metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase 2.629 m, no node transform left
//   except the wheels'
//   node "rumble"                          the scene root
//     node "body"                          everything that does not turn (the spare wheel on the tail included)
//     node "wheel_FL" "wheel_FR" "wheel_RL" "wheel_RR"
//                                          front/rear, left (-z) / right (+z); translation = the tyre centre, vertices centred on it
//   materials: one per role in ROLES; Paint { extras: { paint: true } } (white, the swatch is the colour), Glass { extras: { glass: true } },
//   LampHead { extras: { lamp: 'head' } }, LampTail { extras: { lamp: 'tail' } }
//   extensions: EXT_meshopt_compression only; no texture, no UV.
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, transformMesh, joinPrimitives, cloneDocument } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const WHEELBASE_M = 2.629;
const TARGET_TRIS = { min: 22000, max: 30000, aim: 27000 }, MAX_TRIES = 6, MAX_MATERIALS = 10, MAX_BYTES = 1024 * 1024;
// the cut, original units (see the header)
const BELT = 56, COWL_Z = 10, WS_TOP = 78;
// what the shell measures at the belt, original units: the outer skin's sides and the liner's, the rear lid's reach
const SIDE_OUT = { left: 42.9, right: -42.9 }, SIDE_IN = { left: 36.0, right: -36.0 };
const LID = { zFront: -50, zBack: -111, step: 2 };   // the deck lid: from behind the seat back to the tail, sampled every 2 units
const CAP = { zFront: 22, zBack: LID.zFront };       // the wall-top caps: from the cowl to the lid
// the additions as boxes, original units (centre, size); the frame map turns them into game metres
const BOXES = [
  // the folded top behind the seat back: two rolls of canvas, the bows lying across them
  { role: 'Hood', at: [0, BELT + 2.6, -58], size: [62, 5.2, 15] },
  { role: 'Hood', at: [0, BELT + 6.4, -59], size: [54, 3.6, 10] },
  { role: 'Chrome', at: [0, BELT + 7.9, -55], size: [66, 1, 1] },
  { role: 'Chrome', at: [0, BELT + 7.9, -63], size: [66, 1, 1] },
  { role: 'Hood', at: [0, BELT + 0.9, -70], size: [SIDE_OUT.left * 2 - 2, 0.6, 1.2] },   // the rumble lid's seam, a dark groove across the deck
  { role: 'Chrome', at: [-0.7, WS_TOP + 0.8, 16.1], size: [83.5, 1.8, 2.6] },   // the windscreen's top rail across the cut posts
];
// original material name -> role; an unmapped name throws, so a different export cannot slip through. The wheels' "grille" is the
// tyre tread, not the radiator core, and "light * Glass" is the head lamp cover: both decided by the node in roleOf below.
const MATERIAL_ROLES = { body: 'Paint', body_1: 'Paint', body_2: 'Paint', metal: 'Chrome', mirror: 'Chrome', grille: 'Rubber', white_wall: 'WhiteWall', rims: 'Spokes', interior: 'Interior', Glass: 'Glass', light: 'LampHead', tail_light: 'LampTail', rear_glass: 'LampTail', number_plate: 'DROP', 'Material.002': 'DROP' };
// colours are linear factors; nothing fully metallic, so the car still reads where the style has no sky map
const ROLES = {
  Paint: { base: [1, 1, 1, 1], metal: 0.25, rough: 0.35, extras: { paint: true } },
  Chrome: { base: [0.55, 0.55, 0.56, 1], metal: 0.5, rough: 0.3 },
  Rubber: { base: [0.02, 0.02, 0.02, 1], metal: 0, rough: 0.9 },   // the tyre treads and the radiator core
  Spokes: { base: [0.55, 0.5, 0.38, 1], metal: 0, rough: 0.5 },    // cream wire wheels
  WhiteWall: { base: [0.75, 0.74, 0.7, 1], metal: 0, rough: 0.9 },
  Interior: { base: [0.3, 0.19, 0.11, 1], metal: 0, rough: 0.7 },  // tan leather
  Hood: { base: [0.06, 0.05, 0.045, 1], metal: 0, rough: 0.9 },    // the folded top's canvas
  Glass: { base: [0.05, 0.07, 0.09, 1], metal: 0, rough: 0.05, extras: { glass: true } },   // opaque dark, as the plan says
  // the compact's lamp colours (carMats.lampHead / lampTail) as linear factors, as in prepare-hatchback.mjs
  LampHead: { base: [0.807, 0.807, 0.807, 1], metal: 0, rough: 0.12, emissive: [1, 0.922, 0.631], extras: { lamp: 'head' } },
  LampTail: { base: [0.352, 0.009, 0.005, 1], metal: 0, rough: 0.15, emissive: [0.745, 0.032, 0.026], extras: { lamp: 'tail' } },
};
const KNOWN_NODES = /^(fenders|door (left|right)|light (left|right)|frame|wheel (front|back) +(left|right)|bumper (front|rear)|spare|license plate and rear light|body|seat (front|rear)|steering wheel|Plane(\.001)?)_(.+)_0$/;
const isWheel = (node) => /^wheel (front|back)/.test(node);
const wheelGroup = (node) => node.match(/^wheel (front|back) +(left|right)/).slice(1, 3).join(' ');
const DROP_NODES = /^(seat rear_|Plane\.001_|door (left|right)_(body 1|metal|Glass)_|body_Glass_)/;
const CLIP_NODES = /^(body_(body 1|body 2|interior|metal)_|door (left|right)_body 2_)/;

const [, , input, output] = process.argv;
if (!input || !output) { console.error('usage: node prepare-rumble.mjs <model.glb> <out.glb>'); process.exit(1); }

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. bake every node transform into its mesh (meshes used twice are cloned first); check every name is one this tool knows
const meshNodes = root.listNodes().filter(n => n.getMesh());
for (const n of meshNodes) {
  if (n.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) n.setMesh(n.getMesh().clone());
  transformMesh(n.getMesh(), n.getWorldMatrix());
}
let all = [];
for (const n of meshNodes) {
  if (!KNOWN_NODES.test(n.getName())) throw new Error(`prepare-rumble: node "${n.getName()}" is not one this tool knows`);
  for (const p of n.getMesh().listPrimitives()) all.push({ node: n.getName(), prim: p, role: roleOf(n.getName(), p.getMaterial()?.getName()) });
}
console.log('read', docTris(doc), 'triangles,', all.length, 'parts');
const raw = boundsOf(all.map(a => a.prim));
if (!(raw.max[2] > 100 && raw.min[2] < -100 && raw.max[1] > 90)) throw new Error('prepare-rumble: the raw frame is not the one the header says (front +z, up +y)');

// 2. the roadster cut: drop the rear cabin's parts, clip the shell at the belt, shorten the windscreen
const dropped = all.filter(a => a.role === 'DROP' || DROP_NODES.test(a.node));
all = all.filter(a => !dropped.includes(a));
console.log('dropped', dropped.map(a => a.node).join(', '));
// what the cut keeps: below the belt, or (ahead of the cowl) up to the windscreen top
for (const a of all) {
  if (CLIP_NODES.test(a.node)) a.prim = clipPrim(a.prim, [[v => BELT - v[1]], [v => v[1] - BELT, v => v[2] - COWL_Z, v => WS_TOP - v[1]]]);
  else if (a.node === 'Plane_Glass_0') a.prim = clipPrim(a.prim, [[v => WS_TOP - v[1]]]);
}
const cutTop = boundsOf(all.filter(a => !isWheel(a.node)).map(a => a.prim)).max[1];
if (cutTop > WS_TOP + 0.01) throw new Error(`prepare-rumble: something is left above the windscreen top: y ${cutTop.toFixed(1)}`);
const belt = all.filter(a => CLIP_NODES.test(a.node)).flatMap(a => verticesOf(a.prim).filter(v => Math.abs(v[1] - BELT) < 0.01));
if (belt.length < 100) throw new Error(`prepare-rumble: only ${belt.length} vertices on the belt plane; the clip missed the shell`);

// 3. the frame: scale by the wheelbase, ground on the tyre bottoms, the axle midpoint at the origin; then the additions
const tyres = {};
for (const a of all) if (isWheel(a.node) && a.role === 'Rubber') (tyres[wheelGroup(a.node)] ??= []).push(a.prim);
if (Object.keys(tyres).length !== 4) throw new Error(`prepare-rumble: expected 4 tyres, found ${Object.keys(tyres).join(', ')}`);
const tyreC = Object.fromEntries(Object.entries(tyres).map(([g, prims]) => [g, centreOf(boundsOf(prims))]));
const zs = Object.values(tyreC).map(c => c[2]), xs = Object.values(tyreC).map(c => c[0]);
const k = WHEELBASE_M / (Math.max(...zs) - Math.min(...zs));
const cz = (Math.max(...zs) + Math.min(...zs)) / 2, cx = (Math.max(...xs) + Math.min(...xs)) / 2, y0 = raw.min[1];
const toGame = ([x, y, z]) => [k * (z - cz), k * (y - y0), -k * (x - cx)];
const toGameSize = ([sx, sy, sz]) => [k * sz, k * sy, k * sx];
console.log('scale k', +k.toFixed(5), 'per unit; axle midpoint z', +cz.toFixed(2), 'x', +cx.toFixed(2), 'ground y', +y0.toFixed(2));
for (const { prim } of all) mapAttribute(prim, 'POSITION', toGame);
for (const { prim } of all) mapAttribute(prim, 'NORMAL', ([x, y, z]) => [z, y, -x]);
const added = [];
added.push({ node: 'deck lid', role: 'Paint', prim: lid(doc, belt) });
for (const side of ['left', 'right']) added.push({ node: `cap ${side}`, role: 'Paint', prim: box(doc, toGame([(SIDE_OUT[side] + SIDE_IN[side]) / 2, BELT, (CAP.zFront + CAP.zBack) / 2]), toGameSize([Math.abs(SIDE_OUT[side] - SIDE_IN[side]), 1.2, CAP.zFront - CAP.zBack])) });
for (const b of BOXES) added.push({ node: b.role, role: b.role, prim: box(doc, toGame(b.at), toGameSize(b.size)) });
all.push(...added);

// 4. materials by role; no texture, no UV
const mats = {};
for (const [name, r] of Object.entries(ROLES)) {
  const m = doc.createMaterial(name).setBaseColorFactor(r.base).setMetallicFactor(r.metal).setRoughnessFactor(r.rough);
  if (r.emissive) m.setEmissiveFactor(r.emissive);
  if (r.extras) m.setExtras(r.extras);
  mats[name] = m;
}
for (const t of root.listTextures()) t.dispose();
for (const { prim, role } of all) { prim.setMaterial(mats[role]); for (const s of prim.listSemantics()) if (s.startsWith('TEXCOORD')) prim.setAttribute(s, null); }

// 5. scene: body + four wheels, each wheel's vertices centred on its tyre
const scene = doc.createScene('rumble');
const top = doc.createNode('rumble'); scene.addChild(top);
const bodyMesh = doc.createMesh('body');
const wheels = { wheel_FL: [], wheel_FR: [], wheel_RL: [], wheel_RR: [] };
const wheelAt = {};
for (const [g, c] of Object.entries(tyreC)) { const at = toGame(c); wheelAt[`wheel_${at[0] > 0 ? 'F' : 'R'}${at[2] < 0 ? 'L' : 'R'}`] = at; }
for (const { node, prim } of all) {
  if (!isWheel(node)) { bodyMesh.addPrimitive(prim); continue; }
  const at = toGame(tyreC[wheelGroup(node)]);
  wheels[`wheel_${at[0] > 0 ? 'F' : 'R'}${at[2] < 0 ? 'L' : 'R'}`].push(prim);
}
top.addChild(doc.createNode('body').setMesh(bodyMesh));
const wheelR = Object.values(tyres).reduce((t, prims) => t + (boundsOf(prims).max[1] - boundsOf(prims).min[1]) / 2, 0) / 4;   // already in game metres
for (const [name, prims] of Object.entries(wheels)) {
  if (!prims.length) throw new Error(`prepare-rumble: ${name} has no parts`);
  const c = wheelAt[name];
  for (const p of prims) mapAttribute(p, 'POSITION', ([x, y, z]) => [x - c[0], y - c[1], z - c[2]]);
  const mesh = doc.createMesh(name); prims.forEach(p => mesh.addPrimitive(p));
  top.addChild(doc.createNode(name).setTranslation(c).setMesh(mesh));
  console.log(name, 'centre', r3(c), 'r', +wheelR.toFixed(3));
}
for (const s of root.listScenes()) if (s !== scene) s.dispose();
const keep = new Set([top, ...top.listChildren()]);
for (const n of root.listNodes()) if (!keep.has(n)) n.dispose();
root.setDefaultScene(scene);
await doc.transform(dedup(), prune());
joinByMaterial(doc);
await doc.transform(weld());

// 6. simplify to the triangle budget, compress
const out = await simplifyTo(doc);
await out.transform(weld(), prune());
for (const e of out.getRoot().listExtensionsUsed()) e.dispose();
out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
out.getRoot().getAsset().extras = { title: 'Ford Model A downloadable (modified)', author: 'Libau Media / robinmikart (https://sketchfab.com/robinmikart)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/ford-model-a-downloadable-a47c505c928c4706b32231ac4c8f802a' };
await io.write(output, out);

// 7. report and assert
const meshByName = (n) => out.getRoot().listMeshes().find(m => m.getName() === n);
const body = meshByName('body').listPrimitives(), byMat = (n) => boundsOf(body.filter(p => p.getMaterial().getName() === n));
const worldB = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
const grow = (b, t) => { for (let i = 0; i < 3; i++) { worldB.min[i] = Math.min(worldB.min[i], b.min[i] + t[i]); worldB.max[i] = Math.max(worldB.max[i], b.max[i] + t[i]); } };
grow(boundsOf(body), [0, 0, 0]);
for (const w of out.getRoot().listNodes().filter(n => n.getName().startsWith('wheel_'))) grow(boundsOf(w.getMesh().listPrimitives()), w.getTranslation());
const size = [0, 1, 2].map(i => worldB.max[i] - worldB.min[i]), tris = docTris(out), nMat = out.getRoot().listMaterials().length;
const bytes = statSync(output).size, nTex = out.getRoot().listTextures().length;
console.log('wrote', output, 'triangles', tris, 'materials', nMat, 'textures', nTex, 'KB', +(bytes / 1024).toFixed(1));
console.log('body bounds', r3(boundsOf(body).min), r3(boundsOf(body).max));
console.log('whole car length', +size[0].toFixed(3), 'width', +size[2].toFixed(3), 'height', +size[1].toFixed(3), 'wheelbase', WHEELBASE_M);
for (const n of ['LampHead', 'LampTail']) console.log(n, 'bounds', r3(byMat(n).min), r3(byMat(n).max));
const fail = (msg) => { throw new Error(`prepare-rumble: ${msg}`); };
if (tris < TARGET_TRIS.min || tris > TARGET_TRIS.max) fail(`${tris} triangles, want ${TARGET_TRIS.min}..${TARGET_TRIS.max}`);
if (nMat > MAX_MATERIALS) fail(`${nMat} materials, want at most ${MAX_MATERIALS}`);
if (nTex !== 0) fail(`${nTex} textures, want none`);
if (bytes > MAX_BYTES) fail(`${bytes} bytes, want at most ${MAX_BYTES}`);
if (size[1] > 1.65) fail(`height ${size[1].toFixed(3)} m, want at most 1.65 (the roof is gone)`);
if (centreOf(byMat('LampHead'))[0] <= 0 || centreOf(byMat('LampTail'))[0] >= 0) fail('the head lamps must be ahead (+x) and the tail lamp behind');

// ---------- helpers ----------
function r3(v) { return v.map(x => +x.toFixed(3)); }
function centreOf(b) { return [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2); }
function primTris(p) { return (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function docTris(d) { return d.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + primTris(p), 0); }

// the role of a part: by its material, except where one material serves two things (see MATERIAL_ROLES)
function roleOf(node, material) {
  const role = MATERIAL_ROLES[material];
  if (!role) throw new Error(`prepare-rumble: material "${material}" (node ${node}) has no role in MATERIAL_ROLES`);
  if (/^light (left|right)_Glass_/.test(node)) return 'LampHead';   // the head lamp covers, in front of the lamp discs: lit with them, not dark glass
  return role;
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

function verticesOf(prim) {
  const a = prim.getAttribute('POSITION'), out = [];
  for (let i = 0; i < a.getCount(); i++) out.push(a.getElement(i, []));
  return out;
}

// the accessor is detached first so a shared one is mapped once
function mapAttribute(prim, sem, fn) {
  const a = prim.getAttribute(sem); if (!a) return;
  const c = a.clone(); prim.setAttribute(sem, c);
  const v = []; for (let i = 0; i < c.getCount(); i++) c.setElement(i, fn(c.getElement(i, v)));
}

// Clips a primitive to a union of convex regions, each a list of signed-distance functions (kept where every one is >= 0).
// Every triangle is clipped against each region in turn (Sutherland-Hodgman, linear in the corners), so a straddling triangle is
// split exactly on the plane; the pieces are fanned back into triangles. Returns a new primitive (weld merges its vertices later).
function clipPrim(prim, regions) {
  const pos = prim.getAttribute('POSITION'), nrm = prim.getAttribute('NORMAL'), idx = prim.getIndices().getArray();
  const outPos = [], outNrm = [];
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [0, 1, 2].map(j => ({ p: pos.getElement(idx[t + j], []), n: nrm.getElement(idx[t + j], []) }));
    for (const region of regions) {
      let poly = tri;
      for (const dist of region) { poly = clipPoly(poly, dist); if (poly.length < 3) break; }
      for (let i = 1; i + 1 < poly.length; i++) for (const v of [poly[0], poly[i], poly[i + 1]]) { outPos.push(...v.p); outNrm.push(...v.n); }
    }
  }
  return newPrim(doc, outPos, outNrm, Array.from({ length: outPos.length / 3 }, (_, i) => i));
}

function clipPoly(poly, dist) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = dist(a.p), db = dist(b.p);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const s = da / (da - db); out.push({ p: lerp(a.p, b.p, s), n: normalise(lerp(a.n, b.n, s)) }); }
  }
  return out;
}
function lerp(a, b, s) { return a.map((v, i) => v + (b[i] - v) * s); }
function normalise(v) { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }

// the rear deck: a flat lid on the belt plane that follows the shell's outline (the clipped edge's vertices), built as a strip
// of quads between successive z samples; in game metres (belt vertices are raw, mapped here)
function lid(d, beltVertices) {
  const bins = new Map();
  for (const v of beltVertices) {
    if (v[2] > LID.zFront + LID.step || v[2] < LID.zBack - LID.step) continue;
    const zb = Math.round(v[2] / LID.step) * LID.step, b = bins.get(zb) ?? { min: Infinity, max: -Infinity };
    b.min = Math.min(b.min, v[0]); b.max = Math.max(b.max, v[0]); bins.set(zb, b);
  }
  const zsSorted = [...bins.keys()].sort((a, b) => b - a);
  if (zsSorted.length < 4) throw new Error(`prepare-rumble: the lid found only ${zsSorted.length} belt samples`);
  // fill the gaps the sparse shell leaves: carry the widest neighbour's extent
  const rows = zsSorted.map(z => ({ z, ...bins.get(z) }));
  const pos = [], nrm = [], idx = [];
  const y = BELT + 0.02;   // a hair above the cut edge: higher, and the liner shows through the gap from an oblique look
  for (const r of rows) { for (const x of [r.max, r.min]) { pos.push(...toGame([x, y, r.z])); nrm.push(0, 1, 0); } }
  for (let i = 0; i + 1 < rows.length; i++) { const a = 2 * i; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  // the mapped frame flips x -> -z, so the winding above (front row first, left to right) faces up only after that flip: check and fix
  const n = faceNormal(pos.slice(idx[0] * 3, idx[0] * 3 + 3), pos.slice(idx[1] * 3, idx[1] * 3 + 3), pos.slice(idx[2] * 3, idx[2] * 3 + 3));
  if (n[1] < 0) for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
  console.log('lid', rows.length, 'rows, widest', +(k * (Math.max(...rows.map(r => r.max - r.min)))).toFixed(3), 'm');
  return newPrim(d, pos, nrm, idx);
}

function faceNormal(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

// an axis-aligned box, 24 vertices with flat normals, outward winding (game frame)
function box(d, at, size) {
  const pos = [], nrm = [], idx = [];
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const u = (axis + 1) % 3, w = (axis + 2) % 3, base = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0]; p[axis] = sign; p[u] = a; p[w] = b;
      pos.push(...p.map((v, i) => at[i] + v * size[i] / 2)); nrm.push(...[0, 1, 2].map(i => (i === axis ? sign : 0)));
    }
    idx.push(...(sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(i => base + i));
  }
  return newPrim(d, pos, nrm, idx);
}

function newPrim(d, pos, nrm, idx) {
  const buf = d.getRoot().listBuffers()[0];
  return d.createPrimitive()
    .setAttribute('POSITION', d.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute('NORMAL', d.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buf))
    .setIndices(d.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf));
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
  const have = docTris(d);
  if (have <= TARGET_TRIS.max) { console.log('no simplifying:', have, 'triangles are within the budget'); return d; }
  let ratio = TARGET_TRIS.aim / have, result = null;
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const attempt = cloneDocument(d);
    await attempt.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.001, lockBorder: true }));
    const tris = docTris(attempt);
    console.log(`simplify try ${tries}: ratio ${ratio.toFixed(4)} -> ${tris} triangles`);
    result = attempt;
    if (tris >= TARGET_TRIS.min && tris <= TARGET_TRIS.max) return result;
    ratio = Math.min(1, ratio * TARGET_TRIS.aim / tris);
  }
  throw new Error(`prepare-rumble: ${docTris(result)} triangles after ${MAX_TRIES} tries`);
}
