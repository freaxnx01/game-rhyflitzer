// #2558: the outer walls of a swissBUILDINGS3D block model, read from its triangle soup (world frame, xyz triples). The
// export is a bare extrusion: vertical sliver triangles for the walls, up-facing ones for the roof, a floor at the skirt.
// Pure: no three.js, no DOM. A wall comes back as the straight run a -> b seen from outside (a is the left end), its
// outward normal, the lowest y of the model and the upper edge of the wall (the eave, a sawtooth or a gable) as [u, y].

const TOL = { line: 0.08, piece: 0.3, height: 0.5, angle: (2 * Math.PI) / 180, offset: 0.3, gap: 1.0, wall: 1.5, bucket: 0.1, floor: 0.6, stand: 3, probe: 0.4 };

// a vertical triangle: all three corners on one line in plan, taller than TOL.height, longer than TOL.piece
export function verticalPieces(pos) {
  const out = [];
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const xz = [[pos[i], pos[i + 2]], [pos[i + 3], pos[i + 5]], [pos[i + 6], pos[i + 8]]], ys = [pos[i + 1], pos[i + 4], pos[i + 7]];
    let a = xz[0], b = xz[1], best = 0;
    for (const p of xz) for (const q of xz) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > best) { best = d; a = p; b = q; } }
    if (best < TOL.piece || Math.max(...ys) - Math.min(...ys) < TOL.height) continue;
    const dev = Math.max(...xz.map(q => Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) / best));
    if (dev > TOL.line) continue;
    out.push({ a, b, verts: xz.map((q, k) => [q[0], q[1], ys[k]]), th: ((Math.atan2(b[1] - a[1], b[0] - a[0]) % Math.PI) + Math.PI) % Math.PI });
  }
  return out;
}

// the footprint: the flat triangles at the model's lowest level (the export has a floor), in plan. Roofs overhang the wall and
// dormers stand over it, so only the floor tells the inside of a wall from the outside.
export function floorTriangles(pos) {
  const out = []; let low = Infinity;
  for (let i = 1; i < pos.length; i += 3) low = Math.min(low, pos[i]);
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2];
    const vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
    if (len < 1e-6 || Math.abs(ny) / len < 0.35) continue;
    if (Math.max(pos[i + 1], pos[i + 4], pos[i + 7]) <= low + TOL.floor) out.push([[pos[i], pos[i + 2]], [pos[i + 3], pos[i + 5]], [pos[i + 6], pos[i + 8]]]);
  }
  return out;
}

function inTriangle(x, z, [p, q, r]) {
  const s = (a, b) => (a[0] - x) * (b[1] - z) - (b[0] - x) * (a[1] - z);
  const d1 = s(p, q), d2 = s(q, r), d3 = s(r, p);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

// pieces grouped by line: same direction within TOL.angle, same offset within TOL.offset
function lineClusters(pieces) {
  const clusters = [];
  for (const p of pieces) {
    const c = clusters.find(k => Math.min(Math.abs(k.th - p.th), Math.PI - Math.abs(k.th - p.th)) < TOL.angle
      && Math.abs(p.a[0] * k.n[0] + p.a[1] * k.n[1] - k.off) < TOL.offset && Math.abs(p.b[0] * k.n[0] + p.b[1] * k.n[1] - k.off) < TOL.offset);
    if (c) c.pieces.push(p);
    else clusters.push({ th: p.th, d: [Math.cos(p.th), Math.sin(p.th)], n: [-Math.sin(p.th), Math.cos(p.th)], off: p.a[0] * -Math.sin(p.th) + p.a[1] * Math.cos(p.th), pieces: [p] });
  }
  return clusters;
}

// the connected runs of a line: [u0, u1, pieces], pieces closer than TOL.gap join
function runsOf(cluster) {
  const items = cluster.pieces.map(p => { const ua = p.a[0] * cluster.d[0] + p.a[1] * cluster.d[1], ub = p.b[0] * cluster.d[0] + p.b[1] * cluster.d[1]; return { u0: Math.min(ua, ub), u1: Math.max(ua, ub), p }; }).sort((x, y) => x.u0 - y.u0);
  const runs = [];
  for (const it of items) {
    const last = runs[runs.length - 1];
    if (last && it.u0 <= last.u1 + TOL.gap) { last.u1 = Math.max(last.u1, it.u1); last.items.push(it); } else runs.push({ u0: it.u0, u1: it.u1, items: [it] });
  }
  return runs;
}

// the highest y of triangle tri ([u, y] corners) on the vertical line at u, -Infinity when u is outside it
function upperY(tri, u) {
  let best = -Infinity;
  for (let i = 0; i < 3; i++) {
    const p = tri[i], q = tri[(i + 1) % 3];
    if (Math.abs(p[0] - q[0]) < 1e-9) { if (Math.abs(p[0] - u) < 1e-6) best = Math.max(best, p[1], q[1]); continue; }
    if ((u - p[0]) * (u - q[0]) <= 1e-9) best = Math.max(best, p[1] + ((q[1] - p[1]) * (u - p[0])) / (q[0] - p[0]));
  }
  return best;
}

// the upper edge of a run: the highest point of the wall pieces at every corner's u, as ascending [u, y] relative to the run's start.
// A corner on the foot of a long diagonal must not count as a low point of the edge, so the height is read off the triangles, not the corners.
function upperEdge(cluster, run) {
  const tris = run.items.map(it => it.p.verts.map(([x, z, y]) => [x * cluster.d[0] + z * cluster.d[1], y]));
  const us = [...new Set(tris.flat().map(([u]) => Math.round(u / TOL.bucket)))].sort((p, q) => p - q);
  const edge = us.map(k => { const u = Math.max(run.u0, Math.min(run.u1, k * TOL.bucket)); return [u - run.u0, Math.max(...tris.map(t => upperY(t, u)))]; }).filter(([, y]) => y > -Infinity);
  return { edge, low: Math.min(...tris.flat().map(([, y]) => y)) };
}

export function compassOf(nx, nz) { return Math.abs(nz) > Math.abs(nx) ? (nz < 0 ? 'n' : 's') : (nx > 0 ? 'e' : 'w'); }

// the wall's top at u (metres from its left end), linear between the edge's corners
export function topAt(wall, u) {
  const e = wall.edge;
  if (u <= e[0][0]) return e[0][1];
  for (let i = 1; i < e.length; i++) if (u <= e[i][0]) { const t = (u - e[i - 1][0]) / ((e[i][0] - e[i - 1][0]) || 1); return e[i - 1][1] + (e[i][1] - e[i - 1][1]) * t; }
  return e[e.length - 1][1];
}

// +1 when a probe on the +normal side of the run lies on the floor (that side is the building), -1 for the other side, 0 for both or neither
function insideSign(c, run, floors) {
  let side = 0;
  for (const f of [0.25, 0.5, 0.75]) {
    const u = run.u0 + (run.u1 - run.u0) * f, x = c.d[0] * u + c.n[0] * c.off, z = c.d[1] * u + c.n[1] * c.off;
    for (const s of [1, -1]) if (floors.some(t => inTriangle(x + c.n[0] * TOL.probe * s, z + c.n[1] * TOL.probe * s, t))) side += s;
  }
  return side === 3 ? 1 : side === -3 ? -1 : 0;
}

// every outer wall: a run with the building on exactly one side. A run inside the mass (a party wall) or in the open has none.
export function outerWalls(pos) {
  const floors = floorTriangles(pos), walls = [];
  let bottom = Infinity; for (let i = 1; i < pos.length; i += 3) bottom = Math.min(bottom, pos[i]);
  for (const c of lineClusters(verticalPieces(pos))) for (const run of runsOf(c)) {
    if (run.u1 - run.u0 < TOL.wall) continue;
    const { edge, low } = upperEdge(c, run), inside = insideSign(c, run, floors);
    if (!inside || low - bottom > TOL.stand) continue;   // a party wall, or a dormer's cheek standing on the roof
    const out = -inside, nx = c.n[0] * out, nz = c.n[1] * out, tx = nz, tz = -nx;   // tangent = right of an observer outside: (nz, -nx)
    const u0 = tx * c.d[0] + tz * c.d[1] > 0 ? run.u0 : run.u1, flip = u0 !== run.u0, len = run.u1 - run.u0;
    const a = [c.d[0] * u0 + c.n[0] * c.off, c.d[1] * u0 + c.n[1] * c.off];
    const e = flip ? edge.map(([u, y]) => [len - u, y]).reverse() : edge;
    walls.push({ a, b: [a[0] + tx * len, a[1] + tz * len], t: [tx, tz], n: [nx, nz], len, compass: compassOf(nx, nz), low, edge: e });
  }
  walls.sort((p, q) => p.compass.localeCompare(q.compass) || (p.a[0] * p.t[0] + p.a[1] * p.t[1]) - (q.a[0] * q.t[0] + q.a[1] * q.t[1]));
  const seen = {};   // idx: the wall's number among those facing the same way, left to right across the building
  for (const w of walls) w.idx = seen[w.compass] = (seen[w.compass] ?? -1) + 1;
  return walls;
}
