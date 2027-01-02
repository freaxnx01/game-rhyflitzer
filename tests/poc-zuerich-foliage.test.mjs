// #2847: the trees' foliage -- the leaf pictures drawn in code, the crowns made of leaf cards, which look a tree gets,
// and the fine crowns that are shown near the camera only. three.js is not installed in node: tiny fakes through `lib`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  leafAtlas, crownShape, streetTreeLook, parkTreeLook, forestTreeLook, isColumnar,
  LEAF, CROWN_SET, KIND, KIND_SET_STEP, ATLAS_CELL, CROWN_TIERS, SMALL_TREE_HEIGHT, NEAR_CROWNS, NEAR_CROWNS_LIGHT
} from '../poc/webgpu-zuerich/js/zuerich-foliage.js';
import { streetTreeShape, COLUMNAR_CROWN_BASE } from '../poc/webgpu-zuerich/js/zuerich-street-trees.js';
import { buildTreesForTile, showNearCrowns, setLightFoliage, NEAR_CROWN_MARGIN } from '../poc/webgpu-zuerich/js/zuerich-trees.js';

const atlas = leafAtlas(ATLAS_CELL.light);
const cellOf = (cell) => ({ ox: (cell % 2) * ATLAS_CELL.light, oy: Math.floor(cell / 2) * ATLAS_CELL.light });

test('leafAtlas_fourCells_sameBytesEveryCall', () => {
  assert.equal(atlas.size, 2 * ATLAS_CELL.light);
  assert.equal(atlas.data.length, atlas.size * atlas.size * 4);
  assert.equal(atlas.means.length, Object.keys(LEAF).length);
  assert.deepEqual(leafAtlas(ATLAS_CELL.light).data, atlas.data);
  assert.equal(leafAtlas().size, 2 * ATLAS_CELL.normal);
});

test('leafAtlas_alphaIsLeafOrNot_andEveryCellHasLeavesAndGaps', () => {
  for (const cell of Object.values(LEAF)) {
    const { ox, oy } = cellOf(cell);
    let covered = 0;
    for (let y = 0; y < ATLAS_CELL.light; y++) {
      for (let x = 0; x < ATLAS_CELL.light; x++) {
        const alpha = atlas.data[((oy + y) * atlas.size + ox + x) * 4 + 3];
        assert.ok(alpha === 0 || alpha === 255, `cell ${cell}: alpha ${alpha}`);
        if (alpha) covered++;
      }
    }
    const share = covered / ATLAS_CELL.light ** 2;
    // enough leaves to read as foliage, enough gaps for the sky to show through
    assert.ok(share > 0.2 && share < 0.6, `cell ${cell}: ${share.toFixed(2)} of it is leaf`);
  }
});

test('leafAtlas_cellBorderIsClear_soNoCellBleedsIntoItsNeighbour', () => {
  for (const cell of Object.values(LEAF)) {
    const { ox, oy } = cellOf(cell);
    for (let k = 0; k < ATLAS_CELL.light; k++) {
      for (const [x, y] of [[k, 0], [k, 1], [k, ATLAS_CELL.light - 1], [k, ATLAS_CELL.light - 2], [0, k], [1, k], [ATLAS_CELL.light - 1, k], [ATLAS_CELL.light - 2, k]]) {
        assert.equal(atlas.data[((oy + y) * atlas.size + ox + x) * 4 + 3], 0, `cell ${cell} at ${x}, ${y}`);
      }
    }
  }
});

test('leafAtlas_betweenTheLeavesIsTheMeanLeafColour_noDarkFringe', () => {
  for (const cell of Object.values(LEAF)) {
    const { ox, oy } = cellOf(cell);
    const o = (oy * atlas.size + ox) * 4;   // the cell's corner: never a leaf
    const corner = [atlas.data[o], atlas.data[o + 1], atlas.data[o + 2]].map((value) => value / 255);
    corner.forEach((value, k) => assert.ok(Math.abs(value - atlas.means[cell][k]) < 1 / 255 + 1e-9, `cell ${cell}`));
    assert.ok(atlas.means[cell][1] > atlas.means[cell][0] && atlas.means[cell][1] > atlas.means[cell][2], `cell ${cell} is green`);
  }
});

function verticesOf(crown, set) {
  const out = [];
  for (let k = 0; k < crown.position.length / 3; k++) {
    const kind = crown.leaf[k * 4 + 2];
    if ((kind >= KIND_SET_STEP ? 1 : 0) !== set) continue;
    out.push({
      position: [crown.position[k * 3], crown.position[k * 3 + 1], crown.position[k * 3 + 2]],
      normal: [crown.normal[k * 3], crown.normal[k * 3 + 1], crown.normal[k * 3 + 2]],
      u: crown.leaf[k * 4], v: crown.leaf[k * 4 + 1], kind: kind - set * KIND_SET_STEP, shade: crown.leaf[k * 4 + 3]
    });
  }
  return out;
}

for (const tier of Object.keys(CROWN_TIERS)) {
  test(`crownShape_${tier}_bothSetsFillTheUnitFrame`, () => {
    const crown = crownShape(tier);
    for (const set of Object.values(CROWN_SET)) {
      const vertices = verticesOf(crown, set);
      assert.ok(vertices.length > 0);
      const ys = vertices.map((vertex) => vertex.position[1]);
      const radii = vertices.map((vertex) => Math.hypot(vertex.position[0], vertex.position[2]));
      assert.ok(Math.abs(Math.min(...ys)) < 1e-6 && Math.abs(Math.max(...ys) - 1) < 1e-6, `set ${set}: y ${Math.min(...ys)} .. ${Math.max(...ys)}`);
      assert.ok(Math.abs(Math.max(...radii) - 1) < 1e-6, `set ${set}: widest radius ${Math.max(...radii)}`);
      for (const vertex of vertices) {
        assert.ok(Math.abs(Math.hypot(...vertex.normal) - 1) < 1e-5, 'unit normal');
        assert.ok(Object.values(KIND).includes(vertex.kind), `kind ${vertex.kind}`);
        assert.ok(vertex.shade > 0 && vertex.shade <= 1, `shade ${vertex.shade}`);
      }
    }
  });

  test(`crownShape_${tier}_cardsShowWholeLeafPictures_andTheirNormalsPointOutOfTheCrown`, () => {
    const crown = crownShape(tier);
    const cards = verticesOf(crown, CROWN_SET.broadleaf).filter((vertex) => vertex.kind === KIND.card);
    assert.equal(cards.length, (CROWN_TIERS[tier].cards + CROWN_TIERS[tier].inner) * 4, 'the shell and the inner cards, four corners each');
    // a card's corners lie on whole pictures (a coarse card shows two each way since the stretch fix): a picture's clear
    // border is the card's edge, so no leaf is cut off straight
    const cells = CROWN_TIERS[tier].cardCells;
    for (const card of cards) assert.ok([0, cells].includes(card.u) && [0, cells].includes(card.v), `uv ${card.u}, ${card.v}`);
    // bent normals: away from the crown's middle (0, 0.5, 0), so the crown is lit as one round body
    const outward = cards.filter((card) => card.normal[0] * card.position[0] + card.normal[1] * (card.position[1] - 0.5) + card.normal[2] * card.position[2] > 0);
    assert.ok(outward.length >= cards.length * 0.9, `${outward.length} of ${cards.length} card corners look outwards`);
  });

  test(`crownShape_${tier}_indexedTrianglesOfOneSetEach`, () => {
    const crown = crownShape(tier);
    const count = crown.position.length / 3;
    assert.equal(crown.index.length / 3, crown.triangles.broadleaf + crown.triangles.conifer);
    for (let t = 0; t < crown.index.length; t += 3) {
      const sets = [0, 1, 2].map((k) => (crown.leaf[crown.index[t + k] * 4 + 2] >= KIND_SET_STEP ? 1 : 0));
      assert.ok(crown.index[t] < count && crown.index[t + 1] < count && crown.index[t + 2] < count);
      // the shader folds one set away: a triangle across both would be stretched over the scene
      assert.ok(sets[0] === sets[1] && sets[1] === sets[2], `triangle ${t / 3} mixes the sets`);
    }
    assert.equal(crownShape(tier), crown, 'the same arrays every call');
  });
}

test('crownShape_theCoarseCrownIsCheap_theFineOneHasLimbs', () => {
  const fine = crownShape('fine'), coarse = crownShape('coarse');
  // every tree of every loaded tile draws the coarse crown (about 20 000 around the Bellevue): it has to stay small
  assert.ok(coarse.triangles.broadleaf <= 30 && coarse.triangles.conifer <= 40, JSON.stringify(coarse.triangles));
  assert.ok(fine.triangles.broadleaf <= 100 && fine.triangles.conifer <= 70, JSON.stringify(fine.triangles));
  assert.ok(fine.triangles.broadleaf > 3 * coarse.triangles.broadleaf);
  assert.ok(verticesOf(fine, CROWN_SET.broadleaf).some((vertex) => vertex.kind === KIND.bark), 'limbs under the fine crown');
  assert.ok(!verticesOf(coarse, CROWN_SET.broadleaf).some((vertex) => vertex.kind === KIND.bark));
  assert.throws(() => crownShape('medium'), /unknown crown tier/);
});

test('streetTreeLook_theRegistersValuesPickTheLook', () => {
  const conifer = streetTreeLook({ height: 18, crown: 6, kind: 1 }, 10, 20);
  assert.deepEqual(conifer.slice(0, 2), [LEAF.needle, CROWN_SET.conifer]);
  const small = streetTreeLook({ height: SMALL_TREE_HEIGHT - 0.5, crown: 4, kind: 0 }, 10, 20);
  assert.deepEqual(small.slice(0, 2), [LEAF.small, CROWN_SET.broadleaf]);
  const round = streetTreeLook({ height: 14, crown: 7, kind: 0 }, 10, 20);
  assert.deepEqual(round.slice(0, 2), [LEAF.broad, CROWN_SET.broadleaf]);
  assert.deepEqual(streetTreeLook({ height: 14, crown: 7, kind: 0 }, 10, 20), round, 'the same tree, the same look');
  for (const look of [conifer, small, round]) {
    assert.ok(look[2] >= 0 && look[2] < 1 && look[3] >= 0 && look[3] < 1, `tint ${look[2]}, seed ${look[3]}`);
  }
  // wide crowns: chestnut-like for most, the round broadleaf for the rest
  const wide = Array.from({ length: 200 }, (_, k) => streetTreeLook({ height: 18, crown: 11, kind: 0 }, k * 7.3, k * 3.1)[0]);
  const chestnuts = wide.filter((cell) => cell === LEAF.chestnut).length;
  assert.ok(chestnuts > 100 && chestnuts < 170, `${chestnuts} of 200 wide crowns are chestnut-like`);
  assert.ok(wide.every((cell) => cell === LEAF.chestnut || cell === LEAF.broad));
});

test('columnarTree_tallAndSlender_isInLeafFromLowDown', () => {
  assert.ok(isColumnar({ height: 24, crown: 5, kind: 0 }));
  assert.ok(!isColumnar({ height: 24, crown: 5, kind: 1 }), 'a conifer is a conifer');
  assert.ok(!isColumnar({ height: 8, crown: 2, kind: 0 }), 'a young tree is not a poplar');
  assert.ok(!isColumnar({ height: 20, crown: 8, kind: 0 }));
  const poplar = streetTreeShape({ height: 24, crown: 5, kind: 0 });
  assert.equal(poplar.crownBase, COLUMNAR_CROWN_BASE * 24);
  assert.equal(poplar.crownBase + poplar.crownHeight, 24);
});

test('parkAndForestTreeLook_parksAreBroadleaf_theForestIsMixedInStands', () => {
  const park = Array.from({ length: 300 }, (_, k) => parkTreeLook(k * 5.7, k * 2.9));
  assert.ok(park.every((look) => look[1] === CROWN_SET.broadleaf));
  assert.ok(new Set(park.map((look) => look[0])).size === 3, 'three leaf pictures in a park');
  const forest = [];
  for (let x = 0; x < 600; x += 9) for (let z = 0; z < 600; z += 9) forest.push(forestTreeLook(x + 0.3, z + 0.7));
  const conifers = forest.filter((look) => look[1] === CROWN_SET.conifer).length / forest.length;
  assert.ok(conifers > 0.2 && conifers < 0.6, `${(conifers * 100).toFixed(0)} % conifers`);
  for (const look of forest) assert.equal(look[0] === LEAF.needle, look[1] === CROWN_SET.conifer, 'needles on conifers only');
  assert.deepEqual(forestTreeLook(12.5, 99), forestTreeLook(12.5, 99));
});

// ---------------------------------------------------------------- the meshes

class FakeAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  translate() { return this; }
  rotateX() { return this; }
}
class FakeSolid extends FakeGeometry {
  constructor() { super(); this.setAttribute('position', new FakeAttribute(new Float32Array(24 * 3), 3)); }
}
class FakeInstanced {
  constructor(geometry, material, count) { this.geometry = geometry; this.material = material; this.count = count; this.visible = true; this.castShadow = false; this.isInstancedMesh = true; }
}
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
const fakeLib = {
  THREE: { Group: FakeGroup, InstancedMesh: FakeInstanced, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute, InstancedBufferAttribute: FakeAttribute, CylinderGeometry: FakeSolid, PlaneGeometry: FakeSolid },
  tsl: {}
};
const cache = () => ({ get: (key, layer) => ({ key, layer }) });
const tile = () => ({
  id: '8_5', cell: 3, box: { x0: 0, x1: 500, z0: 0, z1: 500 },
  data: {
    streetTrees: [[100, 100, 14, 7, 0], [140, 120, 18, 6, 1], [180, 100, 6, 4, 0]],
    parkTrees: [{ x: 400, z: 400, osm: true }],
    forests: [{ ring: [[250, 0], [500, 0], [500, 200], [250, 200]] }]
  }
});
const build = () => buildTreesForTile(tile(), { heightAt: () => 400 }, cache(), fakeLib);
const meshNamed = (group, name) => group.children.flatMap((part) => part.children).find((mesh) => mesh.name === name);

test('treeTile_crownsAreLeafCards_withALookAndASpotPerTree', () => {
  const group = build();
  for (const [name, tier, count] of [['street-tree-crowns', 'coarse', 3], ['street-tree-leaves', 'fine', 3], ['park-tree-crowns', 'coarse', 1], ['park-tree-leaves', 'fine', 1]]) {
    const mesh = meshNamed(group, name);
    assert.equal(mesh.count, count, name);
    assert.equal(mesh.geometry.getAttribute('position').array, crownShape(tier).position, `${name}: the shared ${tier} crown`);
    assert.equal(mesh.geometry.index.array, crownShape(tier).index, name);
    assert.equal(mesh.geometry.getAttribute('treeLook').count, count, name);
    assert.equal(mesh.geometry.getAttribute('treeSpot').count, count, name);
    assert.equal(mesh.geometry.getAttribute('tileCell').count, crownShape(tier).position.length / 3, name);
  }
  // the conifer row draws the conifer set, in the same mesh as the broadleaves
  const looks = meshNamed(group, 'street-tree-crowns').geometry.getAttribute('treeLook').array;
  assert.deepEqual([looks[1], looks[5], looks[9]], [CROWN_SET.broadleaf, CROWN_SET.conifer, CROWN_SET.broadleaf]);
  // the spot is the crown's middle: the street tree of 14 m on ground 400 has its crown from 4.2 m to 14 m
  const spots = meshNamed(group, 'street-tree-crowns').geometry.getAttribute('treeSpot').array;
  assert.ok(Math.abs(spots[0] - 100) < 1e-4 && Math.abs(spots[1] - (400 + (4.2 + 14) / 2)) < 1e-3 && Math.abs(spots[2] - 100) < 1e-4, `${spots.slice(0, 3)}`);
});

test('treeTile_fineCrownsStandWhereTheCoarseOnesDo', () => {
  const group = build();
  for (const kind of ['street', 'park']) {
    const far = meshNamed(group, `${kind}-tree-crowns`), near = meshNamed(group, `${kind}-tree-leaves`);
    assert.equal(near.instanceMatrix.array, far.instanceMatrix.array, `${kind}: one matrix array for both tiers`);
    assert.equal(near.geometry.getAttribute('treeLook').array, far.geometry.getAttribute('treeLook').array, kind);
  }
});

test('treeTile_forestIsOneCrownATree_mixedAndCastingShadow', () => {
  const group = build();
  const trunks = meshNamed(group, 'trees-trunks'), crowns = meshNamed(group, 'trees-crowns');
  assert.ok(trunks.count > 50, `${trunks.count} forest trees`);
  assert.equal(crowns.count, trunks.count, 'one crown a tree (the two stacked cones are gone)');
  assert.equal(crowns.castShadow, true);
  assert.equal(crowns.geometry.getAttribute('position').array, crownShape('coarse').position);
  const looks = crowns.geometry.getAttribute('treeLook').array;
  const sets = new Set(Array.from({ length: crowns.count }, (_, k) => looks[k * 4 + 1]));
  assert.deepEqual([...sets].sort(), [CROWN_SET.broadleaf, CROWN_SET.conifer]);
  const leaves = meshNamed(group, 'trees-leaves');
  assert.equal(leaves.count, trunks.count);
  assert.equal(leaves.castShadow, false, 'the coarse crowns cast for the fine ones');
});

test('showNearCrowns_showsAMeshOnlyWhileTheEyeIsNearItsTrees', () => {
  const near = build().userData.nearCrowns;
  assert.deepEqual(near.map((entry) => entry.mesh.name), ['trees-leaves', 'street-tree-leaves', 'park-tree-leaves']);
  const street = near.find((entry) => entry.mesh.name === 'street-tree-leaves');
  assert.deepEqual(street.box, [100, 100, 180, 120]);
  assert.ok(near.every((entry) => entry.mesh.visible === false), 'hidden until the page has looked');
  showNearCrowns(near, { x: 140, y: 402, z: 110 }, 100);
  assert.deepEqual(near.map((entry) => entry.mesh.visible), [false, true, false], 'among the street trees; the forest and the park tree are further off');
  showNearCrowns(near, { x: 180 + 99, y: 402, z: 110 }, 100);
  assert.equal(street.mesh.visible, true, '99 m from the box');
  showNearCrowns(near, { x: 180 + 101, y: 402, z: 110 }, 100);
  assert.equal(street.mesh.visible, false, '101 m from the box');
  assert.ok(NEAR_CROWN_MARGIN > 0);
});

// PR after #2863: the light profile used to draw the coarse crowns alone; close by their few big cards read as blades, so
// it draws the fine crowns too, over a shorter range.
test('setLightFoliage_theLightProfileShowsTheFineCrownsOverAShorterRange', () => {
  assert.ok(NEAR_CROWNS_LIGHT.to < NEAR_CROWNS.from, 'the light range ends before the normal one starts to fade');
  const eye = (away) => ({ x: 180 + away, y: 402, z: 110 });
  setLightFoliage(true);
  try {
    const group = build();
    const street = group.userData.nearCrowns.find((entry) => entry.mesh.name === 'street-tree-leaves');
    assert.equal(street.mesh.count, 3);
    showNearCrowns(group.userData.nearCrowns, eye(NEAR_CROWNS_LIGHT.to + NEAR_CROWN_MARGIN - 1));
    assert.equal(street.mesh.visible, true);
    showNearCrowns(group.userData.nearCrowns, eye(NEAR_CROWNS_LIGHT.to + NEAR_CROWN_MARGIN + 1));
    assert.equal(street.mesh.visible, false);
  } finally {
    setLightFoliage(false);
  }
  const near = build().userData.nearCrowns;
  showNearCrowns(near, eye(NEAR_CROWNS.to + NEAR_CROWN_MARGIN - 1));
  assert.equal(near.find((entry) => entry.mesh.name === 'street-tree-leaves').mesh.visible, true, 'the normal range again');
});

// The cards of a crown as { su, sv }: how much of the crown's radius one leaf picture covers along the card's u and v edge.
// The unit frame squeezes a crown's height into 1; a crown as high as it is wide (height 2 on radius 1) is measured here.
function cardScales(tier, set) {
  const { position, leaf } = crownShape(tier);
  const at = (k) => [position[k * 3], position[k * 3 + 1] * 2, position[k * 3 + 2]];
  const span = (a, b) => Math.hypot(...at(a).map((value, axis) => value - at(b)[axis]));
  const scales = [];
  for (let k = 0; k + 3 < position.length / 3; k++) {
    const isCard = [0, 1, 2, 3].every((corner) => leaf[(k + corner) * 4 + 2] === KIND.card + set * KIND_SET_STEP);
    if (!isCard) continue;
    scales.push({ su: span(k, k + 1) / Math.abs(leaf[(k + 1) * 4] - leaf[k * 4]), sv: span(k, k + 3) / Math.abs(leaf[(k + 3) * 4 + 1] - leaf[k * 4 + 1]) });
    k += 3;
  }
  return scales;
}

test('crownShape_noCardStretchesItsLeafPicture', () => {
  for (const tier of ['fine', 'coarse']) {
    for (const set of [CROWN_SET.broadleaf, CROWN_SET.conifer]) {
      const scales = cardScales(tier, set);
      assert.ok(scales.length >= 6, `${tier} ${set}: ${scales.length} cards`);
      for (const { su, sv } of scales) {
        assert.ok(Math.max(su, sv) / Math.min(su, sv) < 1.6, `${tier} ${set}: a card ${su.toFixed(2)} by ${sv.toFixed(2)} a picture`);
      }
    }
  }
});

test('crownShape_theCoarseCrownsLeavesAreAsLargeAsTheFineOnes', () => {
  const sizes = (tier) => cardScales(tier, CROWN_SET.broadleaf).flatMap(({ su, sv }) => [su, sv]);
  const all = [...sizes('fine'), ...sizes('coarse')];
  assert.ok(Math.max(...all) / Math.min(...all) < 2, `leaf pictures from ${Math.min(...all).toFixed(2)} to ${Math.max(...all).toFixed(2)} of the radius`);
  const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const ratio = mean(sizes('coarse')) / mean(sizes('fine'));
  assert.ok(ratio > 0.7 && ratio < 1.4, `coarse leaves ${ratio.toFixed(2)} times the fine ones`);
});
