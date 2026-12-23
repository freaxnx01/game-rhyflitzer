// #2132: the Venom J-1648's drawn cockpit -- what the seat view puts around the eye in place of the hidden airframe
// (venommesh.js hides body and paint, planemesh.js showCockpit). The numbers are pure and node-tested in jetcockpit.js;
// this file only turns them into geometry, with planemesh.js's own helpers, so the dials, the decks and the frame bars
// are the Super Cub's pieces in the jet's shapes.
//
// #2594: seven draw calls, the same mechanism as the Cub's cabin: one vertex-coloured opaque mesh (panel with its four
// dials, glareshield and hood, the gunsight's housing, the nose deck, the wing tops, the seat, the consoles and the
// floor), one tinted glass mesh for the bubble canopy with its slim windscreen frame and the gunsight's reflector, the
// sight's own unlit reticle, and the four needles the game turns each step (tickCockpit). The canopy's light tint and
// the reflector's heavier one are two opacities in the one glass mesh: the alpha rides in the vertex colours.
//
// The repo has no photo or drawing of this cockpit and the restaurant's own photos may not be copied (the 2026-12-19
// spec's A5), so this is a stylised single-seat Venom cockpit -- reflector gunsight, dark panel, bubble canopy --
// scaled to the exterior canopy venom.js measured (x 2.3, 1.7 long, 0.75 wide, 0.5 high).
// Spec: docs/superpowers/specs/2026-12-24-venom-bubble-canopy-design.md (#2594; the cabin's own numbers and dials:
// docs/superpowers/specs/2026-12-19-venom-cockpit-design.md, #2132)
import * as THREE from 'three';
import { VENOM } from './venom.js';
import { JET_EYE } from './jet.js';
import { JET_GAUGE, cockpitAt } from './jetcockpit.js';
import { box, bar, slab, deck, disc, merged, painted, gaugeFace, needle } from './planemesh.js';

const RAD = Math.PI / 180;
// the cabin's own colours; the airframe grey, the red of the airspeed dial's redline and the canopy tint come from
// venom.js, so the drawn cockpit and the jet it sits in are painted out of the same pot
const PAINT = { panel: 0x2b2d2a, dark: 0x15161a, console: 0x33362f, seat: 0x2a2c28, glass: 0x9fc3d6, reflector: 0x9fe0b0, reticle: 0xffd98a };

// a wing-top slab whose outboard end is carried back along -x -- the real wing's sweep (venom.js: the leading edge goes
// back 1.5 m over the 5.85 m half span), so a look sideways sees a swept wing and not a rectangular shelf
function swept({ sweep, ...part }) {
  const g = slab(part), p = g.attributes.position, far = Math.max(Math.abs(part.z0), Math.abs(part.z1));
  for (let i = 0; i < p.count; i++) if (Math.abs(Math.abs(p.getZ(i)) - far) < 1e-6) p.setX(i, p.getX(i) - sweep);
  g.computeVertexNormals();
  return g;
}
// one flat pane from its four corners, two triangles wound the same way round; the material draws both sides
function pane(corners) {
  const [a, b, c, d] = corners, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals();
  return g;
}
// #2594: a geometry's tint with its own alpha: like painted, but the colour attribute carries the alpha as a fourth
// value, which three.js reads on a transparent material with vertex colours -- so the one glass mesh draws both the
// canopy's light tint and the reflector's heavier one
function tinted(geo, hex, alpha) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { a[i * 4] = c.r; a[i * 4 + 1] = c.g; a[i * 4 + 2] = c.b; a[i * 4 + 3] = alpha; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 4));
  return geo;
}
// the windscreen pane: a flat fan over the frame ring, which lies in one plane, from its first point (the port foot)
function windscreen(ring) {
  const g = new THREE.BufferGeometry(), idx = [];
  for (let i = 1; i < ring.length - 1; i++) idx.push(0, i, i + 1);
  g.setAttribute('position', new THREE.Float32BufferAttribute(ring.flat(), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// the bubble canopy: the rings lofted into one surface, the rings' points as shared vertices and two triangles per
// cell. It must be indexed while the normals are computed or every triangle keeps its own and the bubble shows facets;
// merged() un-indexes it afterwards and keeps the normals
function bubble(rings) {
  const g = new THREE.BufferGeometry(), idx = [];
  for (let k = 1; k < rings.length; k++) for (let i = 1; i < rings[k].length; i++) {
    const a = (k - 1) * rings[k].length + i - 1, b = a + 1, c = a + rings[k].length, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(rings.flat(2), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// the gunsight's reflector: a flat pane leaning back towards the pilot by `tilt` degrees about its own centre
function reflector({ at: [x, y, z], h, w, tilt }) {
  const lean = Math.sin(tilt * RAD) * h / 2, rise = Math.cos(tilt * RAD) * h / 2;
  return [[x + lean, y - rise, z - w / 2], [x - lean, y + rise, z - w / 2], [x - lean, y + rise, z + w / 2], [x + lean, y - rise, z + w / 2]];
}
// the airspeed dial's last tenth (900..1000 km/h on the jet's scale) marked in red on the chapter ring: short tangential
// blocks between the two needle angles that span it, placed the way gaugeFace places its ticks
function redline(g, hex) {
  const from = -JET_GAUGE.sweep / 2 + JET_GAUGE.sweep * 0.9, to = JET_GAUGE.sweep / 2, blocks = [];
  for (let k = 0; k <= 4; k++) {
    const b = box(-0.002, 0.002, g.r - 0.014, g.r - 0.004, 0.014);
    b.rotateX((from + (to - from) * k / 4) * RAD); b.translate(g.x - 0.008, g.y, g.z);
    blocks.push(painted(b, hex));
  }
  return blocks;
}

// the opaque cabin, one vertex-coloured geometry: the dark panel with its four dials and the airspeed redline, the black
// glareshield with the anti-glare hood on its front edge, the gunsight's housing, the low nose deck out to the pod's
// nose, the two swept wing tops, the slim windscreen hoop and the sill bars along the glass's foot, and the seat,
// consoles, walls and floor a look around finds
function cabin(c, colours) {
  const { panel, glare, hood, sight, noseDeck, wingTops, walls, consoles, seat, headrest, floor, gauges, canopy, barR } = c;
  const airspeed = gauges.find(g => g.k === 'airspeed');
  // #2594: the frame is one hoop round the windscreen (a bar between each two neighbouring points of the first ring)
  // and the sill on each side (a bar between the feet of each two neighbouring rings) -- nothing else above the sill
  const frame = [];
  for (let i = 1; i < canopy.rings[0].length; i++) frame.push([canopy.rings[0][i - 1], canopy.rings[0][i]]);
  for (let k = 1; k < canopy.rings.length; k++) for (const j of [0, canopy.rings[k].length - 1]) {
    frame.push([canopy.rings[k - 1][j], canopy.rings[k][j]]);
  }
  return merged([
    painted(box(panel.x0, panel.x1, panel.y0, panel.y1, panel.w), PAINT.panel),
    painted(box(glare.x0, glare.x1, glare.y0, glare.y1, glare.w), PAINT.dark),
    painted(box(hood.x0, hood.x1, hood.y0, hood.y1, hood.w), PAINT.dark),
    painted(box(sight.housing.x0, sight.housing.x1, sight.housing.y0, sight.housing.y1, sight.housing.w), PAINT.dark),
    painted(deck(noseDeck), colours.body),
    ...wingTops.map(w => painted(swept(w), colours.body)),
    ...walls.map(w => painted(slab(w), PAINT.panel)),
    ...consoles.map(w => painted(slab(w), PAINT.console)),
    painted(box(seat.x0, seat.x1, seat.y0, seat.y1, seat.w), PAINT.seat),
    painted(box(headrest.x0, headrest.x1, headrest.y0, headrest.y1, headrest.w), PAINT.dark),
    painted(box(floor.x0, floor.x1, floor.y0, floor.y1, floor.w), PAINT.dark),
    ...gauges.flatMap(gaugeFace),
    ...redline(airspeed, colours.red),
    ...frame.map(([a, b]) => painted(bar(a, b, barR), colours.body)),
  ]);
}
// every pane in one mesh: the bubble canopy with its windscreen in the light canopy tint, and the gunsight's reflector
// in its own green -- the two opacities ride in the vertex colours (#2594). They are what the horizon is seen through,
// so none of them writes depth.
function panes(c) {
  return merged([
    tinted(windscreen(c.canopy.rings[0]), PAINT.glass, 0.08),
    tinted(bubble(c.canopy.rings), PAINT.glass, 0.08),
    tinted(pane(reflector(c.sight.glass)), PAINT.reflector, 0.22),
  ]);
}
// the ring and dot the gunsight throws onto its reflector -- unlit, so it reads as projected light and not as metal
function reticle({ at: [x, y, z], r }) {
  const ring = new THREE.TorusGeometry(r, 0.004, 6, 24);
  ring.rotateY(Math.PI / 2);
  ring.translate(x, y, z);
  const m = new THREE.Mesh(merged([ring, disc(x - 0.003, x + 0.003, 0.007, y, z)]),
    new THREE.MeshBasicMaterial({ color: PAINT.reticle, transparent: true, opacity: 0.85, depthWrite: false }));
  m.renderOrder = 1;   // after the reflector it lies on, whichever of the two the transparent sort puts first
  return m;
}

// the cockpit the Venom's seat view shows, and the four needles the game turns (tickCockpit, planemesh.js)
export function buildJetCockpit(cfg = VENOM) {
  const c = cockpitAt(JET_EYE), group = new THREE.Group();
  group.name = 'venomjet-cabin';
  const needles = Object.fromEntries(c.gauges.map(gauge => [gauge.k, needle(gauge)]));
  const shell = new THREE.Mesh(cabin(c, cfg.colours), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  shell.name = 'venomjet-cabin-shell';
  const glass = new THREE.Mesh(panes(c), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, roughness: 0.15 }));   // #2594: the alphas live in the vertex colours now
  glass.name = 'venomjet-cabin-glass';
  group.add(shell, glass, reticle(c.sight.reticle), ...Object.values(needles));
  return { group, needles };
}
