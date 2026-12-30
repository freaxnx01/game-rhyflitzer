// PoC Zürich (#1485, #1572): TSL facade materials. One material per kind of ground storey (#2845: the era rides in
// the `era` attribute), not per building, and one for all
// houses with photo-derived values (#1504). Every wall carries
//   `uv`      (metres along the wall, metres up from the facade's ground)
//   `facade`  (bay width, upper storey height, seed): the wall's length is a whole number of bays, so a window is never cut
//   `wallTop` eaves, `rowStart` where the window rows start (#1543), `levels` (ground storey height, top of the storeys),
//   `shop`    the ground storey's layout (zuerich-shopfront.js groundLayout), all in metres over the facade's ground.
// #1572: the wall is still one flat quad. Depth is drawn: every opening is a recess whose back (the glass) is found along the
// view ray, so the reveals show and shift as the camera moves, and the wall casts the sun's shadow into them.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, color, attribute, uv, texture, floor, fract, max, min, mix, step, select, smoothstep, fwidth, clamp, abs,
  length, sin, cos, sign, dot, int, uniformArray, pow, normalize, positionWorld, cameraPosition
} from 'three/tsl';
import { cityUniforms, noise2D } from './zuerich-materials.js';
import { SHOP } from './zuerich-shopfront.js';
import { ERAS } from './zuerich-facade-rules.js';

// The seed is a whole number riding in a vertex attribute: interpolation leaves it a hair off, and a hash fed with
// that hair (times 43758) turns into per-pixel noise. Rounding gives every pixel of a wall the identical seed.
const wallSeed = () => floor(attribute('facade', 'vec3').z.add(0.5));

const hash = Fn(([p]) => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453)));

// 1 where p lies in [a, b], with a one-footprint (fw) soft edge
const span = (p, a, b, fw) => clamp(p.sub(a).div(fw).add(0.5), 0.0, 1.0).mul(clamp(float(b).sub(p).div(fw).add(0.5), 0.0, 1.0));
// a line of half-width `half` around distance 0, with the same soft edge
const line = (distance, half, fw) => clamp(float(half).sub(distance).div(fw).add(0.5), 0.0, 1.0);
// a shadow that is full at distance 0 and gone at `reach`
const fall = (distance, reach) => float(1.0).sub(smoothstep(0.0, reach, distance));
const not = (mask) => float(1.0).sub(mask);

// Per era: plaster colours, the stone of surrounds and sills, the casement's paint, the window (share of the bay and of the
// storey; `band` = one strip of glass per storey), how deep it sits in the wall, the width of its stone surround, the share of
// houses with shutters, string courses, the share of windows lit at night, and how the wall takes the light.
const ERA_LOOK = {
  pre1850: { walls: [0xe6d6b0, 0xc9a77c], stone: 0xb8ab94, casement: 0xe9e5db, window: [0.42, 0.52], band: false, depth: 0.22, surround: 0.1, shutters: 0.55, cornice: false, lit: 0.45, metal: 0.0, rough: 0.92 },
  gruenderzeit: { walls: [0xdccfb4, 0xb8a68a], stone: 0xa89c86, casement: 0xe6e1d6, window: [0.4, 0.58], band: false, depth: 0.24, surround: 0.13, shutters: 0.12, cornice: true, lit: 0.5, metal: 0.0, rough: 0.9 },
  interwar: { walls: [0xd6cfc0, 0xc2b8a4], stone: 0xaaa293, casement: 0xdedad0, window: [0.46, 0.5], band: false, depth: 0.18, surround: 0.07, shutters: 0.22, cornice: false, lit: 0.4, metal: 0.0, rough: 0.9 },
  postwar: { walls: [0xb4b0a6, 0x9b978d], stone: 0x8d897f, casement: 0xc9c7c0, window: [0.6, 0.5], band: false, depth: 0.14, surround: 0.04, shutters: 0.0, cornice: false, lit: 0.35, metal: 0.05, rough: 0.88 },
  modern: { walls: [0x7f8a96, 0x65707c], stone: 0x5a636d, casement: 0x30353b, window: [0.94, 0.64], band: true, depth: 0.1, surround: 0.03, shutters: 0.0, cornice: false, lit: 0.4, metal: 0.35, rough: 0.35 },
  unknown: { walls: [0xb2b2b2, 0xb2b2b2], stone: 0x9a9a9a, casement: 0xd0d0d0, window: [0.38, 0.44], band: false, depth: 0.14, surround: 0.05, shutters: 0.0, cornice: false, lit: 0.25, metal: 0.0, rough: 0.9 }
};
const SHOP_PAINTS = [0x24262a, 0x22382b, 0x4a2622, 0x47392a, 0x1f2a3a, 0xd9d3c5];
const SHUTTER_PAINTS = [0x3f6b45, 0x4b6a82, 0x6a4a34, 0x7a2f3a, 0xa9a59b];
const SHOP_LIT = 0.7;                 // share of shops lit at night
const SHOP_NIGHT_LIGHT = 0.16;        // how bright the others stay
const WINDOW_GLOW = color(0xffd9a0).mul(1.6);
const SHOP_GLOW = color(0xff9f55).mul(1.25);   // warmer and no brighter than a lit window: a panel, not a lamp
const IRON = color(0x1f2226);
const PLINTH_STONE = color(0x7b756c);
const DARK_ROOM = color(0x14181d);
const GLASS_SHADE = 0.7;              // how much of the daylight a pane keeps off what is behind it

// metres
const SILL_DROP = 0.09;        // thickness of the stone sill under a window
const SILL_REACH = 0.13;       // how far it runs past the opening on each side
const WINDOW_SILL = 0.9;       // parapet under an upper window
const CASEMENT = 0.055;        // the wooden frame around the glass
const GLAZING_BAR = 0.022;     // half the width of the post between two leaves
const COURSE = 0.11;           // half the height of the string course over the ground storey
const EAVES_BAND = 0.32;       // the cornice under the eaves
const PLINTH = 0.5;            // the stone base of the wall
const STALL = 0.5;             // the riser under a shop window
const FASCIA = 0.8;            // from the top of the shop window to the ground storey's ceiling line
const BAR_PITCH = 0.13;        // between balcony bars
const ARCADE_DEPTH = 3.2;      // from the arches to the back wall of the arcade
const ARCADE_PIER = 0.7;       // thickness of the arcade's piers
const RUSTIC_COURSE = 0.62;    // height of a course of a rusticated base
const LOUVRE_PITCH = 0.3;      // between the slats of a belfry opening

/** One of `paints` (hex colours) by r in 0..1. */
const pickPaint = (paints, r) => paints.slice(1).reduce((picked, hex, i) => mix(picked, color(hex), step((i + 1) / paints.length, r)), color(paints[0]));

/** The wall's own frame: metres, the storey grid, and where the view ray and the sunlight go behind the wall's surface. */
function wallFrame() {
  const facade = attribute('facade', 'vec3');
  const levels = attribute('levels', 'vec2');
  const shop = attribute('shop', 'vec2');
  const normal = normalize(attribute('normal', 'vec3'));
  const along = vec3(normal.z, 0.0, normal.x.negate());   // the way `uv.x` grows on a wall of an outward ring
  const view = positionWorld.sub(cameraPosition);
  const into = max(dot(view, normal).negate(), 0.001);
  const viewLength = max(length(view), 0.001);
  const sun = cityUniforms.uSkySunDir;
  return {
    x: uv().x,
    y: uv().y,
    bayWidth: max(facade.x, 0.001),
    hasBays: step(0.001, facade.x),
    storey: max(facade.y, 0.001),
    seed: wallSeed(),
    wallTop: attribute('wallTop', 'float'),
    rowStart: attribute('rowStart', 'float'),
    ground: levels.x,
    rowsTop: levels.y,
    unitWidth: shop.x,
    unitCount: shop.y,
    fw: vec2(max(fwidth(uv().x), 0.0001), max(fwidth(uv().y), 0.0001)),
    // metres a ray moves along the wall and up for every metre it goes in behind the surface
    ray: clamp(vec2(dot(view, along), view.y).div(into), -6.0, 6.0),
    // the same for the sunlight, followed back towards the sun; `sunAlong` says which jamb of an opening is lit
    sunRay: clamp(vec2(dot(sun, along), sun.y).div(max(dot(sun, normal), 0.08)), -4.0, 4.0),
    sunAlong: dot(sun, along),
    facing: into.div(viewLength),
    viewUp: view.y.div(viewLength),
    viewAlong: dot(view, along).div(viewLength)
  };
}

// Mask of an opening around its centre: p across and up from the centre in metres, half-size h. `arch` (a node, or null for a
// plain rectangle) blends in a segmental head: an ellipse on top of the rectangle. `pointed` (a node, or null) blends in a
// Gothic head instead: two arcs, each struck from the foot of the other.
function openingMask(p, h, arch, fw, pointed = null) {
  const px = abs(p.x);
  const rect = span(px, -1.0, h.x, fw.x).mul(span(abs(p.y), -1.0, h.y, fw.y));
  if (pointed) return mix(openingMask(p, h, arch, fw), pointedMask(p, h, fw), pointed);
  if (!arch) return rect;
  const ry = min(h.x, h.y.mul(0.9));
  const spring = h.y.sub(ry);
  const e = length(vec2(px.div(max(h.x, 0.001)), p.y.sub(spring).div(max(ry, 0.001))));
  const headD = e.sub(1.0).mul(min(h.x, ry));
  const lowerD = max(px.sub(h.x), h.y.negate().sub(p.y));
  const d = select(p.y.greaterThan(spring), headD, lowerD);
  const archMask = clamp(float(0.5).sub(d.div(max(fw.x, fw.y))), 0.0, 1.0);
  return mix(rect, archMask, arch);
}

function pointedMask(p, h, fw) {
  const px = abs(p.x);
  const spring = h.y.sub(min(h.x.mul(1.732), h.y.mul(1.4)));
  const headD = length(vec2(px.add(h.x), p.y.sub(spring))).sub(h.x.mul(2.0));
  const lowerD = max(px.sub(h.x), h.y.negate().sub(p.y));
  return clamp(float(0.5).sub(select(p.y.greaterThan(spring), headD, lowerD).div(max(fw.x, fw.y))), 0.0, 1.0);
}

/**
 * An opening `depth` metres deep, seen at the wall's surface point p (metres from the opening's centre, half-size h):
 *   open    1 where the surface is cut away
 *   back    1 where the view ray reaches the back of the recess (the glass)
 *   reveal  1 where it ends on the head, the sill or a jamb instead
 *   q       where on the back it lands, in the same metres
 *   shade   how bright that reveal is: the head dark, the sill bright, a jamb by the sun
 *   sunlit  1 where the sun reaches the back, less in the shadow the wall casts into the recess
 * `mirror` is -1 where p.x runs against the wall's own direction (a mirrored shop).
 */
function recess(f, p, h, depth, arch = null, mirror = float(1.0), pointed = null) {
  const ray = vec2(f.ray.x.mul(mirror), f.ray.y);
  const sunRay = vec2(f.sunRay.x.mul(mirror), f.sunRay.y);
  const q = p.add(ray.mul(depth));
  const open = openingMask(p, h, arch, f.fw, pointed);
  const back = openingMask(q, h, arch, f.fw, pointed).mul(open);
  const lit = openingMask(q.add(sunRay.mul(depth)), h, arch, f.fw, pointed);
  const overTop = step(h.y, q.y);
  const under = step(q.y, h.y.negate());
  const jambSun = max(f.sunAlong.mul(mirror).mul(select(q.x.greaterThan(0.0), float(-1.0), float(1.0))), 0.0);
  const jamb = float(0.5).add(jambSun.mul(0.55));
  const shade = mix(mix(jamb, float(0.38), overTop), float(1.0), under.mul(not(overTop)));
  return { open, back, reveal: open.mul(not(back)), q, shade, sunlit: mix(float(0.55), float(1.0), lit) };
}

/** What the sky and the street put on a pane, by where the mirrored view ray goes; `wobble` tilts each pane a little. */
function paneReflection(f, wobble) {
  const up = f.viewUp.add(wobble.sub(0.5).mul(0.07));
  const skyline = sin(f.viewAlong.mul(9.0).add(f.seed)).mul(0.02).add(sin(f.viewAlong.mul(23.0).add(wobble.mul(6.0))).mul(0.012)).add(0.1);
  const sky = mix(cityUniforms.uSkyHorizonColor, cityUniforms.uSkyTopColor, smoothstep(-0.15, 0.55, up));
  const street = cityUniforms.uSkyHorizonColor.mul(0.09);   // the far side of the street: in the pane it is dark against the sky
  const seen = mix(street, sky, smoothstep(skyline.sub(0.06), skyline.add(0.08), up));
  const fresnel = pow(not(clamp(f.facing, 0.0, 1.0)), 5.0).mul(0.9).add(0.26);
  return seen.mul(fresnel);
}

/**
 * A window behind its glass at q (half-size h): the wooden casement around it, a post between the leaves (posts every 1.1 m in a
 * band), a transom in a tall one, and behind the glass a dark room, a pair of curtains or a blind, by the cell's hashes r.
 * Returns { colour, glass, cover } -- glass is 1 on the panes, cover 1 where a curtain or blind hangs (never with `bare`).
 */
function casementWindow(f, q, h, r, casementColour, band, bare = false) {
  const edge = not(span(abs(q.x), -1.0, h.x.sub(CASEMENT), f.fw.x).mul(span(abs(q.y), -1.0, h.y.sub(CASEMENT), f.fw.y)));
  const pairPost = line(abs(q.x), GLAZING_BAR, f.fw.x).mul(step(0.36, h.x));
  const bandPost = line(abs(fract(q.x.div(1.1)).sub(0.5)).mul(1.1), GLAZING_BAR, f.fw.x);
  const transom = line(abs(q.y.sub(h.y.mul(0.42))), GLAZING_BAR, f.fw.y).mul(step(0.72, h.y));
  const wood = clamp(max(max(edge, mix(pairPost, bandPost, band)), transom), 0.0, 1.0);

  const room = mix(DARK_ROOM, color(0x2c2f33), r.x);
  if (bare) return { colour: mix(room, casementColour, wood), glass: not(wood), cover: float(0.0) };   // a hall or a nave: no curtains
  const folds = sin(q.x.mul(48.0)).mul(0.12).add(0.88);
  const drawn = step(h.x.mul(r.y.mul(0.55).add(0.2)), abs(q.x));
  const curtain = step(r.z, 0.42).mul(mix(drawn, float(1.0), step(r.z, 0.1)));
  const blindDrop = h.y.sub(h.y.mul(2.0).mul(r.y.mul(0.7).add(0.15)));
  const blind = step(0.86, r.z).mul(step(blindDrop, q.y));
  const slats = step(0.5, fract(q.y.div(0.05))).mul(0.1).add(0.9);
  const behind = mix(mix(room, color(0xb7b0a2).mul(folds).mul(0.62), curtain), color(0xbdb9af).mul(slats).mul(0.7), blind);
  return { colour: mix(behind, casementColour, wood), glass: not(wood), cover: max(curtain, blind) };
}

/** Plaster, stone and the wall's base: a shade per house, clouds of a few metres, a finer mottle and the render's grain close up. */
function wallSurfaces(f, look) {
  const at = vec2(f.x, f.y);
  const clouds = noise2D(at.mul(0.33).add(f.seed.mul(1.7)));
  const mottle = noise2D(at.mul(2.6).add(f.seed));
  const grain = hash(floor(at.mul(60.0))).sub(0.5).mul(not(smoothstep(0.01, 0.04, max(f.fw.x, f.fw.y))));
  const weathered = float(1.0).add(clouds.sub(0.5).mul(0.11)).add(mottle.sub(0.5).mul(0.05)).add(grain.mul(0.07));
  const splash = mix(float(0.9), float(1.0), smoothstep(0.3, 2.2, f.y));   // the foot of a wall is a little dirtier
  const stone = look.stone.mul(float(1.0).add(mottle.sub(0.5).mul(0.08)));
  // a rusticated base (`look.rustic` metres high): courses of blocks with deep joints between them
  const groove = look.rustic
    ? line(abs(fract(f.y.div(RUSTIC_COURSE)).sub(0.5)).mul(RUSTIC_COURSE), 0.045, f.fw.y).mul(step(f.y, look.rustic)).mul(not(smoothstep(0.08, 0.25, f.fw.y)))
    : float(0.0);
  const rusticShade = look.rustic ? mix(float(1.0), float(0.9), step(f.y, look.rustic)).mul(mix(float(1.0), float(0.6), groove)) : float(1.0);
  return {
    plaster: look.plaster.mul(weathered).mul(splash).mul(rusticShade),
    stone,
    plinth: span(f.y, -99.0, PLINTH, f.fw.y),
    plinthColour: mix(PLINTH_STONE, stone, 0.35).mul(mix(float(0.92), float(1.1), smoothstep(PLINTH - 0.07, PLINTH, f.y))),
    // the joints of dressed stone, gone once they are thinner than a pixel
    joints: line(abs(fract(f.y.div(0.44)).sub(0.5)).mul(0.44), 0.008, f.fw.y).mul(not(smoothstep(0.02, 0.06, f.fw.y)))
  };
}

/** The upper storeys: per bay and storey a recessed window with surround, sill, hood and shutters; balconies; string courses. */
function upperStoreys(f, look, s, rowsOn) {
  const { fw } = f;
  const bayAt = f.x.div(f.bayWidth);
  const storeyAt = f.y.sub(f.ground).div(f.storey);
  const storeyIndex = floor(storeyAt);
  const cell = vec2(floor(bayAt), storeyIndex).add(vec2(fract(f.seed.mul(0.618)).mul(17.0), fract(f.seed.mul(0.377)).mul(23.0)));
  const r = vec3(hash(cell), hash(cell.add(vec2(5.2, 1.3))), hash(cell.add(vec2(1.7, 9.2))));
  // `look.share` of the bays have a window (a castle wall), all of them without it
  const on = look.share ? rowsOn.mul(step(hash(cell.add(vec2(3.7, 4.1))), look.share)) : rowsOn;
  const fromAxis = fract(bayAt).sub(0.5).mul(f.bayWidth);
  const overFloor = fract(storeyAt).mul(f.storey);
  const single = not(look.band);
  const halfWidth = mix(min(look.windowWidth.mul(f.bayWidth).mul(0.5), f.bayWidth.mul(0.5).sub(0.22)), f.bayWidth.mul(0.5).sub(0.03), look.band);
  const windowHeight = clamp(look.windowHeight.mul(f.storey), 1.05, f.storey.sub(0.7));
  const sillAt = min(float(WINDOW_SILL), f.storey.sub(windowHeight).mul(0.62));
  const half = vec2(halfWidth, windowHeight.mul(0.5));
  const p = vec2(fromAxis, overFloor.sub(sillAt).sub(half.y));
  const win = recess(f, p, half, look.depth, look.arch, float(1.0), look.pointed ?? null);
  // `look.hall`: a wide opening is glazed between posts like a band, and no curtain hangs in it
  const glazing = casementWindow(f, win.q, half, r, look.casement, look.hall ? max(look.band, step(1.2, half.x)) : look.band, Boolean(look.hall));
  // `look.louvre`: slats instead of glass, as in the sound openings of a belfry
  const slat = fract(win.q.y.div(LOUVRE_PITCH));
  const slats = mix(color(0x14110e), color(0x54473a).mul(mix(float(0.7), float(1.1), slat)), step(0.4, slat));
  const pane = look.louvre ? { colour: mix(glazing.colour, slats, look.louvre), glass: glazing.glass.mul(not(look.louvre)), cover: glazing.cover } : glazing;
  const surroundHalf = half.add(look.surround);
  const surround = openingMask(p, surroundHalf, look.arch, fw, look.pointed ?? null).mul(not(win.open));
  const sillReach = half.x.add(look.surround).add(SILL_REACH);
  const underSill = half.y.negate().sub(SILL_DROP).sub(p.y);
  const sill = span(abs(p.x), -1.0, sillReach, fw.x).mul(span(p.y, half.y.negate().sub(SILL_DROP), half.y.negate(), fw.y)).mul(single);
  const sillShadow = span(abs(p.x), -1.0, sillReach, fw.x).mul(fall(underSill, 0.26)).mul(step(0.0, underSill)).mul(single);
  // a hood over the window on a house with string courses
  const hood = span(abs(p.x), -1.0, sillReach, fw.x).mul(span(p.y.sub(surroundHalf.y), 0.0, 0.07, fw.y)).mul(look.cornice).mul(look.arch ? not(look.arch) : 1.0).mul(look.pointed ? not(look.pointed) : 1.0).mul(single);

  // shutters: a leaf of slats on each side of the opening where the bay has room for one
  const leafWidth = clamp(min(half.x.mul(0.92), f.bayWidth.mul(0.5).sub(half.x).sub(look.surround).sub(0.05)), 0.0, 9.0);
  const leafAcross = abs(p.x).sub(half.x.add(look.surround).add(0.015));
  const leafOn = step(0.16, leafWidth).mul(look.hasShutter).mul(single);
  const leaf = span(leafAcross, 0.0, leafWidth, fw.x).mul(span(abs(p.y), -1.0, half.y.add(0.02), fw.y)).mul(leafOn);
  const leafRim = not(span(leafAcross, 0.035, leafWidth.sub(0.035), fw.x).mul(span(abs(p.y), -1.0, half.y.sub(0.03), fw.y)));
  const slatShade = mix(mix(float(0.62), float(1.06), fract(p.y.div(0.06))), float(0.86), smoothstep(0.012, 0.04, fw.y));
  const leafShadow = span(leafAcross, leafWidth, leafWidth.add(0.05), fw.x).mul(span(abs(p.y), -1.0, half.y, fw.y)).mul(leafOn);
  const shutterColour = look.shutter.mul(mix(slatShade, float(0.8), leafRim.mul(0.6)));

  // iron balconies on every second upper storey
  const reach = min(half.x.add(0.3), f.bayWidth.mul(0.5).sub(0.1));
  const oddStorey = not(step(0.25, abs(fract(storeyIndex.mul(0.5)).sub(0.5))));
  const across = span(abs(p.x), -1.0, reach, fw.x);
  const barDistance = abs(fract(abs(p.x).div(BAR_PITCH)).sub(0.5)).mul(BAR_PITCH);
  const bars = mix(line(barDistance, 0.012, fw.x), float(0.22), smoothstep(0.03, 0.1, fw.x)).mul(span(overFloor, 0.13, 0.96, fw.y));
  const balcony = max(max(span(overFloor, 0.0, 0.13, fw.y), span(overFloor, 0.93, 0.99, fw.y)), bars).mul(across).mul(oddStorey).mul(look.balcony).mul(on);

  // a string course on every floor line, with its shadow on the wall under it
  const toFloor = min(fract(storeyAt), not(fract(storeyAt))).mul(f.storey);
  const floorLine = step(0.5, floor(storeyAt.add(0.5))).mul(rowsOn).mul(look.cornice);
  const course = line(toFloor, COURSE * 0.7, fw.y).mul(floorLine);
  const courseShadow = step(0.5, fract(storeyAt)).mul(fall(toFloor.sub(COURSE * 0.7), 0.24)).mul(floorLine);

  let wall = s.plaster;
  wall = mix(wall, wall.mul(0.72), max(max(sillShadow.mul(0.8), leafShadow).mul(on), courseShadow.mul(0.85)));
  wall = mix(wall, s.stone.mul(1.04), max(surround, hood).mul(on));
  wall = mix(wall, s.stone.mul(1.12), sill.mul(on));
  wall = mix(wall, shutterColour, leaf.mul(on));
  wall = mix(wall, s.stone, course);
  // the recess itself: reveals in the wall's own plaster, the window at the back in the shadow of head and jamb
  wall = mix(wall, mix(s.plaster, s.stone, 0.4).mul(win.shade), win.reveal.mul(on));
  wall = mix(wall, pane.colour.mul(win.sunlit), win.back.mul(on));
  return {
    wall, balcony, bayAt, storeyAt, fromAxis, half, wobble: r.y,
    glass: win.back.mul(pane.glass).mul(on),
    // a lit room is brightest under its lamp, and a curtain spreads the light over the whole window
    glow: WINDOW_GLOW.mul(mix(float(0.55), float(1.0), pane.cover)).mul(mix(float(0.7), float(1.1), smoothstep(half.y.negate(), half.y, win.q.y))).mul(step(r.x, look.lit))
  };
}

/** Shops: whole units of `unitWidth`, each a glazed door beside a pier and panes between mullions over a riser, under a fascia. */
function shopGround(f, s) {
  const { fw } = f;
  const top = max(f.ground.sub(FASCIA), 1.2);
  const unitWidth = max(f.unitWidth, 0.001);
  const unitIndex = floor(f.x.div(unitWidth));
  const unitHash = vec2(unitIndex, f.seed);
  const u2 = hash(unitHash.add(vec2(3.3, 7.1)));
  const flip = step(0.5, hash(unitHash.add(vec2(9.1, 2.7))));
  const mirror = mix(float(1.0), float(-1.0), flip);
  const inUnit = fract(f.x.div(unitWidth)).mul(unitWidth);
  const xm = mix(inUnit, unitWidth.sub(inUnit), flip);
  const paint = pickPaint(SHOP_PAINTS, hash(unitHash));
  const roomForDoor = step(2 * SHOP.pier + SHOP.door, unitWidth);

  const doorHalf = vec2(SHOP.door / 2, top.sub(0.06).mul(0.5));
  const door = recess(f, vec2(xm.sub(SHOP.pier + SHOP.door / 2), f.y.sub(0.06).sub(doorHalf.y)), doorHalf, 0.32, null, mirror);
  const doorUp = door.q.y.add(doorHalf.y);
  const doorRim = not(span(abs(door.q.x), -1.0, doorHalf.x.sub(0.09), fw.x).mul(span(doorUp, 0.28, doorHalf.y.mul(2.0).sub(0.09), fw.y)));
  const doorHead = line(abs(doorUp.sub(2.12)), 0.035, fw.y).mul(step(2.4, doorHalf.y.mul(2.0)));
  const pushBar = line(abs(door.q.x.sub(doorHalf.x.mul(0.55))), 0.016, fw.x).mul(span(doorUp, 0.85, 1.35, fw.y));
  const doorFrame = clamp(max(doorRim, doorHead), 0.0, 1.0);

  const glazingFrom = SHOP.pier + SHOP.door + SHOP.post;
  const glazingWidth = unitWidth.sub(SHOP.pier).sub(glazingFrom);
  const glazingHalf = vec2(glazingWidth.mul(0.5), top.sub(STALL).mul(0.5));
  const glazingP = vec2(xm.sub(glazingFrom).sub(glazingHalf.x), f.y.sub(STALL).sub(glazingHalf.y));
  const glazing = recess(f, glazingP, glazingHalf, 0.13, null, mirror);
  const hasPanes = step(0.5, f.unitCount).mul(roomForDoor);
  const paneWidth = glazingWidth.div(max(f.unitCount, 1.0));
  const toMullion = abs(fract(glazing.q.x.add(glazingHalf.x).div(paneWidth).add(0.5)).sub(0.5)).mul(paneWidth);
  const lightBar = line(abs(glazing.q.y.sub(glazingHalf.y).add(0.48)), 0.03, fw.y).mul(step(2.5, top));
  const rim = not(span(abs(glazing.q.x), -1.0, glazingHalf.x.sub(0.06), fw.x).mul(span(abs(glazing.q.y), -1.0, glazingHalf.y.sub(0.06), fw.y)));
  const frame = clamp(max(max(line(toMullion, SHOP.post / 2, fw.x), lightBar), rim), 0.0, 1.0);
  // behind the glass: a dim room, and goods on display 0.7 m in that move against the mullions as the car passes
  const shown = glazingP.add(vec2(f.ray.x.mul(mirror), f.ray.y).mul(0.7));
  const goodsCell = vec2(floor(shown.x.div(0.38)), unitIndex.add(f.seed));
  const goodsTop = hash(goodsCell).mul(0.7).add(0.15).sub(glazingHalf.y);
  const goods = step(hash(goodsCell.add(vec2(4.4, 4.4))), 0.62).mul(step(shown.y, goodsTop)).mul(span(abs(shown.x), -1.0, glazingHalf.x, fw.x));
  const goodsColour = mix(mix(color(0x6d5a48), color(0x46586a), hash(goodsCell.add(vec2(1.1, 0.0)))), color(0xb9ab8f), step(0.7, hash(goodsCell.add(vec2(0.0, 2.2)))));
  const roomDepth = smoothstep(glazingHalf.y.negate(), glazingHalf.y, shown.y);
  const room = mix(color(0x2a2622), color(0x0c0d0f), roomDepth);
  const inside = mix(room, goodsColour.mul(0.4), goods);

  // the fascia: a painted band over the shop with a plain panel where the name would be
  const fasciaEdge = SHOP.pier * 0.45;
  const fascia = span(f.y, top.add(0.07), f.ground.sub(COURSE + 0.05), fw.y).mul(span(xm, fasciaEdge, unitWidth.sub(fasciaEdge), fw.x));
  const panel = span(f.y, top.add(0.15), f.ground.sub(COURSE + 0.13), fw.y).mul(span(xm, fasciaEdge + 0.1, unitWidth.sub(fasciaEdge + 0.1), fw.x));
  const panelColour = mix(mix(paint, color(0xe3dccb), step(0.55, u2)), paint.mul(1.5).add(0.02), step(0.82, u2));
  const fasciaColour = mix(paint.mul(mix(float(1.25), float(0.8), smoothstep(top, f.ground, f.y))), panelColour, panel);
  const stall = span(f.y, 0.05, STALL, fw.y).mul(span(glazingP.x, glazingHalf.x.negate().sub(0.04), glazingHalf.x.add(0.04), fw.x)).mul(hasPanes);

  let wall = mix(mix(s.plaster, s.stone, 0.45), s.stone.mul(0.6), s.joints.mul(0.5));
  wall = mix(wall, s.plinthColour, s.plinth);
  wall = mix(wall, paint.mul(0.8), stall);
  wall = mix(wall, fasciaColour, fascia);
  wall = mix(wall, paint.mul(glazing.shade), glazing.reveal.mul(hasPanes));
  wall = mix(wall, mix(inside, paint, frame).mul(glazing.sunlit), glazing.back.mul(hasPanes));
  wall = mix(wall, paint.mul(door.shade).mul(0.9), door.reveal.mul(roomForDoor));
  wall = mix(wall, mix(mix(room, IRON.mul(3.0), pushBar), paint, doorFrame).mul(door.sunlit), door.back.mul(roomForDoor));
  // a shop that is closed for the night still keeps a light on its window
  const lit = mix(float(SHOP_NIGHT_LIGHT), float(1.0), step(hash(unitHash.add(vec2(7.7, 1.3))), SHOP_LIT));
  const glass = max(glazing.back.mul(not(frame)).mul(hasPanes), door.back.mul(not(max(doorFrame, pushBar))).mul(roomForDoor));
  return {
    wall,
    glass,
    lamp: glass,
    glow: SHOP_GLOW.mul(mix(mix(float(0.75), float(0.3), roomDepth), float(1.0), goods.mul(glazing.back))).mul(lit)
  };
}

/** Arcade: an arch per bay between stone piers, and behind them the passage -- floor, ceiling and shop windows at the back. */
function arcadeGround(f, s, fromAxis) {
  const { fw } = f;
  const halfWidth = max(f.bayWidth.mul(0.5).sub(0.45), 0.5);
  const top = max(f.ground.sub(0.62), 1.6);
  const half = vec2(halfWidth, top.mul(0.5));
  const p = vec2(fromAxis, f.y.sub(half.y));
  const arch = recess(f, p, half, ARCADE_PIER, float(1.0));
  const ceilingAt = f.ground.sub(0.25);
  const toCeiling = ceilingAt.sub(f.y).div(max(f.ray.y, 0.001));
  const toFloor = f.y.div(max(f.ray.y.negate(), 0.001));
  const hitsCeiling = step(0.0, f.ray.y).mul(step(toCeiling, ARCADE_DEPTH));
  const hitsFloor = step(f.ray.y, 0.0).mul(step(toFloor, ARCADE_DEPTH));
  const backAt = vec2(f.x, f.y).add(f.ray.mul(ARCADE_DEPTH));
  const backPane = span(backAt.y, 0.55, min(ceilingAt.sub(0.6), 2.7), fw.y).mul(not(line(abs(fract(backAt.x.div(1.5)).sub(0.5)).mul(1.5), 0.13, fw.x)));
  const deep = mix(float(0.62), float(0.3), clamp(min(toCeiling, toFloor).div(ARCADE_DEPTH), 0.0, 1.0));
  const passage = mix(mix(mix(s.plaster.mul(0.34), color(0x121519), backPane), s.plaster.mul(0.26), hitsCeiling), PLINTH_STONE.mul(deep), hitsFloor);
  const impost = line(abs(f.y.sub(top.sub(min(halfWidth, half.y.mul(0.9))))), 0.07, fw.y).mul(not(arch.open));
  const ring = openingMask(p, half.add(0.14), float(1.0), fw).mul(not(arch.open));
  let wall = mix(mix(s.plaster, s.stone, 0.6), s.stone.mul(0.62), s.joints.mul(0.55));
  wall = mix(wall, s.plinthColour, s.plinth);
  wall = mix(wall, s.stone.mul(1.08), max(impost, ring));
  wall = mix(wall, s.stone.mul(arch.shade).mul(0.92), arch.reveal);
  wall = mix(wall, passage, arch.back);
  const glass = arch.back.mul(backPane).mul(not(max(hitsCeiling, hitsFloor)));
  return {
    wall,
    glass,
    lamp: glass,
    glow: SHOP_GLOW.mul(0.8).mul(step(hash(vec2(floor(backAt.x.div(4.5)), f.seed)), SHOP_LIT))
  };
}

/** A ground storey without shops: a smaller window in every bay and the panelled house door, under a fanlight, in one bay of each group. */
function plainGround(f, look, s, upper) {
  const { fw } = f;
  const { fromAxis } = upper;
  const unitWidth = max(f.unitWidth, 0.001);
  const bayInUnit = floor(fract(f.x.div(unitWidth)).mul(unitWidth.div(f.bayWidth)).add(0.001));
  const isDoorBay = step(0.5, f.unitWidth).mul(step(abs(bayInUnit.sub(f.unitCount)), 0.5));
  const windowBay = not(isDoorBay);

  const sillAt = min(float(1.05), f.ground.mul(0.33));
  const half = vec2(min(upper.half.x, f.bayWidth.mul(0.5).sub(0.3)).mul(mix(float(0.9), float(0.6), look.band)), min(f.ground.sub(0.5), sillAt.add(1.4)).sub(sillAt).mul(0.5));
  const p = vec2(fromAxis, f.y.sub(sillAt).sub(half.y));
  const win = recess(f, p, half, look.depth);
  const cell = vec2(floor(upper.bayAt), -1.0).add(f.seed);
  const r = vec3(hash(cell), hash(cell.add(vec2(5.2, 1.3))), hash(cell.add(vec2(1.7, 9.2))));
  const pane = casementWindow(f, win.q, half, r, look.casement, float(0.0));
  const surround = openingMask(p, half.add(look.surround), null, fw).mul(not(win.open));
  const sill = span(abs(p.x), -1.0, half.x.add(look.surround).add(SILL_REACH), fw.x).mul(span(p.y, half.y.negate().sub(SILL_DROP), half.y.negate(), fw.y));

  const doorHalf = vec2(min(float(0.58), f.bayWidth.mul(0.5).sub(0.25)), min(float(2.6), f.ground.sub(0.45)).sub(0.12).mul(0.5));
  const doorP = vec2(fromAxis, f.y.sub(0.12).sub(doorHalf.y));
  const door = recess(f, doorP, doorHalf, 0.26);
  const doorUp = door.q.y.add(doorHalf.y);
  const leafTop = min(float(2.1), doorHalf.y.mul(2.0));
  const fanlight = step(leafTop.add(0.06), doorUp).mul(span(abs(door.q.x), -1.0, doorHalf.x.sub(0.06), fw.x)).mul(span(doorUp, 0.0, doorHalf.y.mul(2.0).sub(0.06), fw.y));
  const woodPick = hash(vec2(f.seed, 21.0));
  const wood = mix(mix(color(0x4a3524), color(0x2c4233), step(0.4, woodPick)), color(0x55262a), step(0.75, woodPick));
  const panelAcross = abs(abs(door.q.x).sub(doorHalf.x.mul(0.5)));
  const panelUp = fract(doorUp.div(1.05));
  const onLeaf = step(doorUp, leafTop);
  const panel = span(panelAcross, -1.0, doorHalf.x.mul(0.5).sub(0.09), fw.x).mul(span(panelUp, 0.1, 0.9, fw.y.div(1.05))).mul(onLeaf);
  const moulding = span(panelAcross, -1.0, doorHalf.x.mul(0.5).sub(0.06), fw.x).mul(span(panelUp, 0.07, 0.93, fw.y.div(1.05))).mul(onLeaf).sub(panel);
  const leaf = wood.mul(not(moulding.mul(0.45))).mul(mix(float(1.0), float(0.86), panel));
  const doorSurround = openingMask(doorP, doorHalf.add(max(look.surround, 0.06)), null, fw).mul(not(door.open));
  const doorStep = span(abs(doorP.x), -1.0, doorHalf.x.add(0.3), fw.x).mul(span(f.y, -9.0, 0.12, fw.y));

  let wall = mix(s.plaster, s.plinthColour, s.plinth);
  wall = mix(wall, s.stone.mul(1.04), surround.mul(windowBay));
  wall = mix(wall, s.stone.mul(1.12), sill.mul(windowBay));
  wall = mix(wall, mix(s.plaster, s.stone, 0.4).mul(win.shade), win.reveal.mul(windowBay));
  wall = mix(wall, pane.colour.mul(win.sunlit), win.back.mul(windowBay));
  wall = mix(wall, s.stone.mul(1.04), doorSurround.mul(isDoorBay));
  wall = mix(wall, s.stone.mul(1.1), doorStep.mul(isDoorBay));
  wall = mix(wall, s.stone.mul(door.shade), door.reveal.mul(isDoorBay));
  wall = mix(wall, mix(leaf, DARK_ROOM, fanlight).mul(door.sunlit), door.back.mul(isDoorBay));
  const windowGlass = win.back.mul(pane.glass).mul(windowBay);
  return {
    wall,
    glass: max(windowGlass, door.back.mul(fanlight).mul(isDoorBay)),
    lamp: windowGlass,
    glow: WINDOW_GLOW.mul(mix(float(0.55), float(1.0), pane.cover)).mul(step(r.x, look.lit))
  };
}

/**
 * The painted columns of a landmark's porch (#1653): `look.columns` m of shaft at every bay edge, between the wall's
 * openings (`look.loggia` 0), or one column centred on the panel with the rest of it recessed behind it (`look.loggia` 1 --
 * a narrow porch face laid out as one bay). Returns { colour, mask } to mix over the wall.
 */
function columnShaft(f, look, s, upper) {
  const { fw } = f;
  const columns = look.columns;
  const half = max(columns.mul(0.5), 0.0001);
  // the offset from the shaft's axis: from the bay edge, or from the centre of the one bay the panel is
  const edgeSign = step(0.0, upper.fromAxis).mul(2.0).sub(1.0);
  const edgeOffset = upper.fromAxis.sub(edgeSign.mul(f.bayWidth.mul(0.5)));
  const offset = mix(edgeOffset, upper.fromAxis, look.loggia);
  const dist = abs(offset);
  const shaft = span(dist, -1.0, columns.mul(0.5), fw.x).mul(step(0.01, columns));
  // the shaft runs over the wall's rows -- on a one-column panel from the foot to the top, always clear of the eaves band
  const bottom = max(f.rowStart, 0.0);
  const top = min(mix(f.rowsTop, f.wallTop, look.loggia), f.wallTop.sub(EAVES_BAND));
  const inExtent = span(f.y, bottom, top, fw.y);
  const on = shaft.mul(inExtent);
  // a cylinder reads by its shade across the shaft, lifted on the side the sun strikes
  const cylinder = mix(float(0.72), float(1.08), cos(dist.div(half).mul(Math.PI / 2)));
  const sunSide = max(f.sunAlong.mul(sign(offset)), 0.0).mul(0.12);
  const bands = max(span(f.y, bottom, bottom.add(0.4), fw.y), span(f.y, top.sub(0.5), top, fw.y));
  const shaftColour = mix(s.stone.mul(cylinder.add(sunSide)), s.stone.mul(1.1), bands);
  const colour = mix(s.stone.mul(0.35), shaftColour, on);
  return { colour, mask: max(on, inExtent.mul(look.loggia)) };
}

/**
 * One facade from the nodes in `look` (colours and numbers of an era, or read from the wall's attributes) and its kind of
 * ground storey `look.ground` ('shop' | 'arcade' | 'plain'): { colour, roughness, emissive }.
 */
function facadeNodes(look) {
  const f = wallFrame();
  const { fw } = f;
  const s = wallSurfaces(f, look);
  const groundShown = step(f.rowStart, 0.001);
  const inGround = step(0.0, f.y).mul(step(f.y, f.ground)).mul(groundShown).mul(f.hasBays);
  const inUpper = step(max(f.ground, f.rowStart).sub(0.001), f.y).mul(step(f.y, min(f.rowsTop, f.wallTop).add(0.001))).mul(f.hasBays);
  const upper = upperStoreys(f, look, s, inUpper);
  // the ground storey as this material's houses have it: only that one is worked out
  const noGround = { wall: s.plaster, glass: float(0.0), lamp: float(0.0), glow: vec3(0.0) };   // 'none': a landmark wall, its rows start over the ground
  const ground = look.ground === 'none' ? noGround : look.ground === 'shop' ? shopGround(f, s) : look.ground === 'arcade' ? arcadeGround(f, s, upper.fromAxis) : plainGround(f, look, s, upper);
  const groundOn = look.ground === 'none' ? float(0.0) : look.ground === 'shop' ? inGround.mul(step(0.5, f.unitWidth)) : inGround;

  // the belt course over the ground storey and the cornice under the eaves, each with its shadow on the wall below
  const belt = groundShown.mul(f.hasBays).mul(step(f.ground.add(COURSE), f.wallTop));
  const beltCourse = line(abs(f.y.sub(f.ground)), COURSE, fw.y).mul(belt);
  const beltShadow = fall(f.ground.sub(COURSE).sub(f.y), 0.24).mul(step(f.y, f.ground.sub(COURSE))).mul(belt);
  const beltLight = mix(float(1.12), float(0.84), smoothstep(-COURSE, COURSE, f.ground.sub(f.y)));
  const underBand = f.wallTop.sub(EAVES_BAND).sub(f.y);
  const eavesBand = span(f.y, f.wallTop.sub(EAVES_BAND), f.wallTop, fw.y);
  const eavesShadow = fall(underBand, 0.55).mul(step(0.0, underBand));
  const eavesLight = mix(float(0.8), float(1.1), smoothstep(0.0, EAVES_BAND, f.wallTop.sub(f.y)));

  let wall = upper.wall;
  // below the window rows and on a wall with no bays there is still the stone base
  wall = mix(wall, s.plinthColour, s.plinth.mul(not(inUpper)).mul(step(f.rowStart, PLINTH)));
  wall = mix(wall, ground.wall, groundOn);
  wall = mix(wall, wall.mul(0.74), max(beltShadow, eavesShadow.mul(0.8)).mul(0.85));
  wall = mix(wall, s.stone.mul(beltLight), beltCourse);
  wall = mix(wall, s.stone.mul(eavesLight), eavesBand);
  // #1653: the porch columns of a landmark, painted over the wall; a house passes no `columns`, so its shader is unchanged
  let columnMask = null;
  if (look.columns) {
    const column = columnShaft(f, look, s, upper);
    wall = mix(wall, column.colour, column.mask);
    columnMask = column.mask;
  }
  wall = mix(wall, IRON, upper.balcony);

  const cover = not(max(max(max(beltCourse, eavesBand), upper.balcony), columnMask ?? float(0.0)));
  const lamp = max(upper.glass, ground.lamp.mul(groundOn)).mul(cover);
  const glass = max(lamp, ground.glass.mul(groundOn).mul(cover));
  const glow = mix(upper.glow, ground.glow, groundOn);
  // Once a window is about two pixels wide its on/off pattern aliases into speckle: fade the lamps to their average.
  const aliasing = smoothstep(0.2, 0.6, max(fwidth(upper.bayAt), fwidth(upper.storeyAt)));
  const dusk = smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow);
  const lamps = mix(glow, WINDOW_GLOW.mul(look.lit).mul(0.8), aliasing).mul(lamp).mul(dusk);
  // a pane mirrors the sky; in the arcade the passage hides most of it
  const mirrored = paneReflection(f, upper.wobble).mul(glass).mul(look.ground === 'arcade' ? not(groundOn.mul(0.75)) : 1.0);
  return {
    // what lies behind a pane is in the room's shade, not in the street's sun
    colour: wall.mul(not(glass.mul(GLASS_SHADE))),
    roughness: mix(float(look.rough), float(0.14), glass),
    emissive: lamps.add(mirrored)
  };
}

function applyFacade(mat, nodes) {
  mat.colorNode = nodes.colour;
  mat.roughnessNode = nodes.roughness;
  mat.emissiveNode = nodes.emissive;
  return mat;
}

// #2845: ERA_LOOK as ERA_ROWS vec4 per era, in the order of ERAS: the colours in linear rgb, a number in each w, the rest packed.
const ERA_ROWS = 6;
function eraRows({ walls, stone, casement, window, band, depth, surround, shutters, cornice, lit, metal, rough }) {
  const row = (hex, w) => {
    const { r, g, b } = new THREE.Color(hex);
    return new THREE.Vector4(r, g, b, w);
  };
  return [
    row(walls[0], shutters - 0.001), row(walls[1], lit), row(stone, metal), row(casement, rough),
    new THREE.Vector4(window[0], window[1], band ? 1 : 0, cornice ? 1 : 0), new THREE.Vector4(depth, surround, 0, 0)
  ];
}

// one table for every facade material; the row of a wall is its `era` (rounded, as the seed: interpolation leaves it a hair off)
const eraTable = uniformArray(ERAS.flatMap((era) => eraRows(ERA_LOOK[era])));
const eraRow = (k) => eraTable.element(int(floor(attribute('era', 'float').add(0.5))).mul(ERA_ROWS).add(k));

/**
 * The era facade (#2845: of every era, read per vertex from ERA_LOOK) with a ground storey of kind `ground`: 'shop' (the 'mixed'
 * buildings) or 'plain' (a door and windows). One material per kind, so the shader works out one ground storey, not both.
 */
export function createFacadeMaterial(ground) {
  const mat = new THREE.MeshStandardNodeMaterial();
  const [wallA, wallB, stone, casement, sizes, depths] = Array.from({ length: ERA_ROWS }, (_, k) => eraRow(k).toVar());
  const seed = wallSeed();
  // each building gets its own shade, picked from its seed
  const tint = hash(vec2(seed, 3.1));
  mat.metalnessNode = stone.w;
  return applyFacade(mat, facadeNodes({
    plaster: mix(wallA.xyz, wallB.xyz, smoothstep(0.15, 0.85, tint)),   // both the same grey for an unknown era
    stone: stone.xyz,
    casement: casement.xyz,
    shutter: pickPaint(SHUTTER_PAINTS, hash(vec2(seed, 11.3))),
    hasShutter: step(hash(vec2(seed, 17.9)), wallA.w),
    windowWidth: sizes.x,
    windowHeight: sizes.y,
    arch: null,
    band: sizes.z,
    depth: depths.x,
    surround: depths.y,
    cornice: sizes.w,
    balcony: float(0.0),
    ground,
    lit: wallB.w,
    rough: casement.w
  }));
}

// #1504: a building drawn from the values read off its Limmatquai photo. One material for all of them: the look rides
// in four vertex attributes (the same on every vertex of a building), so 21 houses are one draw call.
//   dPlaster = (rgb, cornice)  dFrame = (rgb, balcony)  dShutter = (rgb, has shutters)  dShape = (w, h, shape, ground)
// (the ground code in dShape is the house's GROUND_CODE; the material itself is picked by it, see below)
/**
 * The facade of the buildings that have photo-derived values (see the block comment above) and a ground storey of kind
 * `ground` ('shop' | 'arcade' | 'plain'; #1572: one material per kind, so the shader draws one ground storey, not all three).
 */
export function createDerivedFacadeMaterial(ground) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  const plaster = attribute('dPlaster', 'vec4');
  const frame = attribute('dFrame', 'vec4');
  const shutter = attribute('dShutter', 'vec4');
  const shape = attribute('dShape', 'vec4');
  return applyFacade(mat, facadeNodes({
    plaster: plaster.xyz,
    stone: frame.xyz,
    casement: mix(color(0xe9e5db), frame.xyz, 0.2),
    shutter: shutter.xyz,
    hasShutter: shutter.w,
    windowWidth: shape.x,
    windowHeight: shape.y,
    arch: step(0.5, shape.z).mul(step(shape.z, 1.5)),
    band: step(1.5, shape.z),
    depth: float(0.2),
    surround: float(0.1),
    cornice: plaster.w,
    balcony: frame.w,
    ground,
    lit: float(0.5),
    rough: 0.9
  }));
}

/**
 * The walls of the landmark models (zuerich-landmarks.js): the derived facade again, laid out per wall panel by
 * zuerich-landmark-plan.js. `dPlaster` = (stone rgb, string courses), `dFrame` = (surround rgb, loggia), `dShape` = (w, h,
 * shape, the column shaft's width in m) with shape 3 for a pointed head, `dExtra` = (louvre, share of the bays with a
 * window, metres of rusticated base, curtain wall). #1653: `dShape.w` of column shafts and `dFrame.w` of the loggia recess
 * paint the opera's porch columns; 0 on every other landmark, so no shaft shows there.
 * `ground` is 'none' (the rows start over the ground) or 'arcade' for the models with a wall on arches (Rathaus, Helmhaus).
 */
export function createLandmarkFacadeMaterial(ground = 'none') {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0.0 });
  const plaster = attribute('dPlaster', 'vec4');
  const frame = attribute('dFrame', 'vec4');
  const shape = attribute('dShape', 'vec4');
  const extra = attribute('dExtra', 'vec4');
  const curtain = extra.w;   // 1 on a glass tower
  return applyFacade(mat, facadeNodes({
    plaster: plaster.xyz,
    stone: frame.xyz,
    casement: mix(color(0x2e3033), frame.xyz, 0.25),
    shutter: vec3(0.0),
    hasShutter: float(0.0),
    windowWidth: shape.x,
    windowHeight: shape.y,
    arch: step(0.5, shape.z).mul(step(shape.z, 1.5)),
    pointed: step(2.5, shape.z),
    band: curtain,
    depth: mix(float(0.38), float(0.05), curtain),
    surround: mix(float(0.16), float(0.0), curtain),
    cornice: plaster.w,
    balcony: float(0.0),
    ground,
    lit: float(0.3),
    rough: mix(float(0.92), float(0.32), curtain),
    louvre: extra.x,
    share: extra.y,
    rustic: extra.z,
    hall: true,
    columns: shape.w,
    loggia: frame.w
  }));
}

export const PHOTO_FADE = { near: 22, far: 45 };   // m from the camera: nearer than `near` the photo is gone, from `far` it is all there

/**
 * A Mapillary crop mapped onto one wall (uv 0..1 across the wall); at night it only keeps a faint glow. #1572: a crop is at most
 * 512 px across a wall of 10 to 35 m, so within some 25 m a texel is larger than a pixel and the photo blurs: there it fades out
 * and the derived wall under it shows.
 */
export function createPhotoMaterial(map) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  mat.transparent = true;
  mat.depthWrite = false;
  const sample = texture(map, uv());
  mat.colorNode = sample.rgb;
  mat.opacityNode = smoothstep(PHOTO_FADE.near, PHOTO_FADE.far, length(positionWorld.sub(cameraPosition)));
  mat.emissiveNode = sample.rgb.mul(smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow)).mul(0.12);
  return mat;
}
