// prepare-pony.mjs — builds assets/pony.glb from the Sketchfab "1965 Ford Mustang Convertible" (kristian123, CC BY 4.0,
// https://sketchfab.com/3d-models/1965-ford-mustang-convertible-05f2a294087541ab82f681136d134344), taken from Sketchfab's official
// download (the glb variant). In the game: the Rhy Pony, a roof-down 1960s convertible look-alike, paintable, no badge, no lettering.
//
// Usage (from a folder OUTSIDE the repo that has the npm packages; the game is buildless and ships no package.json):
//   npm i --prefix <scratch>/pprep @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   cp tools/prepare-pony.mjs <scratch>/pprep/ && cd <scratch>/pprep
//   systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node prepare-pony.mjs <model.glb> <out.glb>
// (`sharp`, which @gltf-transform/functions installs as its own dependency, decodes the atlas for the colour sampling below.)
//
// The original: 7.5 MB glb, 111 811 triangles in 12 mesh nodes under one root node that stands the model up (-90 degrees about x,
// its own frame is z-up), four materials: ONE 1024 px colour atlas holds everything (body paint, cream interior, grey metal, the
// engine and the chassis), plus the licence plates / lamp lenses sheet, the windscreen glass and a clear front panel. There are no
// wheel nodes, no part names and no material per role, so the parts are split per TRIANGLE by the atlas colour under its
// centroid (blue = paint, cream = interior, dark = black, the rest grey metal). Frame as measured on the file once the root rotation
// is baked in: the front is +z (windscreen, grille and amber lamps at +z; tail lamps at -z), up +y, the car's right side on -x
// (left-hand drive: the steering wheel is at +x). The game wants (+x forward, +y up, +z right), so
// new = k * (z - cz, y - y0, -(x - cx)), a rotation about y with determinant +1. Raw units: the car is about 86 units long, so
// 1 unit = 0.054 m; all thresholds below are in raw units.
//
// What is left out (the spec's unbranded rule, a roof-down car, and the triangle budget):
//   - both number plates (the licence sheet's plate, holder and backing become plain dark panels, so the recess stays closed), the "FORD" hood script, the pony-and-corral emblem in the grille,
//     the fuel-cap ring and the boot lock on the tail panel, the folded soft-top / boot cover behind the seats;
//   - the side mirrors (round chrome heads on stalks) are made Black, so there is no mirror chrome;
//   - everything the camera never sees: the chassis, the engine bay, the inside of the doors. The file is a complete car, but it
//     is drawn from the upper hemisphere only (id buffer, 6 elevations x 16 headings), and a triangle that is no pixel's front
//     one from any of those views is dropped, so the budget is spent on what the player can see.
//   The windscreen stays (a convertible has one); the top is down, nothing sticks up but the screen frame (1.2 m high).
//   The hub-cap centres of the original are plain grey caps with five lug nuts and carry no mark, so they stay.
//
// Output contract (tools/prepare-estate.mjs's):
//   metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase about 2.69 m (4.66 m long), no node transform left except the wheels'
//   node "pony"                            the scene root
//     node "body"                          everything that does not turn
//     node "wheel_FL" "wheel_FR" "wheel_RL" "wheel_RR"
//                                          front/rear, left (-z) / right (+z); translation = the tyre centre, vertices centred on it
//   materials: one per role in ROLES; Paint { extras: { paint: true } } (white, the swatch is the colour), Glass { extras: { glass: true } },
//   LampHead { extras: { lamp: 'head' } }, LampTail { extras: { lamp: 'tail' } }
//   extensions: EXT_meshopt_compression only; no texture, no UV.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, transformMesh, joinPrimitives, cloneDocument } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import { statSync } from 'node:fs';
import sharp from 'sharp';

const LENGTH_M = 4.66;   // the spec's length. The scale is taken from it, not from the 2.74 m wheelbase: this model's overhangs are long, so the
// 2.74 m wheelbase would make it 4.75 m long (the spec allows 4.66 +- 0.06); the wheelbase comes out at about 2.69 m
const TARGET_TRIS = { min: 24000, max: 30000, aim: 27000 }, MAX_TRIES = 6;
const LIMITS = { length: [4.66, 0.06], width: [1.8, 0.08], height: [1.15, 1.4], maxBytes: 1_000_000 };
const CREASE = Math.cos(40 * Math.PI / 180);   // faces meeting at a sharper angle keep a hard edge
const VIEW_PITCHES = [3, 20, 40, 60, 80, 90], VIEW_HEADINGS = 16, VIEW_SCALE = 24;   // the visibility pass

// raw-frame measurements (see the header)
const TYRE_RAW = { r: 5.66, y: 5.63, rearZ: -20.4, frontZ: 29.8, minAbsX: 8.5 };   // first guess, refined from the tyre triangles
const ATLAS = 'surfaceShader9SG', LICENCE_SHEET = 'surfaceShader10SG', WINDSCREEN = 'surfaceShader11SG', FRONT_PANEL = 'surfaceShader12SG';   // FRONT_PANEL: the "FORD" letters and the head lamp discs, white on a clear panel
// parts of the licence sheet by the texel under the triangle (pixels of the 1024 px sheet)
const SHEET = [
  { name: 'plate', test: (x, y) => y >= 370 && y < 595 && x > 205 && x < 955 },
  { name: 'holder', test: (x, y) => y >= 190 && y < 390 && x > 225 },
  { name: 'topband', test: (x, y) => y < 190 },
  { name: 'tail', test: (x, y) => y >= 595 && y < 720 && x > 220 && x < 495 },
  { name: 'signal', test: (x, y) => y >= 895 && x < 270 },
];
// boxes of raw coordinates whose triangles are removed (z front/back, x across, y up); each lists the roles it may remove
const DROP_BOXES = [
    { name: 'hood script', roles: ['Chrome'], min: [-7.2, 12.85, 41.5], max: [7.2, 13.6, 44.5] },
  { name: 'grille emblem', roles: ['Chrome', 'Black'], min: [-2.7, 9.7, 41.5], max: [2.7, 12.2, 46] },
  { name: 'fuel cap and boot lock', roles: ['Chrome', 'Black', 'Paint'], min: [-2.6, 8.0, -42], max: [2.6, 13.4, -40.0] },
  { name: 'boot cover', roles: ['Interior'], min: [-14.5, 14.8, -30], max: [14.5, 19.5, -14.6] },
];
const MIRRORS = { min: [-17.5, 13.0, 5.5], max: [17.5, 18.5, 13.5], minAbsX: 13.0 };   // chrome here becomes Black

// colours are linear factors; nothing fully metallic, so the car still reads where the style has no sky map
const ROLES = {
  Paint: { base: [1, 1, 1, 1], metal: 0.25, rough: 0.35, extras: { paint: true } },
  Black: { base: [0.012, 0.012, 0.012, 1], metal: 0, rough: 0.8 },
  Interior: { base: [0.55, 0.45, 0.3, 1], metal: 0, rough: 0.8 },   // cream seats
  Chrome: { base: [0.55, 0.55, 0.56, 1], metal: 0.5, rough: 0.3 },
  Amber: { base: [0.8, 0.3, 0.02, 1], metal: 0, rough: 0.2 },
  Glass: { base: [0.05, 0.07, 0.09, 1], metal: 0, rough: 0.05, extras: { glass: true } },   // opaque dark, as the plan says
  // the compact's lamp colours (carMats.lampHead / lampTail) as linear factors, as in prepare-hatchback.mjs
  LampHead: { base: [0.807, 0.807, 0.807, 1], metal: 0, rough: 0.12, emissive: [1, 0.922, 0.631], extras: { lamp: 'head' } },
  LampTail: { base: [0.352, 0.009, 0.005, 1], metal: 0, rough: 0.15, emissive: [0.745, 0.032, 0.026], extras: { lamp: 'tail' } },
};

const [, , input, output] = process.argv;
if (!input || !output) { console.error('usage: node prepare-pony.mjs <model.glb> <out.glb>'); process.exit(1); }

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

// 1. every triangle in the (upright) world frame with the colour of the atlas texel under it
const atlases = new Map();
for (const m of root.listMaterials()) {
  const t = m.getBaseColorTexture();
  if (!t) continue;
  const { data, info } = await sharp(Buffer.from(t.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  atlases.set(m.getName(), { data, w: info.width, h: info.height });
}
const tris = [];
for (const n of root.listNodes().filter(n => n.getMesh())) {
  const world = n.getWorldMatrix(), flip = determinant(world) < 0;
  if (n.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) n.setMesh(n.getMesh().clone());
  transformMesh(n.getMesh(), world);
  for (const p of n.getMesh().listPrimitives()) collectTriangles(p, flip);
}
const unknown = [...new Set(tris.map(t => t.src))].filter(s => ![ATLAS, LICENCE_SHEET, WINDSCREEN, FRONT_PANEL].includes(s));
if (unknown.length) throw new Error(`prepare-pony: material(s) ${unknown.join(', ')} have no role rule`);
console.log('read', tris.length, 'triangles');

// 2. roles by atlas colour, sheet region and part of the car; some parts go
for (const t of tris) t.role = roleOf(t);
const tyres = refineTyres(tris);
for (const t of tris) t.wheel = wheelOf(t, tyres);
for (const t of tris) if (t.wheel && t.role === 'Black' && t.src === ATLAS) t.role = 'Rubber';
const dropped = {};
const kept = tris.filter(t => {
  if (t.role === 'DROP') { count(dropped, `sheet ${t.part}`); return false; }
  for (const b of DROP_BOXES) if (b.roles.includes(t.role) && inBox(t.centre, b)) { count(dropped, b.name); return false; }
  if (t.role === 'Chrome' && inBox(t.centre, MIRRORS) && Math.abs(t.centre[0]) >= MIRRORS.minAbsX) t.role = 'Black';
  return true;
});
console.log('dropped', dropped);
assertFrame(kept);

// 3. only what a camera above the ground can see
const seen = visibleFlags(kept);
const all = kept.filter((_, i) => seen[i]);
console.log('visible', all.length, 'of', kept.length, 'triangles; by role', tally(all, t => t.role));

// 4. the frame: new = k * (z - cz, y - y0, -(x - cx)), a rotation about y
const tyreTris = all.filter(t => t.role === 'Rubber');
const tb = boundsOf(tyreTris), rawLength = boundsOf(all).max[2] - boundsOf(all).min[2], k = LENGTH_M / rawLength, y0 = tb.min[1], cz = (tyres.front[0] + tyres.rear[0]) / 2, cx = (tb.min[0] + tb.max[0]) / 2;
const mapPoint = ([x, y, z]) => [k * (z - cz), k * (y - y0), -k * (x - cx)];
for (const t of all) { t.a = mapPoint(t.a); t.b = mapPoint(t.b); t.c = mapPoint(t.c); }
console.log('scale k', +k.toFixed(5), 'raw length', +rawLength.toFixed(2), 'wheelbase', +(k * (tyres.front[0] - tyres.rear[0])).toFixed(3), 'tyre r', +(k * tyres.r).toFixed(3));

// 5. materials by role, scene: body and four wheels, symmetric (the axle's mean x, the mean half track)
const mats = {};
for (const [name, r] of Object.entries(ROLES)) {
  const m = doc.createMaterial(name).setBaseColorFactor(r.base).setMetallicFactor(r.metal).setRoughnessFactor(r.rough).setDoubleSided(true);
  if (r.emissive) m.setEmissiveFactor(r.emissive);
  if (r.extras) m.setExtras(r.extras);
  mats[name] = m;
}
for (const t of root.listTextures()) t.dispose();
const buffer = root.listBuffers()[0];
const scene = doc.createScene('pony');
const top = doc.createNode('pony'); scene.addChild(top);
top.addChild(doc.createNode('body').setMesh(meshOf(all.filter(t => !t.wheel), 'body')));
const wheelKeys = [...new Set(all.filter(t => t.wheel).map(t => t.wheel))], axle = {};
const centresOf = (key) => centreOf(boundsOf(all.filter(t => t.wheel === key && t.role === 'Rubber')));
const halfTrack = wheelKeys.reduce((s, key) => s + Math.abs(centresOf(key)[2]), 0) / wheelKeys.length;
for (const key of wheelKeys) { const c = centresOf(key); (axle[Math.sign(c[0])] ??= []).push(c[0]); }
const wheelR = (boundsOf(tyreTris).max[1] - boundsOf(tyreTris).min[1]) / 2;
for (const key of wheelKeys) {
  const c = centresOf(key), side = c[2] < 0 ? 'L' : 'R', end = c[0] > 0 ? 'F' : 'R', name = `wheel_${end}${side}`;
  const at = [axle[Math.sign(c[0])].reduce((s, v) => s + v, 0) / axle[Math.sign(c[0])].length, c[1], Math.sign(c[2]) * halfTrack];
  const mine = all.filter(t => t.wheel === key);
  for (const t of mine) { for (const q of ['a', 'b', 'c']) t[q] = [t[q][0] - c[0], t[q][1] - c[1], t[q][2] - c[2]]; }
  top.addChild(doc.createNode(name).setTranslation(at).setMesh(meshOf(mine, name)));
  console.log(name, 'centre', r3(at), 'r', +wheelR.toFixed(3), 'triangles', mine.length);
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
out.getRoot().getAsset().extras = { title: '1965 Ford Mustang Convertible (modified)', author: 'kristian123 (https://sketchfab.com/kristian123)', license: 'CC-BY-4.0', source: 'https://sketchfab.com/3d-models/1965-ford-mustang-convertible-05f2a294087541ab82f681136d134344' };
await io.write(output, out);
report(out);

// ---------- steps ----------
function collectTriangles(prim, flip) {
  const pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices()?.getArray() ?? Uint32Array.from({ length: pos.getCount() }, (_, i) => i);
  const src = prim.getMaterial()?.getName() ?? '', atlas = atlases.get(src), a = [], b = [], c = [], ua = [], ub = [], uc = [];
  for (let i = 0; i < idx.length; i += 3) {
    pos.getElement(idx[i], a); pos.getElement(idx[i + (flip ? 2 : 1)], b); pos.getElement(idx[i + (flip ? 1 : 2)], c);
    const t = { src, a: [...a], b: [...b], c: [...c], centre: [0, 1, 2].map(j => (a[j] + b[j] + c[j]) / 3), colour: [128, 128, 128], texel: [0, 0] };
    if (atlas && uv) {
      uv.getElement(idx[i], ua); uv.getElement(idx[i + 1], ub); uv.getElement(idx[i + 2], uc);
      const u = (ua[0] + ub[0] + uc[0]) / 3, v = (ua[1] + ub[1] + uc[1]) / 3;
      const x = Math.min(atlas.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * atlas.w))), y = Math.min(atlas.h - 1, Math.max(0, Math.floor((v - Math.floor(v)) * atlas.h)));
      const o = (y * atlas.w + x) * 4;
      t.colour = [atlas.data[o], atlas.data[o + 1], atlas.data[o + 2]]; t.texel = [x * 1024 / atlas.w, y * 1024 / atlas.h];
    }
    tris.push(t);
  }
}

// atlas colour -> role: blue is the body paint, cream the interior, dark the black parts, the rest grey metal
function roleOf(t) {
  if (t.src === WINDSCREEN) return 'Glass';
  if (t.src === FRONT_PANEL) return Math.abs(t.centre[0]) < 9 ? lettering(t) : 'LampHead';   // the head lamp discs at the corners; the letters between them go
  if (t.src === LICENCE_SHEET) return sheetRole(t);
  const [r, g, b] = t.colour, mx = Math.max(r, g, b);
  if (b > r + 15 && b > g + 5) return 'Paint';
  if (r > b + 30 && r >= g) return 'Interior';
  if (mx < 60) return 'Black';
  return 'Chrome';
}
function lettering(t) { t.part = 'hood script'; return 'DROP'; }   // the "FORD" on the hood's nose, white on the clear panel
function sheetRole(t) {
  const part = SHEET.find(s => s.test(...t.texel))?.name ?? 'metal';
  t.part = part;
  if (part === 'plate' || part === 'holder' || part === 'topband') return 'Black';   // blank dark panels: no plate, but the recess is not left open
  if (part === 'tail') return t.centre[2] < 0 ? 'LampTail' : 'DROP';
  if (part === 'signal') return t.centre[2] < 0 ? 'LampTail' : 'Amber';   // the red lenses: tail lamps behind, amber indicators ahead
  return t.colour[0] < 100 ? 'Black' : 'Chrome';
}

// the four tyres: the dark triangles in the circle of each axle; the centre and radius from their extent
function refineTyres(list) {
  const near = (t, z) => Math.hypot(t.centre[2] - z, t.centre[1] - TYRE_RAW.y) < TYRE_RAW.r + 0.05 && Math.abs(t.centre[0]) > 11 && t.role === 'Black' && t.src === ATLAS;
  const axleOf = (z) => { const b = boundsOf(list.filter(t => near(t, z))); return [(b.min[2] + b.max[2]) / 2, (b.min[1] + b.max[1]) / 2, (b.max[1] - b.min[1]) / 2]; };
  const rear = axleOf(TYRE_RAW.rearZ), front = axleOf(TYRE_RAW.frontZ);
  return { rear, front, y: (rear[1] + front[1]) / 2, r: (rear[2] + front[2]) / 2 };
}
// the wheel a triangle belongs to (rim, spokes, hub, brake, tyre): inside the tyre's circle, outboard of the axle line; body paint never
function wheelOf(t, ty) {
  if (!['Chrome', 'Black'].includes(t.role) || Math.abs(t.centre[0]) < TYRE_RAW.minAbsX) return null;
  for (const [end, ax] of [['F', ty.front], ['R', ty.rear]]) {
    const reach = (p) => Math.hypot(p[2] - ax[0], p[1] - ty.y);   // a part of the wheel has no corner far outside the tyre's circle
    if (reach(t.centre) < ty.r + 0.05 && [t.a, t.b, t.c].every(p => reach(p) < ty.r * 1.12)) return `${end}${t.centre[0] < 0 ? 'R' : 'L'}`;
  }
  return null;
}

// the game's frame has the front at +x: the lamps decide whether the raw frame is the one the header says
function assertFrame(list) {
  const mean = (role) => { const l = list.filter(t => t.role === role); return l.reduce((s, t) => s + t.centre[2], 0) / l.length; };
  if (!(mean('LampTail') < -30 && mean('Amber') > 30 && mean('LampHead') > 30)) throw new Error(`prepare-pony: tail lamps at z ${mean('LampTail')}, head lamps at ${mean('LampHead')}: the raw frame is not front +z`);
}

// id buffer from the upper hemisphere: a triangle that is the front one at no pixel of any view is never seen
function visibleFlags(list) {
  const W = 2600, H = 1500, vis = new Uint8Array(list.length), id = new Int32Array(W * H), zb = new Float32Array(W * H);
  for (const pitchDeg of VIEW_PITCHES) for (let h = 0; h < (pitchDeg === 90 ? 1 : VIEW_HEADINGS); h++) {
    const yaw = h / VIEW_HEADINGS * 2 * Math.PI, pit = pitchDeg * Math.PI / 180, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit);
    const proj = ([x, y, z]) => {
      const sx = x * cy + z * sy, sz = -x * sy + z * cy, sy2 = y * cp + sz * sp, depth = y * sp - sz * cp;
      return [W / 2 + sx * VIEW_SCALE, H / 2 - (sy2 - 10) * VIEW_SCALE, depth];
    };
    id.fill(-1); zb.fill(-1e9);
    list.forEach((t, ti) => {
      const A = proj(t.a), B = proj(t.b), C = proj(t.c);
      const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
      const y0v = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
      const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      let drew = false;
      if (Math.abs(den) > 1e-9) for (let y = y0v; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const l1 = ((B[1] - C[1]) * (x + 0.5 - C[0]) + (C[0] - B[0]) * (y + 0.5 - C[1])) / den, l2 = ((C[1] - A[1]) * (x + 0.5 - C[0]) + (A[0] - C[0]) * (y + 0.5 - C[1])) / den, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        drew = true;
        const d = l1 * A[2] + l2 * B[2] + l3 * C[2], i = y * W + x;
        if (d > zb[i]) { zb[i] = d; id[i] = ti; }
      }
      if (drew) return;
      const x = Math.floor((A[0] + B[0] + C[0]) / 3), y = Math.floor((A[1] + B[1] + C[1]) / 3), d = (A[2] + B[2] + C[2]) / 3;   // a triangle smaller than a pixel still counts at its centre
      if (x >= 0 && x < W && y >= 0 && y < H && d > zb[y * W + x]) { zb[y * W + x] = d; id[y * W + x] = ti; }
    });
    for (let i = 0; i < id.length; i++) if (id[i] >= 0) vis[id[i]] = 1;
  }
  return vis;
}

// one primitive per role, three own vertices per triangle (weld() merges them later); positions only
function meshOf(list, name) {
  const mesh = doc.createMesh(name);
  for (const role of Object.keys(ROLES)) {
    const own = list.filter(t => (t.role === 'Rubber' ? 'Black' : t.role) === role);   // tyres share the black material: 8 in all
    if (!own.length) continue;
    const positions = new Float32Array(own.length * 9);
    own.forEach((t, i) => positions.set([...t.a, ...t.b, ...t.c], i * 9));
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: own.length * 3 }, (_, i) => i)).setBuffer(buffer))
      .setMaterial(mats[role]);
    mesh.addPrimitive(prim);
  }
  return mesh;
}

function report(d) {
  const body = d.getRoot().listMeshes().find(m => m.getName() === 'body').listPrimitives(), byMat = (n) => boundsOf(body.filter(p => p.getMaterial().getName() === n));
  const tris = docTris(d), bytes = statSync(output).size, everything = boundsOf(d.getRoot().listNodes().filter(n => n.getMesh()).flatMap(n => n.getMesh().listPrimitives().flatMap(p => offset(p, n.getTranslation()))));
  const length = everything.max[0] - everything.min[0], width = everything.max[2] - everything.min[2], height = everything.max[1] - everything.min[1];
  console.log('wrote', output, 'triangles', tris, 'materials', d.getRoot().listMaterials().length, 'textures', d.getRoot().listTextures().length, 'KB', Math.round(bytes / 1024));
  console.log('body bounds', r3(boundsOf(body).min), r3(boundsOf(body).max));
  console.log('overall (with wheels) length', +length.toFixed(3), 'width', +width.toFixed(3), 'height', +height.toFixed(3));
  for (const n of ['LampHead', 'LampTail', 'Amber']) { const b = byMat(n); console.log(n, 'bounds', r3(b.min), r3(b.max)); }
  const [wantLength, tolLength] = LIMITS.length, [wantWidth, tolWidth] = LIMITS.width, [minHeight, maxHeight] = LIMITS.height;
  const problems = [];
  if (tris < TARGET_TRIS.min || tris > TARGET_TRIS.max) problems.push(`${tris} triangles, want ${TARGET_TRIS.min}-${TARGET_TRIS.max}`);
  if (d.getRoot().listTextures().length) problems.push('a texture is left');
  if (bytes > LIMITS.maxBytes) problems.push(`${bytes} bytes, want <= ${LIMITS.maxBytes}`);
  if (Math.abs(length - wantLength) > tolLength) problems.push(`length ${length.toFixed(3)} m, want ${wantLength} +-${tolLength}`);
  if (Math.abs(width - wantWidth) > tolWidth) problems.push(`width ${width.toFixed(3)} m, want ${wantWidth} +-${tolWidth}`);
  if (height < minHeight || height > maxHeight) problems.push(`height ${height.toFixed(3)} m, want ${minHeight}-${maxHeight}`);
  if (problems.length) throw new Error(`prepare-pony: ${problems.join('; ')}`);
}

// ---------- helpers ----------
function count(o, k) { o[k] = (o[k] ?? 0) + 1; }
function tally(list, key) { const o = {}; for (const t of list) count(o, key(t)); return o; }
function inBox(p, b) { return [0, 1, 2].every(i => p[i] >= b.min[i] && p[i] <= b.max[i]); }
function r3(v) { return v.map(x => +x.toFixed(3)); }
function centreOf(b) { return [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2); }
function primTris(p) { return (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function docTris(d) { return d.getRoot().listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + primTris(p), 0); }
function determinant(m) { return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]); }

// bounds of triangles ({a, b, c}) or of primitives (indexed vertices only: parts may share one vertex buffer)
function boundsOf(items) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], grow = (v) => { for (let j = 0; j < 3; j++) { min[j] = Math.min(min[j], v[j]); max[j] = Math.max(max[j], v[j]); } };
  for (const it of items) {
    if (it.a) { grow(it.a); grow(it.b); grow(it.c); continue; }
    const a = it.getAttribute('POSITION'), idx = it.getIndices()?.getArray() ?? Array.from({ length: a.getCount() }, (_, i) => i), v = [];
    for (const i of idx) { a.getElement(i, v); grow(v); }
  }
  return { min, max };
}
// a primitive's vertices moved by a node translation, as a throwaway primitive-like for boundsOf
function offset(prim, t) {
  const a = prim.getAttribute('POSITION'), idx = prim.getIndices()?.getArray() ?? Array.from({ length: a.getCount() }, (_, i) => i), v = [], list = [];
  for (let i = 0; i < idx.length; i += 3) { const tri = [0, 1, 2].map(j => { a.getElement(idx[i + j], v); return [v[0] + t[0], v[1] + t[1], v[2] + t[2]]; }); list.push({ a: tri[0], b: tri[1], c: tri[2] }); }
  return list;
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
  throw new Error(`prepare-pony: ${docTris(result)} triangles after ${MAX_TRIES} tries`);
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
