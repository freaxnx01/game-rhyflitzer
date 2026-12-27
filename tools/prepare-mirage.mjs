// prepare-mirage.mjs — builds assets/mirage.glb from the Sketchfab "Dassault Mirage IIIE — 538 / 3-QH" (mgg8, CC0 1.0,
// https://sketchfab.com/3d-models/f3f1df902ae94101983774a288a7eaa1). Issue #2695: the Swiss Air Force Mirage III S, the third
// jet beside the Venom and the Hunter. In the game it is called "Mirage III S"; no maker's name or logo anywhere.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/mirageprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//   cp tools/prepare-mirage.mjs <scratch>/mirageprep/ && cd <scratch>/mirageprep
//   node prepare-mirage.mjs <original.glb> <out.glb> [atlas-preview.png]
// The original: 171k triangles in ten joined meshes. The skin is three meshes split by facing (top, side, bottom), each with
// a planar-projected 512 x 1024 or 1024 x 256 PNG of flat camouflage with faint drawn panel lines; one palette-coloured mesh
// holds everything else as 166 loose islands: the gear, the tyres, the nozzle, the pitot, the cockpit, AND the French
// roundels, the fin badge, the flash, the red intake covers and every number and code as flat decal or glyph geometry; the canopy, the gunsight glass, the
// intake ducts and the lights are small meshes of their own. There is no pilot. Its nose points to +z, starboard to -x, the
// wheels already touch y = 0, and it is 15.05 m long with the pitot.
//
// What this does: bakes the node transforms, turns the jet into the game's frame, splits the palette mesh into its islands
// and sorts them by place and colour (every marking is dropped as a whole island, so no roundel, number, badge or lettering
// survives), thins every part with meshoptimizer, adds the fixed canards the Swiss jets wore from 1988, a simple helmeted
// pilot and the Swiss roundels, and repaints the whole skin into ONE 1024 x 1024 atlas: every texel is painted by a rule on
// its 3D position (green and grey camouflage above, light grey below), with the original's panel lines kept as a darkening.
// Untextured parts get a swatch of their palette colour in the same atlas.
//
// Output contract (what the game relies on):
//   metres, +x nose, +y up, +z right (starboard), wheels on y = 0, x = 0 is 0.3 m ahead of the main wheels' contact point
//   (the game pitches the jet about the origin on the ground), z = 0 on the centre line, no node transforms
//   node "mirage"                    the scene root
//     node "body"                    the airframe with the cockpit, the pilot and the canards, one primitive, material Skin
//     node "canopy"                  the glass, material Canopy { extras: { glass: true } }, alpha blend
//     node "gear"                    the whole undercarriage; hide it to retract
//       node "gear_nose" "gear_left" "gear_right"   leg, wheel and doors of each unit, one primitive each, material Skin
//   extensions: EXT_meshopt_compression only.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, transformMesh, joinPrimitives, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const LENGTH_M = 15.03;     // the real jet, pitot tip to tail; the model is scaled uniformly to it
const ORIGIN_AHEAD = 0.3;   // x = 0 this far ahead of the main wheels' contact point
const ATLAS = 1024, PAD = 4;
// the three skin meshes, by material: how many of their triangles they keep
const SKIN = { mirage3e_paint_top: 0.042, mirage3e_paint_side: 0.042, mirage3e_paint_bottom: 0.038 };
const SKIN_KEEP = 50;   // a small skin island (an intake lip, a fairing) keeps at least about this many triangles
// the palette mesh's islands are sorted by their dominant palette colour (sRGB hex): a marking is dropped, the rest keeps
// its colour and thins by this ratio
const DROP_COLOURS = new Set([0x3ea9d3, 0x253f8b, 0xedf1e7, 0xb82830, 0x9ba3c4, 0xd9c15a, 0xaf2828, 0x2d2928, 0x414467, 0xe6e9e4]);
const PALETTE_RATIO = { 0x191b1f: 0.1, 0x9a9ca0: 0.25, 0x6a665e: 0.35 };
const LETTERING = 0x19211e;   // the number, the codes and the stencils are tiny black glyph meshes on the nose, the gear doors, the spine and the fin
const COLOURS = {   // sRGB hex, the spec's palette next to the Venom's and the Hunter's
  grey: 0x565c62, green: 0x47523f, belly: 0xa4a9ad, red: 0xc8302a, white: 0xf4f2ea, tub: 0x2e3238, duct: 0x121416,
  helmet: 0xe6e6e2, visor: 0x1a1d22, suit: 0x4d5a3c, navred: 0xe0262a, navgreen: 0x2fd24a, navwhite: 0xf6f6fa, radome: 0x1d1f22,
};
const LIVERY = {
  waist: (x) => 1.42 + 0.06 * Math.sin(0.7 * x + 2),    // below this the fuselage sides are light grey, with a slow wave
  roundel: { z: 2.45, x: -1.75, r: 0.42 },               // on the wings' top and underside, mid-chord
  finRoundel: { x: -4.2, y: 3.4, r: 0.42 },
  radomeX: 1.6,                                           // how far back from the nose tip the black radome reaches
};
const SUB = [-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => [i / 3, j / 3]));
const ROUNDEL_TILE = { tw: 192, th: 192, tile: 'roundel' };
const ROUNDEL_FILL = 0.94;   // the disc's diameter as a share of the tile, so bilinear filtering at its rim stays inside the red
const LIFT = 0.012;          // how far a roundel decal floats off the skin
const LINE_CONTRAST = 0.9, LINE_DARKEN = 0.72;   // a source texel this much darker than both its neighbours two texels away is a drawn panel line

const [, , input, output, preview] = process.argv;
if (!input || !output) { console.error('usage: node prepare-mirage.mjs <original.glb> <out.glb> [atlas-preview.png]'); process.exit(1); }

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. bake the node transforms and turn the jet so the nose points to +x (a 90 degree turn about y: x' = z, z' = -x, a
// proper rotation, so starboard lands on +z); then split every mesh into its islands and sort them
const TURN = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
const parts = [];   // { name, node, ratio, role, prim, colour? }
for (const n of root.listNodes().filter(n => n.getMesh())) {
  const name = n.getName();
  transformMesh(n.getMesh(), n.getWorldMatrix());
  transformMesh(n.getMesh(), TURN);
  for (const p of n.getMesh().listPrimitives()) {
    if (p.getMode() !== 4) continue;
    const mat = p.getMaterial(), matName = mat.getName();
    if (SKIN[matName]) {
      for (const island of splitIslands(p)) {
        const part = { name, ratio: Math.max(SKIN[matName], Math.min(1, SKIN_KEEP / island.tris)), ...skinSpec(island), prim: island.prim };
        // the top and the bottom sheet are planar projections: an island on the WRONG side of the jet for its sheet (the
        // ventral strake is in the top sheet, the cockpit floor in the bottom one) shares its texels with the skin above or
        // below it and would overpaint it, so it gets a small planar tile of its own
        const b = island.bounds, wrongSide = matName === 'mirage3e_paint_top' ? b.max[1] < 1.35 && Math.max(-b.min[2], b.max[2]) < 0.5 : matName === 'mirage3e_paint_bottom' && b.min[1] > 1.9;
        if (wrongSide) planarUV(part);
        parts.push(part);
      }
      continue;
    }
    const pal = await palette(mat);
    for (const island of splitIslands(p, pal)) {
      const spec = sortIsland(name, island);
      if (!spec) { island.prim.dispose(); continue; }
      parts.push({ name, prim: island.prim, colour: island.colour, ...spec });
    }
  }
}
console.log('kept islands', parts.length, 'by node', JSON.stringify(Object.fromEntries(['body', 'canopy', 'gear_nose', 'gear_main'].map(n => [n, parts.filter(p => p.node === n).length]))));

// 2. the frame: scale to the real length, x = 0 a little ahead of the main wheels, z = 0 between them, the wheels on y = 0
const all = boundsOf(parts.filter(p => p.node === 'body').map(p => p.prim));
const scale = LENGTH_M / (all.max[0] - all.min[0]);
const tyres = parts.filter(p => p.role === 'tyre');
const mainTyres = tyres.filter(p => p.node === 'gear_main').map(p => boundsOf([p.prim]));
const mid = (b, i) => (b.min[i] + b.max[i]) / 2;
const cx = mainTyres.reduce((s, b) => s + mid(b, 0), 0) / mainTyres.length + ORIGIN_AHEAD / scale, cz = mainTyres.reduce((s, b) => s + mid(b, 2), 0) / mainTyres.length;
const floorY = Math.min(...mainTyres.map(b => b.min[1]));
const FRAME = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, -cx * scale, -floorY * scale, -cz * scale, 1];
const seen = new Set();
for (const { prim } of parts) { const m = meshOf(prim); if (!seen.has(m)) { seen.add(m); transformMesh(m, FRAME); } }
for (const p of parts) if (p.node === 'gear_main') p.node = mid(boundsOf([p.prim]), 2) < 0 ? 'gear_left' : 'gear_right';
console.log('scale', +scale.toFixed(4), 'frame origin (source, turned)', [cx, floorY, cz].map(v => +v.toFixed(3)));

// 3. thin every part before the bake, so the atlas is painted for the triangles that ship
await doc.transform(weld());
for (const p of parts) if (p.ratio < 1) simplifyPrimitive(p.prim, { simplifier: MeshoptSimplifier, ratio: p.ratio, error: 0.02 });

{ const sum = {}; for (const p of parts) { const k = p.node + '/' + p.role; sum[k] = (sum[k] || 0) + triIndices(p.prim).length / 3; } console.log('triangles after thinning', JSON.stringify(sum)); }

// 4. the parts this tool adds: the canards, the pilot, then the atlas with the roundels
for (const side of [1, -1]) parts.push(canard(side));
for (const p of pilot()) parts.push(p);
const atlas = { rgb: Buffer.alloc(ATLAS * ATLAS * 3), hit: new Uint8Array(ATLAS * ATLAS) };
const regions = await planRegions(parts);
const measure = measurements(parts);
const wingMid = wingMidSurface(parts.filter(p => p.role === 'wing').map(p => p.prim));
console.log('measurements', JSON.stringify(measure));
for (const p of parts) bake(p, regions);
drawRoundelTile(ROUNDEL_TILE);
{   // the roundels: both sides of the fin, the top and the underside of each wing
  const R = LIVERY.roundel, F = LIVERY.finRoundel;
  for (const sign of [1, -1]) parts.push(decalDisc([F.x, F.y], F.r, 'fin', 'z', sign, ROUNDEL_TILE));
  for (const side of [1, -1]) for (const sign of [1, -1]) parts.push(decalDisc([R.x, side * R.z], R.r, 'wing', 'y', sign, ROUNDEL_TILE));
}
dilate(atlas, 6);

// 5. two materials: the atlas and the glass
const texture = doc.createTexture('mirage-skin').setImage(await sharp(atlas.rgb, { raw: { width: ATLAS, height: ATLAS, channels: 3 } }).png({ compressionLevel: 9, palette: false }).toBuffer()).setMimeType('image/png').setURI('mirage-skin.png');
const skin = doc.createMaterial('Skin').setBaseColorTexture(texture).setMetallicFactor(0).setRoughnessFactor(0.7).setDoubleSided(true);
const canopy = doc.createMaterial('Canopy').setBaseColorFactor([...lin(0x9fbccc), 0.38]).setMetallicFactor(0).setRoughnessFactor(0.1).setAlphaMode('BLEND').setDoubleSided(true).setExtras({ glass: true });
for (const p of parts) p.prim.setMaterial(p.node === 'canopy' ? canopy : skin);
if (preview) await sharp(atlas.rgb, { raw: { width: ATLAS, height: ATLAS, channels: 3 } }).png().toFile(preview);

// 6. the scene: one node per unit, one primitive each
const scene = doc.createScene('mirage');
const top = doc.createNode('mirage'); scene.addChild(top);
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
root.getAsset().extras = { title: 'Dassault Mirage IIIE — 538 / 3-QH (modified)', author: 'mgg8 (https://sketchfab.com/mgg8)', license: 'CC0-1.0', source: 'https://sketchfab.com/3d-models/f3f1df902ae94101983774a288a7eaa1' };
root.getAsset().generator = 'prepare-mirage.mjs';
await io.write(output, doc);
const allPrims = root.listMeshes().flatMap(m => m.listPrimitives()), tris = allPrims.reduce((sum, p) => sum + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
for (const n of root.listNodes()) if (n.getMesh()) { const b = boundsOf(n.getMesh().listPrimitives()); console.log(n.getName(), 'tris', n.getMesh().listPrimitives().reduce((sum, p) => sum + p.getIndices().getCount() / 3, 0), 'bounds', b.min.map(v => +v.toFixed(2)), b.max.map(v => +v.toFixed(2))); }
console.log('pitched 0.2 rad nose-up about the origin, the lowest body point is at y', pitchedLow(root.listNodes().find(n => n.getName() === 'body').getMesh().listPrimitives(), 0.2));
console.log('wrote', output, 'triangles', tris, 'primitives', allPrims.length, 'materials', root.listMaterials().length, 'textures', root.listTextures().length);

// ---- sorting the source ----
// the islands of one primitive: triangles joined by shared vertex positions (1 mm); each becomes a primitive of its own with
// the same accessors, and for a palette material carries its dominant colour
function splitIslands(prim, pal = null) {
  const P = prim.getAttribute('POSITION'), UV = prim.getAttribute('TEXCOORD_0'), I = triIndices(prim), N = P.getCount();
  const key = new Map(), rep = new Int32Array(N), v = [];
  for (let i = 0; i < N; i++) { P.getElement(i, v); const k = v.map(x => Math.round(x * 1000)).join(','); if (!key.has(k)) key.set(k, i); rep[i] = key.get(k); }
  const par = Int32Array.from({ length: N }, (_, i) => i), find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < I.length; t += 3) for (const k of [1, 2]) { const a = find(rep[I[t]]), b = find(rep[I[t + k]]); if (a !== b) par[a] = b; }
  const groups = new Map();
  for (let t = 0; t < I.length; t += 3) { const r = find(rep[I[t]]); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(I[t], I[t + 1], I[t + 2]); }
  const islands = [];
  for (const idx of groups.values()) {
    const p = doc.createPrimitive().setMaterial(prim.getMaterial()).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)));
    for (const sem of prim.listSemantics()) p.setAttribute(sem, prim.getAttribute(sem));
    meshOf(prim).addPrimitive(p);
    const island = { prim: p, bounds: boundsOf([p]), tris: idx.length / 3, colour: null };
    if (pal && UV) {   // the colour most of its triangles take from the 256 x 4 palette strip
      const count = new Map(), e = [];
      for (let t = 0; t < idx.length; t += 3) { UV.getElement(idx[t], e); const x = Math.min(pal.w - 1, Math.max(0, Math.floor(e[0] * pal.w))), i = 4 * (pal.w + x), c = (pal.raw[i] << 16) | (pal.raw[i + 1] << 8) | pal.raw[i + 2]; count.set(c, (count.get(c) || 0) + 1); }
      island.colour = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    islands.push(island);
  }
  meshOf(prim).removePrimitive(prim);
  return islands;
}
// planar uv over the part's two longest extents, on a tile of its own sized to about 40 texels per metre
function planarUV(part) {
  const b = boundsOf([part.prim]), ext = [0, 1, 2].map(i => b.max[i] - b.min[i]), [i, j] = [0, 1, 2].sort((p, q) => ext[q] - ext[p]);
  const P = part.prim.getAttribute('POSITION'), uv = new Float32Array(P.getCount() * 2), v = [];
  for (let k = 0; k < P.getCount(); k++) { P.getElement(k, v); uv[2 * k] = 0.02 + 0.96 * (v[i] - b.min[i]) / (ext[i] || 1); uv[2 * k + 1] = 0.02 + 0.96 * (v[j] - b.min[j]) / (ext[j] || 1); }
  part.prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv));
  part.planar = Math.min(96, Math.max(16, Math.ceil(ext[i] * 40)));
}
async function palette(mat) {
  const img = mat.getBaseColorTexture()?.getImage(); if (!img) return null;
  const s = sharp(Buffer.from(img)), meta = await s.metadata();
  return meta.height > 4 ? null : { w: meta.width, raw: await s.ensureAlpha().raw().toBuffer() };
}
// a skin island's role from where it lies (turned source frame, metres): the wing and elevons lie flat and far out, the fin
// stands high at the tail, everything else is fuselage
function skinSpec({ bounds: b }) {
  const span = Math.max(Math.abs(b.min[2]), Math.abs(b.max[2]));
  if (span > 0.8 && b.max[1] < 1.6) return { node: 'body', role: 'wing' };
  if (b.min[1] > 2.4 && b.max[0] < -2.5) return { node: 'body', role: 'fin' };
  return { node: 'body', role: 'fus' };
}
// a palette island: where it goes and what it is, or null to drop it (the markings, the covers and the loose black bits)
function sortIsland(name, { bounds: b, colour, tris }) {
  if (name === 'Object_12') return { node: 'canopy', ratio: 0.08, role: 'glass' };
  if (name === 'Object_10') return { node: 'canopy', ratio: 1, role: 'glass' };
  if (name === 'Object_14') return { node: 'body', ratio: 0.2, role: 'duct' };
  const x = (b.min[0] + b.max[0]) / 2, z = Math.abs((b.min[2] + b.max[2]) / 2);
  const nose = b.min[1] < 1.3 && z < 0.35 && x > 2.5 && x < 3.6, main = b.min[1] < 1.35 && z > 0.9 && x > -2.7 && x < -1.7;
  if (name === 'Object_16') return { node: 'body', ratio: 0.4, role: 'navred' };
  if (name === 'Object_18') return { node: 'body', ratio: 0.4, role: 'navgreen' };
  if (name === 'Object_20') return { node: nose ? 'gear_nose' : 'body', ratio: 0.4, role: 'navwhite' };   // the fin's light, and the taxi light on the nose leg
  if (DROP_COLOURS.has(colour) || colour === LETTERING) return null;
  const ratio = PALETTE_RATIO[colour] ?? (tris > 60 ? 0.3 : 1);
  if (nose || main) return { node: nose ? 'gear_nose' : 'gear_main', ratio, role: colour === 0x191b1f ? 'tyre' : 'pal' };
  return { node: 'body', ratio, role: colour === 0x6a665e ? 'nozzle' : colour === 0xbbbbbf && b.max[0] > 7 ? 'pitot' : 'pal' };
}

// ---- geometry helpers ----
function meshOf(prim) { return prim.listParents().find(p => p.propertyType === 'Mesh'); }
function boundsOf(prims) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) { const a = p.getAttribute('POSITION'), v = []; for (const i of new Set(triIndices(p))) { a.getElement(i, v); for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], v[j]); max[j] = Math.max(max[j], v[j]); } } }   // by index: islands share one position accessor
  return { min, max };
}
function triIndices(prim) { const idx = prim.getIndices(); return idx ? Array.from(idx.getArray()) : Array.from({ length: prim.getAttribute('POSITION').getCount() }, (_, i) => i); }
// the lowest point of the primitives once the jet is pitched nose-up by `rad` about the origin
function pitchedLow(prims, rad) {
  let low = Infinity; const v = [];
  for (const p of prims) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); low = Math.min(low, v[0] * Math.sin(rad) + v[1] * Math.cos(rad)); } }
  return +low.toFixed(3);
}
// the x range where the primitives' triangles cut the planes axis = value: a chord where the mesh has no vertices
function cutRange(prims, axis, values) {
  let x0 = Infinity, x1 = -Infinity; const v = [[], [], []];
  for (const p of prims) { const a = p.getAttribute('POSITION'), I = triIndices(p); for (let t = 0; t < I.length; t += 3) {
    for (let k = 0; k < 3; k++) a.getElement(I[t + k], v[k]);
    for (const value of values) for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) { const d0 = v[i][axis] - value, d1 = v[j][axis] - value; if ((d0 < 0) === (d1 < 0)) continue; const x = v[i][0] + (v[j][0] - v[i][0]) * d0 / (d0 - d1); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  } }
  return [+x0.toFixed(2), +x1.toFixed(2)];
}
// the highest y of the primitives' triangles at (x, z), found by cutting the plane z = value and the plane x = value
function topAt(prims, x, z) {
  let top = -Infinity; const v = [[], [], []];
  for (const p of prims) { const a = p.getAttribute('POSITION'), I = triIndices(p); for (let t = 0; t < I.length; t += 3) {
    for (let k = 0; k < 3; k++) a.getElement(I[t + k], v[k]);
    const [p0, p1, p2] = v, d = (p1[0] - p0[0]) * (p2[2] - p0[2]) - (p2[0] - p0[0]) * (p1[2] - p0[2]); if (Math.abs(d) < 1e-9) continue;
    const w1 = ((x - p0[0]) * (p2[2] - p0[2]) - (p2[0] - p0[0]) * (z - p0[2])) / d, w2 = ((p1[0] - p0[0]) * (z - p0[2]) - (x - p0[0]) * (p1[2] - p0[2])) / d, w0 = 1 - w1 - w2;
    if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
    top = Math.max(top, w0 * p0[1] + w1 * p1[1] + w2 * p2[1]);
  } }
  return +top.toFixed(2);
}
// the numbers game code needs, in the output frame: the nose and tail, the wheels, the pilot's head, the exhaust, the fin,
// the wing's root chord and leading edge
function measurements(parts) {
  const of = (sel) => boundsOf(parts.filter(sel).map(p => p.prim));
  const centre = (b) => [0, 1, 2].map(i => +mid(b, i).toFixed(3));
  const wheel = (node) => { const b = of(p => p.node === node && p.role === 'tyre'); return { at: centre(b), r: +((b.max[1] - b.min[1]) / 2).toFixed(3), w: +(b.max[2] - b.min[2]).toFixed(3) }; };
  const wing = parts.filter(p => p.role === 'wing').map(p => p.prim), fin = of(p => p.role === 'fin'), head = of(p => p.role === 'helmet'), nozzle = of(p => p.role === 'nozzle'), glass = of(p => p.node === 'canopy');
  const finPrims = parts.filter(p => p.role === 'fin').map(p => p.prim);
  const chordAt = (z) => cutRange(wing, 2, [z, -z]);
  const wb = boundsOf(wing), all = of(p => p.node === 'body');
  return { length: +(all.max[0] - all.min[0]).toFixed(2), span: +(wb.max[2] - wb.min[2]).toFixed(2), height: +all.max[1].toFixed(2), nose: +all.max[0].toFixed(2), tail: +all.min[0].toFixed(2),
    canopy: { x0: +glass.min[0].toFixed(2), x1: +glass.max[0].toFixed(2), top: +glass.max[1].toFixed(2) },
    wing: { x: [+wb.min[0].toFixed(2), +wb.max[0].toFixed(2)], y: [+wb.min[1].toFixed(2), +wb.max[1].toFixed(2)], chordAt08: chordAt(0.8), chordAt10: chordAt(1.0), chordAt30: chordAt(3.0), chordAtRoundel: chordAt(LIVERY.roundel.z), topAt08: topAt(wing, (chordAt(0.8)[0] + chordAt(0.8)[1]) / 2, 0.8), topAt10: topAt(wing, (chordAt(1.0)[0] + chordAt(1.0)[1]) / 2, 1.0) },
    wheels: { nose: wheel('gear_nose'), left: wheel('gear_left'), right: wheel('gear_right') }, head: centre(head),
    exhaust: { at: centre(nozzle), r: +((nozzle.max[1] - nozzle.min[1]) / 2).toFixed(2), x0: +nozzle.min[0].toFixed(2) },
    fin: { x: [+fin.min[0].toFixed(2), +fin.max[0].toFixed(2)], y: [+fin.min[1].toFixed(2), +fin.max[1].toFixed(2)], chordAtRoundel: cutRange(finPrims, 1, [LIVERY.finRoundel.y]) } };
}

// ---- the parts this tool adds ----
function makePrim(pos, nrm, idx, role, node = 'body') {
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)));
  return { name: role, node, ratio: 1, role, prim, region: null };
}
// a flat-shaded closed box between two quads (a wedge when they differ): face normals per face, 12 triangles
function slab(quadTop, quadBottom, role, planar = false) {
  const pos = [], nrm = [], idx = [], uv = [];
  const pts = [...quadTop, ...quadBottom], lo = [0, 2].map(i => Math.min(...pts.map(p => p[i]))), hi = [0, 2].map(i => Math.max(...pts.map(p => p[i])));
  const face = (a, b, c, d) => {   // a quad, counter-clockwise seen from outside
    const e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], L = Math.hypot(...n) || 1;
    const o = pos.length / 3;
    const base = n[1] / L < -0.5 ? 0.52 : 0.02;   // planar uv over (x, z): the top faces in the upper half of the tile, the underside in the lower
    for (const p of [a, b, c, d]) { pos.push(...p); nrm.push(n[0] / L, n[1] / L, n[2] / L); uv.push(0.02 + 0.96 * (p[0] - lo[0]) / (hi[0] - lo[0]), base + 0.44 * (p[2] - lo[1]) / (hi[1] - lo[1])); }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const [t0, t1, t2, t3] = quadTop, [b0, b1, b2, b3] = quadBottom;
  face(t0, t1, t2, t3); face(b3, b2, b1, b0);
  face(t1, t0, b0, b1); face(t2, t1, b1, b2); face(t3, t2, b2, b3); face(t0, t3, b3, b0);
  return makePrim(pos, nrm, idx, role);
}
// the fixed canard of the Swiss Mirage III S (1988 on): a thin swept plate on the intake's side just below its top, from the
// lip back to the wing-root fairing; 0.8 m root chord, 0.38 m tip chord, 0.62 m out, a little anhedral. Side +1 is starboard.
function canard(side) {
  const s = scale, lipX = (2.55 - cx) * s;   // the intake lip's x in the output frame (source z 2.55)
  const rootZ = side * (0.96 - cz) * s, y = (1.93 - floorY) * s, tipZ = side * (1.58 - cz) * s, tipY = y - 0.06;
  const T = 0.045;
  const top = [[lipX - 0.12, y + T / 2, rootZ], [lipX - 0.12 - 0.8, y + T / 2, rootZ], [lipX - 0.12 - 0.8, tipY + T / 2, tipZ], [lipX - 0.12 - 0.42, tipY + T / 2, tipZ]];
  const bottom = top.map(p => [p[0], p[1] - T, p[2]]);
  const quad = side < 0 ? [top[0], top[3], top[2], top[1]] : top, quadB = side < 0 ? [bottom[0], bottom[3], bottom[2], bottom[1]] : bottom;   // counter-clockwise seen from above on both sides
  return slab(quad, quadB, 'canard', true);
}
// a helmeted head and shoulders in the seat: a low sphere for the helmet, a dark band for the visor, a block for the torso
function pilot() {
  const s = scale, seatX = (2.95 - cx) * s, seatY = (2.0 - floorY) * s;   // the seat's cushion is at source y 2.0, the headrest ends at 2.57
  const headC = [seatX + 0.02, seatY + 0.46, 0], R = 0.145;
  const sphere = (c, r, role, rings = 6, segs = 10, cut = -1) => {
    const pos = [], nrm = [], idx = [];
    for (let i = 0; i <= rings; i++) { const phi = Math.PI * i / rings; for (let j = 0; j <= segs; j++) { const th = 2 * Math.PI * j / segs; const n = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)]; pos.push(c[0] + r * n[0], c[1] + r * n[1], c[2] + r * n[2]); nrm.push(...n); } }
    for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) { const a = i * (segs + 1) + j, b = a + segs + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    return makePrim(pos, nrm, idx, role);
  };
  const helmet = sphere(headC, R, 'helmet');
  // the visor: a slightly larger spherical band in front of the face, from a little above the eyes to the chin
  const visor = (() => {
    const pos = [], nrm = [], idx = [], segs = 8, r = R + 0.008;
    for (let i = 0; i <= 1; i++) { const phi = Math.PI * (0.42 + 0.22 * i); for (let j = 0; j <= segs; j++) { const th = -0.9 + 1.8 * j / segs; const n = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)]; pos.push(headC[0] + r * n[0], headC[1] + r * n[1], headC[2] + r * n[2]); nrm.push(...n); } }
    for (let j = 0; j < segs; j++) { const a = j, b = a + segs + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    return makePrim(pos, nrm, idx, 'visor');
  })();
  const x0 = seatX - 0.17, x1 = seatX + 0.16, y0 = seatY - 0.05, y1 = headC[1] - R + 0.02, w = 0.25;   // shoulders
  const torso = slab([[x1, y1, -w * 0.8], [x0, y1, -w * 0.8], [x0, y1, w * 0.8], [x1, y1, w * 0.8]], [[x1, y0, -w], [x0, y0, -w], [x0, y0, w], [x1, y0, w]], 'suit');
  return [helmet, visor, torso];
}

// ---- the atlas ----
// each distinct source image gets a region sized to the part of it the kept triangles use; untextured parts get an 8 px swatch
async function planRegions(parts) {
  const byImage = new Map(), boxes = [];
  for (const p of parts) {
    const tex = p.prim.getMaterial()?.getBaseColorTexture(), uv = p.prim.getAttribute('TEXCOORD_0');
    if (p.planar) { const n = p.planar; p.region = { w: n, h: n, sx: 0, sy: 0, sw: n, sh: n, tw: n, th: n, dark: new Uint8Array(n * n), u: [0, 1], v: [0, 1] }; boxes.push(p.region); continue; }   // a part this tool made, painted by rule on its own tile
    if (!tex || !uv || !SKIN[p.prim.getMaterial().getName()]) { p.region = null; continue; }
    const key = tex.getImage();
    if (!byImage.has(key)) { const img = sharp(Buffer.from(key)); const meta = await img.metadata(); const raw = await img.ensureAlpha().raw().toBuffer(); byImage.set(key, { w: meta.width, h: meta.height, raw, dark: lineMask(raw, meta.width, meta.height), u: [1, 0], v: [1, 0], users: [] }); }
    const r = byImage.get(key), e = [];
    for (let i = 0; i < uv.getCount(); i++) { uv.getElement(i, e); r.u = [Math.min(r.u[0], clamp(e[0])), Math.max(r.u[1], clamp(e[0]))]; r.v = [Math.min(r.v[0], clamp(e[1])), Math.max(r.v[1], clamp(e[1]))]; }
    r.users.push(p); p.region = r;
  }
  for (const r of byImage.values()) {
    const f = r.w > r.h ? 1 : 0.7;   // texels per source texel: the two tall sheets shrink a little to share one atlas, the side sheet keeps its size
    r.sx = Math.floor(r.u[0] * r.w); r.sy = Math.floor(r.v[0] * r.h); r.sw = Math.ceil(r.u[1] * r.w) - r.sx; r.sh = Math.ceil(r.v[1] * r.h) - r.sy;
    r.tw = Math.max(8, Math.round(r.sw * f)); r.th = Math.max(8, Math.round(r.sh * f));
    boxes.push(r);
  }
  boxes.push(ROUNDEL_TILE);
  const swatches = new Map();
  for (const p of parts) if (!p.region) { const key = p.role === 'pal' ? 'pal' + p.colour : p.role; if (!swatches.has(key)) { const sw = { tw: 8, th: 8, swatch: key, colour: p.colour ?? null }; swatches.set(key, sw); boxes.push(sw); } p.region = swatches.get(key); }
  pack(boxes);
  return byImage;
}
// a guillotine packer: longest side first, best short-side fit among the free rectangles
function pack(boxes) {
  let free = [{ x: 0, y: 0, w: ATLAS, h: ATLAS }];
  for (const b of [...boxes].sort((a, c) => Math.max(c.tw, c.th) - Math.max(a.tw, a.th) || c.th - a.th)) {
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
    const col = rgb(r.colour ?? COLOURS[p.role] ?? COLOURS.grey);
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
      for (const [ox, oy] of SUB) {   // nine samples per texel: soft edges on the camouflage and the waist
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
// a source texel counts as a drawn panel line when it is a valley: clearly darker than BOTH its neighbours two texels away,
// across or down. The lines are faint on these sheets (a few percent under the paint), so an absolute threshold finds
// nothing, and a plain "darker than the surroundings" test would also trace the edges of the original camouflage blotches.
// Where valleys crowd (lettering, a dense hatch) the texel is not a line.
function lineMask(raw, w, h) {
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = lum([raw[4 * i], raw[4 * i + 1], raw[4 * i + 2]]);
  const at = (x, y) => L[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  const valley = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = at(x, y), across = Math.min(at(x - 2, y), at(x + 2, y)), down = Math.min(at(x, y - 2), at(x, y + 2));
    valley[y * w + x] = v > 0.05 && (v < across * LINE_CONTRAST || v < down * LINE_CONTRAST) ? 1 : 0;
  }
  const R = 4, dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0, c = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; c++; n += valley[yy * w + xx]; }
    dark[y * w + x] = valley[y * w + x] && n * 4 < c ? 1 : 0;
  }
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
  if (role === 'fin') return camo(pos);
  if (role === 'canard') return n[1] < -0.3 ? rgb(COLOURS.belly) : camo(pos);
  if (role === 'wing') {   // top and underside told apart by height against the wing's mid-surface; where the wing is thin (the edges, the elevons) by the face normal
    const m = wingMid(x, z);
    return (m === null || Math.abs(y - m) < 0.03 ? n[1] < 0 : y < m) ? rgb(COLOURS.belly) : camo(pos);
  }
  // the fuselage: the radome black, the cockpit's walls dark, the sides light grey below the waist and the underside too
  if (x > measure.nose - LIVERY.radomeX && Math.abs(z) < 0.5) return rgb(COLOURS.radome);
  if (Math.abs(z) < 0.42 && x > measure.canopy.x0 - 0.05 && x < measure.canopy.x1 - 0.45 && y > 1.5 && y < measure.canopy.top - 0.3) return rgb(COLOURS.tub);
  return (n[1] < -0.35 && y < 1.75) || y < LIVERY.waist(x) ? rgb(COLOURS.belly) : camo(pos);   // the face normal only low down: a few spine islands wind inside out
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
// tile: the paint rule cannot draw a crisp cross on the fin or the wings, the sheets' texels are too coarse for it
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
  const pos = [], uv = [], nrm = [], idx = [];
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
function camo(pos) { return rgb(fbm(pos[0] * 0.6, pos[1] * 0.6, pos[2] * 0.6) > 0.49 ? COLOURS.green : COLOURS.grey); }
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
