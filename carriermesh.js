// #2140: the Rhine aircraft carrier as meshes -- an Essex-class look built from carrier.js's numbers (which are pure and
// unit-tested; this file is not): the grey hull with a pointed bow and a transom stern, the wooden flight deck in weathered
// Douglas-fir planks with the white landing-area lines and the yellow catapult track, the island and funnel on the
// starboard side, four arrestor wires across the aft deck and two or three parked Venoms in naval grey forward beside
// the island. One vertex-coloured merged mesh for the ship, one mesh per wire (game.js stretches a caught one), and the
// parked jets reuse buildVenomJet (venommesh.js). Verified by the browser test (tests/test_carrier.py).
//
// In the ship's own frame: +x to the bow (along - len / 2), y the world height, +z to starboard (cross); the group's
// origin is the deck frame's centre at y = 0, so world y is read straight off the geometry.
import * as THREE from 'three';
import { CARRIER, deckY } from './carrier.js';
import { box, painted, merged, slab } from './planemesh.js';
import { buildVenomJet } from './venommesh.js';

const HULL = { grey: 0x8d969e, dark: 0x474d54, draught: 8.5, beam: 28, bow: 34, stern: 14, transom: 16, deckThick: 1.6, gallery: 4 };   // the gallery deck's grey band under the flight deck
const DECK = { wood: [0xb8a07a, 0xad9670, 0xc2ab84], white: 0xeeeeea, yellow: 0xe0b83a, plank: 3, mark: 0.06, markW: 0.5 };   // mark = how far a line stands off the planks
const ISLAND = { base: 13, bridge: { len: 30, w: 8, back: 4 }, funnel: { len: 9, w: 5 }, sponson: 5 };   // heights over the deck and footprints inside carrierBoxes' island box
const WIRE = { r: 0.12, over: 0.15, colour: 0x2a2d30 };
const NAVAL_GREY = 0x6f7b85;   // the parked jets: a Sea Venom's extra dark sea grey

// an x-range box whose end at tipX (x0 or x1) is pulled in to the width tip (a bow or a stern): the planemesh deck() idea on the hull
function taper(x0, x1, y0, y1, w, tip, tipX) {
  const g = box(x0, x1, y0, y1, w), p = g.attributes.position, mid = (x0 + x1) / 2;
  for (let i = 0; i < p.count; i++) if ((p.getX(i) > mid) === (tipX > mid)) p.setZ(i, Math.sign(p.getZ(i)) * tip / 2);
  g.computeVertexNormals();
  return g;
}

function hullParts(c, water, dy) {
  const x0 = -c.len / 2, x1 = c.len / 2, bottom = water - HULL.draught, top = dy - HULL.deckThick, parts = [];
  parts.push(painted(box(x0 + HULL.stern, x1 - HULL.bow, bottom, top, HULL.beam), HULL.grey));
  parts.push(painted(taper(x1 - HULL.bow, x1 - 1, bottom, top, HULL.beam, 2, x1 - 1), HULL.grey));              // the pointed bow
  parts.push(painted(taper(x0, x0 + HULL.stern, bottom, top, HULL.beam, HULL.transom, x0), HULL.grey));        // the transom stern
  parts.push(painted(box(x0 + 2, x1 - 6, top - HULL.gallery, top, c.deckW - 2), HULL.dark));              // the gallery deck under the overhang
  return parts;
}

// the flight deck: fore-aft plank strips in three weathered tints, the full len x deckW of carrierBoxes
function deckParts(c, dy) {
  const x0 = -c.len / 2, x1 = c.len / 2, n = Math.ceil(c.deckW / DECK.plank), parts = [];
  for (let i = 0; i < n; i++) {
    const z0 = -c.deckW / 2 + i * DECK.plank, z1 = Math.min(z0 + DECK.plank, c.deckW / 2);
    parts.push(painted(slab({ x0, x1, y0: dy - HULL.deckThick, y1: dy, z0, z1 }), DECK.wood[i % 3]));
  }
  return parts;
}

// the painted lines: a mark of length l along the deck at (along, cross), or a band across it
const along = (c, a) => a - c.len / 2;
function mark(c, dy, a0, a1, cross, hex, w = DECK.markW) {
  return painted(slab({ x0: along(c, a0), x1: along(c, a1), y0: dy, y1: dy + DECK.mark, z0: cross - w / 2, z1: cross + w / 2 }), hex);
}
function markParts(c, dy) {
  const parts = [], landEnd = c.wires[c.wires.length - 1] + 54, catEnd = c.cat.along + c.cat.stroke;
  for (let a = 6; a < landEnd; a += 10) parts.push(mark(c, dy, a, a + 6, 0, DECK.white));                     // the dashed centreline of the landing area
  for (const s of [-1, 1]) parts.push(mark(c, dy, 4, landEnd, s * c.wireHalf, DECK.white));                   // its edge lines
  parts.push(mark(c, dy, 2, 4, 0, DECK.white, c.wireHalf * 2));                                               // the stern ramp band
  for (const w of c.wires) parts.push(mark(c, dy, w - 0.4, w + 0.4, 0, DECK.white, c.wireHalf * 2 + 2));      // a stripe under each wire
  parts.push(mark(c, dy, c.cat.along - 4, catEnd + 2, c.cat.cross, DECK.yellow, 0.4));                        // the catapult track
  for (const s of [-1, 1]) parts.push(mark(c, dy, c.cat.along - 4, catEnd + 2, c.cat.cross + s * 2.2, DECK.yellow, 0.3));
  parts.push(mark(c, dy, c.len - 3, c.len - 1, 0, DECK.yellow, c.deckW - 2));                                 // the bow edge
  return parts;
}

// the island: its base fills carrierBoxes' island box footprint, the bridge and funnel step up inside it to its top
function islandParts(c, dy) {
  const I = c.island, x = along(c, I.along), z = I.cross, parts = [];
  parts.push(painted(slab({ x0: x - I.hl, x1: x + I.hl, y0: dy, y1: dy + ISLAND.base, z0: z - I.hw, z1: z + I.hw }), HULL.grey));
  const B = ISLAND.bridge, bx = x + I.hl - B.back - B.len / 2;
  parts.push(painted(slab({ x0: bx - B.len / 2, x1: bx + B.len / 2, y0: dy + ISLAND.base, y1: dy + I.h, z0: z - B.w / 2, z1: z + B.w / 2 }), HULL.grey));
  const F = ISLAND.funnel, fx = bx - B.len / 2 - F.len / 2 - 1;
  parts.push(painted(slab({ x0: fx - F.len / 2, x1: fx + F.len / 2, y0: dy + ISLAND.base, y1: dy + I.h - 1, z0: z - F.w / 2, z1: z + F.w / 2 }), HULL.dark));
  parts.push(painted(slab({ x0: x - I.hl, x1: x + I.hl, y0: dy - ISLAND.sponson, y1: dy - HULL.deckThick, z0: c.deckW / 2 - 1, z1: z + I.hw }), HULL.grey));   // the sponson carrying the island's overhang
  return parts;
}

function wireMesh(c, dy, i, material) {
  const g = new THREE.CylinderGeometry(WIRE.r, WIRE.r, c.wireHalf * 2, 6);
  g.rotateX(Math.PI / 2);   // along z, across the deck
  const m = new THREE.Mesh(g, material);
  m.name = `carrier-wire-${i}`;
  m.position.set(along(c, c.wires[i]), dy + WIRE.over, 0);
  return m;
}

// a parked Venom: the flying twin in naval grey, no decals, no flame, gear down, its wheels on the deck
function parkedVenom(c, dy, p, i) {
  const jet = buildVenomJet(), grey = new THREE.MeshLambertMaterial({ color: NAVAL_GREY, side: THREE.DoubleSide });
  jet.name = `carrier-parked-${i}`;
  jet.traverse((o) => {
    if (o.name === 'venomjet-body' || o.name === 'venomjet-gear') o.material = grey;
    if (o.name === 'venomjet-paint' || o.name === 'jetflame') o.visible = false;
  });
  jet.position.set(along(c, p.along), dy, p.cross);
  jet.rotation.y = (i % 2 ? -1 : 1) * 0.35;   // nosed a little to port or starboard, as a parked row stands
  jet.visible = true;
  return jet;
}

export function buildCarrier(water = CARRIER.water, c = CARRIER) {
  const dy = deckY(water, c), group = new THREE.Group();
  group.name = 'carrier';
  group.position.set(c.x, 0, c.z);
  group.rotation.y = -c.th;
  const planks = deckParts(c, dy), deckTop = Math.max(...planks.map((g) => { g.computeBoundingBox(); return g.boundingBox.max.y; }));
  const ship = new THREE.Mesh(merged([...hullParts(c, water, dy), ...planks, ...markParts(c, dy), ...islandParts(c, dy)]),
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  ship.name = 'carrier-ship';
  ship.castShadow = true;
  const wireMaterial = new THREE.MeshLambertMaterial({ color: WIRE.colour });
  const wires = c.wires.map((_, i) => wireMesh(c, dy, i, wireMaterial));
  const parked = c.parked.map((p, i) => parkedVenom(c, dy, p, i));
  group.add(ship, ...wires, ...parked);
  group.userData.wires = wires;
  group.userData.parked = parked;
  group.userData.deckTop = deckTop;   // the planks' top, read off the geometry, in the group's frame (= world y, the group sits at y 0)
  group.visible = false;
  return group;
}
