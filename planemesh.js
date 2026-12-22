// #1430: the Super Cub look-alike and the runway marks, built in code (no file, no credit, no logo, no registration letters).
// #1629: classic Cub yellow with a black lightning stripe; the shape tables and the fuselage loft live in the pure cubshape.js.
// Sizes from plane.js CUB (pure, tested). Model frame: x forward, y up, z to the right wing; the origin is the ground point under
// the main wheels, so the group pitched by groundPitch rests on the main wheels and the tailwheel. Five meshes, one material each:
// airframe (vertex colours; #1952: two draw groups, the hull with the wing and the tail), glass, metal, tyres, propeller
// (userData.prop, spun by the game).
// #2132: the small geometry helpers below (painted, box, bar, merged, slab, disc, deck, gaugeFace, needle) are exported
// because the Venom's cabin (venomcockpit.js) is built from the same pieces -- same dials, same decks, same frame bars.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CUB, RUNWAY, runwayFrame, STRIP, laneShades } from './plane.js';
import { PAINT, FIN, WING, TAILPLANE, COCKPIT, COCKPIT_PAINT, FLAME, loftFuselage, splitLoft, wingStruts, dialTicks } from './cubshape.js';   // #1629: the shape numbers, pure and node-tested; #1676: COCKPIT; #1866: COCKPIT_PAINT; #1867: FLAME; #1952: splitLoft

const HUB_Y = 1.28;   // the propeller shaft's height in the model frame (the cowling's middle)
const TAIL_HUB_Y = CUB.mainY - CUB.tailY + CUB.tailR;   // in the level frame the tailwheel's contact sits mainY - tailY above the main wheels'

export function painted(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
// an axis-aligned box from its x, y, z ranges
export function box(x0, x1, y0, y1, w) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, w);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  return g;
}
// a round bar from a to b
export function bar(a, b, r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
function wheel(x, y, z, r, w) {
  const g = new THREE.CylinderGeometry(r, r, w, 14);
  g.rotateX(Math.PI / 2); g.translate(x, y, z);
  return g;
}
// #1927: a part seen from below but lit as from above -- every normal points up, so the hemisphere's sky colour and the sun
// reach it. The wing roots, ribs and spars over the skylight are the Cub's fabric wing with the sun shining through it; lit
// by the ground colour only they were dark brown corners, and the spar a grey bar.
function skylit(g) {
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}
const bare = (g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
export const merged = (parts) => mergeGeometries(parts.map(bare), false);

// a part of the fuselage loft. cubshape.js paints in sRGB channels, the way a hex literal reads; THREE.Color(hex) turns those
// into the renderer's working space for every other part, so the loft's colours take the same step and its yellow matches the wing's.
function fuselage({ position, color }) {
  const c = new THREE.Color(), working = new Float32Array(color.length);
  for (let i = 0; i < color.length; i += 3) {
    c.setRGB(color[i], color[i + 1], color[i + 2], THREE.SRGBColorSpace);
    working[i] = c.r; working[i + 1] = c.g; working[i + 2] = c.b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(working, 3));
  g.computeVertexNormals();
  return g;
}
// a panel from the centre out to one side, its outboard end pulled into the chord [back, front] -- the tapered wing and
// tailplane tip. One box per side, not one over the whole span: a box has no vertex row in between, so pulling the
// outboard end would move the centre section with it.
function halfPanel(x0, x1, y0, y1, outer, s, [back, front]) {
  const g = box(x0, x1, y0, y1, outer).translate(0, 0, s * outer / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getZ(i)) < outer - 1e-6) continue;
    p.setX(i, p.getX(i) < (x0 + x1) / 2 ? back : front);
  }
  g.computeVertexNormals();
  return g;
}
// the wing's tapered tip on side s at height wy0..wy1, as the exterior has it; #1952: the cockpit view draws the same tip on its lifted wing
const wingTip = (wy0, wy1, s) => halfPanel(WING.x0, WING.x1, wy0, wy1, WING.tip, s, [WING.x1 - WING.tipChord, WING.x1]).translate(0, 0, s * (CUB.span / 2 - WING.tip));
// #1952: two draw groups in one mesh -- 0 the hull with the wing, which wraps the eye and is hidden from the seat, 1 the rear
// fuselage behind the cabin with the tail, drawn in every view. The loft is cut at HULL_SPLIT (cubshape.js), between triangles.
function airframe() {
  const half = CUB.span / 2, { x0, x1, t, tip } = WING, wy0 = CUB.wingY - t / 2, wy1 = CUB.wingY + t / 2;
  const fin = new THREE.ExtrudeGeometry(new THREE.Shape(FIN.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.07, bevelEnabled: false });
  const { fore, aft } = splitLoft(loftFuselage());
  const hull = merged([
    fuselage(fore),                                                               // the nose to the rear fuselage row; it brings its own yellow and stripe black
    painted(box(x0, x1, wy0, wy1, 2 * (half - tip)), PAINT.yellow),               // the wing's rectangular centre section
    ...[-1, 1].map(s => painted(wingTip(wy0, wy1, s), PAINT.yellow)),             // its tapered tips
  ]);
  const tail = merged([
    fuselage(aft),                                                                // the rear fuselage row to the tail post
    ...[-1, 1].map(s => painted(halfPanel(TAILPLANE.root[0], TAILPLANE.root[1], TAILPLANE.y0, TAILPLANE.y1, TAILPLANE.halfSpan, s, TAILPLANE.tip), PAINT.yellow)),   // the tailplane
    painted(fin.translate(0, 0, -0.035), PAINT.yellow),                           // fin and rudder, one outline on the centre line
  ]);
  return mergeGeometries([hull, tail], true);
}
// the cabin greenhouse: a raked windshield and the sills above the fuselage, a hair wider than it so they show
function glass() {
  const windshield = box(0.6, 1.3, 1.6, 1.92, 0.72), p = windshield.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) - (p.getY(i) - 1.6) / 0.32 * 0.7);   // the top edge comes back to x 0.6
  windshield.computeVertexNormals();
  return merged([windshield, box(-1, 0.9, 1.4, 1.88, 0.8)]);
}
function metal() {
  const parts = [];
  for (const s of [-1, 1]) {
    for (const [a, b] of wingStruts(s)) parts.push(bar(a, b, 0.035));   // #1952: drawn from the seat too, topped up by COCKPIT.struts
    parts.push(bar([0.35, 0.88, s * 0.3], [CUB.mainX, CUB.mainR, s * 0.88], 0.04), bar([-0.4, 0.88, s * 0.3], [CUB.mainX, CUB.mainR, s * 0.88], 0.04));   // gear legs
  }
  parts.push(bar([CUB.tailX + 0.25, 1.32, 0], [CUB.tailX, TAIL_HUB_Y, 0], 0.03));   // tailwheel spring
  return merged(parts);
}
function tyres() {
  return merged([wheel(CUB.mainX, CUB.mainR, -0.9, CUB.mainR, 0.34), wheel(CUB.mainX, CUB.mainR, 0.9, CUB.mainR, 0.34), wheel(CUB.tailX, TAIL_HUB_Y, 0, CUB.tailR, 0.08)]);
}
function propeller() {
  const spinner = new THREE.ConeGeometry(0.17, 0.32, 12); spinner.rotateZ(-Math.PI / 2); spinner.translate(0.12, 0, 0);
  return merged([box(-0.03, 0.03, -CUB.propR, CUB.propR, 0.13), spinner]);
}

// an axis-aligned box from its x, y and z ranges -- box() centres its width on the centre line, this one does not
export const slab = ({ x0, x1, y0, y1, z0, z1 }) => box(x0, x1, y0, y1, Math.abs(z1 - z0)).translate(0, 0, (z0 + z1) / 2);
// a disc facing the pilot (its axis along x), from its x range and radius
export function disc(x0, x1, r, y, z) {
  const g = new THREE.CylinderGeometry(r, r, x1 - x0, 20);
  g.rotateZ(Math.PI / 2); g.translate((x0 + x1) / 2, y, z);
  return g;
}
// #1866: a deck -- a box whose top and width differ at its two ends, each end pulled to its own top and width the way
// halfPanel pulls a wing tip: the nose deck slopes down and narrows towards the spinner, the rear deck (#1952) rises and
// narrows aft to meet the rear fuselage
export function deck({ x0, x1, y0, top, w }) {
  const g = box(x0, x1, y0, top[0], w[0]), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getX(i) < (x0 + x1) / 2) continue;                        // the x0 end is the box as built; only the x1 end moves
    if (p.getY(i) > (y0 + top[0]) / 2) p.setY(i, top[1]);
    p.setZ(i, Math.sign(p.getZ(i)) * w[1] / 2);
  }
  g.computeVertexNormals();
  return g;
}
// #1866: one gauge's static parts -- the metal bezel, the dark face a hair in front of it and the white ticks round the rim
// (eight, or seven on a swept dial: dialTicks)
export function gaugeFace(g) {
  const ticks = [];
  for (const k of dialTicks(g.k)) {
    const t = box(-0.002, 0.002, 0.052, 0.064, 0.004);
    t.rotateX(k * Math.PI / 4); t.translate(g.x - 0.005, g.y, g.z);
    ticks.push(painted(t, COCKPIT_PAINT.tick));
  }
  return [painted(disc(g.x, g.x + 0.01, g.r + 0.01, g.y, g.z), PAINT.metal),
    painted(disc(g.x - 0.006, g.x + 0.006, g.r, g.y, g.z), COCKPIT_PAINT.dial), ...ticks];
}

// #1676, #1866: what the cockpit view puts around the eye, one vertex-coloured mesh. The hull in front of the rear fuselage row
// stays hidden in that view (the loft is closed -- cowling and wing would fill the picture), so these shapes are the cabin:
// the low cream panel with its four dials and the black glareshield, the yellow nose deck out to the spinner, the floor,
// the fabric walls and the rear deck (#1952, out to where the exterior's own rear fuselage takes over), the yellow frame bars, and
// overhead the spars, the wing with its ribs round the open skylight (#1927: lit from above, see skylit; #1952: out to the
// real span, the roof closed behind the skylight) and the stubs that top the exterior's struts up to the lifted wing.
function cockpitCabin() {
  const { panel, coaming, cowl, floor, walls, rearDeck, wing, roofAft, ribs, spars, gauges, bars, struts, barR, sparR } = COCKPIT;
  return merged([
    painted(box(panel.x0, panel.x1, panel.y0, panel.y1, panel.w), COCKPIT_PAINT.panel),
    painted(box(coaming.x0, coaming.x1, coaming.y0, coaming.y1, coaming.w), COCKPIT_PAINT.dark),
    painted(deck(cowl), PAINT.yellow),
    painted(box(floor.x0, floor.x1, floor.y0, floor.y1, floor.w), COCKPIT_PAINT.dark),
    ...walls.map(w => painted(slab(w), COCKPIT_PAINT.fabric)),
    painted(deck(rearDeck), PAINT.yellow),
    ...[-1, 1].map(s => painted(skylit(slab({ ...wing, z0: s * wing.z0, z1: s * wing.z1 })), PAINT.yellow)),
    ...[-1, 1].map(s => painted(skylit(wingTip(wing.y0, wing.y1, s)), PAINT.yellow)),
    painted(skylit(box(roofAft.x0, roofAft.x1, roofAft.y0, roofAft.y1, roofAft.w)), PAINT.yellow),
    ...ribs.map(r => painted(skylit(box(r.x0, r.x1, r.y0, r.y1, r.w).translate(0, 0, r.z)), COCKPIT_PAINT.rib)),
    ...spars.map(([a, b]) => painted(skylit(bar(a, b, sparR)), COCKPIT_PAINT.spar)),
    ...bars.map(([a, b]) => painted(bar(a, b, barR), PAINT.yellow)),
    ...gauges.flatMap(gaugeFace),
    ...struts.map(([a, b]) => painted(bar(a, b, 0.035), PAINT.metal)),
  ]);
}
// #1866: the skylight's pane, 1 cm thick in the roof -- tinted so the wing and the sky read as seen through a window
function cockpitGlass() {
  const { x0, x1, y, w } = COCKPIT.skylight;
  return new THREE.Mesh(box(x0, x1, y - 0.005, y + 0.005, w),
    new THREE.MeshStandardMaterial({ color: COCKPIT_PAINT.glass, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, roughness: 0.15 }));
}
// #1866: one gauge's needle, its own unlit mesh pivoting on the hub -- at rotation 0 it points to 12 o'clock
// #1867: the nitro flame, in the car's look (game.js) -- unlit blue, hidden until the boost runs, the apex trailing aft
function nitroFlame() {
  const m = new THREE.Mesh(new THREE.ConeGeometry(FLAME.r, FLAME.len, 10), new THREE.MeshBasicMaterial({ color: 0x5ab8ff, transparent: true, opacity: 0.85 }));
  m.rotation.z = Math.PI / 2;   // the cone's axis is y: turned a quarter, its tip points along -x
  m.position.set(FLAME.x, FLAME.y, FLAME.z);
  m.name = 'nitroflame';   // #1803: a named mesh is its own path in the world fingerprint, so it adds a key instead of renumbering every unnamed mesh after it
  m.visible = false;
  return m;
}
export function needle(g) {
  const geo = new THREE.BoxGeometry(0.004, 0.06, 0.006);
  geo.translate(0, 0.03, 0);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: g.k === 'compass' ? COCKPIT_PAINT.north : COCKPIT_PAINT.needle }));
  m.position.set(g.x - 0.01, g.y, g.z);
  return m;
}

export function buildCub() {
  const g = new THREE.Group();
  const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05, ...o });
  const hull = mat({ vertexColors: true }), tail = mat({ vertexColors: true });   // #1952: one per draw group of the airframe
  const frame = new THREE.Mesh(airframe(), [hull, tail]);
  const glassMesh = new THREE.Mesh(glass(), mat({ color: PAINT.glass, roughness: 0.15, metalness: 0.3 }));
  const metalMesh = new THREE.Mesh(metal(), mat({ color: PAINT.metal, metalness: 0.6, roughness: 0.4 }));
  const tyreMesh = new THREE.Mesh(tyres(), mat({ color: PAINT.tyre, roughness: 0.9 }));
  const prop = new THREE.Mesh(propeller(), mat({ color: PAINT.prop }));
  prop.position.set(CUB.propX, HUB_Y, 0);
  for (const m of [frame, glassMesh, metalMesh, tyreMesh, prop]) { m.castShadow = true; g.add(m); }
  const flame = nitroFlame();   // #1867: hidden at rest, so the Cub still draws five meshes without the boost
  g.add(flame);
  const inside = new THREE.Group();   // #1676: drawn only in the cockpit view, in place of the exterior
  const needles = Object.fromEntries(COCKPIT.gauges.map(gauge => [gauge.k, needle(gauge)]));   // #1866: one per gauge, turned by tickCockpit
  inside.add(new THREE.Mesh(cockpitCabin(), mat({ vertexColors: true })), cockpitGlass(), ...Object.values(needles));
  inside.visible = false;
  g.add(inside);
  g.rotation.order = 'YZX';   // heading, then pitch, then roll in the plane's own frame
  g.userData.prop = prop;
  g.userData.flame = flame;
  g.userData.cockpit = inside;
  g.userData.needles = needles;
  g.userData.parts = { hull, tail, glass: glassMesh, metal: metalMesh, tyres: tyreMesh, prop };   // #1952: by name, each with its own .visible
  g.userData.aroundEye = [hull, glassMesh];   // what the cockpit view takes away: the hull with the wing and the greenhouse; the tail, the struts, the gear and the propeller stay in sight from the seat
  return g;
}

// #1676: the cockpit view swaps the parts around the eye for the cabin shapes; off again puts the Cub back together.
// #1952: only those parts -- the rear fuselage and the tail (the airframe's second draw group), the struts and the gear
// are the exterior's own and stay, so a look back or sideways from the seat sees a whole aeroplane.
export function showCockpit(group, on) {
  if (!group || !group.userData.cockpit) return;
  group.userData.cockpit.visible = on;
  for (const m of group.userData.aroundEye) m.visible = !on;
}

// #1866: the gauge needles for this step, degrees clockwise from 12 o'clock (gaugeAngles); a group without needles is a no-op
export function tickCockpit(group, angles) {
  const needles = group?.userData.needles;
  if (!needles) return;
  for (const [k, mesh] of Object.entries(needles)) mesh.rotation.x = angles[k] * Math.PI / 180;
}

// the mown strip (30 m wide, sampled every 10 m on the terrain): one lane per 2.5 m with its own vertex shade, so the mowing
// stripes have crisp edges (the lanes share no vertices), and the terrain's own grass texture through the caller's uv.
// Plus white edge boards every 50 m and threshold bars at both ends (one InstancedMesh): two draw calls, the material from the caller
const LIFT = 0.06, STEP = 10, BOARD_GAP = 50;
export function buildRunwayMarks(terrainH, groundUV, material) {
  const [ax, az] = RUNWAY.a, { len } = runwayFrame(...RUNWAY.b), ux = (RUNWAY.b[0] - ax) / len, uz = (RUNWAY.b[1] - az) / len;
  const at = (along, cross) => [ax + ux * along - uz * cross, az + uz * along + ux * cross];
  const half = RUNWAY.width / 2, n = Math.ceil(len / STEP);
  const shades = laneShades(RUNWAY.width), pos = [], uv = [], colr = [], idx = [];
  shades.forEach((s, k) => {
    const c0 = -half + k * STRIP.lane, c1 = Math.min(half, c0 + STRIP.lane), base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const along = Math.min(len, i * STEP);
      for (const c of [c0, c1]) { const [x, z] = at(along, c); pos.push(x, terrainH(x, z) + LIFT, z); uv.push(...groundUV(x, z)); colr.push(s, s, s); }
      if (i) { const a = base + (i - 1) * 2, b = a + 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const strip = new THREE.Mesh(geo, material); strip.receiveShadow = true;
  const spots = [];
  for (let s = 0; s <= len; s += BOARD_GAP) for (const c of [-half, half]) spots.push({ s, c, w: 3, d: 0.4 });
  for (const s of [2, len - 2]) for (let c = -half + 3; c <= half - 3; c += 3) spots.push({ s, c, w: 0.5, d: 2.2, across: true });
  const th = Math.atan2(uz, ux), boards = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.3, 1), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.7 }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -th);
  spots.forEach((p, i) => { const [x, z] = at(p.s, p.c); m.compose(new THREE.Vector3(x, terrainH(x, z) + 0.15, z), q, new THREE.Vector3(p.w, 1, p.d)); boards.setMatrixAt(i, m); });
  const g = new THREE.Group(); g.add(strip, boards);
  g.userData.strip = strip;
  return g;
}
