// #2558: windows, doors and wood battens for the swissBUILDINGS3D landmarks (chlandmarks.js), which come as bare walls.
// Pure: no three.js, no DOM. Works in one frame, x east, y up, z south, metres. The style of each landmark stands in
// landmarks.yaml (facade:), the export writes it to assets/landmarks/index.json.
import { FACADE, fitTiles } from './world.js';

export const PLANE_TOL = 0.1;      // m a wall triangle's corner may lie off its wall's plane (the models carry slivers)
export const BATTEN_TILE = 1.6;    // m of wall one batten texture covers: 8 battens of 0.2 m
export const PLAIN_UV = [0.0625, 0.5];   // the middle of a batten: what is no wall (the roof) shows no joints
export const PANEL_OFF = 0.05;     // m a panel hangs in front of its wall
const EDGE = 0.25;                 // m of bare wall kept around every window
const CLEAR = 0.3;                 // m between a door and the next window

// the atlas cells of the panel kinds as [x, y, w, h] in pixels, y from the top
export const ATLAS = { w: 512, h: 256, cells: {
  sash: [4, 4, 120, 168], square: [132, 4, 160, 160], band: [4, 180, 288, 72], glassdoor: [300, 4, 96, 168], niche: [404, 4, 104, 168] } };

const AIR = 12;                    // m of open air a window needs in front of it

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// the upright walls of a triangle soup (9 numbers per triangle): [{ n: [nx, nz], u: [ux, uz], d, tris: [[[s, y] x 3]], at: [offset of each triangle in pos], s0, s1 }].
// s runs along the wall, seen from outside from left to right. Largest triangles first, so slivers join a wall and never found one.
export function wallPlanes(pos) {
  const tris = [];
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const p = [0, 3, 6].map((k) => [pos[i + k], pos[i + k + 1], pos[i + k + 2]]), a = sub(p[1], p[0]), b = sub(p[2], p[0]);
    const c = cross(a, b), len = Math.hypot(...c);
    if (len < 0.02 || Math.abs(c[1] / len) > 0.1) continue;
    const flat = Math.hypot(c[0], c[2]);
    tris.push({ p, i, area: len / 2, n: [c[0] / flat, c[2] / flat] });
  }
  tris.sort((a, b) => b.area - a.area);
  const walls = [];
  for (const t of tris) {
    let w = walls.find((q) => q.n[0] * t.n[0] + q.n[1] * t.n[1] > 0.95 && t.p.every((v) => Math.abs(v[0] * q.n[0] + v[2] * q.n[1] - q.d) <= PLANE_TOL));
    if (!w) walls.push(w = { n: t.n, u: [t.n[1], -t.n[0]], d: t.p[0][0] * t.n[0] + t.p[0][2] * t.n[1], tris: [], at: [], s0: Infinity, s1: -Infinity });
    const flat = t.p.map((v) => [v[0] * w.u[0] + v[2] * w.u[1], v[1]]);
    w.tris.push(flat); w.at.push(t.i);
    for (const [s] of flat) { w.s0 = Math.min(w.s0, s); w.s1 = Math.max(w.s1, s); }
  }
  return walls.filter((w) => w.s1 - w.s0 >= FACADE.minFace);
}

// is the point (s, y) of a wall on one of its triangles
export function onWall(wall, s, y) {
  return wall.tris.some(([a, b, c]) => {
    const e = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (s - p[0]), x = e(a, b), v = e(b, c), w = e(c, a);
    return (x >= -1e-6 && v >= -1e-6 && w >= -1e-6) || (x <= 1e-6 && v <= 1e-6 && w <= 1e-6);
  });
}

// the world point of (s, y) on a wall, off metres in front of it
export function wallPoint(wall, s, y, off = 0) {
  const d = wall.d + off;
  return [wall.n[0] * d + wall.u[0] * s, y, wall.n[1] * d + wall.u[1] * s];
}

const rectOnWall = (wall, r) => [r.s0 - EDGE, (r.s0 + r.s1) / 2, r.s1 + EDGE].every((s) => [r.y0, (r.y0 + r.y1) / 2, r.y1 + EDGE].every((y) => onWall(wall, s, y)));
const overlaps = (a, b) => a.s0 < b.s1 + CLEAR && a.s1 > b.s0 - CLEAR && a.y0 < b.y1 + CLEAR && a.y1 > b.y0 - CLEAR;

// does the ray from p along the unit direction dir hit a triangle of the soup nearer than reach (Moeller-Trumbore)
function rayHits(pos, p, dir, reach) {
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const a = [pos[i], pos[i + 1], pos[i + 2]], e1 = sub([pos[i + 3], pos[i + 4], pos[i + 5]], a), e2 = sub([pos[i + 6], pos[i + 7], pos[i + 8]], a);
    const h = cross(dir, e2), det = dot(e1, h); if (Math.abs(det) < 1e-9) continue;
    const s = sub(p, a), u = dot(s, h) / det; if (u < 0 || u > 1) continue;
    const q = cross(s, e1), v = dot(dir, q) / det; if (v < 0 || u + v > 1) continue;
    const t = dot(e2, q) / det; if (t > 0 && t < reach) return true;
  }
  return false;
}

// a window needs open air in front: none behind an annex or in a wall the next roof covers
function inOpenAir(pos, r) {
  return [r.s0, r.s1].every((s) => [r.y0, r.y1].every((y) => !rayHits(pos, wallPoint(r.wall, s, y, PANEL_OFF), [r.wall.n[0], 0, r.wall.n[1]], AIR)));
}

// the door of a landmark on the wall nearest to door.at ([x, z]), standing on the ground there
function doorPanel(walls, door, groundAt) {
  const [x, z] = door.at, hit = walls.map((wall) => ({ wall, s: x * wall.u[0] + z * wall.u[1], off: Math.abs(x * wall.n[0] + z * wall.n[1] - wall.d) }))
    .filter(({ wall, s }) => s - door.w / 2 >= wall.s0 && s + door.w / 2 <= wall.s1).sort((a, b) => a.off - b.off)[0];
  if (!hit || hit.off > 2) return null;
  const y0 = groundAt(...wallPoint(hit.wall, hit.s, 0, 0.3).filter((_, i) => i !== 1));
  return { kind: door.kind, wall: hit.wall, s0: hit.s - door.w / 2, s1: hit.s + door.w / 2, y0, y1: y0 + door.h };
}

// every panel of a landmark: the door first, then the windows, storey by storey. A window the ground, a gable, an eave or
// the door would cut is left out, never cut.
export function facadePanels(pos, facade, groundAt) {
  const walls = wallPlanes(pos), door = doorPanel(walls, facade.door, groundAt);
  if (!door) return [];
  const panels = [door];
  for (const wall of walls) for (const win of facade.windows) {
    const { n, tw } = fitTiles(wall.s1 - wall.s0, win.every);
    for (let k = 0; k < win.rows; k++) for (let i = 0; i < n; i++) {
      const mid = wall.s0 + (i + 0.5) * tw, y0 = door.y0 + k * facade.storey + win.sill;
      const r = { kind: win.kind, wall, s0: mid - win.w / 2, s1: mid + win.w / 2, y0, y1: y0 + win.h };
      const ground = Math.max(...[r.s0, r.s1].map((s) => { const [x, , z] = wallPoint(wall, s, 0, 0.3); return groundAt(x, z); }));
      if (y0 < ground + 0.2 || !rectOnWall(wall, r) || (wall === door.wall && overlaps(r, door)) || !inOpenAir(pos, r)) continue;
      panels.push(r);
    }
  }
  return panels;
}

// two triangles per panel: { position, normal, uv }, ready for a BufferGeometry
export function panelGeometry(panels) {
  const position = [], normal = [], uv = [];
  for (const p of panels) {
    const [cx, cy, cw, ch] = ATLAS.cells[p.kind], u0 = cx / ATLAS.w, u1 = (cx + cw) / ATLAS.w, v1 = 1 - cy / ATLAS.h, v0 = 1 - (cy + ch) / ATLAS.h;
    const q = [[p.s0, p.y0, u0, v0], [p.s1, p.y0, u1, v0], [p.s1, p.y1, u1, v1], [p.s0, p.y1, u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) { const [s, y, u, v] = q[k]; position.push(...wallPoint(p.wall, s, y, PANEL_OFF)); normal.push(p.wall.n[0], 0, p.wall.n[1]); uv.push(u, v); }
  }
  return { position, normal, uv };
}

// the texture coordinates of a batten-clad model, 2 per vertex. Along a wall they come from the wall's own plane, so the
// battens run on over every triangle of it; the roof and loose slivers keep PLAIN_UV.
export function battenUv(pos) {
  const uv = new Float32Array(pos.length / 3 * 2);
  for (let v = 0; v < uv.length; v += 2) { uv[v] = PLAIN_UV[0]; uv[v + 1] = PLAIN_UV[1]; }
  for (const wall of wallPlanes(pos)) wall.tris.forEach((tri, t) => tri.forEach(([s, y], k) => {
    const v = (wall.at[t] / 3 + k) * 2;
    uv[v] = (s - wall.s0) / BATTEN_TILE; uv[v + 1] = y / BATTEN_TILE;
  }));
  return uv;
}

const fill = (g, color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
// one pane: dark glass with a lighter patch of sky at the top
function pane(g, x, y, w, h) { fill(g, '#2b3844', x, y, w, h); fill(g, '#61798c', x, y, w, Math.round(h * 0.35)); }

const PAINT = {
  sash(g, x, y, w, h) {
    fill(g, '#f3f2ec', x, y, w, h);
    const half = (w - 24) / 2;
    for (const px of [x + 8, x + 16 + half]) { pane(g, px, y + 8, half, h - 30); fill(g, '#f3f2ec', px, y + 52, half, 5); }
    fill(g, '#b9b7b0', x, y + h - 12, w, 12);
  },
  square(g, x, y, w, h) { fill(g, '#3f4347', x, y, w, h); pane(g, x + 9, y + 9, w * 0.62, h - 18); pane(g, x + 17 + w * 0.62, y + 9, w * 0.38 - 26, h - 18); },
  band(g, x, y, w, h) { fill(g, '#565c61', x, y, w, h); for (let i = 0; i < 4; i++) pane(g, x + 5 + i * (w - 5) / 4, y + 5, (w - 5) / 4 - 5, h - 10); },
  glassdoor(g, x, y, w, h) {
    fill(g, '#4a4f54', x, y, w, h);
    for (const px of [x + 7, x + w / 2 + 3]) pane(g, px, y + 7, w / 2 - 10, h - 17);
    fill(g, '#d5d8da', x + w / 2 - 9, y + 80, 3, 34); fill(g, '#d5d8da', x + w / 2 + 6, y + 80, 3, 34);
  },
  niche(g, x, y, w, h) {   // the recess, painted flat: orange sides, a shaded ceiling, the glass door at the back
    fill(g, '#e5822a', x, y, w, h); fill(g, '#a9591a', x, y, w, 20); fill(g, '#c76c1f', x, y + 20, 16, h - 20);
    fill(g, '#8e8c87', x, y + h - 10, w, 10);
    PAINT.glassdoor(g, x + 26, y + 26, w - 40, h - 36);
  },
};

// the shared atlas of all panel kinds, on a canvas of ATLAS.w x ATLAS.h
export function drawFacadeAtlas(g) {
  fill(g, '#7d8082', 0, 0, ATLAS.w, ATLAS.h);
  for (const [kind, cell] of Object.entries(ATLAS.cells)) PAINT[kind](g, ...cell);
}

// eight upright battens with a shadow joint and a lit edge, near white: the wall colour tints them. Own random numbers,
// never the world's rr(), which would shift every later colour.
export function drawBattens(g, w, h) {
  let seed = 2558;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const step = w / 8;
  for (let i = 0; i < 8; i++) {
    const v = i === 0 ? 250 : Math.round(225 + next() * 30);
    fill(g, `rgb(${v},${v},${v})`, i * step, 0, step, h);
    fill(g, '#ffffff', i * step + 3, 0, 1, h);
    fill(g, '#55524d', i * step, 0, 3, h);
  }
}
