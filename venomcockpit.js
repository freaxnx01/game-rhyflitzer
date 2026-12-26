// #2132: the Venom J-1648's drawn cockpit -- what the seat view puts around the eye in place of the hidden airframe
// (venommesh.js hides body and paint, planemesh.js showCockpit). The numbers are pure and node-tested in jetcockpit.js;
// this file only turns them into geometry, with planemesh.js's own helpers, so the dials, the decks and the frame bars
// are the Super Cub's pieces in the jet's shapes.
//
// Seven draw calls, the same mechanism as the Cub's cabin: one vertex-coloured opaque mesh (panel with its four dials,
// glareshield and hood, the gunsight's housing, the nose deck, the wing tops, the seat, the consoles and the floor), one
// tinted glass mesh for all the glass (the raked windscreen and the bubble behind it in one loft, and the gunsight's
// reflector), the sight's own unlit reticle, and the four needles the game turns each step (tickCockpit).
//
// A5: the repo has no photo or drawing of this cockpit and the restaurant's own photos may not be copied, so this is a
// stylised single-seat Venom cockpit -- reflector gunsight, one raked windscreen in a slim frame, dark panel, one clear
// bubble canopy (#2594: no bow, rails or rear arch, which read as an attack helicopter's frame from the seat) -- scaled
// to the exterior canopy venom.js measured (x 2.3, 1.7 long, 0.75 wide, 0.5 high).
// Spec: docs/superpowers/specs/2026-12-19-venom-cockpit-design.md
import * as THREE from 'three';
import { VENOM } from './venom.js';
import { JET_EYE } from './jet.js';
import { JET_GAUGE, cockpitAt, hoopPoint } from './jetcockpit.js';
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
function pane(corners, hex) {
  const [a, b, c, d] = corners, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals();
  return painted(g, hex);
}
// #2594: a surface lofted through `rows` of equally many points -- a quad, two triangles, between each point and its
// neighbours in the next row. Indexed, so the normals average across the rows and the glass shades as one curve.
function loft(rows, hex) {
  const n = rows[0].length, g = new THREE.BufferGeometry(), index = [];
  g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  for (let r = 0; r + 1 < rows.length; r++) for (let k = 0; k + 1 < n; k++) {
    const a = r * n + k, b = a + n;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  g.setIndex(index);
  g.computeVertexNormals();
  return painted(g, hex);
}
// the windscreen and the bubble as one loft: the straight foot line on the hood, then every hoop of the canopy nose to
// tail, each walked with the same GLASS_STEPS points so the rows pair up
const GLASS_STEPS = 16;
function glassRows({ screen, canopy }) {
  const steps = Array.from({ length: GLASS_STEPS + 1 }, (_, k) => k / GLASS_STEPS);
  const [l, r] = screen.foot, foot = steps.map(t => [l[0] + (r[0] - l[0]) * t, l[1] + (r[1] - l[1]) * t, l[2] + (r[2] - l[2]) * t]);
  return [foot, ...canopy.map(h => steps.map(t => hoopPoint(h, t)))];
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
// nose, the two swept wing tops, the windscreen's slim frame (two posts and the arch between them), and the seat,
// consoles, walls and floor a look around finds
function cabin(c, colours) {
  const { panel, glare, hood, sight, noseDeck, wingTops, walls, consoles, seat, headrest, floor, gauges, posts, arch, barR } = c;
  const archBars = arch.slice(1).map((p, i) => [arch[i], p]);
  const airspeed = gauges.find(g => g.k === 'airspeed');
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
    painted(box(headrest.x0, headrest.x1, headrest.y0, headrest.y1, headrest.w), PAINT.seat),   // #2594: the seat's own colour, not the glareshield black
    painted(box(floor.x0, floor.x1, floor.y0, floor.y1, floor.w), PAINT.dark),
    ...gauges.flatMap(gaugeFace),
    ...redline(airspeed, colours.red),
    ...[...posts, ...archBars].map(([a, b]) => painted(bar(a, b, barR), colours.body)),
  ]);
}
// all the glass in one mesh: the raked windscreen running on into the bubble in the canopy tint, and the gunsight's
// reflector in its own green. They are what the horizon is seen through, so none of them writes depth.
function panes(c) {
  return merged([
    loft(glassRows(c), PAINT.glass),
    pane(reflector(c.sight.glass), PAINT.reflector),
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
// #2691: `cabinAt` is the cabin's numbers around the aircraft's own eye (the Hunter passes its own), `cfg` its colours
export function buildJetCockpit(cfg = VENOM, cabinAt = cockpitAt(JET_EYE)) {
  const c = cabinAt, group = new THREE.Group();
  group.name = 'venomjet-cabin';
  const needles = Object.fromEntries(c.gauges.map(gauge => [gauge.k, needle(gauge)]));
  const shell = new THREE.Mesh(cabin(c, cfg.colours), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  shell.name = 'venomjet-cabin-shell';
  const glass = new THREE.Mesh(panes(c), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, roughness: 0.15 }));
  glass.name = 'venomjet-cabin-glass';
  group.add(shell, glass, reticle(c.sight.reticle), ...Object.values(needles));
  return { group, needles };
}
