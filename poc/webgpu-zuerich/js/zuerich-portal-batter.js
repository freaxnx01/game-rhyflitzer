// PoC Zürich (#2073): the batter beside a hill portal's wing walls. The terrain is cut exactly along a cutting's ring, but beside
// it the ground stayed the 4 m height grid as it is -- at the Milchbuck ramp that grid holds the real ramp's cutting, a scarp
// steeper than 1:1, so the clip left its steep 4 m triangles standing right at the wing walls (shards in the picture, steps of
// 1.3 m within one metre). Here the grid points around each wing are filled up to a batter no steeper than BATTER.slope from the
// higher ground around them: baked into data/portals.json per hill portal (`batter`, the grid points it raises) by
// tools/portals.mjs, and written into a tile's heights when it is loaded (gradeTile), so the drawn ground, the car's ground and
// the wing walls' coping all read the same graded heights. #2123: the batter holds in front of the cutting too (BATTER.apron),
// where the crest towards the street used to fray into pieces, and around the mouth of an open portal (batterOfMouth), whose
// closing wall used to stand against the raw hillside. Pure: no three.js, no DOM.
// zuerich-portals.js reads batterOf/batterOfMouth/gradedHeightAt back from here and itself cycles with zuerich-tunnels.js,
// so the three modules stand in one import cycle; every call across it happens inside a function body, never while a module
// is loading, so the cycle resolves.

import { PORTAL, toWorld, toLocal } from './zuerich-portals.js';

export const BATTER = Object.freeze({
  // m per m between two grid points: a 4 m triangle over such points rises at most slope * sqrt(2) = 0.99 m per m in any direction
  slope: 0.7,
  // m either side of a wing's line, and past its ends, the ground is held to that slope: every 4 m triangle that reaches the ground
  // one metre beside a wing (up to 5.7 m across) has all its corners inside
  core: 7,
  fade: 7,      // m over which the graded ground fades back into the ground as it is (#2123: wide enough that the blend itself stays under 1:1)
  apron: 12,    // m in front of the cutting's front edge the ground is held to that slope too (#2123, the crest towards the street)
  mouth: 28,    // m into the hill an open portal's mouth batter reaches (#2123: the road's cutting runs beside the mouth far past core)
  reach: 20     // m around a grid point the higher ground it is filled up from is looked for
});

const round2 = (value) => Math.round(value * 100) / 100 + 0;

// A wing's line from its face corner `a` to its front corner `b`: how far a point lies from it across (`across`, either side) and
// past its ends (`past`).
function offsetFrom(a, b, x, z) {
  const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(ex, ez) || 1;
  const along = ((x - a[0]) * ex + (z - a[1]) * ez) / length;
  const across = Math.abs((x - a[0]) * ez - (z - a[1]) * ex) / length;
  return { across, past: Math.max(0, -along, along - length) };
}

// 1 within `reach` m, fading to 0 over BATTER.fade.
const fadeFrom = (distance, reach) => Math.max(0, Math.min(1, (reach + BATTER.fade - distance) / BATTER.fade));

// 1 within BATTER.core of the line, fading to 0 over BATTER.fade.
const fadeAt = (distance) => fadeFrom(distance, BATTER.core);

// How much of the batter a point takes: the most the two wings and the front apron give it.
function weightAt(ring, x, z) {
  return Math.max(wingsWeightAt(ring, x, z), apronAt(ring, x, z));
}

// The two wings' share of it, without the apron.
function wingsWeightAt(ring, x, z) {
  const [faceLeft, faceRight, frontRight, frontLeft] = ring;
  return Math.max(wingAt(faceLeft, frontLeft, x, z), wingAt(faceRight, frontRight, x, z));
}

// 1 within BATTER.core of a wing's line, fading over BATTER.fade past its ends.
function wingAt(a, b, x, z) {
  const { across, past } = offsetFrom(a, b, x, z);
  return fadeAt(across) * fadeAt(past);
}

// 1 within BATTER.apron m in front of the front edge line, fading over BATTER.fade, held across the wings' width plus BATTER.core
// past their ends (#2123: the crest a cutting leaves where the ground falls towards the street gets the same batter the wings
// have). Only out from the line: inside the cutting the ground is the cut's own.
function apronAt(ring, x, z) {
  const [, , frontRight, frontLeft] = ring;
  const inFront = inFrontOf(ring, x, z);
  if (inFront < 0) return 0;
  const { past } = offsetFrom(frontLeft, frontRight, x, z);
  return fadeFrom(inFront, BATTER.apron) * fadeAt(past);
}

// How far out of the cutting, past its front edge, a point lies (negative: beside or in the cutting).
function inFrontOf([faceLeft, faceRight, frontRight, frontLeft], x, z) {
  const [mx, mz] = [(faceLeft[0] + faceRight[0]) / 2, (faceLeft[1] + faceRight[1]) / 2];
  const [fx, fz] = [(frontLeft[0] + frontRight[0]) / 2, (frontLeft[1] + frontRight[1]) / 2];
  const out = Math.hypot(fx - mx, fz - mz) || 1;
  return ((x - fx) * (fx - mx) + (z - fz) * (fz - mz)) / out;
}

// The ground at grid point (x, z) filled up to BATTER.slope from the higher ground within BATTER.reach: the highest of the grid
// heights around it, each lowered by the slope over its distance.
function filledAt(heightAt, lattice, x, z) {
  const steps = Math.ceil(BATTER.reach / lattice.step);
  let filled = heightAt(x, z);
  for (let dj = -steps; dj <= steps; dj++) {
    for (let di = -steps; di <= steps; di++) {
      const distance = Math.hypot(di, dj) * lattice.step;
      if (distance > BATTER.reach) continue;
      const there = heightAt(x + di * lattice.step, z + dj * lattice.step);
      if (Number.isFinite(there)) filled = Math.max(filled, there - BATTER.slope * distance);
    }
  }
  return filled;
}

/**
 * The grid points of the `lattice` ({ x0, z0, step }: the frame's 4 m height grid) around the wings of a cutting `ring` (face left,
 * face right, front right, front left) that the batter raises, as `[x, z, y]` with y the graded height in cm. `heightAt` is the
 * ground as it is; `weightOf` is how much of the batter a point takes (the wings and the apron by default). A point that it would
 * raise by less than half a centimetre is left out.
 */
export function batterOf(ring, heightAt, lattice, weightOf = weightAt) {
  const grow = Math.max(BATTER.core, BATTER.apron) + BATTER.fade;   // the apron reaches past the front edge
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const cell = (value, origin) => Math.floor((value - origin) / lattice.step);
  const points = [];
  for (let j = cell(Math.min(...zs) - grow, lattice.z0); j <= cell(Math.max(...zs) + grow, lattice.z0) + 1; j++) {
    for (let i = cell(Math.min(...xs) - grow, lattice.x0); i <= cell(Math.max(...xs) + grow, lattice.x0) + 1; i++) {
      const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
      const weight = weightOf(ring, x, z);
      const ground = heightAt(x, z);
      if (weight === 0 || !Number.isFinite(ground)) continue;
      const graded = round2(ground + (filledAt(heightAt, lattice, x, z) - ground) * weight);
      if (graded - ground >= 0.005) points.push([x, z, graded]);
    }
  }
  return heldToSlope(points, ring, heightAt, lattice, weightOf);
}

// #2808: BATTER.reach cuts the fill off: a grid point 20 m from the top of a high bank takes its fill, the next one, 24 m away, none, and
// the ground broke off between the two (Aeschertunnel, 5.4 m within one 4 m cell beside the wing). Where a raised point stands over a
// neighbour that takes the whole batter by more than STEEPEST, that neighbour beside the cutting is held to BATTER.slope from it as well, and so on.
const STEEPEST = 1.0;   // m per m between two grid points
const AROUND = [[-1, 0], [1, 0], [0, -1], [0, 1]];
function heldToSlope(points, ring, heightAt, lattice, weightOf) {
  const raised = new Map(points.map((point) => [`${point[0]} ${point[1]}`, point]));
  const queue = [...points];
  while (queue.length > 0) {
    const [x, z, y] = queue.pop();
    for (const [di, dj] of AROUND) {
      const [nx, nz] = [x + di * lattice.step, z + dj * lattice.step];
      const key = `${nx} ${nz}`;
      const there = raised.get(key)?.[2] ?? heightAt(nx, nz);
      if (!Number.isFinite(there) || y - there <= STEEPEST * lattice.step || weightOf(ring, nx, nz) < 1) continue;
      if (inFrontOf(ring, nx, nz) > 0) continue;   // the road runs there: no bank on its shoulder
      const point = [nx, nz, round2(y - BATTER.slope * lattice.step)];
      raised.set(key, point);
      queue.push(point);
    }
  }
  return [...raised.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/**
 * The batter around an open portal's mouth (#2123): its closing wall's ground, graded like a hill portal's cutting. The strip
 * runs from the mouth line (`openings` plus PORTAL.close each side) BATTER.mouth m into the hill -- the road's own cutting runs
 * beside the mouth far past core (the Wasserwerkstrasse leaving the Milchbuck mouth 44) -- so the ground beside the wall holds to
 * the same slope the wings do. Never in front of the mouth line: there the road or the rail runs, and a batter filled from the
 * hill behind buried it under a bank (review of PR#2387: rail portal 4, 12, 19 ... up to 5.8 m). `clearCorridor` (#2502, a rail
 * mouth) also drops the points that straddle the mouth line itself -- within a step of it, over the openings' width -- because
 * gradedHeightAt interpolates the cells they share with the ground in front, so they lift the corridor the tracks run on.
 * `portal` is the portal's frame and openings ({ origin, out, openings }); as batterOf, over the `lattice` heights `heightAt`.
 */
export function batterOfMouth(portal, heightAt, lattice, clearCorridor = false) {
  const from = portal.openings[0][0] - PORTAL.close;
  const to = portal.openings[portal.openings.length - 1][1] + PORTAL.close;
  const behindTheMouth = (ring, x, z) => (toLocal(portal, x, z).d < 0 ? 0 : wingsWeightAt(ring, x, z));
  const points = batterOf([
    toWorld(portal, BATTER.mouth, from),
    toWorld(portal, BATTER.mouth, to),
    toWorld(portal, 0, to),
    toWorld(portal, 0, from)
  ], heightAt, lattice, behindTheMouth);
  if (!clearCorridor) return points;
  const corridorFrom = portal.openings[0][0] - 1 - lattice.step;
  const corridorTo = portal.openings[portal.openings.length - 1][1] + 1 + lattice.step;
  return points.filter(([x, z]) => {
    const { d, lat } = toLocal(portal, x, z);
    return !(d < lattice.step && lat >= corridorFrom && lat <= corridorTo);
  });
}

/** What the `portals` write into the ground before any bed is baked: their batter and, over it, their streets' level (#2876). */
export const portalPoints = (portals) => [...portals.flatMap((portal) => portal.batter ?? []), ...portals.flatMap((portal) => portal.street ?? [])];

/**
 * `heightAt` with the grid points of `batter` ([x, z, y]) taking their graded height: the 4 m triangles over the lattice
 * interpolated the way zuerich-geom.js's heightAt does it (split along the cell's i + j diagonal), so what the bake reads is what
 * the tile draws once gradeTile has written the same points into it.
 */
export function gradedHeightAt(heightAt, lattice, batter) {
  if (batter.length === 0) return heightAt;
  const raised = new Map(batter.map(([x, z, y]) => [`${x} ${z}`, y]));
  const at = (x, z) => raised.get(`${x} ${z}`) ?? heightAt(x, z);
  return (x, z) => {
    const gx = (x - lattice.x0) / lattice.step;
    const gz = (z - lattice.z0) / lattice.step;
    const [i, j] = [Math.floor(gx), Math.floor(gz)];
    const [u, v] = [gx - i, gz - j];
    const [x0, z0] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
    const [x1, z1] = [x0 + lattice.step, z0 + lattice.step];
    if (u + v <= 1) {
      const h00 = at(x0, z0);
      return h00 + (at(x1, z0) - h00) * u + (at(x0, z1) - h00) * v;
    }
    const h11 = at(x1, z1);
    return h11 + (at(x0, z1) - h11) * (1 - u) + (at(x1, z0) - h11) * (1 - v);
  };
}

// #2845: the points of a baked bed ([x, z, y]) by BED_CELL squares, each square's in the file's order. The road bed holds 617 000
// points for the whole frame, and every tile walked all of them for its own few thousand (about 50 ms in one step).
const BED_CELL = 500;
const BED_SPAN = 1e6;
const bedCells = new WeakMap();
function cellsOfBed(points) {
  let cells = bedCells.get(points);
  if (cells) return cells;
  cells = new Map();
  for (const point of points) {
    const key = Math.floor(point[0] / BED_CELL) * BED_SPAN + Math.floor(point[1] / BED_CELL);
    const here = cells.get(key);
    if (here) here.push(point);
    else cells.set(key, [point]);
  }
  bedCells.set(points, cells);
  return cells;
}

/** Sorts a baked bed's points by place ahead of the first tile (createTiledWorld does it while the page loads). */
export function indexBed(points) {
  cellsOfBed(points);
}

// writePoints for a frame-wide bed: only the squares the tile's heights reach. A grid point lies in one square, so where the file
// names it twice the later one still wins.
function writeBed(heights, points) {
  const { x0, z0, step, w, h } = heights.hdr;
  const cells = cellsOfBed(points);
  for (let i = Math.floor(x0 / BED_CELL); i <= Math.floor((x0 + (w - 1) * step) / BED_CELL); i++) {
    for (let j = Math.floor(z0 / BED_CELL); j <= Math.floor((z0 + (h - 1) * step) / BED_CELL); j++) {
      const here = cells.get(i * BED_SPAN + j);
      if (here) writePoints(heights, here);
    }
  }
}

// Writes the grid points `points` ([x, z, y]) into a tile's parsed heights ({ hdr, data }, zuerich-zth.js) where they fall into it.
// `raiseOnly` (a batter, #1775): a point never pulls down ground that is already higher there -- another portal's batter raised it.
function writePoints({ hdr, data }, points, raiseOnly = false) {
  for (const [x, z, y] of points) {
    const i = Math.round((x - hdr.x0) / hdr.step);
    const j = Math.round((z - hdr.z0) / hdr.step);
    if (i < 0 || j < 0 || i >= hdr.w || j >= hdr.h || hdr.x0 + i * hdr.step !== x || hdr.z0 + j * hdr.step !== z) continue;
    const at = j * hdr.w + i;
    data[at] = raiseOnly ? Math.max(data[at], y) : y;
  }
}

/**
 * Writes the batter of every portal into a tile's parsed heights ({ hdr, data }, zuerich-zth.js) where its grid points fall, then
 * the streets beside a gallery and before a portal on their own level (#2876, `street`), then
 * the points lowered beside the rail tracks (#2503, `railBed`: data/rail-bed.json's points, baked over the batter, so they win),
 * then the points of the road bed (#1877, `roadBed`: data/road-bed.json's, last, so they win; the bake keeps the two apart --
 * a point the rail bed owns is never in the road bed's points). #2858: the last word have the grid points in a hill portal's cutting
 * that lie level with the road in front of it (`level`, zuerich-portal-rim.js).
 */
export function gradeTile(heights, portals, railBed = [], roadBed = []) {
  for (const portal of portals) writePoints(heights, portal.batter ?? [], true);
  for (const portal of portals) if (portal.street) writePoints(heights, portal.street);
  writeBed(heights, railBed);
  writeBed(heights, roadBed);
  for (const portal of portals) if (portal.level) writePoints(heights, portal.level);
}
