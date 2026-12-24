// #2558: windows, doors and timber cladding drawn over the walls of a swissBUILDINGS3D landmark (landmarkwalls.js reads the
// walls off the model). Pure: no three.js, no DOM. The data is the landmark's `facade:` block of landmarks.yaml:
//   style 'plaster' (the model's wall stays, only openings are added) | 'battens' (vertical timber cladding over every wall)
//   floors, floorH, size [w, h, sill], panes 1|2|4, frame '#rrggbb', depth (m the frame stands out), shutters (fraction of the window)
//   glassBand { drop, h, pitch, frame, spans { s0: [from, to] }, back { from [wall, u], to [wall, u], h } }  (#2570: a glazed storey hung from the roof edge)
//   relief { wall, u, y, d }  (#2570: a round coat of arms, u and y of its centre in metres, y above the ground)
//   walls { n|e|s|w: { bay, size, rows [[sill, h]], floors, door { u, w, h, colour, sign }, shutters, standoff, peaks { size [w, h], drop } } }  (a side that is not listed has no openings)
//   door.canopy { d }: a flat dark-grey weather canopy over the door, d metres deep (#2610); only for a door with no roof overhang over it in the model
//   standoff: metres everything on that wall moves out of the fitted line (#2570: one fitted line can lie up to 0.3 m behind the real face and bury the openings)
// u is metres from the wall's left end, seen from outside; a door's u is a fraction of the wall's length.

import { topAt } from './landmarkwalls.js';

export const FACADE_DEFAULTS = { style: 'plaster', floors: 2, floorH: 3.2, size: [1.2, 1.5, 0.9], panes: 2, frame: '#6b6f73', depth: 0, shutters: 0 };
export const LAYOUT = { lift: 0.03, margin: 0.9, topClear: 0.3, doorClear: 0.4, frameWidth: 0.12, deepAbove: 0.08, cladLift: 1.3, batten: { w: 1, h: 2 }, canopy: { depth: 1.2, over: 0.4, rise: 0.2, thick: 0.14, rgb: [0.27, 0.28, 0.3] } };
export const ATLAS_CELLS = { 1: 0, 2: 1, 4: 2, door: 3, slats: 4, count: 5 };   // the cells of the glass atlas, left to right

// the spec of one wall: the defaults, the facade's own values, then walls.<side> and walls.<side><n> (the n-th wall facing that way, left to right)
export function resolveSpec(facade, compass, idx = 0) {
  const base = { ...FACADE_DEFAULTS, ...facade }, side = facade && facade.walls && facade.walls[compass], one = facade && facade.walls && facade.walls[compass + idx];
  return side || one ? { ...base, ...side, ...one, hasOpenings: true } : { ...base, hasOpenings: false };
}

// the window centres of a wall: n evenly spaced slots of about `bay` metres between the end margins
export function windowCentres(len, bay, w) {
  const margin = Math.max(LAYOUT.margin, w / 2 + 0.4), span = len - 2 * margin, n = bay > 0 ? Math.floor(span / bay) : 0;
  return n < 1 ? [] : Array.from({ length: n }, (_, i) => margin + (i + 0.5) * (span / n));
}

function rowsOf(spec) {
  if (spec.rows) return spec.rows;
  const [, h, sill] = spec.size;
  return Array.from({ length: spec.floors }, (_, k) => [k * spec.floorH + sill, h]);
}

// the apexes of a wall's upper edge that stand clear of both neighbours (the gable fronts of dormers): u of each
export function peaksOf(wall, rise = 0.8) {
  const e = wall.edge;
  return e.flatMap(([u, y], i) => i > 0 && i < e.length - 1 && y - e[i - 1][1] >= rise && y - e[i + 1][1] >= rise ? [u] : []);
}

// the canopy over a door: a slab slightly wider than the door, `rise` above its top, `depth` metres out of the wall
export function canopyOf(door, cfg) {
  const { depth, over, rise, thick } = LAYOUT.canopy, y0 = door.y1 + rise;
  return { u0: door.u0 - over, u1: door.u1 + over, y0, y1: y0 + thick, depth: cfg.d ?? depth };
}

// the openings of one wall: windows [{u0,u1,y0,y1,row,col}] and doors [{u0,u1,y0,y1,colour}]; y absolute. floor0 = the ground at the door
export function layoutWall(wall, spec, floor0) {
  const out = { windows: [], doors: [] };
  if (!spec.hasOpenings) return out;
  const [w] = spec.size;
  let door = null;
  if (spec.door) {
    const dw = spec.door.w ?? 1.4, uc = wall.len * spec.door.u;
    door = { u0: uc - dw / 2, u1: uc + dw / 2, y0: floor0, y1: floor0 + (spec.door.h ?? 2.3), colour: spec.door.colour ?? null, sign: spec.door.sign ?? null };
    if (spec.door.canopy) door.canopy = canopyOf(door, spec.door.canopy);
    out.doors.push(door);
  }
  const rows = rowsOf(spec);
  windowCentres(wall.len, spec.bay ?? 3, w).forEach((uc, col) => rows.forEach(([sill, h], row) => {
    const win = { u0: uc - w / 2, u1: uc + w / 2, y0: floor0 + sill, y1: floor0 + sill + h, row, col };
    const room = Math.min(topAt(wall, win.u0), topAt(wall, uc), topAt(wall, win.u1)) - LAYOUT.topClear;
    const clash = door && row === 0 && win.u1 > door.u0 - LAYOUT.doorClear && win.u0 < door.u1 + LAYOUT.doorClear;
    if (win.y1 <= room && !clash) out.windows.push(win);
  }));
  if (spec.peaks) for (const u of peaksOf(wall)) {   // one window under each gable apex, `drop` below it
    const [pw, ph] = spec.peaks.size, y1 = topAt(wall, u) - (spec.peaks.drop ?? 0.85);
    out.windows.push({ u0: u - pw / 2, u1: u + pw / 2, y0: y1 - ph, y1, row: -1, col: out.windows.length });
  }
  return out;
}

// ---- geometry: plain arrays, filled quad by quad

export function newBuf() { return { pos: [], nrm: [], uv: [], col: [], idx: [] }; }

export function hexToRgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }

// one quad a, b, c, d (counter-clockwise seen from the side nrm points to), uv rect [u0, v0, u1, v1] from a to c
export function pushQuad(buf, [a, b, c, d], nrm, uv, rgb) {
  const base = buf.pos.length / 3;
  for (const p of [a, b, c, d]) { buf.pos.push(p[0], p[1], p[2]); buf.nrm.push(nrm[0], nrm[1], nrm[2]); buf.col.push(rgb[0], rgb[1], rgb[2]); }
  buf.uv.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
  buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

// a wall's frame of reference: at(u, y, off) is the point u along the wall, y high, off metres out of it
function frameOf(wall) {
  const at = (u, y, off) => [wall.a[0] + wall.t[0] * u + wall.n[0] * off, y, wall.a[1] + wall.t[1] * u + wall.n[1] * off];
  return { at, out: [wall.n[0], 0, wall.n[1]], right: [wall.t[0], 0, wall.t[1]] };
}

// a rectangle u0..u1 x y0..y1 on the plane `off` out of the wall, facing out
function flatRect(f, buf, u0, u1, y0, y1, off, uv, rgb) {
  pushQuad(buf, [f.at(u0, y0, off), f.at(u1, y0, off), f.at(u1, y1, off), f.at(u0, y1, off)], f.out, uv, rgb);
}

// the cladding over a whole wall: strips between the upper edge's corners, the pattern running 1 m x 2 m
export function cladWall(wall, buf, rgb, yBottom) {
  const f = frameOf(wall), { w, h } = LAYOUT.batten, e = wall.edge;
  for (let i = 0; i + 1 < e.length; i++) {
    const [ua, ya] = e[i], [ub, yb] = e[i + 1];
    if (ub - ua < 1e-3) continue;
    pushQuad(buf, [f.at(ua, yBottom, LAYOUT.lift), f.at(ub, yBottom, LAYOUT.lift), f.at(ub, yb, LAYOUT.lift), f.at(ua, ya, LAYOUT.lift)], f.out, [ua / w, yBottom / h, ub / w, Math.max(ya, yb) / h], rgb);
  }
}

// a window: a frame (flush, or standing out by spec.depth with its reveals) round a pane of glass from the atlas
export function windowQuads(wall, win, spec, bufs) {
  const f = frameOf(wall), { u0, u1, y0, y1 } = win, d = spec.depth, deep = d > LAYOUT.deepAbove, ft = deep ? Math.max(LAYOUT.frameWidth, d * 0.8) : LAYOUT.frameWidth;
  const front = LAYOUT.lift + 0.02 + d, glass = deep ? LAYOUT.lift + 0.02 + d * 0.3 : front + 0.005, fc = hexToRgb(spec.frame), dark = fc.map(c => c * 0.7);
  const cell = ATLAS_CELLS[spec.panes] ?? ATLAS_CELLS[2], cw = 1 / ATLAS_CELLS.count, white = [1, 1, 1];
  for (const [a0, a1, b0, b1] of [[u0, u1, y1 - ft, y1], [u0, u1, y0, y0 + ft], [u0, u0 + ft, y0 + ft, y1 - ft], [u1 - ft, u1, y0 + ft, y1 - ft]]) flatRect(f, bufs.frame, a0, a1, b0, b1, front, [0, 0, 1, 1], fc);
  if (deep) {
    const at = f.at, up = [0, 1, 0], r = f.right, left = [-r[0], 0, -r[2]];
    const outer = (p, q, r2, s, n) => pushQuad(bufs.frame, [p, q, r2, s], n, [0, 0, 1, 1], fc), inner = (p, q, r2, s, n) => pushQuad(bufs.frame, [p, q, r2, s], n, [0, 0, 1, 1], dark);
    outer(at(u0, y1, LAYOUT.lift), at(u1, y1, LAYOUT.lift), at(u1, y1, front), at(u0, y1, front), up);
    outer(at(u0, y0, front), at(u1, y0, front), at(u1, y0, LAYOUT.lift), at(u0, y0, LAYOUT.lift), [0, -1, 0]);
    outer(at(u0, y0, LAYOUT.lift), at(u0, y0, front), at(u0, y1, front), at(u0, y1, LAYOUT.lift), left);
    outer(at(u1, y0, front), at(u1, y0, LAYOUT.lift), at(u1, y1, LAYOUT.lift), at(u1, y1, front), r);
    const i0 = u0 + ft, i1 = u1 - ft, j0 = y0 + ft, j1 = y1 - ft;   // the reveal: the four inner faces down to the glass
    inner(at(i0, j1, front), at(i1, j1, front), at(i1, j1, glass), at(i0, j1, glass), [0, -1, 0]);
    inner(at(i0, j0, glass), at(i1, j0, glass), at(i1, j0, front), at(i0, j0, front), up);
    inner(at(i0, j0, front), at(i0, j0, glass), at(i0, j1, glass), at(i0, j1, front), r);
    inner(at(i1, j0, glass), at(i1, j0, front), at(i1, j1, front), at(i1, j1, glass), left);
  }
  flatRect(f, bufs.glass, u0 + ft, u1 - ft, y0 + ft, y1 - ft, glass, [cell * cw, 0, (cell + 1) * cw, 1], white);
}

// an entrance niche: a dark box frame standing out of the wall, its reveals in shade, the door colour only on the back wall
function nicheQuads(f, bufs, door) {
  const { u0, u1, y0, y1 } = door, ft = 0.22, front = LAYOUT.lift + 0.32, back = LAYOUT.lift + 0.03, at = f.at, r = f.right, left = [-r[0], 0, -r[2]];
  const frame = [0.24, 0.25, 0.26], back_ = hexToRgb(door.colour), shade = back_.map(c => c * 0.45), mid = back_.map(c => c * 0.7), q = (c, n, rgb) => pushQuad(bufs.frame, c, n, [0, 0, 1, 1], rgb);
  for (const [a0, a1, b0, b1] of [[u0, u1, y1 - ft, y1], [u0, u0 + ft, y0, y1 - ft], [u1 - ft, u1, y0, y1 - ft]]) flatRect(f, bufs.frame, a0, a1, b0, b1, front, [0, 0, 1, 1], frame);
  q([at(u0, y1, back), at(u1, y1, back), at(u1, y1, front), at(u0, y1, front)], [0, 1, 0], frame);
  q([at(u0, y0, back), at(u0, y0, front), at(u0, y1, front), at(u0, y1, back)], left, frame);
  q([at(u1, y0, front), at(u1, y0, back), at(u1, y1, back), at(u1, y1, front)], r, frame);
  const i0 = u0 + ft, i1 = u1 - ft, j1 = y1 - ft;
  q([at(i0, j1, front), at(i1, j1, front), at(i1, j1, back), at(i0, j1, back)], [0, -1, 0], shade);
  q([at(i0, y0, front), at(i0, y0, back), at(i0, j1, back), at(i0, j1, front)], r, mid);
  q([at(i1, y0, back), at(i1, y0, front), at(i1, j1, front), at(i1, j1, back)], left, mid);
  flatRect(f, bufs.frame, i0, i1, y0, j1, back, [0, 0, 1, 1], back_);
}

// a door: a flat frame round a glass leaf from the atlas, or one plain colour when spec.door.colour is set (a recess, a timber door)
export function doorQuads(wall, door, bufs) {
  const f = frameOf(wall), ft = 0.1, off = LAYOUT.lift + 0.03, cw = 1 / ATLAS_CELLS.count, cell = ATLAS_CELLS.door;
  if (door.colour) return nicheQuads(f, bufs, door);
  const frame = [0.32, 0.31, 0.29];
  for (const [a0, a1, b0, b1] of [[door.u0, door.u1, door.y1 - ft, door.y1], [door.u0, door.u0 + ft, door.y0, door.y1 - ft], [door.u1 - ft, door.u1, door.y0, door.y1 - ft]]) flatRect(f, bufs.frame, a0, a1, b0, b1, off, [0, 0, 1, 1], frame);
  flatRect(f, bufs.glass, door.u0 + ft, door.u1 - ft, door.y0, door.y1 - ft, off + 0.005, [cell * cw, 0, (cell + 1) * cw, 1], [1, 1, 1]);
}

// a flat canopy: a slab standing out of the wall over a door, dark grey, closed on the three sides that show
export function canopyQuads(wall, canopy, bufs) {
  const f = frameOf(wall), { u0, u1, y0, y1, depth } = canopy, back = LAYOUT.lift, r = f.right, left = [-r[0], 0, -r[2]], at = f.at, rgb = LAYOUT.canopy.rgb;
  const q = (c, n) => pushQuad(bufs.frame, c, n, [0, 0, 1, 1], rgb);
  flatRect(f, bufs.frame, u0, u1, y0, y1, depth, [0, 0, 1, 1], rgb);
  q([at(u0, y1, back), at(u1, y1, back), at(u1, y1, depth), at(u0, y1, depth)], [0, 1, 0]);
  q([at(u0, y0, depth), at(u1, y0, depth), at(u1, y0, back), at(u0, y0, back)], [0, -1, 0]);
  q([at(u0, y0, back), at(u0, y0, depth), at(u0, y1, depth), at(u0, y1, back)], left);
  q([at(u1, y0, depth), at(u1, y0, back), at(u1, y1, back), at(u1, y1, depth)], r);
}

// the lettering over a door: a strip as wide as the door, 0.4 m high, on its own alpha texture
export function signQuad(wall, door, bufs) {
  const f = frameOf(wall), w = Math.max(door.u1 - door.u0, 2.4), uc = (door.u0 + door.u1) / 2;
  flatRect(f, bufs.sign, uc - w / 2, uc + w / 2, door.y1 + 0.25, door.y1 + 0.25 + w / 12, LAYOUT.lift + 0.04, [0, 0, 1, 1], [1, 1, 1]);
}

// a roller shutter over the top `share` of a window
export function shutterQuad(wall, win, share, bufs) {
  const f = frameOf(wall), cw = 1 / ATLAS_CELLS.count, cell = ATLAS_CELLS.slats, ft = LAYOUT.frameWidth, y1 = win.y1 - ft;
  flatRect(f, bufs.glass, win.u0 + ft, win.u1 - ft, y1 - (win.y1 - win.y0 - 2 * ft) * share, y1, LAYOUT.lift + 0.06, [cell * cw, 0, (cell + 1) * cw, 1], [0.78, 0.78, 0.76]);
}

// ---- #2570: a glazed top storey and a round relief

const wallName = (wall) => wall.compass + wall.idx;

function wallNamed(walls, name) {
  const wall = walls.find(w => wallName(w) === name);
  if (!wall) throw new Error(`facade names wall ${name}, the model has ${walls.map(wallName).join(' ')}`);
  return wall;
}

// the roof edge over u0..u1: the highest point, because an edge read off the model slopes down towards a lower neighbour
function roofEdge(wall, u0, u1) {
  return Math.max(topAt(wall, u0), topAt(wall, u1), ...wall.edge.filter(([u]) => u >= u0 && u <= u1).map(([, y]) => y));
}

function pointOn(wall, u) { return [wall.a[0] + wall.t[0] * u, wall.a[1] + wall.t[1] * u]; }

// the side of the glazed block that outerWalls leaves out because a neighbour stands against it: from corner to corner,
// left to right seen from outside
function backBand(walls, { back, drop }) {
  const [fromName, fromU] = back.from, [toName, toU] = back.to, first = wallNamed(walls, fromName);
  const a = pointOn(first, fromU), b = pointOn(wallNamed(walls, toName), toU), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], y1 = roofEdge(first, 0, fromU) - drop;
  return { wall: { a, b, t, n: [-t[1], t[0]], len }, u0: 0, u1: len, y0: y1 - back.h, y1 };
}

// the stretches of glass of a facade.glassBand: [{ wall, u0, u1, y0, y1 }]
export function glassBands(walls, cfg) {
  if (!cfg) return [];
  const bands = Object.entries(cfg.spans).map(([name, [u0, u1]]) => {
    const wall = wallNamed(walls, name), y1 = roofEdge(wall, u0, u1) - cfg.drop;
    return { wall, u0, u1, y0: y1 - cfg.h, y1 };
  });
  return cfg.back ? [...bands, backBand(walls, cfg)] : bands;
}

export function paneCount(band, pitch) { return Math.max(1, Math.round((band.u1 - band.u0) / pitch)); }

// one stretch of glass: panes side by side, a rail above and below, a slim post at every joint
export function bandQuads(band, cfg, bufs) {
  const f = frameOf(band.wall), { u0, u1, y0, y1 } = band, rail = 0.14, half = 0.035, n = paneCount(band, cfg.pitch), step = (u1 - u0) / n;
  const glass = LAYOUT.lift + 0.02, front = glass + 0.03, fc = hexToRgb(cfg.frame), cw = 1 / ATLAS_CELLS.count, cell = ATLAS_CELLS[1];
  for (let i = 0; i < n; i++) flatRect(f, bufs.glass, u0 + i * step, u0 + (i + 1) * step, y0 + rail, y1 - rail, glass, [cell * cw, 0, (cell + 1) * cw, 1], [1, 1, 1]);
  for (const [b0, b1] of [[y0, y0 + rail], [y1 - rail, y1]]) flatRect(f, bufs.frame, u0, u1, b0, b1, front, [0, 0, 1, 1], fc);
  for (let i = 0; i <= n; i++) {
    const u = Math.min(u1 - half, Math.max(u0 + half, u0 + i * step));
    flatRect(f, bufs.frame, u - half, u + half, y0 + rail, y1 - rail, front, [0, 0, 1, 1], fc);
  }
}

function reliefRect(relief, floor0) {
  const r = relief.d / 2;
  return { u0: relief.u - r, u1: relief.u + r, y0: floor0 + relief.y - r, y1: floor0 + relief.y + r };
}

const covers = (area, win) => win.u0 < area.u1 && win.u1 > area.u0 && win.y0 < area.y1 && win.y1 > area.y0;

// every opening of a landmark; groundAt(x, z) is the terrain. Returns the buffers (clad, frame, glass, sign, relief) and what was laid out (for tests and the debug hook)
// the walls with each one's spec.standoff applied: its line moved that far out along the normal
function placedWalls(walls, facade) {
  return walls.map(wall => {
    const standoff = resolveSpec(facade, wall.compass, wall.idx).standoff;
    if (!standoff) return wall;
    const move = (p) => [p[0] + wall.n[0] * standoff, p[1] + wall.n[1] * standoff];
    return { ...wall, a: move(wall.a), b: move(wall.b) };
  });
}

export function buildFacade(sourceWalls, facade, wallRgb, groundAt) {
  const walls = placedWalls(sourceWalls, facade);
  const bufs = { clad: newBuf(), frame: newBuf(), glass: newBuf(), sign: newBuf(), relief: newBuf() }, windows = [], doors = [];
  const bands = glassBands(walls, facade.glassBand), reliefWall = facade.relief ? wallNamed(walls, facade.relief.wall) : null;
  for (const wall of walls) {
    const spec = resolveSpec(facade, wall.compass, wall.idx), g = [0, 0.5, 1].map(s => groundAt(wall.a[0] + wall.t[0] * wall.len * s, wall.a[1] + wall.t[1] * wall.len * s));
    const floor0 = Math.max(...g), covered = bands.filter(b => b.wall === wall);
    if (spec.style === 'battens') cladWall(wall, bufs.clad, wallRgb.map(c => Math.min(1, c * LAYOUT.cladLift)), Math.min(...g) - 0.2);
    if (wall === reliefWall) {
      const r = reliefRect(facade.relief, floor0);
      covered.push(r);
      flatRect(frameOf(wall), bufs.relief, r.u0, r.u1, r.y0, r.y1, LAYOUT.lift + 0.05, [0, 0, 1, 1], [1, 1, 1]);
    }
    const laid = layoutWall(wall, spec, floor0), ds = laid.doors, ws = laid.windows.filter(win => !covered.some(area => covers(area, win)));
    ws.forEach(win => { windowQuads(wall, win, spec, bufs); if (spec.shutters && (win.col + win.row) % 3 === 0) shutterQuad(wall, win, spec.shutters, bufs); });
    ds.forEach(door => { doorQuads(wall, door, bufs); if (door.sign) signQuad(wall, door, bufs); if (door.canopy) canopyQuads(wall, door.canopy, bufs); });
    windows.push(...ws.map(win => ({ ...win, compass: wall.compass }))); doors.push(...ds.map(door => ({ ...door, compass: wall.compass })));
  }
  for (const band of bands) bandQuads(band, facade.glassBand, bufs);
  return { bufs, windows, doors, glassPanes: bands.reduce((sum, b) => sum + paneCount(b, facade.glassBand.pitch), 0) };
}
