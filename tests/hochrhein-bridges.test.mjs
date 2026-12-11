// #1810: the Hochrhein's bridge registry (#1802) -- the OSM decks and their broad-phase grid, the hand-traced hero
// bridges where there is no layout, and the hit test over them including the pontoon and the future crossings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBridges } from '../hochrhein-bridges.js';
import { gridAddSegment } from '../world.js';
import { deckFromWire } from '../pontoon.js';

const off = { eraOn: () => false, futureOn: () => false, futureDecks: () => [], pontoonDecks: () => [] };
// an east-west hand bridge, 100 m long, 8 m wide, deck 7 m over its banks -- the Fridolinsbrücke's shape
const handBridge = () => ({ n: 'Testbrücke', a: [0, 0], b: [100, 0], hw: 4, deck: 7, ramp: 40, kind: 'stone' });
// an east-west OSM deck, 100 m long, 8 m wide, lying 10 m up; `over` carries the piece's flags (modern, approach …)
const osmDeck = (over = {}) => ({ r: { n: 'Testdeck', w: 8, pts: [[0, 0], [100, 0]] }, len: 100, hw: 4, kind: 'generic', h0: 10, h1: 10, ...over });
// the registry a world build would leave behind: every piece in `osm` is also in the grid, as the build loop puts it
function withDecks(deps, ...decks) {
  const bridges = createBridges({ hasLayout: true, hand: [], ...off, ...deps });
  for (const b of decks) { bridges.osm.push(b); for (let i = 0; i < b.r.pts.length - 1; i++) gridAddSegment(bridges.grid, ...b.r.pts[i], ...b.r.pts[i + 1], b.hw * 2, b); }
  return bridges;
}

test('createBridges: a hand bridge holds a point on its deck and 2 m past its ends', () => {
  const bridges = createBridges({ hasLayout: false, hand: [handBridge()], ...off });
  const hit = bridges.onBridge(50, 1);
  assert.ok(hit); assert.equal(hit.b, bridges.hand[0]); assert.ok(Math.abs(hit.t - 50) < 1e-9);
  assert.equal(bridges.onBridge(50, 5), null);          // 5 m off the axis, hw 4
  assert.ok(bridges.onBridge(-2, 0));                   // #78: the hand bridges keep their 2 m run-off at both ends
  assert.equal(bridges.onBridge(-2.5, 0), null);
  assert.ok(bridges.onBridge(102, 0));
  assert.equal(bridges.onBridge(102.5, 0), null);
});

test('createBridges: the hand bridges get their length, axis and rotation', () => {
  const bridges = createBridges({ hasLayout: false, hand: [{ ...handBridge(), a: [0, 0], b: [0, 100] }], ...off });
  const b = bridges.hand[0];
  assert.equal(b.len, 100); assert.equal(b.ux, 0); assert.equal(b.uz, 1); assert.equal(b.rot, Math.PI / 2);
  assert.equal(bridges.bridgeLocal(b, 3, 20)[0], 20);                 // t along the axis
  assert.equal(bridges.bridgeLocal(b, 3, 20)[1], -3);                 // s to its right
  assert.equal(bridges.bridgeProfile(b, 50), 7);                      // past both 40 m ramps: the full deck
  assert.equal(bridges.bridgeProfile(b, 10), 7 * 10 / 40);            // climbing the near ramp
  assert.equal(bridges.bridgeProfile(b, 90), 7 * 10 / 40);            // down the far one
});

test('createBridges: an OSM deck only counts from 1.5 m below its surface', () => {
  const bridges = withDecks({}, osmDeck());
  const hit = bridges.onBridge(50, 0, 9);                             // the deck surface is 10.3 m, so 8.8 m is the floor
  assert.ok(hit); assert.equal(hit.osm, true); assert.equal(hit.b, bridges.osm[0]);
  assert.equal(bridges.onBridge(50, 0, 8), null);                     // a car on the road underneath keeps its road
  assert.ok(bridges.onBridge(50, 0));                                 // placement code passes no y
});

test('createBridges: a modern deck vanishes while the era is on, live', () => {
  let era = false;
  const bridges = withDecks({ eraOn: () => era }, osmDeck({ modern: true }));
  assert.ok(bridges.onBridge(50, 0));
  era = true;
  assert.equal(bridges.onBridge(50, 0), null);                        // #530: not there in 1952
  era = false;
  assert.ok(bridges.onBridge(50, 0));
});

test('createBridges: a pontoon deck wins over everything', () => {
  // a 100 m deck laid north from the origin, its roadway 5 m up, fully built
  const deck = deckFromWire({ a: [0, 0], b: [0, 100], h: [5, 5, 5], r: [10, 10], built: 1, dir: 1 });
  const under = osmDeck({ r: { n: 'Unterführung', w: 8, pts: [[0, 0], [0, 100]] }, h0: 5, h1: 5 });
  assert.equal(withDecks({}, under).onBridge(0, 50).osm, true);       // without the pontoon the OSM deck answers
  const hit = withDecks({ pontoonDecks: () => [deck] }, under).onBridge(0, 50);
  assert.equal(hit.pontoon, true); assert.equal(hit.b, deck); assert.equal(hit.osm, undefined);
});

test('createBridges: future decks count only while the future is on', () => {
  let future = false;
  const deck = deckFromWire({ a: [0, 0], b: [0, 100], h: [5, 5, 5], r: [10, 10], built: 1, dir: 1 });
  const bridges = createBridges({ hasLayout: true, hand: [], ...off, futureOn: () => future, futureDecks: () => [deck] });
  assert.equal(bridges.onBridge(0, 50), null);                        // #1686: today's world never sees them
  future = true;
  const hit = bridges.onBridge(0, 50);
  assert.equal(hit.future, true); assert.equal(hit.pontoon, true); assert.equal(hit.b, deck);
});

test('createBridges: without a layout the OSM registries stay empty and the grid answers nothing', () => {
  const bridges = createBridges({ hasLayout: false, hand: [handBridge()], ...off });
  assert.deepEqual(bridges.osm, []);
  assert.deepEqual(bridges.railDecks, []);
  assert.equal(bridges.grid.m.size, 0);
});
