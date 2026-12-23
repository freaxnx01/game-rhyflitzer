// #2349: where a house-number plate hangs on a drawn facade, so that it never covers a window or a door. Pure (no
// three.js, no DOM). plateSpot() rebuilds the wall grid osmBuildingDraw (game.js) draws from the same helpers it uses,
// lists the openings of that wall and takes the free spot at eye level nearest the front door (or, on a wall without one,
// nearest the right corner). Where nothing is free down there it goes up to the plaster above the ground-floor windows.
import { FACADE, PITCHED, edgeHigh, facadeColumns, facadeLabels, facadeRows, facingFace, fitTiles, flatRoofLevels, isRowHouse, plateEdge, PLATE_IN, PLATE_OFF, rowHouseTile, wallRowStart } from './world.js';
import { flatWallRole, flatWallTile, tileFor, tileWindows, WALL_WINDOWS } from './facadetiles.js';
import { GARAGE, garageColumn } from './myhouse.js';
import { isBodenacker6 } from './bodenacker6.js';
import { isWinkelacker10 } from './winkelacker10.js';

export const PLATE_H = 0.5;                                              // m, the plate's height at scale 1
export const plateWidth = (text) => PLATE_H * (2 + [...text].length) / 2;   // m: game.js draws 96 px of edge + 48 px per character on 96 px
const EYE = 1.8, GAP = 0.03, PARALLEL = 0.9;   // m over the ground (plate centre); m kept free around the plate; cos of ring edge vs drawn wall
const LOWEST = 0.6;   // m over the ground: how far the plate centre may drop under the eave of a wall the ground covers
const EYE_SCALES = [1, 0.8], RAISED_SCALES = [1, 0.8, 0.6];

// the openings of one wall as { u0, u1, y0, y1 }: u in m from the wall's left end seen from outside, y a world height
export function wallOpenings({ len, tw, sh, floor0, k0, floors, windows, door, garage }) {
  const out = [];
  for (let k = k0; k < floors; k++) for (let i = 0; i * tw < len - 1e-6; i++) for (const [x0, x1, y0, y1] of windows) {
    const u0 = (i + x0) * tw, u1 = Math.min(len, (i + x1) * tw);
    if (u0 >= len || (door && k === 0 && u0 >= door.c0 - 1e-6 && u1 <= door.c1 + 1e-6)) continue;   // the door's column draws no ground-floor window
    out.push({ u0, u1, y0: floor0 + (k + y0) * sh, y1: floor0 + (k + y1) * sh });
  }
  if (door) out.push({ u0: door.u - FACADE.door.w / 2, u1: door.u + FACADE.door.w / 2, y0: floor0, y1: floor0 + FACADE.door.h });
  if (garage) out.push({ u0: garage.u - GARAGE.w / 2, u1: garage.u + GARAGE.w / 2, y0: floor0, y1: floor0 + GARAGE.h });
  return out;
}

// the centre u nearest `want` for a w x h plate at height y inside [from, to], clear of every opening; null = no room
export function freeAt(openings, from, to, y, w, h, want) {
  const blocked = openings.filter((o) => o.y0 < y + h / 2 + GAP && o.y1 > y - h / 2 - GAP).sort((a, b) => a.u0 - b.u0);
  let best = null, left = from;
  const offer = (a, b) => {
    const lo = a + w / 2, hi = b - w / 2;
    if (lo > hi + 1e-9) return;
    const u = Math.min(Math.max(want, lo), hi);
    if (best === null || Math.abs(u - want) <= Math.abs(best - want) + 1e-9) best = u;   // a tie goes to the right
  };
  for (const o of blocked) { offer(left, Math.min(to, o.u0 - GAP)); left = Math.max(left, o.u1 + GAP); }
  offer(left, to);
  return best;
}

// { u, y, k } for a w x PLATE_H plate: eye level first (under the eave on a low wall), then just above each opening from the bottom up; k = the scale
export function freeSpot(wall, w, eye, want) {
  const { from, to, top, openings } = wall;
  const at = (y, k) => { const u = y + PLATE_H * k / 2 > top + 1e-9 ? null : freeAt(openings, from, to, y, w * k, PLATE_H * k, want); return u === null ? null : { u, y, k }; };
  for (const k of EYE_SCALES) { const y = Math.min(eye, top - PLATE_H * k / 2), spot = y < eye - EYE + LOWEST ? null : at(y, k); if (spot) return spot; }
  for (const k of RAISED_SCALES) {
    const ys = [...new Set(openings.map((o) => o.y1 + GAP + 1e-6 + PLATE_H * k / 2))].filter((y) => y > eye).sort((a, b) => a - b);
    for (const y of ys) { const spot = at(y, k); if (spot) return spot; }
  }
  return null;
}

const ringBase = (b, groundAt) => Math.min(...b.ring.map(([x, z]) => groundAt(x, z)));

// the four walls of the drawn box in facadeLabels order (+z, +x, -z, -x), corners left to right seen from outside
function boxFaces([cx, cz, w, d, rot]) {
  const c = Math.cos(rot), s = Math.sin(rot), world = (x, z) => [cx + x * c - z * s, cz + x * s + z * c];
  return [[-w / 2, d / 2, w / 2, d / 2], [w / 2, d / 2, w / 2, -d / 2], [w / 2, -d / 2, -w / 2, -d / 2], [-w / 2, -d / 2, -w / 2, d / 2]]
    .map(([ax, az, bx, bz]) => ({ a: world(ax, az), b: world(bx, bz) }));
}

// gableHouseWalls: the storeys stand on the door's ground, the door in the middle column of the face towards the road
function gableWall(b, k, face, len, base, deps) {
  const [cx, cz, w, d, rot] = b.rect, h = b.hsrc === 'dsm' ? b.h : Math.max(1, Math.round(b.h / 3)) * 3 + 0.4;
  const doorFace = facingFace(cx, cz, rot, w, d, deps.nearestRoad(cx, cz, b.st, FACADE.reach));
  const df = boxFaces(b.rect)[doorFace], dl = Math.hypot(df.b[0] - df.a[0], df.b[1] - df.a[1]), { n: dn, cw: dw } = facadeColumns(dl);
  const j = Math.floor((dn - 1) / 2), t = dn ? (j + 0.5) * dw : dl / 2;
  const rows = facadeRows(base, h, deps.groundAt(df.a[0] + (df.b[0] - df.a[0]) * t / dl, df.a[1] + (df.b[1] - df.a[1]) * t / dl));
  const { n, cw } = facadeColumns(len), tile = tileFor(b, { pitched: PITCHED, isRowHouse, isBodenacker6 });
  const column = b.own && b.own.garage && dn ? garageColumn(dn, j) : null;
  return {
    len, tw: 2 * cw, sh: rows.sh, floor0: rows.floor0, floors: n ? rows.floors : 0, top: base + h,
    k0: wallRowStart(rows, edgeHigh(face.a, face.b, deps.groundAt)),
    windows: tile ? tileWindows(tile) : WALL_WINDOWS[b.own ? 'ownWall' : 'wall'],
    door: k === doorFace ? { u: t, c0: dn ? j * dw : 0, c1: dn ? (j + 1) * dw : dl } : null,
    garage: k === doorFace && column !== null ? { u: (column + 0.5) * dw } : null,
  };
}

// flatFacadeWalls / fittedHallWalls / the row houses' extrudeFootprint: one grid per ring edge, no door
function flatWall(b, face, len, base, deps) {
  if (tileFor(b, { pitched: PITCHED, isRowHouse, isBodenacker6 })) return null;   // a photo tile runs around the ring; none ships for a flat roof
  const top = flatRoofLevels(b.ring, Math.max(b.h, 3), deps.groundAt).top, wallH = top - base;
  if (isRowHouse(b)) { const [tw, sh] = rowHouseTile(b); return { len, tw, sh, floor0: base, k0: 0, floors: Math.ceil(wallH / sh), top, windows: WALL_WINDOWS.rowHouse }; }
  const role = flatWallRole(b);
  if (role === 'wall' || role === 'modernWall') {   // #2563: a modern residential block keeps the storey grid, only the tile changes
    const rows = facadeRows(base, wallH, base), { n, cw } = facadeColumns(len);
    return { len, tw: 2 * cw, sh: rows.sh, floor0: rows.floor0, k0: wallRowStart(rows, edgeHigh(face.a, face.b, deps.groundAt)), floors: n ? rows.floors : 0, top, windows: WALL_WINDOWS[b.own ? 'ownWall' : role] };
  }
  const [tw, sh] = flatWallTile(role, wallH), fit = fitTiles(len, tw);
  return { len, tw: fit.n ? fit.tw : tw, sh, floor0: base, k0: 0, floors: Math.ceil(wallH / sh - 1e-9), top, windows: WALL_WINDOWS[role] };
}

function rowBoxWall(b, len, base) {   // the row houses' box starts 3 m under the ring's lowest ground, and so does its tile
  const h = b.hsrc === 'dsm' ? b.h : Math.max(1, Math.round(b.h / 3)) * 3 + 0.4, [tw, sh] = rowHouseTile(b);
  return { len, tw, sh, floor0: base - 3, k0: 0, floors: Math.ceil((h + 3) / sh), top: base + h, windows: WALL_WINDOWS.rowHouse };
}

// the wall drawn behind the ring edge e, with its openings; null for a building with its own model
export function drawnWall(b, e, deps) {
  if (isBodenacker6(b) || isWinkelacker10(b)) return null;
  const base = ringBase(b, deps.groundAt), pitched = PITCHED.has(b.roof) && !(b.hsrc === 'dsm' && b.rh < 0.6);
  let face, k = -1;
  if (pitched) {
    const normals = facadeLabels(...b.rect.slice(0, 2), b.rect[4], b.rect[2], b.rect[3]).map((f) => Math.sin(f.rotY) * e.ox + Math.cos(f.rotY) * e.oz);
    k = normals.indexOf(Math.max(...normals));
    if (normals[k] < PARALLEL) return null;
    face = boxFaces(b.rect)[k];
  } else {
    const p = [e.ax, e.az], q = [e.ax + e.dx, e.az + e.dz];
    face = e.dx * e.oz - e.dz * e.ox >= 0 ? { a: p, b: q } : { a: q, b: p };
  }
  const len = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]);
  const wall = !pitched ? flatWall(b, face, len, base, deps) : isRowHouse(b) ? rowBoxWall(b, len, base) : gableWall(b, k, face, len, base, deps);
  return wall && { ...wall, face, openings: wallOpenings(wall) };
}

// the plate of building b as { x, z, y, rotY, k }, on the ring edge wallPlate picks (#557); null = no grid or no free spot,
// and the caller keeps the old spot. deps: groundAt(x, z), nearestRoad(x, z, street, reach)
export function plateSpot(b, target, deps) {
  const [cx, cz] = b.rect, e = plateEdge(b.ring, cx, cz, target), wall = e && drawnWall(b, e, deps);
  if (!wall) return null;
  const { face, len } = wall, tx = (face.b[0] - face.a[0]) / len, tz = (face.b[1] - face.a[1]) / len, w = plateWidth(b.addr);
  const uAt = (x, z) => (x - face.a[0]) * tx + (z - face.a[1]) * tz, ua = uAt(e.ax, e.az), ub = uAt(e.ax + e.dx, e.az + e.dz);
  const lo = Math.min(ua, ub), hi = Math.max(ua, ub), mid = (lo + hi) / 2, half = Math.max(hi - lo, w + 0.01) / 2;   // a wall narrower than its plate: centred, as before
  const point = (u) => { const s = (u - ua) / (ub - ua); return [e.ax + e.dx * s, e.az + e.dz * s]; };
  const want = wall.door ? Math.min(Math.max(wall.door.u, lo), hi) : Math.max(mid, hi - PLATE_IN);
  const spot = freeSpot({ ...wall, from: mid - half, to: mid + half }, w, deps.groundAt(...point(want)) + EYE, want);
  if (!spot) return null;
  const [x, z] = point(spot.u);
  return { x: x + e.ox * PLATE_OFF, z: z + e.oz * PLATE_OFF, y: spot.y, rotY: Math.atan2(e.ox, e.oz), k: spot.k };
}
