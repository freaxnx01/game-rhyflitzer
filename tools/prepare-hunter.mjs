// prepare-hunter.mjs — builds assets/hunter.glb from the Sketchfab "Hunter" (manilov.ap, CC BY 4.0,
// https://sketchfab.com/3d-models/hunter-0bdd0fc7a68e4d0b8306f4ddb2846a26). Issue #2691: the Swiss Air Force Hunter that
// flies beside the Venom. In the game it is called "Hunter"; no maker's name or logo anywhere.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/hunterprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//   cp tools/prepare-hunter.mjs <scratch>/hunterprep/ && cd <scratch>/hunterprep
//   node prepare-hunter.mjs <original.glb> <out.glb> [atlas-preview.png]
// The original: 27k triangles in 90 parts, 28 small JPEG textures (flat paint with drawn panel lines), Swedish markings and
// squadron text, a pilot, missiles and drop tanks, the gear with its doors as separate parts. Its nose points along (-x, +z)
// (the airframe sits at 45 degrees to the axes), the wheels already touch y = 0, and it is about 14.2 m long.
//
// What this does: bakes the node transforms, turns the jet into the game's frame, drops the weapons, tanks and stray bits,
// thins every part with meshoptimizer, and repaints the whole skin into ONE 1024 x 1024 atlas: every texel is painted by a
// rule on its 3D position (camouflage above, red below with the white cross, Swiss roundels on the wings and the fin), with
// the original's black panel lines kept as a darkening. So no Swedish roundel, number or lettering survives, and the mirrored
// wing UVs cannot mirror anything: a Swiss cross is its own mirror image. Untextured parts get a swatch in the same atlas.
//
// Output contract (what the game relies on):
//   metres, +x nose, +y up, +z right (starboard), wheels on y = 0, origin mid-length on the centre line, no node transforms
//   node "hunter"                    the scene root
//     node "body"                    the airframe with the pilot, one primitive, material Skin
//     node "canopy"                  the glass, material Canopy { extras: { glass: true } }, alpha blend
//     node "gear"                    the whole undercarriage; hide it to retract
//       node "gear_nose" "gear_left" "gear_right"   leg, wheel and doors of each unit, one primitive each, material Skin
//   extensions: EXT_meshopt_compression only.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, transformMesh, joinPrimitives, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const LENGTH_M = 14.0;      // the real jet, nose to tail; the model is scaled uniformly to it
const ATLAS = 1024, PAD = 4;
// per source part (the mesh node's name without "-FACES"): where it goes and how many of its triangles it keeps
const PARTS = {
  // the airframe
  Line_E05: ['body', 0.6, 'fus'], Line_X08: ['body', 0.6, 'wing'], Line_X09: ['body', 0.6, 'wing'],
  Circle03: ['body', 0.5, 'fin'], Circle02: ['body', 0.6, 'tail'], Circle04: ['body', 0.6, 'tail'],
  Cylinder01: ['body', 0.5, 'fus'], kabina_B18: ['body', 1, 'fus'], Tube01: ['body', 0.35, 'pipe'],
  Line_pr_B15: ['body', 0.4, 'fus'], Line_pr_B16: ['body', 0.4, 'fus'], Cylinder05: ['body', 0.25, 'fus'],
  Box03: ['body', 0.4, 'fus'],
  kabina_B12: ['body', 0.6, 'frame'], kabina_B01: ['body', 0.6, 'tub'],
  Tube03: ['body', 0.15, 'gun'], Tube04: ['body', 0.15, 'gun'],
  // the nose gear, its wheel and its door
  Torus03: ['gear_nose', 0.3, 'tyre'], Cylinder20: ['gear_nose', 0.15, 'hub'], Cylinder02: ['gear_nose', 0.3, 'leg'],
  Cylinder21: ['gear_nose', 0.3, 'leg'], Cylinder16: ['gear_nose', 0.3, 'hub'], Cylinder130: ['gear_nose', 0.5, 'leg'], Object10: ['gear_nose', 0.4, 'door'], Object09: ['gear_nose', 0.5, 'door'], Box27: ['gear_nose', 0.3, 'door'],
  // the main gear, told apart by side below
  Torus06: ['gear_main', 0.3, 'tyre'], Torus07: ['gear_main', 0.3, 'tyre'],
  Cylinder124: ['gear_main', 0.3, 'leg'], Cylinder125: ['gear_main', 0.3, 'leg'], Cylinder126: ['gear_main', 0.3, 'hub'], Cylinder127: ['gear_main', 0.3, 'leg'],
  Cylinder128: ['gear_main', 0.3, 'leg'], Cylinder129: ['gear_main', 0.3, 'leg'], Box24: ['gear_main', 1, 'leg'], Box25: ['gear_main', 1, 'leg'],
  Cylinder135: ['gear_main', 0.3, 'leg'], Cylinder136: ['gear_main', 0.3, 'hub'], Cylinder137: ['gear_main', 0.3, 'leg'], Cylinder138: ['gear_main', 0.3, 'leg'],
  Cylinder139: ['gear_main', 0.3, 'leg'], Cylinder140: ['gear_main', 0.3, 'leg'], Box35: ['gear_main', 1, 'leg'], Box36: ['gear_main', 1, 'leg'],
  Object05: ['gear_main', 0.4, 'door'], Object06: ['gear_main', 0.4, 'door'], Object07: ['gear_main', 0.4, 'door'], Object08: ['gear_main', 0.4, 'door'],
  Object11: ['gear_main', 0.4, 'door'], Object12: ['gear_main', 0.4, 'door'], Object13: ['gear_main', 0.4, 'door'], Object14: ['gear_main', 0.4, 'door'],
  // the pilot, kept cheap
  head_01: ['body', 0.15, 'helmet'], figureHair: ['body', 0.1, 'helmet'], neck_01: ['body', 0.3, 'visor'],
  chest_01: ['body', 0.4, 'suit'], abdomen_01: ['body', 0.2, 'suit'], lShldr_01: ['body', 0.2, 'suit'], rShldr_01: ['body', 0.2, 'suit'],
  lCollar_01: ['body', 0.3, 'suit'], rCollar_01: ['body', 0.3, 'suit'], lForeArm_0: ['body', 0.3, 'suit'], rForeArm_0: ['body', 0.3, 'suit'],
  lHand_01: ['body', 0.2, 'glove'], rHand_01: ['body', 0.2, 'glove'], PILOT_BODY: ['body', 0.25, 'seat'], Box01: ['body', 0.5, 'seat'], Line05: ['body', 0.3, 'leg'],
};
// dropped: the missiles, their fins and pylons, the drop tanks and their pylons, the tiny lights and bay bits
const DROP = new Set(['Cylinder123', 'Cylinder132', 'Box22', 'Box31', 'Box23', 'Box32', 'Cylinder04', 'Cylinder134', 'Box04', 'Box34', 'Box28', 'Box33',
  'Sphere01', 'Sphere02', 'Sphere03', 'Box26', 'Box02', 'Line01']);
const COLOURS = {   // sRGB hex, the spec's palette next to the Venom's
  grey: 0x545a60, green: 0x47523f, red: 0xc8302a, white: 0xf4f2ea, dark: 0x15161a, steel: 0xa9b7c6, tyre: 0x1c1c1c, pipe: 0x2a2c30,
  helmet: 0xe6e6e2, visor: 0x1a1d22, suit: 0x4d5a3c, glove: 0x2b2b2b, seat: 0x3a3d44, tub: 0x2e3238, hub: 0x8b949e,
};
const LIVERY = {
  waist: (x) => 1.52 + 0.1 * Math.sin(0.9 * x + 1),   // below this the fuselage sides are red, with a slow wave
  roundel: { z: 3.35, r: 0.55 },                    // wing tops; its x is the chord's middle there
  finRoundel: { r: 0.5 },
  cross: { x: -1.0, arm: 1.35, thick: 0.8, axisY: 1.75, belly: 30, flank: 38 },   // the belly cross, metres: bars 0.8 wide, arms a sixth longer than wide; white only this many degrees off straight down on the fuselage
};
const FUSELAGE = new Set(['fus', 'pipe', 'gun', 'frame', 'tub']);
const SUB = [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => [i / 3, j / 3]));
const ROUNDEL_TILE = { tw: 192, th: 192, tile: 'roundel' };
const ROUNDEL_FILL = 0.94;   // the disc's diameter as a share of the tile, so bilinear filtering at its rim stays inside the red
const LIFT = 0.015;          // how far a roundel decal floats off the skin
const LINE_LUM = 0.15, LINE_DARKEN = 0.68;   // a source texel this dark is a drawn panel line

const [, , input, output, preview] = process.argv;
if (!input || !output) { console.error('usage: node prepare-hunter.mjs <original.glb> <out.glb> [atlas-preview.png]'); process.exit(1); }

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. bake the node transforms and turn the jet so the nose points to +x (a 135 degree turn about y, a proper rotation, so
// starboard lands on +z); then collect the parts
const c = -Math.SQRT1_2, s = Math.SQRT1_2;
const TURN = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
const parts = [];
for (const n of root.listNodes().filter(n => n.getMesh())) {
  const name = n.getName().replace(/-FACES$/, '');
  if (DROP.has(name)) continue;
  const spec = PARTS[name];
  if (!spec) throw new Error(`unknown part ${name}: decide whether to keep or drop it`);
  transformMesh(n.getMesh(), n.getWorldMatrix());
  transformMesh(n.getMesh(), TURN);
  for (const p of n.getMesh().listPrimitives()) {
    if (p.getMode() !== 4) continue;
    const glass = p.getMaterial()?.getAlphaMode() === 'BLEND';
    if (glass && name !== 'kabina_B12') continue;   // kabina_B01 carries a second copy of the same glass
    parts.push({ name, node: glass ? 'canopy' : spec[0], ratio: spec[1], role: glass ? 'glass' : spec[2], prim: p });
  }
}

// 2. the frame: scale to the real length, origin mid-length between the main wheels, the main wheels on y = 0
const fus = boundsOf(parts.filter(p => p.name === 'Line_E05').map(p => p.prim));
const scale = LENGTH_M / (fus.max[0] - fus.min[0]);
const wheels = Object.fromEntries(['Torus03', 'Torus06', 'Torus07'].map(n => [n, boundsOf(parts.filter(p => p.name === n).map(p => p.prim))]));
const mid = (b, i) => (b.min[i] + b.max[i]) / 2;
const cx = (fus.min[0] + fus.max[0]) / 2, cz = (mid(wheels.Torus06, 2) + mid(wheels.Torus07, 2)) / 2;
const floorY = Math.min(wheels.Torus06.min[1], wheels.Torus07.min[1]);
const FRAME = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, -cx * scale, -floorY * scale, -cz * scale, 1];
const seen = new Set();
for (const { prim } of parts) { const m = meshOf(prim); if (!seen.has(m)) { seen.add(m); transformMesh(m, FRAME); } }
for (const p of parts) if (p.node === 'gear_main') p.node = mid(boundsOf([p.prim]), 2) < 0 ? 'gear_left' : 'gear_right';
console.log('scale', +scale.toFixed(4), 'frame origin (source, turned)', [cx, floorY, cz].map(v => +v.toFixed(3)));

// 3. thin every part before the bake, so the atlas is painted for the triangles that ship
await doc.transform(weld());
for (const p of parts) if (p.ratio < 1) simplifyPrimitive(p.prim, { simplifier: MeshoptSimplifier, ratio: p.ratio, error: 0.02 });

// 4. the atlas: one region per source texture (its used part only), the untextured parts as swatches
const atlas = { rgb: Buffer.alloc(ATLAS * ATLAS * 3), hit: new Uint8Array(ATLAS * ATLAS) };
const regions = await planRegions(parts);
const measure = measurements(parts);
const wingMid = wingMidSurface(parts.filter(p => p.role === 'wing').map(p => p.prim));
console.log('measurements', JSON.stringify(measure));
for (const p of parts) bake(p, regions);
drawRoundelTile(ROUNDEL_TILE);
{   // the roundels: both sides of the fin, the top of each wing
  const fx = (measure.fin.chordAtRoundel[0] + measure.fin.chordAtRoundel[1]) / 2, fy = measure.fin.roundelY;
  const [x0, x1] = measure.wing.chordAt34, wx = (x0 + x1) / 2;
  for (const sign of [1, -1]) parts.push(decalDisc([fx, fy], LIVERY.finRoundel.r, 'fin', 'z', sign, ROUNDEL_TILE));
  for (const side of [1, -1]) parts.push(decalDisc([wx, side * LIVERY.roundel.z], LIVERY.roundel.r, 'wing', 'y', 1, ROUNDEL_TILE));
}
dilate(atlas, 6);

// 5. two materials: the atlas and the glass
const texture = doc.createTexture('hunter-skin').setImage(await sharp(atlas.rgb, { raw: { width: ATLAS, height: ATLAS, channels: 3 } }).png({ compressionLevel: 9, palette: false }).toBuffer()).setMimeType('image/png').setURI('hunter-skin.png');
const skin = doc.createMaterial('Skin').setBaseColorTexture(texture).setMetallicFactor(0).setRoughnessFactor(0.7).setDoubleSided(true);
const canopy = doc.createMaterial('Canopy').setBaseColorFactor([...lin(0x9fbccc), 0.38]).setMetallicFactor(0).setRoughnessFactor(0.1).setAlphaMode('BLEND').setDoubleSided(true).setExtras({ glass: true });
for (const p of parts) p.prim.setMaterial(p.node === 'canopy' ? canopy : skin);
if (preview) await sharp(atlas.rgb, { raw: { width: ATLAS, height: ATLAS, channels: 3 } }).png().toFile(preview);

// 6. the scene: one node per unit, one primitive each
const scene = doc.createScene('hunter');
const top = doc.createNode('hunter'); scene.addChild(top);
const gear = doc.createNode('gear'); top.addChild(gear);
for (const p of parts) { meshOf(p.prim)?.removePrimitive(p.prim); for (const sem of p.prim.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(sem)) p.prim.setAttribute(sem, null); }
for (const node of ['body', 'canopy', 'gear_nose', 'gear_left', 'gear_right']) {
  const prims = parts.filter(p => p.node === node).map(p => p.prim);
  const mesh = doc.createMesh(node).addPrimitive(prims.length > 1 ? joinPrimitives(prims) : prims[0]);
  (node.startsWith('gear_') ? gear : top).addChild(doc.createNode(node).setMesh(mesh));
}
for (const sc of root.listScenes()) if (sc !== scene) sc.dispose();
for (const n of root.listNodes()) if (![top, gear].includes(n) && n.getParentNode() !== top && n.getParentNode() !== gear) n.dispose();
for (const m of root.listMeshes()) if (!m.listParents().some(p => p.propertyType === 'Node')) m.dispose();
root.setDefaultScene(scene);
await doc.transform(dedup(), prune());

// 7. compress and write
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
root.getAsset().extras = { title: 'Hunter (modified)', author: 'manilov.ap (https://sketchfab.com/manilov.ap)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/hunter-0bdd0fc7a68e4d0b8306f4ddb2846a26' };
root.getAsset().generator = 'prepare-hunter.mjs';
await io.write(output, doc);
const all = root.listMeshes().flatMap(m => m.listPrimitives()), tris = all.reduce((sum, p) => sum + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
for (const n of root.listNodes()) if (n.getMesh()) { const b = boundsOf(n.getMesh().listPrimitives()); console.log(n.getName(), 'tris', n.getMesh().listPrimitives().reduce((sum, p) => sum + p.getIndices().getCount() / 3, 0), 'bounds', b.min.map(v => +v.toFixed(2)), b.max.map(v => +v.toFixed(2))); }
console.log('wrote', output, 'triangles', tris, 'primitives', all.length, 'materials', root.listMaterials().length, 'textures', root.listTextures().length);

// ---- geometry helpers ----
function meshOf(prim) { return prim.listParents().find(p => p.propertyType === 'Mesh'); }
function boundsOf(prims) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) { const a = p.getAttribute('POSITION'), v = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], v[j]); max[j] = Math.max(max[j], v[j]); } } }
  return { min, max };
}
function triIndices(prim) { const idx = prim.getIndices(); return idx ? Array.from(idx.getArray()) : Array.from({ length: prim.getAttribute('POSITION').getCount() }, (_, i) => i); }

// the x range where the primitives' triangles cut the planes axis = value: a chord where the mesh has no vertices
function cutRange(prims, axis, values) {
  let x0 = Infinity, x1 = -Infinity; const v = [[], [], []];
  for (const p of prims) { const a = p.getAttribute('POSITION'), I = triIndices(p); for (let t = 0; t < I.length; t += 3) {
    for (let k = 0; k < 3; k++) a.getElement(I[t + k], v[k]);
    for (const value of values) for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) { const d0 = v[i][axis] - value, d1 = v[j][axis] - value; if ((d0 < 0) === (d1 < 0)) continue; const x = v[i][0] + (v[j][0] - v[i][0]) * d0 / (d0 - d1); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  } }
  return [+x0.toFixed(2), +x1.toFixed(2)];
}
// the numbers game code needs, in the output frame: the wheels, the pilot's head, the exhaust, the fin, the wing's chord at the roundels
function measurements(parts) {
  const of = (name) => boundsOf(parts.filter(p => p.name === name).map(p => p.prim));
  const centre = (b) => [0, 1, 2].map(i => +mid(b, i).toFixed(3));
  const wheel = (name) => { const b = of(name); return { at: centre(b), r: +((b.max[1] - b.min[1]) / 2).toFixed(3), w: +(b.max[2] - b.min[2]).toFixed(3) }; };
  const wing = parts.filter(p => p.role === 'wing').map(p => p.prim), fin = of('Circle03'), head = of('head_01'), pipe = of('Tube01');
  // the wing's chord at |z|: where its triangles cut that plane (the wing has few vertices between root and tip)
  const chordAt = (z) => cutRange(wing, 2, [z, -z]);
  const finPrims = parts.filter(p => p.name === 'Circle03').map(p => p.prim), finY = +(mid(fin, 1) + 0.1).toFixed(2);
  const wb = boundsOf(wing), all = boundsOf(parts.filter(p => p.node === 'body').map(p => p.prim));
  return { length: +(all.max[0] - all.min[0]).toFixed(2), span: +(wb.max[2] - wb.min[2]).toFixed(2), height: +all.max[1].toFixed(2),
    nose: +all.max[0].toFixed(2), tail: +all.min[0].toFixed(2), wing: { x: [+wb.min[0].toFixed(2), +wb.max[0].toFixed(2)], y: [+wb.min[1].toFixed(2), +wb.max[1].toFixed(2)], chordAt34: chordAt(3.4), chordAt20: chordAt(2.0) },
    wheels: { nose: wheel('Torus03'), left: wheel('Torus06'), right: wheel('Torus07') }, head: centre(head), exhaust: { at: centre(pipe), r: +((pipe.max[1] - pipe.min[1]) / 2).toFixed(2) }, fin: { x: [+fin.min[0].toFixed(2), +fin.max[0].toFixed(2)], y: [+fin.min[1].toFixed(2), +fin.max[1].toFixed(2)], roundelY: finY, chordAtRoundel: cutRange(finPrims, 1, [finY]) } };
}

// ---- the atlas ----
// each distinct source image gets a region sized to the part of it the kept triangles use; untextured parts get an 8 px swatch
async function planRegions(parts) {
  const byImage = new Map();
  for (const p of parts) {
    const tex = p.prim.getMaterial()?.getBaseColorTexture(), uv = p.prim.getAttribute('TEXCOORD_0');
    if (!tex || !uv) { p.region = null; continue; }
    const key = tex.getImage();
    if (!byImage.has(key)) { const img = sharp(Buffer.from(key)); const meta = await img.metadata(); const raw = await img.raw().toBuffer(); byImage.set(key, { w: meta.width, h: meta.height, raw, dark: darkMask(raw, meta.width, meta.height), u: [1, 0], v: [1, 0], users: [] }); }
    const r = byImage.get(key), e = [];
    for (let i = 0; i < uv.getCount(); i++) { uv.getElement(i, e); r.u = [Math.min(r.u[0], clamp(e[0])), Math.max(r.u[1], clamp(e[0]))]; r.v = [Math.min(r.v[0], clamp(e[1])), Math.max(r.v[1], clamp(e[1]))]; }
    r.users.push(p); p.region = r;
  }
  const boxes = [];
  for (const r of byImage.values()) {
    const f = r.users.some(p => p.role === 'wing') ? 0.5 : r.users.some(p => p.role === 'fin') ? 0.65 : r.users.some(p => p.role === 'tail') ? 0.6 : r.w >= 1024 ? 0.7 : r.w >= 256 ? 0.5 : 1;   // texels per source texel: the big sheets shrink (the wing sheet is mostly empty), the small ones stay
    r.sx = Math.floor(r.u[0] * r.w); r.sy = Math.floor(r.v[0] * r.h); r.sw = Math.ceil(r.u[1] * r.w) - r.sx; r.sh = Math.ceil(r.v[1] * r.h) - r.sy;
    r.tw = Math.max(8, Math.round(r.sw * f)); r.th = Math.max(8, Math.round(r.sh * f));
    boxes.push(r);
  }
  boxes.push(ROUNDEL_TILE);
  const swatches = new Map();
  for (const p of parts) if (!p.region) { if (!swatches.has(p.role)) { const sw = { tw: 8, th: 8, swatch: p.role }; swatches.set(p.role, sw); boxes.push(sw); } p.region = swatches.get(p.role); }
  pack(boxes);
  return byImage;
}
// a guillotine packer: tallest first, best short-side fit among the free rectangles
function pack(boxes) {
  let free = [{ x: 0, y: 0, w: ATLAS, h: ATLAS }];
  for (const b of [...boxes].sort((a, c) => c.th - a.th || c.tw - a.tw)) {
    const w = b.tw + PAD, h = b.th + PAD;
    let best = null, score = Infinity;
    for (const f of free) if (f.w >= w && f.h >= h) { const sc = Math.min(f.w - w, f.h - h); if (sc < score) { score = sc; best = f; } }
    if (!best) throw new Error(`atlas full at ${b.tw}x${b.th}`);
    b.tx = best.x; b.ty = best.y;
    free = free.filter(f => f !== best);
    if (best.w - w > best.h - h) free.push({ x: best.x + w, y: best.y, w: best.w - w, h: best.h }, { x: best.x, y: best.y + h, w, h: best.h - h });
    else free.push({ x: best.x, y: best.y + h, w: best.w, h: best.h - h }, { x: best.x + w, y: best.y, w: best.w - w, h });
  }
}
function clamp(v) { return Math.min(1, Math.max(0, v)); }
function lin(hex) { return [16, 8, 0].map(sh => ((hex >> sh) & 255) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }
function rgb(hex) { return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]; }

// paints one part's triangles into its region (and moves its UVs there); a swatch part gets one flat colour
function bake(p, regions) {
  const r = p.region, P = p.prim.getAttribute('POSITION'), I = triIndices(p.prim);
  if (r.swatch) {
    const col = rgb(COLOURS[p.role] ?? COLOURS.steel);
    for (let y = r.ty; y < r.ty + r.th; y++) for (let x = r.tx; x < r.tx + r.tw; x++) put(x, y, col);
    const uv = new Float32Array(P.getCount() * 2).fill(0);
    for (let i = 0; i < P.getCount(); i++) { uv[2 * i] = (r.tx + r.tw / 2) / ATLAS; uv[2 * i + 1] = (r.ty + r.th / 2) / ATLAS; }
    p.prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv));
    return;
  }
  const UV = p.prim.getAttribute('TEXCOORD_0'), fx = r.tw / r.sw, fy = r.th / r.sh;
  const px = (u) => r.tx + (clamp(u) * r.w - r.sx) * fx, py = (v) => r.ty + (clamp(v) * r.h - r.sy) * fy;
  const a = [], b = [], cc = [], ua = [], ub = [], uc = [];
  for (let t = 0; t < I.length; t += 3) {
    P.getElement(I[t], a); P.getElement(I[t + 1], b); P.getElement(I[t + 2], cc);
    UV.getElement(I[t], ua); UV.getElement(I[t + 1], ub); UV.getElement(I[t + 2], uc);
    const e1 = b.map((v, i) => v - a[i]), e2 = cc.map((v, i) => v - a[i]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], L = Math.hypot(...n) || 1;
    const nrm = n.map(v => v / L);
    const x0 = px(ua[0]), y0 = py(ua[1]), x1 = px(ub[0]), y1 = py(ub[1]), x2 = px(uc[0]), y2 = py(uc[1]);
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    const minX = Math.max(r.tx, Math.floor(Math.min(x0, x1, x2)) - 1), maxX = Math.min(r.tx + r.tw - 1, Math.ceil(Math.max(x0, x1, x2)) + 1);
    const minY = Math.max(r.ty, Math.floor(Math.min(y0, y1, y2)) - 1), maxY = Math.min(r.ty + r.th - 1, Math.ceil(Math.max(y0, y1, y2)) + 1);
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const qx = x + 0.5, qy = y + 0.5;
      let w0 = ((x1 - qx) * (y2 - qy) - (x2 - qx) * (y1 - qy)) / area, w1 = ((x2 - qx) * (y0 - qy) - (x0 - qx) * (y2 - qy)) / area, w2 = 1 - w0 - w1;
      const slack = -0.9 / Math.sqrt(Math.abs(area));   // a texel whose centre lies just outside still belongs: no gaps along the edges
      if (w0 < slack || w1 < slack || w2 < slack) continue;
      const acc = [0, 0, 0];
      for (const [ox, oy] of SUB) {   // nine samples per texel: soft edges on the crosses, the roundels and the camouflage
        let s0 = ((x1 - qx - ox) * (y2 - qy - oy) - (x2 - qx - ox) * (y1 - qy - oy)) / area, s1 = ((x2 - qx - ox) * (y0 - qy - oy) - (x0 - qx - ox) * (y2 - qy - oy)) / area;
        s0 = clamp(s0); s1 = clamp(s1); let s2 = clamp(1 - s0 - s1); const sum = s0 + s1 + s2; s0 /= sum; s1 /= sum; s2 /= sum;
        const pos = [0, 1, 2].map(i => s0 * a[i] + s1 * b[i] + s2 * cc[i]);
        const su = s0 * ua[0] + s1 * ub[0] + s2 * uc[0], sv = s0 * ua[1] + s1 * ub[1] + s2 * uc[1];
        const line = isLine(r, su, sv), col = paint(pos, nrm, p.role);
        for (let q = 0; q < 3; q++) acc[q] += line ? col[q] * LINE_DARKEN : col[q];
      }
      put(x, y, acc.map(v => Math.round(v / SUB.length)));
    }
  }
  const uv = new Float32Array(UV.getCount() * 2), e = [];
  for (let i = 0; i < UV.getCount(); i++) { UV.getElement(i, e); uv[2 * i] = px(e[0]) / ATLAS; uv[2 * i + 1] = py(e[1]) / ATLAS; }
  p.prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv));
}
function put(x, y, col) { const i = y * ATLAS + x; atlas.rgb[3 * i] = col[0]; atlas.rgb[3 * i + 1] = col[1]; atlas.rgb[3 * i + 2] = col[2]; atlas.hit[i] = 1; }
// a source texel counts as a drawn panel line when it is dark AND its surroundings are mostly not: the sheets also hold solid
// dark areas (a black blotch on the wing sheet, the gun ports), which darkened as a whole would show as dirty patches
function darkMask(raw, w, h) {
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dark[i] = lum([raw[4 * i], raw[4 * i + 1], raw[4 * i + 2]]) < LINE_LUM ? 1 : 0;
  const R = 3, dense = new Uint8Array(w * h);   // 1 where more than a third of the 7 x 7 window is dark
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0, c = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; c++; n += dark[yy * w + xx]; }
    dense[y * w + x] = n * 3 > c ? 1 : 0;
  }
  for (let i = 0; i < w * h; i++) dark[i] = dark[i] && !dense[i] ? 1 : 0;
  return dark;
}
function texel(r, u, v) { return Math.min(r.h - 1, Math.max(0, Math.floor(((v % 1) + 1) % 1 * r.h))) * r.w + Math.min(r.w - 1, Math.max(0, Math.floor(((u % 1) + 1) % 1 * r.w))); }
function isLine(r, u, v) { return r.dark[texel(r, u, v)] === 1; }
function lum([R, G, B]) { return (0.2126 * R + 0.7152 * G + 0.0722 * B) / 255; }
// grow every painted island outwards, so bilinear filtering and mipmaps at the seams pick up paint, not black
function dilate(atlas, passes) {
  for (let k = 0; k < passes; k++) {
    const hit = Uint8Array.from(atlas.hit), src = Buffer.from(atlas.rgb);
    for (let y = 0; y < ATLAS; y++) for (let x = 0; x < ATLAS; x++) {
      const i = y * ATLAS + x; if (hit[i]) continue;
      let n = 0; const acc = [0, 0, 0];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= ATLAS || yy >= ATLAS) continue; const j = yy * ATLAS + xx; if (!hit[j]) continue; n++; for (let q = 0; q < 3; q++) acc[q] += src[3 * j + q]; }
      if (n) put(x, y, acc.map(v => Math.round(v / n)));
    }
  }
}

// the wing's mid-surface on a 5 cm grid over (x, z): the mean of the highest and the lowest wing surface there
function wingMidSurface(prims) {
  const b = boundsOf(prims), CELL = 0.05, nx = Math.ceil((b.max[0] - b.min[0]) / CELL) + 1, nz = Math.ceil((b.max[2] - b.min[2]) / CELL) + 1;
  const lo = new Float32Array(nx * nz).fill(Infinity), hi = new Float32Array(nx * nz).fill(-Infinity), v = [[], [], []];
  for (const p of prims) { const a = p.getAttribute('POSITION'), I = triIndices(p); for (let t = 0; t < I.length; t += 3) {
    for (let k = 0; k < 3; k++) a.getElement(I[t + k], v[k]);
    const [p0, p1, p2] = v, d = (p1[0] - p0[0]) * (p2[2] - p0[2]) - (p2[0] - p0[0]) * (p1[2] - p0[2]); if (Math.abs(d) < 1e-9) continue;
    const i0 = Math.floor((Math.min(p0[0], p1[0], p2[0]) - b.min[0]) / CELL), i1 = Math.ceil((Math.max(p0[0], p1[0], p2[0]) - b.min[0]) / CELL);
    const j0 = Math.floor((Math.min(p0[2], p1[2], p2[2]) - b.min[2]) / CELL), j1 = Math.ceil((Math.max(p0[2], p1[2], p2[2]) - b.min[2]) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = b.min[0] + i * CELL, z = b.min[2] + j * CELL;
      const w1 = ((x - p0[0]) * (p2[2] - p0[2]) - (p2[0] - p0[0]) * (z - p0[2])) / d, w2 = ((p1[0] - p0[0]) * (z - p0[2]) - (x - p0[0]) * (p1[2] - p0[2])) / d, w0 = 1 - w1 - w2;
      if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
      const y = w0 * p0[1] + w1 * p1[1] + w2 * p2[1], c = i * nz + j; lo[c] = Math.min(lo[c], y); hi[c] = Math.max(hi[c], y);
    }
  } }
  return (x, z) => {
    const i = Math.round((x - b.min[0]) / CELL), j = Math.round((z - b.min[2]) / CELL);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return null;
    const c = i * nz + j; return hi[c] - lo[c] > 0.02 ? (hi[c] + lo[c]) / 2 : null;
  };
}

// ---- the livery, by position in the output frame ----
function paint(pos, n, role) {
  const [x, y, z] = pos;
  if (COLOURS[role] && !['fus', 'wing', 'fin', 'tail', 'frame', 'tub', 'door', 'leg'].includes(role)) return rgb(COLOURS[role]);
  if (role === 'tub') return rgb(COLOURS.tub);
  if (role === 'leg' || role === 'hub' || role === 'door') return role === 'door' ? camoOrRed(pos, n, true, true) : rgb(COLOURS.steel);
  if (role === 'fin') return camo(pos);
  return camoOrRed(pos, n, FUSELAGE.has(role));
}
function camoOrRed(pos, n, waisted, noCross = false) {
  const [x, y, z] = pos;
  // the wing's top and underside are told apart by height against the wing's mid-surface, not by the face normal: the source
  // has inner faces under the flaps and ailerons whose normals point up, and painted camouflage they z-fight the red skin
  const mid = waisted ? null : wingMid(x, z);
  const red = mid !== null ? y < mid : n[1] < -0.25 || (waisted && y < LIVERY.waist(x));
  if (!red) return camo(pos);
  if (noCross) return rgb(COLOURS.red);   // the gear doors: red, never part of the cross
  const C = LIVERY.cross, acrossBar = Math.abs(x - C.x) < C.thick / 2 && Math.abs(z) < C.arm, alongBar = Math.abs(z) < C.thick / 2 && Math.abs(x - C.x) < C.arm;
  if (!acrossBar && !alongBar) return rgb(COLOURS.red);
  // the cross is seen from below only: on the round fuselage the white stays within an angle of straight down (a smooth border,
  // not one that jumps per triangle), on the flat wing undersides it follows the face normal
  const off = Math.atan2(Math.abs(z), C.axisY - y) * 180 / Math.PI;
  const onBelly = waisted ? y < C.axisY && off < (acrossBar ? C.flank : C.belly) : mid !== null || n[1] < -0.6;
  return onBelly ? rgb(COLOURS.white) : rgb(COLOURS.red);
}
// the Swiss roundel's tile: a white cross on red, axis-aligned in the atlas so its edges stay crisp; dx, dy in units of the radius
function roundelAt(dx, dy) {
  const arm = 0.69, thick = 0.21;   // the Venom's roundel: each arm a sixth longer than it is wide
  const cross = (Math.abs(dx) < thick && Math.abs(dy) < arm) || (Math.abs(dy) < thick && Math.abs(dx) < arm);
  return rgb(cross ? COLOURS.white : COLOURS.red);
}
function drawRoundelTile(t) {
  for (let y = t.ty; y < t.ty + t.th; y++) for (let x = t.tx; x < t.tx + t.tw; x++) {
    const acc = [0, 0, 0];
    for (const [ox, oy] of SUB) { const c = roundelAt(((x + 0.5 + ox) - t.tx) / t.tw * 2 / ROUNDEL_FILL - 1 / ROUNDEL_FILL, ((y + 0.5 + oy) - t.ty) / t.th * 2 / ROUNDEL_FILL - 1 / ROUNDEL_FILL); for (let q = 0; q < 3; q++) acc[q] += c[q]; }
    put(x, y, acc.map(v => Math.round(v / SUB.length)));
  }
}

// a roundel as its own small disc mesh laid onto a part's surface (ray-cast along `axis`, lifted LIFT off it), uv on the roundel
// tile: the paint rule cannot draw a crisp cross on the fin or the wings, their islands lie at an angle in the atlas
function decalDisc(centre, r, role, axis, sign, tile) {
  const prims = parts.filter(p => p.role === role).map(p => p.prim), tris = [];
  const v = [[], [], []];
  for (const p of prims) { const a = p.getAttribute('POSITION'), I = triIndices(p); for (let t = 0; t < I.length; t += 3) { for (let k = 0; k < 3; k++) a.getElement(I[t + k], v[k]); tris.push(v.map(q => [...q])); } }
  const [i, j, k] = axis === 'y' ? [0, 2, 1] : [0, 1, 2];   // the plane's two axes and the ray's axis
  const hit = (a, b) => {
    let best = null;
    for (const [p0, p1, p2] of tris) {
      const d = (p1[i] - p0[i]) * (p2[j] - p0[j]) - (p2[i] - p0[i]) * (p1[j] - p0[j]); if (Math.abs(d) < 1e-12) continue;
      const w1 = ((a - p0[i]) * (p2[j] - p0[j]) - (p2[i] - p0[i]) * (b - p0[j])) / d, w2 = ((p1[i] - p0[i]) * (b - p0[j]) - (a - p0[i]) * (p1[j] - p0[j])) / d, w0 = 1 - w1 - w2;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const h = w0 * p0[k] + w1 * p1[k] + w2 * p2[k];
      if (best === null || (sign > 0 ? h > best : h < best)) best = h;
    }
    if (best === null) throw new Error(`roundel on ${role}: no surface under (${a}, ${b})`);
    return best;
  };
  const pos = [], uv = [], nrm = [], idx = [], rings = [[0, 1], [0.5, 12], [1, 24]];
  const normal = [0, 0, 0]; normal[k] = sign;
  const point = (f, ang) => {
    const a = centre[0] + f * r * Math.cos(ang), b = centre[1] + f * r * Math.sin(ang), p = [0, 0, 0];
    p[i] = a; p[j] = b; p[k] = hit(a, b) + sign * LIFT; pos.push(...p); nrm.push(...normal);
    uv.push((tile.tx + tile.tw * (0.5 + f * ROUNDEL_FILL / 2 * Math.cos(ang))) / ATLAS, (tile.ty + tile.th * (0.5 + f * ROUNDEL_FILL / 2 * Math.sin(ang))) / ATLAS);
  };
  point(0, 0);
  for (let n = 0; n < 12; n++) point(0.5, n / 12 * 2 * Math.PI);
  for (let n = 0; n < 24; n++) point(1, n / 24 * 2 * Math.PI);
  const wind = (t) => (axis === 'y') !== (sign > 0) ? t : [t[0], t[2], t[1]];   // counter-clockwise seen from the lifted side (x cross z points down, x cross y points to +z)
  for (let n = 0; n < 12; n++) idx.push(...wind([0, 1 + n, 1 + (n + 1) % 12]));
  for (let n = 0; n < 24; n++) { const o = 13 + n, o1 = 13 + (n + 1) % 24, m = 1 + Math.floor(n / 2), m1 = 1 + (Math.floor((n + 1) / 2)) % 12; idx.push(...wind([o, o1, m])); if (m1 !== m) idx.push(...wind([o1, m1, m])); }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)));
  return { name: 'roundel', node: 'body', ratio: 1, role: 'decal', prim, region: null };
}
function camo(pos) { return rgb(fbm(pos[0] * 0.55, pos[1] * 0.55, pos[2] * 0.55) > 0.5 ? COLOURS.green : COLOURS.grey); }
// value noise in 3D, three octaves: the same blotches on every part, no seams between them
function fbm(x, y, z) { return (noise(x, y, z) * 0.55 + noise(2 * x + 7, 2 * y + 3, 2 * z + 5) * 0.3 + noise(4 * x + 1, 4 * y + 9, 4 * z + 2) * 0.15); }
function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fade = (t) => t * t * (3 - 2 * t);
  const fx = fade(x - xi), fy = fade(y - yi), fz = fade(z - zi);
  const h = (a, b, cc) => { let n = (a * 1619 + b * 31337 + cc * 6971 + 1013) & 0x7fffffff; n = (n >> 13) ^ n; return ((n * (n * n * 60493 + 19990303) + 1376312589) & 0x7fffffff) / 0x7fffffff; };
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), fx), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), fx), fy),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), fx), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), fx), fy), fz);
}
