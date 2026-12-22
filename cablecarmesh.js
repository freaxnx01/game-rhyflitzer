// #581: the „Seilbahn Sisslerfeld" as meshes -- built from cablecar.js's numbers (pure and node-tested; this file is
// not, the browser test is). A modern urban gondola: two plain concrete-and-glass station halls open at both ends along
// the line, slim steel masts with a cross-arm, the rope pair, the circulating scenery cabins and the one cabin that waits
// in the valley station with its doors open. No logo, no operator name. The board's face comes from game.js (its text
// is translated, game.js redraws it on a language change). Every mesh carries userData.role = 'cablecar'.
import * as THREE from 'three';
import { CABLECAR, ropeAt, scenicCabin, sheaveAt, valleySheaveAt } from './cablecar.js';

const COLOURS = { concrete: 0xc9c6bf, glass: 0x7f9fb0, steel: 0x8d949c, rope: 0x2b2f33, cabin: 0xeef1f4, band: 0x34495a, roof: 0x9aa0a8, door: 0x1d2a33 };

const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
function mesh(geo, mat) { const m = new THREE.Mesh(geo, mat); m.userData.role = 'cablecar'; return m; }
function boxAt(w, h, d, x, y, z, mat) { const m = mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); return m; }

// the line's heading and the sideways unit vector the two ropes are spread along (as scenicCabin's offset)
const lineAngle = (c) => Math.atan2(c.top.z - c.valley.z, c.top.x - c.valley.x);
const side = (c) => { const a = lineAngle(c); return [-Math.sin(a), Math.cos(a)]; };

// where each station hall stands: its open front `front` m past the support along the line, its centre `d/2` behind
// that. The valley hall's front is just south of the waiting cabin; the top hall swallows the arriving rope.
export function stationSpots(c = CABLECAR) {
  const a = lineAngle(c), f = [Math.cos(a), Math.sin(a)], d = c.station.d;
  const at = (s, front) => ({ x: s.x + f[0] * (d / 2 - front), z: s.z + f[1] * (d / 2 - front), front });
  return [at(c.valley, 2), at(c.top, 14)];
}

// one hall: floor slab, two glass side walls, the roof, four corner pillars. Its long side runs along the line.
function station(spot, base, c, mats) {
  const { w, d, h } = c.station, g = new THREE.Group();
  g.position.set(spot.x, base, spot.z); g.rotation.y = -(lineAngle(c) + Math.PI / 2);   // local -z = along the line
  g.add(boxAt(w, 0.4, d, 0, 0, 0, mats.concrete));
  for (const s of [-1, 1]) {
    g.add(boxAt(0.3, h - 1.2, d - 2, s * (w / 2 - 0.15), 0.4, 0, mats.glass));
    for (const e of [-1, 1]) g.add(boxAt(0.8, h, 0.8, s * (w / 2 - 0.4), 0, e * (d / 2 - 0.4), mats.concrete));
  }
  g.add(boxAt(w + 1.2, 0.8, d + 1.2, 0, h - 0.8, 0, mats.concrete));
  return g;
}

// a slim steel mast from the ground to just under the rope, and the cross-arm that carries both ropes
function mast(t, base, c, mats) {
  const g = new THREE.Group(), top = t.y - 0.6;
  const col = mesh(new THREE.CylinderGeometry(0.55, 1.1, top - base, 8), mats.steel);
  col.position.set(0, (top - base) / 2, 0); g.add(col);
  g.add(boxAt(c.rope.gauge + 2.4, 0.7, 1.2, 0, top - base - 0.2, 0, mats.steel));
  g.position.set(t.x, base, t.z); g.rotation.y = -(lineAngle(c) + Math.PI / 2);
  return g;
}

// a bull wheel, one per hall: a flat steel disc at the rope height, a dark rim ring so it reads as a wheel from afar,
// and a pillar down to the hall floor. The ropes end tangent on its rim -- sheaveAt in the top hall (#1684),
// valleySheaveAt in the valley hall, where they start (#1730). `s` is that wheel's { x, y, z, r }.
function sheave(s, base, mats) {
  const g = new THREE.Group();
  const disc = mesh(new THREE.CylinderGeometry(s.r, s.r, 0.5, 32), mats.steel);
  const rim = mesh(new THREE.TorusGeometry(s.r, 0.16, 8, 32), mats.rope);
  rim.rotation.x = Math.PI / 2;
  const pillar = mesh(new THREE.CylinderGeometry(0.5, 0.7, s.y - 0.25 - base, 8), mats.steel);
  pillar.position.y = -(s.y - base) / 2 - 0.125;
  g.add(disc, rim, pillar);
  g.position.set(s.x, s.y, s.z);
  return g;
}

// one rope as a thin tube along ropeAt, shifted sideways by `off`
function rope(c, off, mat) {
  const [sx, sz] = side(c), pts = [];
  for (let i = 0; i <= 240; i++) { const p = ropeAt(i / 240, c); pts.push(new THREE.Vector3(p.x + sx * off, p.y, p.z + sz * off)); }
  return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 480, 0.07, 5, false), mat);
}

// a large cabin (about 15 people): white body with a dark window band, a roof, and the hanger up to the rope.
// The group's origin is the rope's grip; the cabin floor hangs `hang` m below it. `open`: the boarding cabin's door.
function cabin(c, mats, open) {
  const { w, d, h, hang } = c.cabin, g = new THREE.Group();
  if (open) shell(c, mats, g);
  else {
    g.add(boxAt(w, h, d, 0, -hang, 0, mats.cabin));
    for (const s of [-1, 1]) g.add(boxAt(w + 0.04, h * 0.42, d * 0.86, 0, -hang + h * 0.45, s * 0.001, mats.band));
    g.add(boxAt(w + 0.04, h * 0.42, d + 0.04, 0, -hang + h * 0.45, 0, mats.band));
    g.add(boxAt(w * 0.9, 0.2, d * 0.9, 0, -hang + h, 0, mats.roof));
  }
  g.add(boxAt(0.18, hang - h - 0.2, 0.18, 0, -hang + h + 0.2, 0, mats.steel));
  if (open) {   // the doors stand open on the side facing back down the line: a dark doorway and the two leaves pushed aside
    const doors = [boxAt(w * 0.5, h * 0.82, 0.06, 0, -hang + 0.05, d / 2 + 0.03, mats.door), ...[-1, 1].map(s => boxAt(w * 0.26, h * 0.8, 0.06, s * w * 0.4, -hang + 0.06, d / 2 + 0.1, mats.cabin))];
    g.add(...doors); g.userData.doors = doors;
  }
  g.rotation.y = -(lineAngle(c) + Math.PI / 2);
  return g;
}

// #1685: the boarding cabin as a hollow shell of thin boxes, so every face has an inner side facing the rider.
// Floor slab, lower walls, glass panes (tagged userData.glass), corner posts and a roof slab; the hanger joins above.
function shell(c, mats, g) {
  const { w, d, h, hang } = c.cabin, t = 0.08, lower = 0.9, y0 = -hang;
  g.add(boxAt(w, 0.12, d, 0, y0 - 0.12, 0, mats.roof));                       // floor, top at y0
  for (const s of [-1, 1]) {
    g.add(boxAt(t, lower, d, s * (w / 2 - t / 2), y0, 0, mats.cabin));          // lower side walls
    g.add(boxAt(w, lower, t, 0, y0, s * (d / 2 - t / 2), mats.cabin));          // lower end walls (door wall too)
    const pane = boxAt(0.02, h - lower - 0.15, d - 0.2, s * (w / 2 - t / 2), y0 + lower, 0, mats.pane);
    const end = boxAt(w - 0.2, h - lower - 0.15, 0.02, 0, y0 + lower, s * (d / 2 - t / 2), mats.pane);
    pane.userData.glass = end.userData.glass = true;
    pane.renderOrder = end.renderOrder = c.glass.order;
    g.add(pane, end);
    for (const e of [-1, 1]) g.add(boxAt(0.1, h - 0.15, 0.1, s * (w / 2 - 0.05), y0, e * (d / 2 - 0.05), mats.cabin));   // corner posts
  }
  g.add(boxAt(w, 0.1, d, 0, y0 + h - 0.1, 0, mats.roof));                        // roof slab, below the hanger
}

// the whole cable car. ground(x, z) is the world's terrain height; boardFace the board's translated face material.
// Returns { group, stations, towers, sheave, valleySheave, cabins, boardCabin, doors, board, spots } -- spots are where
// the halls stand (for solids).
export function buildCableCar(ground, boardFace, c = CABLECAR) {
  const mats = {
    concrete: lambert(COLOURS.concrete), glass: lambert(COLOURS.band, { transparent: true, opacity: 0.25, side: THREE.DoubleSide }), steel: lambert(COLOURS.steel),
    rope: lambert(COLOURS.rope), cabin: lambert(COLOURS.cabin), band: lambert(COLOURS.band), roof: lambert(COLOURS.roof), door: lambert(COLOURS.door),
    // #1957/#2110: the boarding cabin's own panes -- clear and never writing depth, so the far-off river always sorts in front of them
    pane: lambert(c.glass.colour, { transparent: true, opacity: c.glass.opacity, depthWrite: false }),
  };
  const group = new THREE.Group(), spots = stationSpots(c);
  const stations = spots.map(s => station(s, ground(s.x, s.z), c, mats));
  const towers = c.towers.map(t => mast(t, ground(t.x, t.z), c, mats));
  const wheel = sheave(sheaveAt(c), ground(c.top.x, c.top.z), mats);
  const valleyWheel = sheave(valleySheaveAt(c), ground(c.valley.x, c.valley.z), mats);
  group.add(...stations, ...towers, wheel, valleyWheel, rope(c, c.rope.gauge / 2, mats.rope), rope(c, -c.rope.gauge / 2, mats.rope));
  const cabins = Array.from({ length: c.cabins }, () => cabin(c, mats, false));
  const boardCabin = cabin(c, mats, true), doors = boardCabin.userData.doors;   // doors: game.js hides them (closed) while the player rides
  group.add(...cabins, boardCabin);
  // the board at the valley hall's entrance, beside the path to the waiting cabin, its face looking down the line
  const [sx, sz] = side(c), a = lineAngle(c), bx = c.valley.x + sx * (c.station.w / 2 + 2.5) - Math.cos(a) * 5, bz = c.valley.z + sz * (c.station.w / 2 + 2.5) - Math.sin(a) * 5;
  const frame = lambert(COLOURS.steel), by = ground(bx, bz), board = new THREE.Group();
  const face = mesh(new THREE.BoxGeometry(6, 1.6, 0.12), [frame, frame, frame, frame, boardFace, frame]);
  face.position.y = 2.5; board.add(face);
  for (const s of [-2.6, 2.6]) { const p = mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.3, 6), frame); p.position.set(s, 1.65, 0); board.add(p); }
  board.position.set(bx, by, bz); board.rotation.y = -(a + Math.PI / 2); group.add(board);
  setCableCabins({ cabins, boardCabin }, 0, 0, c);
  return { group, stations, towers, sheave: wheel, valleySheave: valleyWheel, cabins, boardCabin, doors, board, spots };
}

// one frame: the scenery cabins circulate (scenicCabin), each yawed to its own heading so it turns with the wheel at
// either end (#1730); the boarding cabin sits at t on the up rope. A scenery cabin that would overlap the boarding one
// is hidden, so the player's cabin reads as one of the loop's.
export function setCableCabins(handle, time, t, c = CABLECAR) {
  const [sx, sz] = side(c), p = ropeAt(t, c), off = c.rope.gauge / 2;
  handle.boardCabin.position.set(p.x + sx * off, p.y, p.z + sz * off);
  const bp = handle.boardCabin.position;
  handle.cabins.forEach((m, i) => {
    const q = scenicCabin(i, time, c);
    m.position.set(q.x, q.y, q.z);
    m.rotation.y = -(q.th + Math.PI / 2);
    m.visible = Math.hypot(q.x - bp.x, q.z - bp.z, q.y - bp.y) > c.cabin.d * 2;
  });
}
