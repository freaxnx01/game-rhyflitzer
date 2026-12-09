// PoC Zürich (#1545): roads and squares that cross the water from bank to bank without bridge=yes in OSM. The Rathausbrücke
// is mapped as a pedestrian square (an outline, layer 1, no bridge tag), so its outline was draped on the carved river bed. Here
// such a crossing becomes a bridge: an open road is split where it leaves the bank, its middle a bridge piece as any tagged one;
// a closed outline (a square) becomes a deck area with its banks (the stretches of its outline on land). A quay that grazes the
// water outline, a road that ends in the water (a pier) and a square reaching out from one bank only stay on the ground.
// Pure: no three.js, no DOM.
import { cutPolyline, polylineLength, dropRepeats } from '../../../world.js';
import { pointInRing } from './zuerich-geom.js';

const SAMPLE = 1;       // m between the samples along a road
const MIN_DEPTH = 3;    // m: a crossing reaches at least this far into the water (a quay grazing the outline does not)
const MIN_SPAN = 8;     // m of water an open road crosses at least
const MIN_BANK = 2;     // m: a stretch of a square's outline on land counts as a bank from this long
const ON_BANK = 2;      // m: the bridge piece of an open road reaches this far onto each bank (past the last wet sample)
const CLOSED = 0.5;     // m: a road whose ends lie this close is an outline

function segmentGap(px, pz, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * u), pz - (az + dz * u));
}

function boxOf(points) {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return { x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) };
}

const boxesMeet = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.z0 <= b.z1 && b.z0 <= a.z1;
const inBox = (box, x, z) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;

/** How far (x, z) lies inside the water: the distance to the outline of the water body it is in, 0 on land. */
function depthIn(water, x, z) {
  const body = water.find((b) => inBox(b.box, x, z) && b.rings.some((ring) => pointInRing(x, z, ring)));
  if (!body) return 0;
  let best = Infinity;
  for (const ring of body.rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) best = Math.min(best, segmentGap(x, z, ring[j], ring[i]));
  }
  return best;
}

// Samples every SAMPLE m along the line: { x, z, s (arc length), depth }.
function samplesAlong(line, water) {
  const samples = [];
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const length = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(length / SAMPLE));
    for (let k = 0; k < steps; k++) {
      const u = k / steps;
      const x = ax + (bx - ax) * u, z = az + (bz - az) * u;
      samples.push({ x, z, s: s + length * u, depth: depthIn(water, x, z) });
    }
    s += length;
  }
  const [x, z] = line[line.length - 1];
  samples.push({ x, z, s, depth: depthIn(water, x, z) });
  return samples;
}

// The runs of samples in the water (wet) or on land: { wet, from, to (sample indices, inclusive), depth (deepest) }.
function runsOf(samples) {
  const runs = [];
  samples.forEach((sample, i) => {
    const wet = sample.depth > 0;
    const last = runs[runs.length - 1];
    if (last && last.wet === wet) {
      last.to = i;
      last.depth = Math.max(last.depth, sample.depth);
    } else runs.push({ wet, from: i, to: i, depth: sample.depth });
  });
  return runs;
}

// The stretch of a polyline between arc lengths s0 and s1.
function between(line, s0, s1) {
  const head = cutPolyline(line, s1).reverse();
  return cutPolyline(head, polylineLength(head) - s0).reverse();
}

/** The open road split at its crossings: the stretches over the water from bank to bank become bridge pieces. */
function splitRoad(road, line, water) {
  const samples = samplesAlong(line, water);
  const runs = runsOf(samples);
  const crossings = runs.filter((run, k) => run.wet && k > 0 && k < runs.length - 1 && run.depth >= MIN_DEPTH
    && samples[run.to].s - samples[run.from].s >= MIN_SPAN);
  if (crossings.length === 0) return [road];
  const total = polylineLength(line);
  const cuts = [];
  for (const run of crossings) cuts.push([Math.max(0, samples[run.from].s - ON_BANK), Math.min(total, samples[run.to].s + ON_BANK)]);
  const parts = [];
  let at = 0;
  for (const [s0, s1] of cuts) {
    if (s0 > at) parts.push({ ...road, pts: between(line, at, s0) });
    parts.push({ ...road, pts: between(line, s0, s1), bridge: true, untagged: true });
    at = s1;
  }
  if (at < total) parts.push({ ...road, pts: between(line, at, total) });
  return parts;
}

// The land runs of a closed outline, the last joined to the first when the outline starts on land.
function landRuns(runs, samples) {
  const land = runs.filter((run) => !run.wet).map((run) => samples.slice(run.from, run.to + 1));
  if (land.length > 1 && !runs[0].wet && !runs[runs.length - 1].wet) land[0] = [...land.pop(), ...land[0]];
  return land;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const runLength = (points) => polylineLength(points.map((p) => [p.x, p.z]));

/** A closed outline over the water from one bank to another: the road as a deck area with its banks, else the road. */
function areaOf(road, line, water, terrainAt) {
  const samples = samplesAlong(line, water);
  const runs = runsOf(samples);
  if (!runs.some((run) => run.wet && run.depth >= MIN_DEPTH)) return road;
  const banks = landRuns(runs, samples).filter((points) => runLength(points) >= MIN_BANK);
  if (banks.length < 2) return road;
  const bankOf = (points) => ({ pts: points.map((p) => [p.x, p.z]), y: median(points.map((p) => terrainAt(p.x, p.z))) });
  return { ...road, bridge: true, area: true, banks: banks.map(bankOf) };
}

const isClosed = (line) => line.length >= 4 && Math.hypot(line[0][0] - line.at(-1)[0], line[0][1] - line.at(-1)[1]) <= CLOSED;

/**
 * The roads with every untagged water crossing made a bridge: open roads split (`bridge: true, untagged: true` on the piece
 * over the water), outlines that span the water turned into deck areas (`bridge: true, area: true, banks: [{ pts, y }]`, `y` the
 * median of `terrainAt` along the bank). Call it before the water bed is carved, so the banks read the quay tops. Tagged bridges
 * and every other road are passed through as they are.
 */
export function markWaterCrossings(roads, water, terrainAt) {
  const bodies = water.map((body) => ({ rings: body.rings, box: boxOf(body.rings.flat()) }));
  return roads.flatMap((road) => {
    if (road.bridge) return [road];
    const line = dropRepeats(road.pts);
    if (line.length < 2) return [road];
    const box = boxOf(line);
    const near = bodies.filter((body) => boxesMeet(body.box, box));
    if (near.length === 0) return [road];
    return isClosed(line) ? [areaOf(road, line, near, terrainAt)] : splitRoad(road, line, near);
  });
}
