// #2746: the two spots of #2726 -- the crest and the plateau in the Central junction (about 122, -576) and the wedge of the
// Stampfenbachstrasse across the Wasserwerkstrasse junction (about -75, -1136) -- cut from the real frame in two states: the code
// and data of f8fef033 (before PR#2738: the road bed claimed grid points past a cutting's run, and a ribbon past its tile's edge took
// the coarse grid while the neighbour was not loaded) and of 699c00da (after). Each file holds the drawn road ribbons round the spot
// as the roads stage drew them (the first tile of `order` built before the second was loaded: the wedge exists only so), the
// centre lines of their roads, and the drawn ground and the road mask on a 1 m grid. The patrol's checks read them as the page
// would: they find both spots before, and are silent after.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRibbonField } from '../poc/webgpu-zuerich/js/zuerich-patrol-uneven.js';
import { checkRoadUneven } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/poc-zuerich/uneven/${name}.json`, import.meta.url), 'utf8'));

// The findings of every road drawn in the fixture within `reach` m of its spot, as the patrol's road checks give them.
function findingsOf(fixture, reach = 25) {
  const { grid, ground, onRoad } = fixture;
  const at = (x, z) => {
    const [fx, fz] = [Math.min(grid.w - 1.001, Math.max(0, x - grid.x0)), Math.min(grid.h - 1.001, Math.max(0, z - grid.z0))];
    const [i, j] = [Math.floor(fx), Math.floor(fz)];
    const [u, v] = [fx - i, fz - j];
    const g = (a, b) => ground[(j + b) * grid.w + i + a];
    return g(0, 0) * (1 - u) * (1 - v) + g(1, 0) * u * (1 - v) + g(0, 1) * (1 - u) * v + g(1, 1) * u * v;
  };
  const view = {
    ground: at, beside: at,
    onRoad: (x, z) => onRoad[Math.round(z - grid.z0) * grid.w + Math.round(x - grid.x0)] === '1'
  };
  const tags = new Map();
  const field = createRibbonField();
  for (const ribbon of fixture.ribbons) {
    field.add({ positions: Float32Array.from(ribbon.positions), indices: Uint32Array.from(ribbon.indices), parts: ribbon.parts }, (part) => {
      const key = `${ribbon.tile}/${part.id}`;
      if (!tags.has(key)) tags.set(key, { road: fixture.roads.find((road) => road.tile === ribbon.tile && road.id === part.id) });
      return tags.get(key);
    });
  }
  const found = [];
  for (const tag of tags.values()) {
    for (const finding of checkRoadUneven({ road: tag.road, tag }, field, view)) {
      if (Math.hypot(finding.x - fixture.spot.x, finding.z - fixture.spot.z) <= reach) found.push({ ...finding, road: tag.road.n, tile: tag.road.tile });
    }
  }
  return found;
}
const ofKind = (found, kind) => found.filter((finding) => finding.kind === kind);

test('checkRoadUneven_wasserwerkstrasseBefore2738_edgeAndTwoRibbonsFindTheWedge', () => {
  const found = findingsOf(load('wasser-before'));
  const edge = ofKind(found, 'roadEdge');
  assert.equal(edge.length, 1, JSON.stringify(found));
  assert.ok(edge[0].value > 2 && Math.hypot(edge[0].x + 69, edge[0].z + 1129) < 4, `the wedge's edge ${edge[0].value} m at ${edge[0].x}, ${edge[0].z}`);
  const bump = ofKind(found, 'roadBump');
  assert.equal(bump.length, 1, JSON.stringify(found));
  assert.ok(bump[0].value > 2 && /übereinander/.test(bump[0].text), bump[0].text);
});

test('checkRoadUneven_centralBefore2738_edgeAndCrestAndTwoRibbonsFindTheJunction', () => {
  const found = findingsOf(load('central-before'));
  assert.ok(ofKind(found, 'roadEdge').some((f) => f.value > 1.3), JSON.stringify(ofKind(found, 'roadEdge')));
  const bumps = ofKind(found, 'roadBump');
  assert.ok(bumps.some((f) => f.value > 1.3 && /übereinander/.test(f.text)), 'the junction ribbons lie over each other');
});

for (const name of ['wasser-after', 'central-after']) {
  test(`checkRoadUneven_${name.replace('-', '_')}2738_isSilent`, () => {
    assert.deepEqual(findingsOf(load(name)), []);
  });
}

test('checkRoadUneven_oneFindingPerPlace_noTwoWithinTheMergeDistance', () => {
  for (const name of ['wasser-before', 'central-before']) {
    const found = findingsOf(load(name));
    for (const kind of ['roadEdge', 'roadBump']) {
      const own = ofKind(found, kind);
      own.forEach((a, i) => own.slice(i + 1).forEach((b) => {
        const same = a.text.includes('übereinander') === b.text.includes('übereinander');
        assert.ok(!same || a.road !== b.road || Math.hypot(a.x - b.x, a.z - b.z) > 8, `${name}: ${a.id} and ${b.id}`);
      }));
    }
  }
});
