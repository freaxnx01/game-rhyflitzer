// #1789: the A3 junction Brunau in the committed Zürich tiles. The layer-2 and layer-3 ramp decks there run within 8 m of each
// other in plan and about 8.5 m apart in height, and the TLM matcher used to give a sample the nearest axis, whichever deck it
// belonged to -- so a baked deck profile stepped up to its neighbour and back within 10 to 30 m, which is what the tester saw as
// decks overlapping and crossing at wrong heights. No road deck's profile may step like that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const BOX = { x0: -2000, x1: -1500, z0: 2780, z1: 3360 };   // the junction, a little wider than the ramps' spread
const MAX_STEP = 1.0;        // m of height between two samples 2 m apart; further apart, pro rata
const SAMPLE = 2;            // m: the spacing the profile is measured at
const MOTORWAY = new Set(['motorway', 'motorway_link']);

const tileIds = () => fs.readdirSync(new URL('../poc/webgpu-zuerich/data/tiles', import.meta.url))
  .filter((name) => name.endsWith('.json')).map((name) => name.replace('.json', ''));

const readTile = (id) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/tiles/${id}.json`, import.meta.url)));

const inBox = (pts) => pts.some(([x, z]) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1);

/**
 * The steps of a deck's profile that are steeper than MAX_STEP over their stretch: [t, from y, to y]. Measured over the deck
 * between its run edges (before and after them it runs onto its bank) without the blend at each end: a deck end that the terrain
 * covers -- the Galerie Brunau and the Uetlibergtunnel portal, #1590 -- is seated on that cover, so the profile climbs from the
 * measured deck to the portal mouth over those few metres (world.js tlmProfile, min(8, core / 4) m).
 */
function tooSteep({ prof, runs }) {
  const blend = Math.min(8, (runs[1] - runs[0]) / 4);
  const steps = [];
  for (let i = 1; i < prof.length; i++) {
    const [t0, y0] = prof[i - 1];
    const [t1, y1] = prof[i];
    if (t0 < runs[0] + blend || t1 > runs[1] - blend) continue;
    if (Math.abs(y1 - y0) > (MAX_STEP * Math.max(t1 - t0, SAMPLE)) / SAMPLE) steps.push([t1, y0, y1]);
  }
  return steps;
}

test('brunauMotorwayDecks_inTheCommittedTiles_haveNoLevelJumps', () => {
  const checked = [];
  for (const id of tileIds()) {
    for (const piece of readTile(id).bridges.pieces) {
      if (!MOTORWAY.has(piece.road.cls) || !inBox(piece.pts)) continue;
      checked.push(piece.road.id);
      const steps = tooSteep(piece);
      assert.deepEqual(steps, [], `tile ${id}, road ${piece.road.id}: ${steps.map(([t, a, b]) => `${t} m ${a} -> ${b}`).join(', ')}`);
    }
  }
  assert.ok(checked.length >= 10, `${checked.length} motorway decks at Brunau: the junction's decks are in the tiles`);
});
