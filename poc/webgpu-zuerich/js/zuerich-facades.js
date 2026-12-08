// PoC Zürich (#1485): TSL facade materials. One material per (era, category) group, not per building.
// The walls carry `uv` = (metres along the wall, metres up from the ground), `rowStart` (#1543) and a `facade` attribute
// = (bay width, storey height, seed): the wall's length is a whole number of bays (fitBays), so bay edges
// land on the wall corners and a window is never cut by one. A wall with no bay has bay width 0: plain wall.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, color, attribute, uv, texture, floor, fract, max, min, mix, step, select,
  smoothstep, fwidth, clamp, abs, length
} from 'three/tsl';
import { cityUniforms } from './zuerich-materials.js';

// Same box-filtered periodic pulse as zuerich-materials.js (not exported there): the share of a footprint
// of width `w` around `x` whose fract() lies in [a, b].
const filteredPulse = Fn(([x, a, b, w]) => {
  const p = float(x).toVar();
  const lo = float(a).toVar();
  const hi = float(b).toVar();
  const hw = max(float(w), 0.0001).mul(0.5).toVar();
  const integral = (t) => floor(t).mul(hi.sub(lo)).add(clamp(fract(t), lo, hi).sub(lo));
  return integral(p.add(hw)).sub(integral(p.sub(hw))).div(hw.mul(2.0));
});

// The seed is a whole number riding in a vertex attribute: interpolation leaves it a hair off, and a hash fed with
// that hair (times 43758) turns into per-pixel noise. Rounding gives every pixel of a wall the identical seed.
const wallSeed = () => floor(attribute('facade', 'vec3').z.add(0.5));

const hash = Fn(([p]) => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453)));

// #1543: 1 from where this wall's window rows start (`rowStart`, metres over the facade's ground, by wall), 0 below: the
// plinth under them stays plain where the ground climbs along a wall on a slope.
const rowsOn = () => step(attribute('rowStart', 'float').sub(0.001), uv().y);

// Per era: plaster colours, glass, window rectangle inside one bay cell (x0, x1, y0, y1), the share of windows
// lit at night, and how metallic the wall reads. `unknown` is deliberately plain: grey render, small square grid.
const ERA_LOOK = {
  pre1850: { walls: [0xe6d6b0, 0xc9a77c], glass: 0x2d3640, window: [0.30, 0.70, 0.18, 0.80], lit: 0.45, metal: 0.0, rough: 0.92 },
  gruenderzeit: { walls: [0xdccfb4, 0xb8a68a], glass: 0x2a323c, window: [0.24, 0.76, 0.14, 0.86], lit: 0.5, metal: 0.0, rough: 0.9 },
  interwar: { walls: [0xd6cfc0, 0xc2b8a4], glass: 0x2b343e, window: [0.20, 0.80, 0.26, 0.76], lit: 0.4, metal: 0.0, rough: 0.9 },
  postwar: { walls: [0xb4b0a6, 0x9b978d], glass: 0x303a44, window: [0.12, 0.88, 0.30, 0.72], lit: 0.35, metal: 0.05, rough: 0.88 },
  modern: { walls: [0x7f8a96, 0x65707c], glass: 0x1d2b3c, window: [0.04, 0.96, 0.14, 0.88], lit: 0.4, metal: 0.35, rough: 0.35 },
  unknown: { walls: [0xb2b2b2, 0xb2b2b2], glass: 0x3a3f45, window: [0.32, 0.68, 0.32, 0.68], lit: 0.25, metal: 0.0, rough: 0.9 }
};
const SHOPFRONT = [0.06, 0.94, 0.10, 0.86];
const SHOP_LIT = 0.7;                 // share of shopfront cells lit at night
const WINDOW_GLOW = color(0xffd9a0).mul(1.6);
const SHOP_GLOW = color(0xff9f55).mul(1.25);   // warmer and no brighter than a lit window: a panel, not a lamp

function windowMask(look, shop) {
  const facade = attribute('facade', 'vec3');
  const bayWidth = facade.x;
  const hasBays = step(0.001, bayWidth);
  const u = uv().x.div(max(bayWidth, 0.001));
  const w = uv().y.div(max(facade.y, 0.001));
  const fw = fwidth(vec2(u, w)).toVar();
  const rect = (r) => filteredPulse(fract(u), r[0], r[1], fw.x).mul(filteredPulse(fract(w), r[2], r[3], fw.y));
  const isGround = step(0.0, w).mul(step(w, 1.0)).mul(rowsOn());
  const pane = shop ? select(isGround.greaterThan(0.5), rect(SHOPFRONT), rect(look.window)) : rect(look.window);
  // One decision per window cell: the hash sees only the cell index, never a position inside the cell.
  const seed = wallSeed();
  const cell = floor(vec2(u, w)).add(vec2(fract(seed.mul(0.618)).mul(17.0), fract(seed.mul(0.377)).mul(23.0)));
  const cellLit = step(hash(cell), look.lit);
  // Once a cell is smaller than about two pixels the on/off pattern aliases into speckle; fade it to its average.
  const cellSize = max(fw.x, fw.y);
  const aliasing = smoothstep(0.2, 0.6, cellSize);
  const lit = mix(cellLit, float(look.lit), aliasing);
  // Shopfront cells are lit on most cells, again one decision per cell and averaged the same way.
  const shopCellLit = step(hash(cell.add(vec2(7.7, 1.3))), SHOP_LIT);
  const shopLit = mix(shopCellLit, float(SHOP_LIT), aliasing);
  return {
    // no window rows above the eaves: a gable end rises above them as plain wall
    pane: pane.mul(hasBays).mul(step(0.0, w)).mul(step(uv().y, attribute('wallTop', 'float').add(0.001))).mul(rowsOn()),
    lit: shop ? select(isGround.greaterThan(0.5), shopLit, lit) : lit,
    isGround
  };
}

/** The facade of one (era, category) group; 'mixed' buildings get shopfronts on the ground storey. */
export function createFacadeMaterial(era, category) {
  const look = ERA_LOOK[era] ?? ERA_LOOK.unknown;
  const shop = category === 'mixed';
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: look.rough, metalness: look.metal });
  const { pane, lit, isGround } = windowMask(look, shop);
  const seed = wallSeed();
  const wallA = color(look.walls[0]);
  const wallB = color(look.walls[1]);

  mat.colorNode = Fn(() => {
    // each building gets its own shade, picked from its seed
    const tint = hash(vec2(seed, 3.1));
    const wall = mix(wallA, wallB, smoothstep(0.15, 0.85, tint).mul(era === 'unknown' ? 0.0 : 1.0));
    // darker plinth band and ground-floor frame on shopfronts
    const base = shop ? mix(wall, color(0x4a4640), isGround.mul(0.45)) : wall;
    return mix(base, color(look.glass), pane.mul(0.9));
  })();

  mat.roughnessNode = mix(float(look.rough), float(0.2), pane);
  // windows only glow once the light has faded, as the lamp globes do: no lit panes in daylight
  const dusk = smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow);
  const glow = shop ? mix(WINDOW_GLOW, SHOP_GLOW, isGround) : WINDOW_GLOW;
  mat.emissiveNode = glow.mul(pane).mul(lit).mul(dusk);
  return mat;
}

// #1504: a building drawn from the values read off its Limmatquai photo. One material for all of them: the look rides
// in four vertex attributes (the same on every vertex of a building), so 21 houses are one draw call. Same wall
// frame as the era facades (`uv` in metres, `facade` = bay width, storey height, seed, `wallTop`), but the plaster
// is the photo's, with frames and sills, shutters, string courses and balcony rails, and the ground storey as read.
//   dPlaster = (rgb, cornice)  dFrame = (rgb, balcony)  dShutter = (rgb, has shutters)  dShape = (w, h, shape, ground)
const DERIVED_GLASS = color(0x2a323c);
const DERIVED_ARCADE_GLASS = color(0x161a1f);
const DERIVED_SHOP_FRAME = color(0x3b3833);
const DERIVED_IRON = color(0x1f2226);
const FRAME_WIDTH = 0.07;      // m of surround around a pane
const SILL_DROP = 0.15;        // m the sill hangs below the pane
const CORNICE_HALF = 0.13;     // m: half the height of a string course
const BAR_PITCH = 0.14;        // m between balcony bars

// 1 where p lies in [a, b], with a one-footprint (fw) soft edge
const span = (p, a, b, fw) => clamp(p.sub(a).div(fw).add(0.5), 0.0, 1.0).mul(clamp(float(b).sub(p).div(fw).add(0.5), 0.0, 1.0));

// Mask of a window opening around its centre: x across (>= 0, metres from the bay axis), y up (signed, from the
// centre). `arch` blends in a segmental head: an ellipse of half-height `ry` on top of the rectangle.
function openingMask(px, dy, hx, hh, arch, fwx, fwy) {
  const rect = span(px, -1.0, hx, fwx).mul(span(abs(dy), -1.0, hh, fwy));
  const ry = min(hx, hh.mul(0.9));
  const spring = hh.sub(ry);
  const e = length(vec2(px.div(max(hx, 0.001)), dy.sub(spring).div(max(ry, 0.001))));
  const headD = e.sub(1.0).mul(min(hx, ry));
  const lowerD = max(px.sub(hx), hh.negate().sub(dy));
  const d = select(dy.greaterThan(spring), headD, lowerD);
  const archMask = clamp(float(0.5).sub(d.div(max(fwx, fwy))), 0.0, 1.0);
  return mix(rect, archMask, arch);
}

function derivedCoordinates() {
  const facade = attribute('facade', 'vec3');
  const bayWidth = facade.x;
  const storeyHeight = max(facade.y, 0.001);
  const u = uv().x.div(max(bayWidth, 0.001));
  const w = uv().y.div(storeyHeight);
  const bayMetres = max(bayWidth, 0.001);
  return {
    bayWidth: bayMetres,
    storeyHeight,
    u,
    w,
    // metres from the bay axis (a triangle wave, continuous across bay edges) and up from this storey's floor
    px: abs(fract(u).sub(0.5)).mul(bayMetres),
    py: fract(w).mul(storeyHeight),
    hasBays: step(0.001, bayWidth),
    fwx: max(fwidth(uv().x), 0.0001),
    fwy: max(fwidth(uv().y), 0.0001)
  };
}

function derivedOpening(c, shape, ground) {
  const hxWindow = shape.x.mul(c.bayWidth).mul(0.5);
  const hhWindow = shape.y.mul(c.storeyHeight).mul(0.5);
  const isBand = step(1.5, shape.z).mul(step(shape.z, 2.5));
  const isArchWindow = step(0.5, shape.z).mul(step(shape.z, 1.5));
  const isGround = step(0.0, c.w).mul(step(c.w, 1.0));
  const shopF = isGround.mul(step(ground, 0.5));
  const arcadeF = isGround.mul(step(0.5, ground)).mul(step(ground, 1.5));
  const windowF = float(1.0).sub(shopF).sub(arcadeF);
  const hx = mix(mix(mix(hxWindow, c.bayWidth.mul(0.5).add(0.01), isBand), c.bayWidth.mul(0.44), shopF), c.bayWidth.mul(0.31), arcadeF);
  const hh = mix(mix(hhWindow, c.storeyHeight.mul(0.38), shopF), c.storeyHeight.mul(0.4), arcadeF);
  const centre = c.storeyHeight.mul(mix(mix(float(0.5), float(0.47), shopF), float(0.4), arcadeF));
  const arch = mix(isArchWindow, float(1.0), arcadeF).mul(float(1.0).sub(shopF));
  const margin = mix(mix(float(FRAME_WIDTH), float(0.08), shopF), float(0.12), arcadeF);
  const dy = c.py.sub(centre);
  return { hx, hh, dy, arch, margin, isBand, shopF, arcadeF, windowF, isGround };
}

function derivedBalcony(c, o, balcony) {
  const reach = min(o.hx.add(0.3), c.bayWidth.mul(0.5).sub(0.12));
  const storey = floor(c.w);
  const oddUpper = balcony.mul(step(1.0, storey)).mul(float(1.0).sub(step(0.25, abs(fract(storey.mul(0.5)).sub(0.5)))));
  const across = span(c.px, -1.0, reach, c.fwx);
  const slab = span(c.py, 0.0, 0.16, c.fwy).mul(across);
  const top = span(c.py, 0.94, 1.0, c.fwy).mul(across);
  const barDistance = abs(fract(c.px.div(BAR_PITCH)).sub(0.5)).mul(BAR_PITCH);
  const fade = smoothstep(0.03, 0.1, c.fwx);
  const bars = mix(span(barDistance, -1.0, 0.014, c.fwx), float(0.3), fade).mul(span(c.py, 0.16, 0.98, c.fwy)).mul(across);
  return max(max(slab, top), bars).mul(oddUpper).mul(o.windowF);
}

/** The facade of the buildings that have photo-derived values (see the block comment above). */
export function createDerivedFacadeMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  const plaster = attribute('dPlaster', 'vec4');
  const frame = attribute('dFrame', 'vec4');
  const shutter = attribute('dShutter', 'vec4');
  const shape = attribute('dShape', 'vec4');
  const c = derivedCoordinates();
  const o = derivedOpening(c, shape, shape.w);
  const valid = c.hasBays.mul(step(0.0, c.w)).mul(step(uv().y, attribute('wallTop', 'float').add(0.001))).mul(rowsOn());
  const pane = openingMask(c.px, o.dy, o.hx, o.hh, o.arch, c.fwx, c.fwy)
    .mul(float(1.0).sub(o.isBand.mul(step(c.bayWidth.mul(0.5).sub(0.09), c.px)))).mul(valid);
  const outer = openingMask(c.px, o.dy, o.hx.add(o.margin), o.hh.add(o.margin), o.arch, c.fwx, c.fwy).mul(valid);
  const sill = span(c.px, -1.0, o.hx.add(0.12), c.fwx).mul(span(o.dy, o.hh.negate().sub(SILL_DROP), o.hh.negate(), c.fwy)).mul(valid).mul(o.windowF);
  const frameMask = clamp(max(outer, sill).sub(pane), 0.0, 1.0);

  const leafWidth = clamp(min(o.hx.mul(0.55), c.bayWidth.mul(0.5).sub(o.hx).sub(o.margin).sub(0.06)), 0.0, 9.0);
  const leafFrom = o.hx.add(o.margin).add(0.02);
  const leaf = span(c.px, leafFrom, leafFrom.add(leafWidth), c.fwx).mul(span(abs(o.dy), -1.0, o.hh.add(o.margin), c.fwy))
    .mul(step(0.15, leafWidth)).mul(shutter.w).mul(o.windowF).mul(valid).mul(float(1.0).sub(o.isBand));

  // string course at each storey line from the second on; the plaster just under it is a little darker
  const line = min(fract(c.w), float(1.0).sub(fract(c.w))).mul(c.storeyHeight);
  const lineStorey = floor(c.w.add(0.5));
  const aboveStorey = step(1.0, lineStorey).mul(step(uv().y, attribute('wallTop', 'float').add(0.001))).mul(plaster.w).mul(rowsOn());
  const cornice = span(line, -1.0, CORNICE_HALF, c.fwy).mul(aboveStorey);
  const under = step(0.5, fract(c.w)).mul(span(line, CORNICE_HALF, 0.32, c.fwy)).mul(aboveStorey);
  const balcony = derivedBalcony(c, o, frame.w).mul(valid);

  const slats = mix(float(0.82).add(step(0.5, fract(c.py.div(0.12))).mul(0.18)), float(0.91), smoothstep(0.03, 0.08, c.fwy));
  mat.colorNode = Fn(() => {
    const wall = mix(plaster.xyz, plaster.xyz.mul(0.8), under);
    const plinth = mix(wall, DERIVED_SHOP_FRAME, o.shopF.mul(0.35).mul(valid));
    const framed = mix(plinth, mix(frame.xyz, DERIVED_SHOP_FRAME, o.shopF), frameMask);
    const withCornice = mix(framed, frame.xyz, cornice);
    const shuttered = mix(withCornice, shutter.xyz.mul(slats), leaf);
    const glass = mix(DERIVED_GLASS, DERIVED_ARCADE_GLASS, o.arcadeF);
    const glazed = mix(shuttered, glass, pane.mul(0.92));
    return mix(glazed, DERIVED_IRON, balcony);
  })();

  mat.roughnessNode = mix(float(0.9), float(0.22), pane);
  const seed = wallSeed();
  const cell = floor(vec2(c.u, c.w)).add(vec2(fract(seed.mul(0.618)).mul(17.0), fract(seed.mul(0.377)).mul(23.0)));
  const aliasing = smoothstep(0.2, 0.6, max(fwidth(c.u), fwidth(c.w)));
  const lit = mix(step(hash(cell), mix(float(0.5), float(SHOP_LIT), o.shopF.add(o.arcadeF))), mix(float(0.5), float(SHOP_LIT), o.shopF.add(o.arcadeF)), aliasing);
  const dusk = smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow);
  mat.emissiveNode = mix(WINDOW_GLOW, SHOP_GLOW, o.shopF.add(o.arcadeF)).mul(pane).mul(lit).mul(dusk);
  return mat;
}

/** A Mapillary crop mapped onto one wall (uv 0..1 across the wall); at night it only keeps a faint glow. */
export function createPhotoMaterial(map) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  const sample = texture(map, uv());
  mat.colorNode = sample.rgb;
  mat.emissiveNode = sample.rgb.mul(smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow)).mul(0.12);
  return mat;
}
