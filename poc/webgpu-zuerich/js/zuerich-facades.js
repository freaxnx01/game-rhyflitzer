// PoC Zürich (#1485): TSL facade materials. One material per (era, category) group, not per building.
// The walls carry `uv` = (metres along the wall, metres up from the ground) and a `facade` attribute
// = (bay width, storey height, seed): the wall's length is a whole number of bays (fitBays), so bay edges
// land on the wall corners and a window is never cut by one. A wall with no bay has bay width 0: plain wall.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, color, attribute, uv, texture, floor, fract, max, mix, step, select,
  smoothstep, fwidth, clamp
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
  const isGround = step(0.0, w).mul(step(w, 1.0));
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
    pane: pane.mul(hasBays).mul(step(0.0, w)).mul(step(uv().y, attribute('wallTop', 'float').add(0.001))),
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
