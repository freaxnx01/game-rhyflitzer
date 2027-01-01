// #2847: the foliage of the Zürich trees, the pure half -- the leaf pictures (drawn here, pixel by pixel, no file), the crowns
// made of leaf cards, and which look a tree gets. No three.js, no DOM, so node --test can load it; zuerich-foliage-material.js
// is the shader, zuerich-trees.js places the crowns.
//
// A crown is one geometry in the unit frame the old crowns had (foot at y = 0, top at y = 1, widest radius 1), so a tree's
// instance matrix is what it was. It holds two SETS, a broadleaf crown and a conifer, and every tree draws one of them: the
// shader folds the other set's vertices into one point. That keeps all the crowns of a tile in one draw call.

/** The cells of the leaf atlas, 2 x 2: which picture a tree's cards show. */
export const LEAF = Object.freeze({ broad: 0, chestnut: 1, needle: 2, small: 3 });
/** The crown sets of the one geometry. */
export const CROWN_SET = Object.freeze({ broadleaf: 0, conifer: 1 });
/** What a vertex is, in `leaf.z` (plus KIND_SET_STEP for the conifer set): bark, a leaf card, the dark core behind the cards. */
export const KIND = Object.freeze({ bark: 0, card: 1, core: 2 });
export const KIND_SET_STEP = 4;

/** px: one cell of the atlas (the atlas is two cells wide and high) -- the normal size, and the light profile's. */
export const ATLAS_CELL = Object.freeze({ normal: 512, light: 256 });

// mulberry32: a small seeded generator, so the pictures and the crowns are the same on every machine
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- the leaf pictures

// Per cell: the leaf's colours from the shaded to the sunlit layer (sRGB 0..255), how many leaves a layer holds, a leaf's
// length (share of the cell) and its width (share of its length), and how the leaves are grouped.
const LEAF_STYLE = Object.freeze({
  [LEAF.broad]: { tones: [[38, 74, 30], [58, 104, 38], [92, 138, 52]], leaves: 520, length: 0.036, width: 0.62, group: 'single' },
  [LEAF.chestnut]: { tones: [[30, 66, 30], [46, 90, 36], [76, 122, 48]], leaves: 150, length: 0.05, width: 0.36, group: 'fan' },
  [LEAF.needle]: { tones: [[26, 58, 40], [38, 78, 50], [60, 104, 66]], leaves: 110, length: 0.085, width: 0.1, group: 'spray' },
  [LEAF.small]: { tones: [[52, 88, 34], [80, 124, 44], [122, 160, 62]], leaves: 700, length: 0.029, width: 0.7, group: 'single' }
});

// One leaf into the cell: a blade with a round foot and a pointed tip, lighter along its rib, darker at its edge.
function paintLeaf(data, size, cellSize, ox, oy, leaf) {
  const { x, y, angle, length, width, tone } = leaf;
  const half = length / 2;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const reach = Math.ceil(half + 1);
  const x0 = Math.max(2, Math.floor(x - reach)), x1 = Math.min(cellSize - 3, Math.ceil(x + reach));
  const y0 = Math.max(2, Math.floor(y - reach)), y1 = Math.min(cellSize - 3, Math.ceil(y + reach));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 - x, dy = py + 0.5 - y;
      const u = (dx * cos + dy * sin) / half;            // -1 at the foot, 1 at the tip
      if (u <= -1 || u >= 1) continue;
      const v = (dy * cos - dx * sin) / (half * width);   // across the blade
      const blade = Math.sqrt(1 + u) * (1 - u) * 0.77;    // half width at u: widest a third up, pointed at the tip
      const edge = Math.abs(v) / blade;
      if (edge >= 1) continue;
      const rib = Math.abs(v) < 0.09 ? 1.16 : 1;
      const shade = (1 - 0.3 * edge * edge) * (0.9 + 0.1 * u) * rib;
      const o = ((oy + py) * size + ox + px) * 4;
      data[o] = Math.min(255, tone[0] * shade);
      data[o + 1] = Math.min(255, tone[1] * shade);
      data[o + 2] = Math.min(255, tone[2] * shade);
      data[o + 3] = 255;
    }
  }
}

// The leaves of one cell, back to front: the shaded layer spread widest, the sunlit one on top and nearer the middle.
function clusterLeaves(cell, cellSize) {
  const style = LEAF_STYLE[cell];
  const random = seeded(0x2847 + cell * 977);
  const lobes = [random() * 6.28, random() * 6.28];
  const leaves = [];
  for (let layer = 0; layer < 3; layer++) {
    const spread = (0.47 - layer * 0.035) * cellSize;
    for (let k = 0; k < style.leaves; k++) {
      const turn = random() * Math.PI * 2;
      // an uneven outline: the cluster reaches further in some directions than in others
      const outline = 0.8 + 0.12 * Math.sin(3 * turn + lobes[0]) + 0.08 * Math.sin(5 * turn + lobes[1]);
      const radius = Math.sqrt(random()) * spread * outline;
      const x = cellSize / 2 + Math.cos(turn) * radius, y = cellSize / 2 + Math.sin(turn) * radius;
      const length = style.length * cellSize * (0.75 + random() * 0.5);
      const grain = 0.86 + random() * 0.28;
      const tone = style.tones[layer].map((channel) => channel * grain);
      const angle = random() * Math.PI * 2;
      if (style.group === 'single') {
        leaves.push({ x, y, angle, length, width: style.width, tone });
      } else if (style.group === 'fan') {
        // a chestnut's hand: leaflets from one point
        for (let finger = -2; finger <= 2; finger++) {
          const a = angle + finger * 0.5;
          const l = length * (1 - 0.12 * Math.abs(finger));
          leaves.push({ x: x + Math.cos(a) * l / 2, y: y + Math.sin(a) * l / 2, angle: a, length: l, width: style.width, tone });
        }
      } else {
        // a conifer's spray: needles left and right of a twig
        const needles = 9;
        for (let n = 0; n < needles; n++) {
          const along = (n / (needles - 1) - 0.5) * length;
          const bx = x + Math.cos(angle) * along, by = y + Math.sin(angle) * along;
          const needle = length * 0.3 * (1 - 0.5 * n / needles);
          for (const side of [-1, 1]) {
            const a = angle + side * 1.0;
            leaves.push({ x: bx + Math.cos(a) * needle / 2, y: by + Math.sin(a) * needle / 2, angle: a, length: needle, width: 0.3, tone });
          }
        }
        leaves.push({ x, y, angle, length, width: 0.07, tone: tone.map((channel) => channel * 0.7) });
      }
    }
  }
  return leaves;
}

/**
 * The leaf atlas: `{ size, data, means }` -- RGBA bytes (sRGB), 2 x 2 cells of `cellSize` px, one leaf cluster a cell
 * (LEAF: broadleaf, chestnut-like hands, conifer sprays, small light leaves). Alpha is 255 on a leaf and 0 between them; the
 * colour between them is the cell's mean leaf colour (`means[cell]`, 0..1 sRGB), so a filtered edge has no dark fringe.
 * A cell keeps two pixels clear at its border, so no cell bleeds into its neighbour.
 */
export function leafAtlas(cellSize = ATLAS_CELL.normal) {
  const size = cellSize * 2;
  const data = new Uint8Array(size * size * 4);
  const means = [];
  for (const cell of Object.values(LEAF)) {
    const ox = (cell % 2) * cellSize, oy = Math.floor(cell / 2) * cellSize;
    for (const leaf of clusterLeaves(cell, cellSize)) paintLeaf(data, size, cellSize, ox, oy, leaf);
    const sum = [0, 0, 0];
    let covered = 0;
    for (let y = 0; y < cellSize; y++) {
      for (let x = 0; x < cellSize; x++) {
        const o = ((oy + y) * size + ox + x) * 4;
        if (data[o + 3] === 0) continue;
        sum[0] += data[o]; sum[1] += data[o + 1]; sum[2] += data[o + 2];
        covered++;
      }
    }
    const mean = sum.map((channel) => Math.round(channel / covered));
    for (let y = 0; y < cellSize; y++) {
      for (let x = 0; x < cellSize; x++) {
        const o = ((oy + y) * size + ox + x) * 4;
        if (data[o + 3] === 0) data.set(mean, o);
      }
    }
    means.push(mean.map((channel) => channel / 255));
  }
  return { size, data, means };
}

// ---------------------------------------------------------------- the crowns

/**
 * m from the camera: nearer than `from` a tree is the fine crown alone, further than `to` the coarse one alone; between
 * them the two are dithered into each other. The light profile brings the fine crowns in too, over a shorter range: the
 * coarse crown is made to be seen from afar, close by its few big cards read as blades.
 */
export const NEAR_CROWNS = Object.freeze({ from: 75, to: 105 });
export const NEAR_CROWNS_LIGHT = Object.freeze({ from: 46, to: 60 });

const normalise = ([x, y, z]) => {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Collects vertices [x, y, z] in "ball space" (the crown a unit ball about the origin) with their normal, uv, kind and shade.
function shapeBuilder() {
  const vertices = [];
  const indices = [];
  return {
    vertices,
    indices,
    vertex(position, normal, u, v, kind, shade) {
      vertices.push({ position, normal: normalise(normal), u, v, kind, shade });
      return vertices.length - 1;
    },
    triangle(a, b, c) { indices.push(a, b, c); }
  };
}

// How dark a point of the crown is: the inside and the underside get less sky.
const crownShade = ([x, y, z]) => {
  const out = Math.min(1, Math.hypot(x, y, z));
  return (0.5 + 0.5 * out * out) * (0.84 + 0.16 * Math.min(1, Math.max(0, (y + 1) / 2)));
};

// A leaf card: a square of half size `half` about `centre`, facing `facing`; its normals point out of the crown (bent), so
// the crown is shaded as one round body and not as loose flat sheets. It shows the leaf picture `cells` times each way: a
// big card of the coarse crown shows four clusters, so its leaves are as large as a fine card's and not blown up.
function addCard(shape, centre, facing, half, roll, kind, lift = 0.25, grain = 1, cells = 1) {
  const n = normalise(facing);
  const helper = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const side = normalise(cross(helper, n));
  const up = cross(n, side);
  const cos = Math.cos(roll), sin = Math.sin(roll);
  const t = [0, 1, 2].map((k) => side[k] * cos + up[k] * sin);
  const b = [0, 1, 2].map((k) => up[k] * cos - side[k] * sin);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, r]) => {
    const position = [0, 1, 2].map((k) => centre[k] + half * (s * t[k] + r * b[k]));
    const outward = [position[0], position[1] + lift, position[2]];
    return shape.vertex(position, outward, ((s + 1) / 2) * cells, ((r + 1) / 2) * cells, kind, crownShade(position) * grain);
  });
  shape.triangle(corners[0], corners[1], corners[2]);
  shape.triangle(corners[0], corners[2], corners[3]);
}

const OCTAHEDRON = { points: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], faces: [[2, 4, 0], [2, 0, 5], [2, 5, 1], [2, 1, 4], [3, 0, 4], [3, 5, 0], [3, 1, 5], [3, 4, 1]] };
// The dark body behind the cards, so a gap between leaves shows shaded leaves and not the sky. Its uv run across it
// (the shader repeats the leaf picture over it), its normals lean upwards so its underside is not black.
function addCore(shape, solid, radius, kind, random) {
  const base = shape.vertices.length;
  for (const point of solid.points) {
    const r = radius * (0.88 + random() * 0.24);
    const position = point.map((value) => value * r);
    const u = (position[0] * 1.3 + position[2] * 0.7) * 1.4, v = (position[1] * 1.3 + position[2] * 0.6) * 1.4;
    shape.vertex(position, [point[0], point[1] + 0.7, point[2]], u, v, kind, 0.74);
  }
  for (const [a, b, c] of solid.faces) shape.triangle(base + a, base + b, base + c);
}

// A limb from `from` to `to`, three-sided, thinner at its end.
function addLimb(shape, from, to, thick, kind) {
  const axis = normalise([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
  const side = normalise(cross(Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], axis));
  const other = cross(axis, side);
  const ring = (centre, radius) => [0, 1, 2].map((corner) => {
    const a = (corner * Math.PI * 2) / 3;
    const out = [0, 1, 2].map((k) => side[k] * Math.cos(a) + other[k] * Math.sin(a));
    return shape.vertex(centre.map((value, k) => value + out[k] * radius), out, 0.5, 0.5, kind, 0.8);
  });
  const low = ring(from, thick), high = ring(to, thick * 0.45);
  for (let corner = 0; corner < 3; corner++) {
    const next = (corner + 1) % 3;
    shape.triangle(low[corner], low[next], high[next]);
    shape.triangle(low[corner], high[next], high[corner]);
  }
}

// Card directions spread evenly over the ball from `lowest` (y of the direction) up.
function spreadDirections(count, lowest) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, k) => {
    const y = 1 - ((k + 0.5) / count) * (1 - lowest);
    const ring = Math.sqrt(1 - y * y);
    return [Math.cos(k * golden) * ring, y, Math.sin(k * golden) * ring];
  });
}

/**
 * What a crown tier holds: `fine` near the camera, `coarse` further out, in the forest and on the light profile -- the
 * cards of the outer shell and of the inside, a card's half size (of the crown's radius) and how many leaf clusters it
 * shows each way, the core's radius, the limbs.
 */
export const CROWN_TIERS = Object.freeze({
  fine: { cards: 22, inner: 7, cardSize: [0.4, 0.56], cardCells: 1, core: 0.3, limbs: 4, coniferTiers: [[0.03, 5], [0.19, 5], [0.35, 5], [0.51, 4], [0.66, 4], [0.8, 3]] },
  coarse: { cards: 6, inner: 0, cardSize: [0.74, 0.9], cardCells: 2, core: 0.56, limbs: 0, coniferTiers: [[0.04, 4], [0.4, 4], [0.74, 3]] }
});

function broadleafShape(tier, random) {
  const shape = shapeBuilder();
  addCore(shape, OCTAHEDRON, tier.core, KIND.core, random);
  // the outer shell: the crown's outline, down to its underside
  for (const direction of spreadDirections(tier.cards, -0.72)) {
    const reach = 0.5 + random() * 0.14;
    const half = tier.cardSize[0] + random() * (tier.cardSize[1] - tier.cardSize[0]);
    const wobble = normalise([random() - 0.5, random() - 0.5, random() - 0.5]);
    const facing = direction.map((value, k) => value * 0.55 + wobble[k] * 0.75);
    addCard(shape, direction.map((value) => value * reach), facing, half, random() * 6.28, KIND.card, 0.45, 0.9 + random() * 0.2, tier.cardCells);
  }
  // the inner cards: leaves in the gaps of the shell, so one does not look through the crown
  for (const direction of spreadDirections(tier.inner, -0.9)) {
    const wobble = normalise([random() - 0.5, random() - 0.5, random() - 0.5]);
    addCard(shape, direction.map((value) => value * 0.24), wobble, 0.5, random() * 6.28, KIND.card, 0.45, 0.8 + random() * 0.15);
  }
  // the limbs fork off the trunk under the crown (the trunk mesh ends at y = 0.3 of the unit frame: ball y = -0.4)
  for (let limb = 0; limb < tier.limbs; limb++) {
    const turn = (limb / tier.limbs) * Math.PI * 2 + random();
    const out = 0.34 + random() * 0.1;
    addLimb(shape, [0, -0.86 + limb * 0.1, 0], [Math.cos(turn) * out, -0.3 + random() * 0.25, Math.sin(turn) * out], 0.04, KIND.bark);
  }
  return shape;
}

// The conifer in ball space as well (x, z a radius of 1 at its foot; y from -1 to 1): skirts of hanging boughs, each a ring
// of cards, narrower towards the tip, around a thin dark stem of needles.
function coniferShape(tier, random) {
  const shape = shapeBuilder();
  const base = shape.vertices.length;
  const sides = 4;
  for (let k = 0; k < sides; k++) {
    const a = (k / sides) * Math.PI * 2;
    const position = [Math.cos(a) * 0.3, -0.95, Math.sin(a) * 0.3];
    shape.vertex(position, [Math.cos(a), 0.5, Math.sin(a)], k * 0.9, 0, KIND.core, 0.55);
  }
  const apex = shape.vertex([0, 0.8, 0], [0, 1, 0], 1.8, 2.4, KIND.core, 0.7);
  for (let k = 0; k < sides; k++) shape.triangle(base + k, apex, base + (k + 1) % sides);
  for (const [height, count] of tier.coniferTiers) {
    const y = height * 2 - 1;
    const radius = 1 - height * 0.93;
    const start = random() * 6.28;
    for (let k = 0; k < count; k++) {
      const a = start + (k / count) * Math.PI * 2 + (random() - 0.5) * 0.3;
      const out = [Math.cos(a), 0, Math.sin(a)];
      const half = radius * 0.62;
      // the bough hangs: the card's face looks up and outwards, its outer edge lies lower than its inner one
      const centre = [out[0] * radius * 0.46, y + half * 0.5, out[2] * radius * 0.46];
      addCard(shape, centre, [out[0] * 0.66, 0.75, out[2] * 0.66], half, a + Math.PI / 4, KIND.card, 0.15, 0.84 + random() * 0.3);
    }
  }
  // the tip: two small upright cards crossed
  for (const a of [0.4, 0.4 + Math.PI / 2]) {
    addCard(shape, [0, 0.84, 0], [Math.cos(a), 0, Math.sin(a)], 0.16, 0, KIND.card, 0.4, 1);
  }
  return shape;
}

// Ball space -> the unit frame: y 0..1, and the widest radius of the set brought to 1.
function intoUnitFrame(shape) {
  let widest = 0, lowest = Infinity, highest = -Infinity;
  for (const { position } of shape.vertices) {
    widest = Math.max(widest, Math.hypot(position[0], position[2]));
    lowest = Math.min(lowest, position[1]);
    highest = Math.max(highest, position[1]);
  }
  const span = highest - lowest;
  for (const vertex of shape.vertices) {
    const [x, y, z] = vertex.position;
    vertex.position = [x / widest, (y - lowest) / span, z / widest];
    // a normal goes with the inverse scale
    vertex.normal = normalise([vertex.normal[0] * widest, vertex.normal[1] * span, vertex.normal[2] * widest]);
  }
  return shape;
}

const crownCache = new Map();

/**
 * The crown of tier `name` ('fine' | 'coarse'): `{ position, normal, leaf, index, triangles: { broadleaf, conifer } }` as
 * typed arrays for an indexed geometry in the unit frame. `leaf` is four floats a vertex: u, v (inside its atlas cell), the
 * kind (KIND, plus KIND_SET_STEP in the conifer set) and a shade (0..1: the inside and underside of the crown are darker).
 * The same arrays every call -- treat them as read-only.
 */
export function crownShape(name) {
  if (crownCache.has(name)) return crownCache.get(name);
  const tier = CROWN_TIERS[name];
  if (!tier) throw new Error(`unknown crown tier: ${name}`);
  const random = seeded(name === 'fine' ? 0x1f1e : 0xc0a5);
  const sets = [intoUnitFrame(broadleafShape(tier, random)), intoUnitFrame(coniferShape(tier, random))];
  const count = sets[0].vertices.length + sets[1].vertices.length;
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), leaf = new Float32Array(count * 4);
  const index = [];
  let offset = 0;
  sets.forEach((shape, set) => {
    shape.vertices.forEach((vertex, k) => {
      position.set(vertex.position, (offset + k) * 3);
      normal.set(vertex.normal, (offset + k) * 3);
      leaf.set([vertex.u, vertex.v, vertex.kind + set * KIND_SET_STEP, Math.min(1, vertex.shade)], (offset + k) * 4);
    });
    for (const i of shape.indices) index.push(offset + i);
    offset += shape.vertices.length;
  });
  const crown = {
    position, normal, leaf, index: new Uint16Array(index),
    triangles: { broadleaf: sets[0].indices.length / 3, conifer: sets[1].indices.length / 3 }
  };
  crownCache.set(name, crown);
  return crown;
}

// ---------------------------------------------------------------- which look a tree gets

// Two numbers in [0, 1) from a spot, the same for the same tree on every visit.
const spotHash = (x, z, salt) => Math.abs(Math.sin(x * 12.9898 + z * 78.233 + salt) * 43758.5453) % 1;

/** m: a register broadleaf lower than this is a small ornamental tree. */
export const SMALL_TREE_HEIGHT = 7.5;
/** A register broadleaf at least this tall and no wider than this share of its height is columnar (a poplar). */
export const COLUMNAR = Object.freeze({ height: 10, slender: 0.3 });
/** m: a register broadleaf with a crown at least this wide (and tall enough for it) may be a chestnut-like tree. */
export const WIDE_CROWN = Object.freeze({ crown: 9, height: 12 });

/** Whether a register row's broadleaf is columnar: tall and slender. The species is not in the sidecar, the shape is. */
export const isColumnar = ({ height, crown, kind }) => kind !== 1 && height >= COLUMNAR.height && crown / height <= COLUMNAR.slender;

/**
 * A tree's look, four floats for the shader: [atlas cell (LEAF), crown set (CROWN_SET), tint 0..1, seed 0..1]. The tint
 * shifts the green from tree to tree, the seed is the tree's own phase in the wind.
 */
function look(cell, set, x, z) {
  return [cell, set, spotHash(x, z, 1.7), spotHash(x, z, 5.3)];
}

/** A register tree's look from its row values: conifer, small ornamental, columnar, wide (chestnut-like for two in three) or the round broadleaf. */
export function streetTreeLook({ height, crown, kind }, x, z) {
  if (kind === 1) return look(LEAF.needle, CROWN_SET.conifer, x, z);
  if (height < SMALL_TREE_HEIGHT) return look(LEAF.small, CROWN_SET.broadleaf, x, z);
  if (isColumnar({ height, crown, kind })) return look(LEAF.small, CROWN_SET.broadleaf, x, z);
  const wide = crown >= WIDE_CROWN.crown && height >= WIDE_CROWN.height;
  if (wide && spotHash(x, z, 9.1) < 0.66) return look(LEAF.chestnut, CROWN_SET.broadleaf, x, z);
  return look(LEAF.broad, CROWN_SET.broadleaf, x, z);
}

/** A park tree's look: OSM gives no species, so most are round broadleaves, one in four chestnut-like, a few light-leaved. */
export function parkTreeLook(x, z) {
  const pick = spotHash(x, z, 9.1);
  const cell = pick < 0.65 ? LEAF.broad : pick < 0.9 ? LEAF.chestnut : LEAF.small;
  return look(cell, CROWN_SET.broadleaf, x, z);
}

/** m: the forest is mixed in stands about this wide -- conifers here, broadleaves there, never tree by tree. */
export const FOREST_STAND = 45;

/** A forest tree's look: a conifer or a broadleaf by its stand (FOREST_STAND), with a few of the other kind in between. */
export function forestTreeLook(x, z) {
  const stand = spotHash(Math.floor(x / FOREST_STAND), Math.floor(z / FOREST_STAND), 3.1);
  const conifer = stand * 0.7 + spotHash(x, z, 9.1) * 0.3 < 0.42;
  if (conifer) return look(LEAF.needle, CROWN_SET.conifer, x, z);
  return look(spotHash(x, z, 2.3) < 0.75 ? LEAF.broad : LEAF.chestnut, CROWN_SET.broadleaf, x, z);
}
