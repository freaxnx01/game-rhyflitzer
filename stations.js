// stations.js (#1619): the pure geometry of a generated world's railway station -- sizes, platform skirt walls,
// canopy post positions and the name board's faces. No THREE, no DOM; unit-tested with `node --test tests/`.

// A11: platform 0.55 m (Swiss P55), canopy 4.2 m above it and 0.25 m thick, posts every 12 m, the board as stationSign's
export const STATION = { top: 0.55, foot: 0.3, roofH: 4.2, roofT: 0.25, post: 0.24, postGap: 12, postInset: 1, boardY: 2.9,
                         slab: '#c8c2b6', canopy: '#8a8f96', pole: '#9aa0a8' };

// The vertical wall along a ring's edges, two triangles per edge (18 numbers each): topAt/bottomAt give the y at (x, z).
// The ring's signed area decides the winding, so either drawing order faces out of the platform.
export function wallQuads(ring, topAt, bottomAt) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length]; area += x0 * z1 - x1 * z0; }
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const A = ring[i], B = ring[(i + 1) % ring.length];
    const a = [A[0], topAt(A[0], A[1]), A[1]], b = [B[0], topAt(B[0], B[1]), B[1]];
    const c = [B[0], bottomAt(B[0], B[1]), B[1]], d = [A[0], bottomAt(A[0], A[1]), A[1]];
    const tri = (p, q, r) => out.push(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]);
    if (area >= 0) { tri(a, b, c); tri(a, c, d); } else { tri(b, a, d); tri(b, d, c); }
  }
  return out;
}

// The canopy posts: on the rect's long centre line, postInset m in from both ends, even gaps of at most postGap, at least 2
export function canopyPosts([cx, cz, w, d, angle]) {
  const { postGap, postInset } = STATION, first = -w / 2 + postInset, span = w - 2 * postInset;
  const n = Math.max(2, Math.ceil(Math.max(0, span) / postGap) + 1);
  const ca = Math.cos(angle), sa = Math.sin(angle), out = [];
  for (let k = 0; k < n; k++) { const t = first + k * span / (n - 1); out.push([cx + t * ca, cz + t * sa]); }
  return out;
}

export function boardSize(board) { const w = Math.max(3, Math.min(9, board.w)); return { w, h: w / 6 }; }

// The board's two faces: `off` m off its line (half a building's depth: on the wall, +0.06 m clear of the facade),
// facing along ±rot like stationSign's two planes; rot < 0 never happens (the pipeline rounds to 4 decimals)
export function boardFaces(board) {
  const o = (board.off || 0) + 0.06;
  return [1, -1].map((s) => ({ x: board.x - s * o * Math.sin(board.rot), z: board.z + s * o * Math.cos(board.rot),
                               rotY: -board.rot + (s < 0 ? Math.PI : 0) }));
}

export const boardFontPx = (name) => Math.min(110, Math.floor(1900 / Math.max(1, [...name].length)));
