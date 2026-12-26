// #1419: the de Havilland Venom J-1648 at Flugplatz Schupfart as meshes -- built from venom.js's numbers (which are pure and
// unit-tested; this file is not): the pod as a lathe over its own profile, the swept wing extruded from its outline, tip tanks,
// the two tail booms with fins and the tailplane between them, the gear, the three posts of the display mount on their piles of
// white stones and the little info plaque. Two meshes, so two draw calls: the airframe and the mount merged into one
// vertex-coloured geometry, and every decal (shark mouth, J-1648, the Swiss crosses, the 48 panel, the plaque's text) on one
// canvas atlas -- no model file, no image file, no credit. Verified by the browser test (tests/test_venom.py).
//
// In the jet's own frame: +x to the nose, y up from the grass, z across the span; the origin is mid-length on the ground.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VENOM, ATLAS, podRadius, wingOutline, mountPosts, tileUV, boomRadius, boomSurfacePoint } from './venom.js';
import { JET_LIFT } from './jet.js';   // #1946: how far the flying twin's airframe is sunk inside its group, so the wheels roll on the origin
import { buildJetCockpit } from './venomcockpit.js';   // #2132: what the seat view draws around the eye

const PROUD = 0.01;        // how far a decal stands off the surface it is painted on
const SEG = 12;            // segments round a pod, a boom, a tank or a post
const Y = new THREE.Vector3(0, 1, 0);

const bare = (g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

function painted(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) =>
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
// a box of w (x) by h (y) by d (z) centred at (x, y, z)
const box = (w, h, d, x, y, z) => place(new THREE.BoxGeometry(w, h, d), x, y, z);
// a round body along x from x0 to x1, radius r0 at x0 tapering to r1 at x1, on the axis (y, z)
function tube(x0, x1, r0, r1, y, z, open = false, seg = SEG) {
  const [lo, hi] = x0 <= x1 ? [r0, r1] : [r1, r0];   // the radius at the lower and at the higher x -- either order of the range reads the same
  const g = new THREE.CylinderGeometry(hi, lo, Math.abs(x1 - x0), seg, 1, open);
  g.rotateZ(-Math.PI / 2);   // the cylinder's top (+y) becomes its higher-x end
  return place(g, (x0 + x1) / 2, y, z);
}
// a round bar between two points in the jet's frame, tapering from r0 at a to r1 at b
function bar(a, b, r0, r1) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r1, r0, dir.length(), SEG);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, dir.clone().normalize()));
  return place(g, (A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
}
const wheel = (x, y, z, r, w) => { const g = new THREE.CylinderGeometry(r, r, w, 14); g.rotateX(Math.PI / 2); return place(g, x, y, z); };

// the pod's outer surface at x: its half width across the span, its half depth up and down, and the top and the underside
const podAxis = (cfg) => cfg.belly + cfg.pod.h / 2;
const podHalfH = (x, cfg) => podRadius(x, cfg) * cfg.pod.h / cfg.pod.w;
// the wing's leading edge at z: the root chord swept back to the tip
const leadingAt = (z, cfg) => cfg.wing.root[0] + (cfg.wing.tip[0] - cfg.wing.root[0]) * Math.abs(z) / cfg.wing.half;

// ---------- the airframe and the mount: one merged vertex-coloured geometry ----------
// #1946: airframe() and displayParts() each return the loose painted geometries of their own sections, so the flying twin
// can take the airframe alone; mergeFrame / mergePaint put whichever sections a caller wants into one geometry
const mergeFrame = (parts) => mergeGeometries(parts.map(bare), false);
const mergePaint = (parts) => mergeGeometries(parts.map(g => (g.index ? g.toNonIndexed() : g)), false);

function airframe(cfg) {
  const C = cfg.colours, parts = [], add = (g, hex) => parts.push(painted(g, hex));
  const axis = podAxis(cfg), { x0, x1 } = cfg.pod;

  // 1. the pod: the profile lathed round its own axis, flat at the tail (the jet pipe), closed to a point at the nose
  const pts = [new THREE.Vector2(0, x0)];
  for (let i = 0; i <= 11; i++) { const x = x0 + (x1 - x0) * i / 11; pts.push(new THREE.Vector2(podRadius(x, cfg), x)); }
  pts.push(new THREE.Vector2(0, x1 + 0.08));
  const pod = new THREE.LatheGeometry(pts, SEG + 4);
  pod.rotateZ(-Math.PI / 2); pod.scale(1, cfg.pod.h / cfg.pod.w, 1); pod.translate(0, axis, 0); pod.computeVertexNormals();
  add(pod, C.body);

  // 2. the canopy: a half ellipsoid sunk a little into the pod's back
  const K = cfg.canopy, glass = new THREE.SphereGeometry(0.5, SEG, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  glass.scale(K.len, K.h * 2, K.w); glass.computeVertexNormals();
  add(place(glass, K.x, axis + podHalfH(K.x, cfg) - 0.1, 0), C.canopy);

  // 3. the wing: the planform extruded upwards to its thickness, the fences on top and the yellow pylon stubs underneath
  const W = cfg.wing, shape = new THREE.Shape(wingOutline(cfg).map(([x, z]) => new THREE.Vector2(x, z)));
  const wing = new THREE.ExtrudeGeometry(shape, { depth: W.t, bevelEnabled: false });
  wing.rotateX(-Math.PI / 2); wing.translate(0, W.y - W.t / 2, 0); wing.computeVertexNormals();
  add(wing, C.body);
  for (const side of [-1, 1]) {
    const F = cfg.fence, zf = side * F.z;
    add(box(F.len, F.h, 0.04, leadingAt(zf, cfg) - F.len / 2, W.y + W.t / 2 + F.h / 2, zf), C.body);
    for (const z of cfg.stubs.z) { const [sw, sh, sd] = cfg.stubs.size, zs = side * z; add(box(sw, sh, sd, leadingAt(zs, cfg) - 0.6, W.y - W.t / 2 - sh / 2, zs), C.yellow); }
  }

  // 4. the tip tanks: a round body on the wing tip, tapered at the back, with a red nose cap
  const T = cfg.tank;
  for (const side of [-1, 1]) {
    const z = side * T.z;
    add(tube(T.x0 + 0.25, T.x1 - T.cap, T.r, T.r, W.y, z), C.body);
    add(tube(T.x0, T.x0 + 0.25, T.r * 0.45, T.r, W.y, z), C.body);
    add(tube(T.x1 - T.cap, T.x1, T.r, 0.02, W.y, z), C.red);
  }

  // 5. the two tail booms with their red pointed front caps, the yellow band, the fins and the tailplane between them
  const B = cfg.boom, FN = cfg.fin;
  for (const side of [-1, 1]) {
    const z = side * B.z;
    add(tube(B.x0, B.x1, B.r0, B.r1, B.y, z), C.body);
    add(tube(B.x0, B.x0 + B.cap, B.r0, 0.02, B.y, z), C.red);
    add(tube(B.band.x + B.band.w / 2, B.band.x - B.band.w / 2, boomRadius(B.band.x, cfg) + 0.015, boomRadius(B.band.x, cfg) + 0.015, B.y, z), C.yellow);
    add(box(FN.chord, FN.y1 - FN.y0, FN.t, FN.x, (FN.y0 + FN.y1) / 2, z), C.body);
  }
  const TP = cfg.tailplane;
  add(box(TP.chord, TP.t, TP.span, TP.x, TP.y, 0), C.body);
  return parts;
}

// #1994: the gear -- the nose wheel in its cradle, the main wheels in the funnels of the wing posts. Split out of
// airframe() so the flying twin can toggle it on its own, retracting in flight; the display Venom merges it back in,
// in the same place it always was.
function gearParts(cfg) {
  const C = cfg.colours, parts = [], add = (g, hex) => parts.push(painted(g, hex));
  const axis = podAxis(cfg), G = cfg.gear, W = cfg.wing;
  add(bar([G.nose.x, G.wheelY + G.nose.r, 0], [G.nose.x, axis - podHalfH(G.nose.x, cfg) + 0.1, 0], 0.05, 0.05), C.mount);
  add(wheel(G.nose.x, G.wheelY + G.nose.r, 0, G.nose.r, 0.16), C.tyre);
  for (const side of [-1, 1]) {
    const z = side * G.main.z;
    add(bar([G.main.x, G.wheelY + G.main.r, z], [G.main.x, W.y - W.t / 2, z], 0.06, 0.06), C.mount);
    add(wheel(G.main.x, G.wheelY + G.main.r, z, G.main.r, 0.2), C.tyre);
  }
  return parts;
}

// #1946: what only the one on the mount has -- the three posts on their stone piles and the info plaque; the flying twin leaves these out
function displayParts(cfg) {
  const C = cfg.colours, parts = [], add = (g, hex) => parts.push(painted(g, hex));

  // 7. the display mount: each post sunk into its own pile of white stones, the nose one angled with a V cradle, the wing
  // ones straight with a funnel the wheel sits in
  const M = cfg.mount;
  for (const post of mountPosts(cfg)) {
    const [fx, fz] = post.foot, [hx, hy, hz] = post.head;
    add(bar([fx, -M.sink, fz], [hx, hy, hz], M.r0, M.r1), C.mount);
    const pile = new THREE.IcosahedronGeometry(M.pile.r, 1); pile.scale(1, M.pile.h / M.pile.r, 1);
    add(place(pile, fx, 0, fz), C.stone);
    if (post.kind === 'nose') for (const side of [-1, 1]) add(place(new THREE.BoxGeometry(0.34, 0.06, 0.26), hx, hy + 0.04, hz + side * 0.11, side * 0.5), C.mount);   // the two leaves of the cradle, splayed into a V the nose wheel sits in
    else { const fun = new THREE.CylinderGeometry(M.funnel.r, M.r1, M.funnel.h, SEG + 4); add(place(fun, hx, hy - M.funnel.h / 2, hz), C.mount); }
  }

  // 8. the info plaque in front of the nose: a post with a plate tilted back
  const PL = cfg.plaque, tilt = PL.tilt * Math.PI / 180, up = [-Math.sin(tilt), Math.cos(tilt)];
  add(bar([PL.x, -M.sink, 0], [PL.x, PL.post, 0], 0.05, 0.04), C.mount);
  add(place(box(0.03, PL.h, PL.w, 0, 0, 0), PL.x + up[0] * PL.h / 2, PL.post + up[1] * PL.h / 2, 0, 0, 0, tilt), C.stone);
  return parts;
}

// ---------- the decals: six tiles on one canvas, every quad merged into one geometry ----------
const FONT = (px) => `800 ${px}px "Barlow Condensed", Arial, sans-serif`;

// the Swiss cross roundel, the fin's flash, the registration, the little 48 panel, the plaque's plate and the shark mouth
function drawAtlas() {
  const c = document.createElement('canvas'); c.width = ATLAS.w; c.height = ATLAS.h;
  const g = c.getContext('2d'), R = VENOM.colours.red;
  const cross = (cx, cy, arm, thick) => { g.fillRect(cx - arm, cy - thick / 2, arm * 2, thick); g.fillRect(cx - thick / 2, cy - arm, thick, arm * 2); };
  const at = (name) => ATLAS.tiles[name];

  let [x, y, w, h] = at('roundel');                                                            // white cross on a red disc
  g.fillStyle = R; g.beginPath(); g.arc(x + w / 2, y + h / 2, w / 2 - 6, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff'; cross(x + w / 2, y + h / 2, w * 0.33, w * 0.2);

  [x, y, w, h] = at('fin');                                                                    // red square with a white cross
  g.fillStyle = R; g.fillRect(x + 8, y + 8, w - 16, h - 16);
  g.fillStyle = '#ffffff'; cross(x + w / 2, y + h / 2, w * 0.3, w * 0.18);

  [x, y, w, h] = at('reg');                                                                    // the registration, light on the dark boom
  g.fillStyle = '#eceae2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = FONT(Math.round(h * 0.86));
  g.fillText('J-1648', x + w / 2, y + h / 2);

  [x, y, w, h] = at('n48');                                                                    // the small red panel by the nose gear
  g.fillStyle = R; g.fillRect(x + 4, y + 4, w - 8, h - 8);
  g.fillStyle = '#ffffff'; g.font = FONT(Math.round(h * 0.7)); g.fillText('48', x + w / 2, y + h / 2);

  [x, y, w, h] = at('plaque');                                                                 // the info plate, a proper name in both languages
  g.fillStyle = '#f4f2ea'; g.fillRect(x, y, w, h);
  g.strokeStyle = '#6b6f66'; g.lineWidth = 4; g.strokeRect(x + 4, y + 4, w - 8, h - 8);
  g.fillStyle = '#23261f'; g.font = FONT(26); g.fillText('De Havilland DH-112 Venom', x + w / 2, y + h * 0.4);
  g.font = FONT(34); g.fillText('J-1648', x + w / 2, y + h * 0.72);

  [x, y, w, h] = at('shark');                                                                  // the mouth: red gape, a row of teeth top and bottom
  const mid = y + h / 2, X0 = x + 30, X1 = x + w - 24, half = (t) => (h / 2 - 30) * Math.sqrt(Math.max(0, t));
  g.beginPath(); g.moveTo(X0, mid);
  for (let i = 1; i <= 24; i++) { const t = i / 24; g.lineTo(X0 + (X1 - X0) * t, mid - half(t)); }
  for (let i = 24; i >= 0; i--) { const t = i / 24; g.lineTo(X0 + (X1 - X0) * t, mid + half(t)); }
  g.closePath(); g.fillStyle = R; g.fill();
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 10; i++) {
    const t = (i + 0.5) / 10, cx = X0 + (X1 - X0) * t, wide = (X1 - X0) / 22, len = half(t) * 0.7;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx - wide, mid - s * half(t)); g.lineTo(cx + wide, mid - s * half(t)); g.lineTo(cx, mid - s * (half(t) - len)); g.closePath(); g.fill(); }
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

// one decal quad: a plane of w by h carrying `name`'s tile, u along the plane's own +x
function quad(name, w, h) {
  const g = new THREE.PlaneGeometry(w, h), { u0, v0, u1, v1 } = tileUV(name), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
  return g;
}

// the shark mouth is no flat quad: a shell of the pod's own profile, PROUD off it, over the lower side of the nose. The tile is
// drawn with the gape's corner at u = 0 and the open mouth at u = 1, and u runs forward along the pod on both sides, so the
// teeth point at the nose on both -- no mirroring (the mouth carries no text that could come out back to front).
function sharkShell(cfg, side) {
  const S = cfg.shark, axis = podAxis(cfg), from = S.from * Math.PI / 180, to = S.to * Math.PI / 180, NX = 10, NA = 4;
  const { u0, v0, u1, v1 } = tileUV('shark'), pos = [], uv = [], idx = [];
  for (let i = 0; i <= NX; i++) {
    const t = i / NX, x = S.x0 + (S.x1 - S.x0) * t, r = podRadius(x, cfg) + PROUD, rh = podHalfH(x, cfg) + PROUD;
    for (let j = 0; j <= NA; j++) {
      const a = from + (to - from) * (j / NA);
      pos.push(x, axis - rh * Math.sin(a), side * r * Math.cos(a));
      uv.push(u0 + (u1 - u0) * t, v0 + (v1 - v0) * (1 - j / NA));
    }
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NA; j++) { const a = i * (NA + 1) + j, b = a + NA + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// the registration is no flat quad: a shell of the boom's own curve, PROUD off it, over the outer face of the boom. u runs
// along +x on the starboard side and along -x on the port side, so the text reads left to right from outside on both.
function boomShell(cfg, side) {
  const B = cfg.boom, NX = 8, NA = 4, { u0, v0, u1, v1 } = tileUV('reg'), pos = [], uv = [], idx = [];
  for (let i = 0; i <= NX; i++) {
    const t = i / NX, x = B.reg.x - B.reg.w / 2 + B.reg.w * t, amax = (B.reg.h / 2) / (boomRadius(x, cfg) + PROUD);
    for (let j = 0; j <= NA; j++) {
      pos.push(...boomSurfacePoint(x, -amax + 2 * amax * (j / NA), side, cfg, PROUD));
      uv.push(side > 0 ? u0 + (u1 - u0) * t : u1 - (u1 - u0) * t, v0 + (v1 - v0) * (j / NA));
    }
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NA; j++) { const a = i * (NA + 1) + j, b = a + NA + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function decals(cfg) {
  const parts = [], W = cfg.wing, RD = cfg.roundel, FN = cfg.fin, B = cfg.boom, axis = podAxis(cfg);
  for (const side of [-1, 1]) {
    const z = side * RD.z, x = (leadingAt(z, cfg) + W.tip[1]) / 2;
    for (const up of [1, -1]) parts.push(place(quad('roundel', RD.size, RD.size), x, W.y + up * (W.t / 2 + PROUD), z, up * Math.PI / 2));   // top and underside of each wing
    // a quad on the port side is turned right round, so its u still runs to the viewer's right out there and the registration
    // does not come out back to front
    const turn = side < 0 ? Math.PI : 0;
    parts.push(place(quad('fin', FN.flash, FN.flash), FN.x, (FN.y0 + FN.y1) / 2 + 0.1, side * (B.z + FN.t / 2 + PROUD), 0, turn));
    parts.push(boomShell(cfg, side));
    parts.push(place(quad('n48', 0.25, 0.25), 3.2, axis - 0.35, side * (podRadius(3.2, cfg) + PROUD), 0, turn));
    parts.push(sharkShell(cfg, side));
  }
  return parts;
}

// #1946: the plaque's own plate, the one decal the flying twin leaves behind: the quad stood up facing the nose (+x),
// then tilted back with the plate it sits on
function plaqueDecal(cfg) {
  const PL = cfg.plaque, tilt = PL.tilt * Math.PI / 180, up = [-Math.sin(tilt), Math.cos(tilt)], out = [Math.cos(tilt), Math.sin(tilt)], off = 0.015 + PROUD;
  const plate = quad('plaque', PL.w, PL.h * 0.92); plate.rotateY(Math.PI / 2); plate.rotateZ(tilt);
  return [place(plate, PL.x + up[0] * PL.h / 2 + out[0] * off, PL.post + up[1] * PL.h / 2 + out[1] * off, 0)];
}

const bodyMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const paintMaterial = () => new THREE.MeshLambertMaterial({ map: drawAtlas(), alphaTest: 0.5, side: THREE.DoubleSide });

// the jet in its own frame: the airframe and its mount in one mesh, every decal in a second -- two draw calls, one texture
export function buildVenom(cfg = VENOM) {
  const group = new THREE.Group(), frame = mergeFrame([...airframe(cfg), ...gearParts(cfg), ...displayParts(cfg)]), art = mergePaint([...decals(cfg), ...plaqueDecal(cfg)]);
  const body = new THREE.Mesh(frame, bodyMaterial());
  const paint = new THREE.Mesh(art, paintMaterial());
  body.castShadow = true;
  for (const m of [body, paint]) { m.userData.role = 'venom'; group.add(m); }
  group.userData.role = 'venom';
  group.userData.tris = tris(frame) + tris(art);
  return group;
}

// #1946 / #2015 / #2145: the afterburner at the jet pipe -- an orange cone with a blue core, trailing aft, plus a glow sprite
// for the chase/near/drone views where the cones are seen end-on. The cone's axis is y, so a quarter turn about z
// points it along -x and showPlaneFlame's scale.y flicker still stretches it along its own length. The plume ends ahead
// of the tailplane (x -4.3) even at the top of the flicker (scale.y 1.2), so it no longer seems to strike the tail; from
// astern it is end-on, which is what the glow is for.
const FLAME = { outer: { r: 0.40, len: VENOM.flame.outer.len, colour: 0xff8a2a, opacity: 0.8 }, core: { r: 0.22, len: VENOM.flame.core.len, colour: 0x6ab8ff, opacity: 0.95 } };
const GLOW = { size: 2.2, aft: 0.4 };

// a 64x64 radial gradient, built once -- the twin is built once per page, so there is nothing to cache per instance
let glowTextureCache = null;
function glowTexture() {
  if (glowTextureCache) return glowTextureCache;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fff1c8');
  g.addColorStop(0.45, '#ff8a2a');
  g.addColorStop(1, 'rgba(255,138,42,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTextureCache = new THREE.CanvasTexture(c);
  return glowTextureCache;
}

// #2691: the afterburner cones start at (x, y) on the centre line, aft of the pipe -- the Venom's pod and the Hunter's pipe
export function jetFlame({ x, y }) {
  const group = new THREE.Group();
  group.name = 'jetflame';
  group.position.set(x, y, 0);
  group.rotation.z = Math.PI / 2;
  for (const [part, F] of Object.entries(FLAME)) {
    const g = new THREE.ConeGeometry(F.r, F.len, 12); g.translate(0, F.len / 2, 0);   // the base at the pipe, the tip out along +y (aft once turned)
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: F.colour, transparent: true, opacity: F.opacity, depthWrite: false }));
    m.name = `jetflame-${part}`;
    group.add(m);
  }
  group.getObjectByName('jetflame-core').renderOrder = 1;   // the blue core draws after the orange shell from every angle; both are depthWrite: false
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.name = 'jetflame-glow';
  glow.scale.set(GLOW.size, GLOW.size, 1);
  glow.position.y = GLOW.aft;   // the group's +y is aft, once turned
  group.add(glow);
  group.visible = false;
  return group;
}

// #1946: the flying twin -- the airframe and its decals without the mount, the stones or the plaque, sunk by JET_LIFT so
// the main wheels touch the group's origin. Built lazily on the first boarding, so a fresh world is unchanged.
export function buildVenomJet(cfg = VENOM) {
  const group = new THREE.Group();
  group.name = 'venomjet';
  group.rotation.order = 'YZX';   // heading, then pitch, then roll in the jet's own frame, as the Cub's group (planemesh.js)
  const frame = new THREE.Group();
  frame.name = 'venomjet-frame';
  frame.position.y = -JET_LIFT;
  const body = new THREE.Mesh(mergeFrame(airframe(cfg)), bodyMaterial());
  body.name = 'venomjet-body';
  body.castShadow = true;
  // #1994: the gear in its own mesh, inside a bay group game.js toggles with gearDown() -- kept out of aroundEye
  // (below) on purpose: showCockpit runs every camera frame regardless of the view, and a mesh it restores there
  // would fight the altitude-driven toggle outside the cockpit. game.js's planeCamera reconciles the two instead.
  const gear = new THREE.Mesh(mergeFrame(gearParts(cfg)), body.material);
  gear.name = 'venomjet-gear';
  gear.castShadow = true;
  const bay = new THREE.Group();
  bay.name = 'venomjet-gearbay';
  bay.add(gear);
  const paint = new THREE.Mesh(mergePaint(decals(cfg)), paintMaterial());
  paint.name = 'venomjet-paint';
  const flame = jetFlame({ x: cfg.pod.x0, y: cfg.belly + cfg.pod.h / 2 });
  // #1946 phase 1 left this group empty -- the cockpit view was the bare seat view. #2132 fills it: the drawn cabin,
  // its panes and the four needles, in the group's own frame (not the sunk `frame`), where JET_EYE is measured.
  const cockpit = new THREE.Group();
  cockpit.name = 'venomjet-cockpit';
  cockpit.visible = false;
  const cabin = buildJetCockpit(cfg);
  cockpit.add(cabin.group);
  frame.add(body, bay, paint, flame);
  group.add(frame, cockpit);
  group.userData.role = 'venomjet';
  group.userData.flame = flame;
  group.userData.cockpit = cockpit;
  group.userData.needles = cabin.needles;   // #2132: the four dials tickCockpit turns (planemesh.js)
  group.userData.gear = bay;   // #1994: game.js toggles bay.visible with gearDown()
  group.userData.aroundEye = [body, paint];   // what showCockpit (planemesh.js) takes away in the seat view
  group.userData.tris = tris(body.geometry) + tris(gear.geometry) + tris(paint.geometry);
  return group;
}
