// #1790: the Altstetten station ramp and the Europabrücke decks in the committed Zürich tiles. The tester saw the station's ramp
// ending in the air in front of a building, barrier pieces standing in the Europabrücke carriageways and parapets doubled along
// its sidewalks. Measured on the baked decks themselves and the tiles' own heights, as the page loads them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bridgeSurfaceAt, nearestOnPolyline, cutPolyline } from '../world.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { tileOf, tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { bridgeBuffers } from '../poc/webgpu-zuerich/js/zuerich-bridge-mesh.js';

const dataFile = (name) => new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url);
const frame = JSON.parse(fs.readFileSync(dataFile('index.json')));
const pieces = Object.keys(frame.tiles)
  .flatMap((id) => JSON.parse(fs.readFileSync(dataFile(`tiles/${id}.json`))).bridges.pieces);

function pieceOf(roadId) {
  const found = pieces.filter((piece) => piece.road.id === roadId);
  assert.equal(found.length, 1, `${found.length} baked decks of road ${roadId}`);
  return found[0];
}

// The height of the tile a point lies in, that tile's .zth read once (the tiles share their edge lines).
const terrains = new Map();
function terrainAt(x, z) {
  const tile = tileOf(x, z, frame.tile);
  assert.ok(tile, `(${x}, ${z}) lies outside the frame`);
  const id = tileId(tile.i, tile.j);
  if (!terrains.has(id)) terrains.set(id, parseZth(fs.readFileSync(dataFile(`tiles/${id}.zth`))));
  return heightAt(terrains.get(id), x, z);
}

const endOf = (piece, endIndex) => ({
  at: endIndex === 0 ? piece.pts[0] : piece.pts[piece.pts.length - 1],
  y: endIndex === 0 ? piece.prof[0][1] : piece.prof[piece.prof.length - 1][1]
});

// The station ramp 1284235041 (whose OSM way stops 34 m before the swissTLM3D structure does) and the two Europabrücke north
// ramps, each hanging 3.1 to 3.4 m over the road that goes on from it.
const OPEN_ENDS = [[1284235041, 0], [30442422, 1], [157976727, 0]];
const END_SLACK = 0.3;   // m: RUN_SLACK, how close to the ground a run onto the bank ends

test('altstettenAndEuropabrueckeEnds_inTheCommittedTiles_reachTheTerrain', () => {
  for (const [roadId, endIndex] of OPEN_ENDS) {
    const { at, y } = endOf(pieceOf(roadId), endIndex);
    const ground = terrainAt(...at);
    assert.ok(Math.abs(y - ground) <= END_SLACK,
      `${roadId}:${endIndex} at ${at.map((v) => v.toFixed(1))}: deck ${y.toFixed(2)} m, terrain ${ground.toFixed(2)} m`);
  }
});

// The Würzgrabenstrasse / Hönggerrampe junction north of the Europabrücke, where 160 m of drawn road parapet used to stand in
// another deck's carriageway. The walls were always left open there; the mesh now draws the parapets over the walls alone.
const BOX = { x0: -3900, x1: -3650, z0: -2450, z1: -2000 };
const INSIDE = 1.0;       // m a wall may reach into another road deck before it stands in its carriageway
const SAME_LEVEL = 1.0;   // m: wall and deck count as being at the same height within this

const inBox = (x, z) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;
const ringCentre = (ring) => [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length);

const boxDecks = () => pieces.filter((piece) => !piece.foot && piece.pts.some(([x, z]) => inBox(x, z)));

// How far a point at height `y` stands inside another road deck's carriageway at its own height, over every deck but `piece`.
function insideAnotherDeck(decks, piece, x, z, y) {
  let deepest = null;
  for (const deck of decks) {
    if (deck === piece) continue;
    const near = nearestOnPolyline(deck.pts, x, z);
    const inside = deck.hw - near.d;
    if (inside < INSIDE || near.t < deck.runs[0] || near.t > deck.runs[1]) continue;
    if (Math.abs(y - bridgeSurfaceAt(deck, near.t)) >= SAME_LEVEL) continue;
    if (!deepest || inside > deepest.inside) deepest = { inside, deck };
  }
  return deepest;
}

test('europabrueckeWalls_inTheCommittedTiles_standInNoCarriageway', () => {
  const decks = boxDecks();
  assert.ok(decks.length >= 5, `${decks.length} road decks in the box`);
  const offenders = [];
  let checked = 0;
  for (const piece of pieces) {
    for (const wall of piece.walls) {
      const [x, z] = ringCentre(wall.ring);
      if (!inBox(x, z)) continue;
      checked++;
      const found = insideAnotherDeck(decks, piece, x, z, wall.y);
      if (found) offenders.push(`${piece.road.id} at ${x.toFixed(1)}/${z.toFixed(1)} stands ${found.inside.toFixed(1)} m inside ${found.deck.road.id}`);
    }
  }
  assert.ok(checked > 100, `${checked} walls in the box`);
  assert.deepEqual(offenders, []);
});

// What the mesh draws there: the collision walls were always left open where a carriageway meets the deck, the drawn parapets
// were not -- 160 m of them stood in another deck's carriageway, which is what the tester saw as stray barrier pieces.
test('europabrueckeParapets_inTheCommittedTiles_areDrawnInNoCarriageway', () => {
  const decks = boxDecks();
  const offenders = [];
  let drawn = 0;
  for (const piece of decks) {
    const { stone } = bridgeBuffers([piece], [], terrainAt);
    for (let i = 0; i < stone.positions.length; i += 3) {
      const [x, y, z] = stone.positions.slice(i, i + 3);
      if (!inBox(x, z)) continue;
      drawn++;
      const found = insideAnotherDeck(decks, piece, x, z, y);
      if (found) offenders.push(`${piece.road.id} at ${x.toFixed(1)}/${z.toFixed(1)} stands ${found.inside.toFixed(1)} m inside ${found.deck.road.id}`);
    }
  }
  assert.ok(drawn > 100, `${drawn} drawn parapet corners in the box`);
  assert.deepEqual([...new Set(offenders)], []);
});

// The Europabrücke sidewalks, which OSM draws as footway pieces of their own without a swissTLM3D profile: run linear between
// their ends, 601078970 lay 3.3 to 6.7 m under the carriageway 27292996 for 200 m.
const SIDEWALKS = [[601078970, 27292996], [622318250, 60795696]];
const ALONGSIDE_GAP = 4;    // m between the edges of a sidewalk and the deck it runs beside (zuerich-bridges.js)
const BESIDE_COS = 0.9;
const BESIDE_SLACK = 0.5;   // m the sidewalk may lie off its carriageway's surface

function segmentDir(pts, i) {
  const [ax, az] = pts[i];
  const [bx, bz] = pts[i + 1];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  return [(bx - ax) / length, (bz - az) / length];
}

test('europabrueckeSidewalks_inTheCommittedTiles_followTheirCarriageway', () => {
  for (const [walkId, deckId] of SIDEWALKS) {
    const walk = pieceOf(walkId);
    const deck = pieceOf(deckId);
    let beside = 0;
    for (let t = 0; t <= walk.len; t += 4) {
      const cut = cutPolyline(walk.pts, t);
      const [x, z] = cut[cut.length - 1];
      const near = nearestOnPolyline(deck.pts, x, z);
      if (near.d > deck.hw + walk.hw + ALONGSIDE_GAP) continue;
      if (near.t <= deck.runs[0] || near.t >= deck.runs[1]) continue;
      const [ux, uz] = segmentDir(deck.pts, near.i);
      const [vx, vz] = segmentDir(walk.pts, cut.length - 2);
      if (Math.abs(ux * vx + uz * vz) < BESIDE_COS) continue;
      beside++;
      const gap = bridgeSurfaceAt(walk, t) - bridgeSurfaceAt(deck, near.t);
      assert.ok(Math.abs(gap) <= BESIDE_SLACK,
        `${walkId} at ${x.toFixed(1)}/${z.toFixed(1)}: ${gap.toFixed(2)} m off ${deckId}`);
    }
    assert.ok(beside > 20, `${walkId}: ${beside} samples beside ${deckId}`);
  }
});
