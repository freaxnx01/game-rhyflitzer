// PoC Zürich (#2853): the triangles of one free-standing roof (a row of data/open-roofs.json) -- a slab with its top, its
// underside and its edge, standing level on posts -- with a colour and a glow per vertex, and the posts as car obstacles.
// Pure: no three.js, no DOM; the polygon triangulation is injected (three's ShapeUtils.triangulateShape contract: index
// triples into `[...contour, ...holes.flat()]`).
import { KIND, LOOK, insetRing, ringArea } from './zuerich-open-roofs.js';
import { pointInRing } from './zuerich-geom.js';

// sRGB hex -> the linear [r, g, b] a vertex colour holds
function linear(hex) {
  const channel = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
  return [channel(((hex >> 16) & 255) / 255), channel(((hex >> 8) & 255) / 255), channel((hex & 255) / 255)];
}

const style = (thickness, post, top, edge, under, glow) =>
  Object.freeze({ thickness, post, top: linear(top), edge: linear(edge), under: linear(under), postColour: linear(0x6b7075), glow, sides: 6 });

/**
 * How a roof of each kind is drawn: the slab's thickness and the post's radius in m, the colours of the top, the edge and the
 * underside, and how much the underside glows at night (0..1: the lamps under a shelter, the bright ceiling of a petrol station).
 */
export const ROOF_STYLE = Object.freeze({
  [KIND.plain]: style(0.16, 0.06, 0x6a6d70, 0x74787d, 0xb4b7ba, 0),
  [KIND.stop]: style(0.14, 0.07, 0x626a70, 0x4f565c, 0xc9cdd0, 0.35),
  [KIND.fuel]: style(0.7, 0.22, 0x8a8e91, 0xe9eaea, 0xdfe1e2, 0.9),
  [KIND.platform]: style(0.3, 0.12, 0x6b7074, 0x6c7176, 0xc0c3c6, 0.3),
  [KIND.bike]: style(0.08, 0.04, 0x70777b, 0x7b8388, 0xb1b6b9, 0)
});

/**
 * The Bellevue's roofs (Hermann Herter, 1938): a cream concrete slab that thins out to a rim of `rim` m and is `belly` m deep
 * `inset` m inside it, on round columns of radius `column` that flare out to `head` under the slab over their top `flare` m.
 * The underside is lit from the column heads at night.
 */
export const HERTER = Object.freeze({ rim: 0.12, belly: 0.5, inset: 2.6, column: 0.2, head: 0.9, flare: 0.9, sides: 12,
  top: linear(0x8f8c83), edge: linear(0xf0ead9), under: linear(0xf3ecd8), columnColour: linear(0xe9e2cf) });

const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, k) => [flat[2 * k], flat[2 * k + 1]]);

function shoelace(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return sum;
}

const emptyShape = () => ({ positions: [], indices: [], colours: [], glow: [], props: [] });

function addVertex(shape, x, y, z, colour, glow) {
  shape.positions.push(x, y, z);
  shape.colours.push(colour[0], colour[1], colour[2]);
  shape.glow.push(glow);
  return shape.positions.length / 3 - 1;
}

// A flat cap over `ring` minus `holes` at height y, facing up or down.
function addCap(shape, ring, holes, y, up, colour, glow, triangulate) {
  const points = [...ring, ...holes.flat()];
  const base = shape.positions.length / 3;
  for (const [x, z] of points) addVertex(shape, x, y, z, colour, glow);
  for (const [a, b, c] of triangulate(ring, holes)) {
    const facesUp = (points[b][1] - points[a][1]) * (points[c][0] - points[a][0]) - (points[b][0] - points[a][0]) * (points[c][1] - points[a][1]) > 0;
    shape.indices.push(base + a, base + (facesUp === up ? b : c), base + (facesUp === up ? c : b));
  }
}

// A band between two rings of the same length, `outer` at y0 and `inner` at y1, a quad per edge with its own corners (a hard
// edge). `outwards`: the band faces away from the ring's inside (an edge wall, an underside seen from below sloping inwards).
function addBand(shape, outer, y0, inner, y1, outwards, colour, glow) {
  const flip = (shoelace(outer) > 0) !== outwards;
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    const a = addVertex(shape, outer[i][0], y0, outer[i][1], colour, glow);
    const b = addVertex(shape, outer[j][0], y0, outer[j][1], colour, glow);
    const c = addVertex(shape, inner[j][0], y1, inner[j][1], colour, glow);
    const d = addVertex(shape, inner[i][0], y1, inner[i][1], colour, glow);
    if (flip) shape.indices.push(a, c, b, a, d, c);
    else shape.indices.push(a, b, c, a, c, d);
  }
}

// A round column from y0 to y1 whose radius goes from r0 to r1, its corners shared (so it shades round).
function addTube(shape, x, z, r0, y0, r1, y1, sides, colour, glow) {
  const base = shape.positions.length / 3;
  for (let k = 0; k < sides; k++) {
    const angle = (2 * Math.PI * k) / sides;
    addVertex(shape, x + r0 * Math.cos(angle), y0, z + r0 * Math.sin(angle), colour, 0);
    addVertex(shape, x + r1 * Math.cos(angle), y1, z + r1 * Math.sin(angle), colour, glow);
  }
  for (let k = 0; k < sides; k++) {
    const a = base + 2 * k;
    const b = base + 2 * ((k + 1) % sides);
    shape.indices.push(a, a + 1, b + 1, a, b + 1, b);
  }
}

// How far inside the rim a Herter roof is at its full depth: HERTER.inset, less on a narrow roof and where a kiosk stands close
// to the edge. 0 when the ring cannot be inset (a concave outline folds).
function bellyInset(ring, holes) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const narrow = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  let inset = Math.min(HERTER.inset, narrow * 0.25);
  for (;;) {
    const inner = insetRing(ring, inset);
    const sound = ringArea(inner) < ringArea(ring) && inner.every(([x, z]) => pointInRing(x, z, ring))
      && holes.every((hole) => hole.every(([x, z]) => pointInRing(x, z, inner)));
    if (sound) return inset;
    if (inset < 0.3) return 0;
    inset /= 2;
  }
}

function addFlatSlab(shape, ring, holes, top, look, triangulate) {
  const under = top - look.thickness;
  addCap(shape, ring, holes, top, true, look.top, 0, triangulate);
  addCap(shape, ring, holes, under, false, look.under, look.glow, triangulate);
  addBand(shape, ring, top, ring, under, true, look.edge, 0);
  for (const hole of holes) addBand(shape, hole, top, hole, under, false, look.edge, 0);
  return under;
}

function addHerterSlab(shape, ring, holes, top, triangulate) {
  const inset = bellyInset(ring, holes);
  const under = top - HERTER.belly;
  addCap(shape, ring, holes, top, true, HERTER.top, 0, triangulate);
  addBand(shape, ring, top, ring, top - HERTER.rim, true, HERTER.edge, 0);
  if (inset > 0) {
    const inner = insetRing(ring, inset);
    addBand(shape, ring, top - HERTER.rim, inner, under, true, HERTER.under, 1);
    addCap(shape, inner, holes, under, false, HERTER.under, 1, triangulate);
  } else {
    addCap(shape, ring, holes, top - HERTER.rim, false, HERTER.under, 1, triangulate);
  }
  for (const hole of holes) addBand(shape, hole, top, hole, under, false, HERTER.edge, 0);
  return inset > 0 ? under : top - HERTER.rim;
}

/**
 * One roof's triangles: `{ positions, indices, colours (linear rgb per vertex), glow (0..1 per vertex), props }`. `row` is a
 * row of data/open-roofs.json (`{ k, h, s?, r, o?, p? }`), `groundAt(x, z)` the ground it stands on: the slab lies level, its
 * top `h` over the highest ground under its outline, and each post reaches from its own ground up to the underside. `props`
 * are the posts as car obstacles (zuerich-props.js): the roof itself is none, a car passes below.
 */
export function roofShape(row, groundAt, triangulate) {
  const ring = pairs(row.r);
  const holes = (row.o ?? []).map(pairs);
  const herter = row.s === LOOK.herter;
  const look = ROOF_STYLE[row.k];
  const top = Math.max(...ring.map(([x, z]) => groundAt(x, z))) + row.h;
  const shape = emptyShape();
  const under = herter ? addHerterSlab(shape, ring, holes, top, triangulate) : addFlatSlab(shape, ring, holes, top, look, triangulate);
  for (const [x, z] of pairs(row.p ?? [])) {
    const foot = groundAt(x, z);
    if (herter) {
      const neck = Math.max(foot, under - HERTER.flare);
      addTube(shape, x, z, HERTER.column, foot, HERTER.column, neck, HERTER.sides, HERTER.columnColour, 0);
      addTube(shape, x, z, HERTER.column, neck, HERTER.head, under, HERTER.sides, HERTER.columnColour, 1);
    } else {
      addTube(shape, x, z, look.post, foot, look.post, under, look.sides, look.postColour, 0);
    }
    shape.props.push({ kind: 'roofPost', x, z, r: herter ? HERTER.column : look.post, y0: foot, y1: under });
  }
  return shape;
}
