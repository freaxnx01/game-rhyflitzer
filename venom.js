// #1419: the de Havilland DH-112 Venom J-1648 that stands on its display mount beside the restaurant Airpick at Flugplatz
// Schupfart (LSZI) -- the old Swiss Air Force jet with its shark mouth, measured off SWISSIMAGE and the site's photos.
// Pure: no three.js, no DOM -- the type's sizes, the pod's profile, the wing outline, the two collider boxes, the three mount
// posts and the decal atlas's layout. venommesh.js builds the meshes from these numbers, game.js stands them on the lawn.
// Unit-tested with `node --test tests/venom.test.mjs`.
//
// The jet's own frame: +x points to the nose, y is up from the grass, z is across the span; the origin is the middle of the
// airframe's length, on the ground. rot = π/2 turns +x into world +z (south), the convention of foodTruck (game.js).
export const VENOM = {
  at: [-1020, 4700], rot: Math.PI / 2, length: 9.7, span: 12.7, belly: 2.0, top: 3.4,
  pod: { x0: -0.6, x1: 4.85, w: 1.3, h: 1.4, profile: [[0, 0.45], [0.15, 0.85], [0.35, 1], [0.6, 0.97], [0.8, 0.72], [0.93, 0.38], [1, 0.05]] },   // [t, r / (w/2)]
  canopy: { x: 2.3, len: 1.7, w: 0.75, h: 0.5 },
  wing: { y: 2.75, t: 0.2, half: 5.85, root: [1.6, -1.3], tip: [0.1, -1.3] },   // [leading x, trailing x]
  tank: { z: 6.07, r: 0.28, x0: -1.9, x1: 0.9, cap: 0.45 },
  boom: { z: 1.5, y: 2.65, r0: 0.3, r1: 0.16, x0: 1.9, x1: -4.5, cap: 0.3, band: { x: -2.0, w: 0.3 }, reg: { x: -2.9, w: 1.3, h: 0.3 } },
  fin: { x: -4.2, chord: 1.1, y0: 2.6, y1: 3.4, t: 0.08, flash: 0.5 },
  tailplane: { x: -4.3, chord: 0.95, span: 3.7, y: 3.05, t: 0.08 },
  fence: { z: 3.6, len: 1.2, h: 0.12 }, stubs: { z: [3.0, 4.2], size: [0.35, 0.2, 0.12] }, roundel: { z: 4.0, size: 1.1 },
  flame: { outer: { len: 2.6 }, core: { len: 1.5 } },   // #2145: nitro cones short enough to end ahead of the tailplane even at the top of the flicker (scale.y 1.2)
  gear: { wheelY: 1.45, nose: { x: 3.5, r: 0.22 }, main: { x: -0.2, z: 1.7, r: 0.3 } },
  mount: { r0: 0.16, r1: 0.1, noseFoot: 2.9, funnel: { r: 0.45, h: 0.4 }, pile: { r: 0.9, h: 0.35 }, sink: 0.3 },
  plaque: { x: 6.4, post: 0.9, w: 0.6, h: 0.42, tilt: 35 },
  shark: { x0: 2.9, x1: 4.75, from: 10, to: 75 },   // ° below horizontal
  colours: { body: '#4b4f47', canopy: '#a9c4d2', red: '#c8302a', yellow: '#f2c200', mount: '#a9b7c6', stone: '#ecebe6', tyre: '#1c1c1c' },
};

// the six decal tiles on one 1024 x 512 canvas, drawn at runtime: no image file, no credit
export const ATLAS = {
  w: 1024, h: 512,
  tiles: { roundel: [0, 0, 256, 256], fin: [256, 0, 256, 256], reg: [512, 0, 512, 128], n48: [512, 128, 128, 128], plaque: [640, 128, 384, 128], shark: [0, 256, 1024, 256] },
};

// the pod's radius across the span at x, interpolated from its profile; 0 ahead of the nose and behind the tail cone
export function podRadius(x, cfg = VENOM) {
  const { x0, x1, w, profile } = cfg.pod;
  if (x < x0 || x > x1) return 0;
  const t = (x - x0) / (x1 - x0);
  let i = 0; while (i < profile.length - 2 && profile[i + 1][0] < t) i++;
  const [t0, r0] = profile[i], [t1, r1] = profile[i + 1];
  return (r0 + (r1 - r0) * (t - t0) / (t1 - t0)) * w / 2;
}

// the wing's planform as (x, z) points, counter-clockwise from the port tip: the swept leading edge through the root, then the
// straight trailing edge back across the span
export function wingOutline(cfg = VENOM) {
  const { half, root, tip } = cfg.wing;
  return [[tip[0], -half], [root[0], 0], [tip[0], half], [tip[1], half], [tip[1], -half]];
}

// the two collider boxes in the world: the body (pod, booms, tail) and the wing with its tip tanks, both turned by cfg.rot.
// w runs along the jet's own x (its length), d across it (the span).
export function venomBoxes(cfg = VENOM) {
  const [ax, az] = cfg.at, c = Math.cos(cfg.rot), s = Math.sin(cfg.rot);
  const place = (ox, w, d) => ({ x: ax + ox * c, z: az + ox * s, w, d, rot: cfg.rot });
  return [place(0, cfg.length, cfg.tailplane.span), place((cfg.wing.root[0] + cfg.tank.x0) / 2, cfg.wing.root[0] - cfg.tank.x0, cfg.span)];
}

// the three posts of the display mount, in the jet's own frame: the angled one with the nose wheel's cradle, then the two
// straight ones whose funnels the main wheels sit in. `foot` is (x, z) on the grass, `head` is (x, y, z) at the top.
export function mountPosts(cfg = VENOM) {
  const { wheelY, nose, main } = cfg.gear;
  return [
    { kind: 'nose', foot: [cfg.mount.noseFoot, 0], head: [nose.x, wheelY, 0] },
    ...[1, -1].map(side => ({ kind: 'wing', foot: [main.x, side * main.z], head: [main.x, wheelY + main.r, side * main.z] })),
  ];
}

// a tile's uv rectangle on the atlas; the canvas's y runs down and v runs up, so v is flipped
export function tileUV(name, atlas = ATLAS) {
  const [x, y, w, h] = atlas.tiles[name];
  return { u0: x / atlas.w, v0: 1 - (y + h) / atlas.h, u1: (x + w) / atlas.w, v1: 1 - y / atlas.h };
}

// the boom's radius at x, tapering from r0 at its front to r1 at its tail
export function boomRadius(x, cfg = VENOM) {
  const B = cfg.boom, t = Math.min(1, Math.max(0, (B.x0 - x) / (B.x0 - B.x1)));
  return B.r0 + (B.r1 - B.r0) * t;
}

// the point on the boom's outer surface at x, `a` rad above the outward horizontal, PROUD off it; side is +1 or -1
export function boomSurfacePoint(x, a, side, cfg = VENOM, proud = 0.01) {
  const R = boomRadius(x, cfg) + proud;
  return [x, cfg.boom.y + R * Math.sin(a), side * (cfg.boom.z + R * Math.cos(a))];
}
