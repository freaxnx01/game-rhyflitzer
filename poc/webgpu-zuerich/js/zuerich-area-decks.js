// PoC Zürich (#1545): a square over the water as a bridge deck (zuerich-crossings.js finds them; the Rathausbrücke is one).
// The deck is a plane through its banks: each bank (a stretch of the outline on land) at the median height of the terrain
// along it before the bed was carved (zuerich-crossings.js), as an untagged bridge piece runs between the terrain at its ends. Level where the banks are, it never dips into
// the river. Parapets stand on the outline wherever it is not on a bank and no road meets it. Pure: no three.js, no DOM.
import { makeGrid, gridAdd, gridQuery, bridgeAccepts, parapetBlocksRoad } from '../../../world.js';
import { pointInRing } from './zuerich-geom.js';

const EDGE_SLACK = 0.3;   // m: the deck reaches this far past its outline (the parapet stands there)
const BANK_GAP = 1.5;     // m: a stretch of outline this close to a bank is open to it
const WALL_CHUNK = 4;     // m: the parapet walls are this long at most
const WALL_THICK = 0.6;   // m: as the parapet walls of the bridge pieces

function centroid(points) {
  const x = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const z = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  return [x, z];
}

// The height along the line between the two banks furthest apart, unclamped (a plane that is level across that line).
function planeThroughTwo(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz || 1;
  const k = (b.y - a.y) / len2;
  return { a: a.y - k * (dx * a.x + dz * a.z), b: k * dx, c: k * dz };
}

function furthestPair(points) {
  let best = [points[0], points[1]];
  let gap = -1;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = Math.hypot(points[i].x - points[j].x, points[i].z - points[j].z);
      if (d > gap) { gap = d; best = [points[i], points[j]]; }
    }
  }
  return best;
}

// Least squares plane y = a + b x + c z through the bank points, centred for stability; two banks (or banks in a row) get the
// plane that only rises along the line between the two furthest apart.
function fitPlane(points) {
  const [mx, mz] = centroid(points.map((p) => [p.x, p.z]));
  const my = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  let sxx = 0, sxz = 0, szz = 0, sxy = 0, szy = 0;
  for (const p of points) {
    const x = p.x - mx, z = p.z - mz, y = p.y - my;
    sxx += x * x; sxz += x * z; szz += z * z; sxy += x * y; szy += z * y;
  }
  const det = sxx * szz - sxz * sxz;
  if (points.length < 3 || det < 1e-6 * (sxx + szz) ** 2) return planeThroughTwo(...furthestPair(points));
  const b = (sxy * szz - szy * sxz) / det;
  const c = (szy * sxx - sxy * sxz) / det;
  return { a: my - b * mx - c * mz, b, c };
}

/** A deck from its parts ({ road, ring, banks, plane, ...}, e.g. baked to JSON), with heightAt(x, z) on its plane again. */
export function deckOnPlane(deck) {
  const { plane } = deck;
  return { ...deck, heightAt: (x, z) => plane.a + plane.b * x + plane.c * z };
}

/** The deck of a square marked `area` by markWaterCrossings: { road, ring, banks (point lists), plane, heightAt(x, z) }. */
export function areaDeck(road) {
  const ring = road.pts.slice(0, -1);
  const plane = fitPlane(road.banks.map((bank) => {
    const [x, z] = centroid(bank.pts);
    return { x, z, y: bank.y };
  }));
  return deckOnPlane({ road, ring, banks: road.banks.map((bank) => bank.pts), plane });
}

function segmentGap(px, pz, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * u), pz - (az + dz * u));
}

function edgeGap(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) best = Math.min(best, segmentGap(x, z, ring[j], ring[i]));
  return best;
}

const onDeck = (deck, x, z) => pointInRing(x, z, deck.ring) || edgeGap(deck.ring, x, z) <= EDGE_SLACK;

function ringBox(ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [Math.min(...xs) - EDGE_SLACK, Math.min(...zs) - EDGE_SLACK, Math.max(...xs) + EDGE_SLACK, Math.max(...zs) + EDGE_SLACK];
}

/** Deck lookup over the squares: `surfaceAt(x, z, y)` is the deck height where (x, z) lies on one the height `y` reaches, else null. */
export function createAreaIndex(decks) {
  const grid = makeGrid(32);
  for (const deck of decks) gridAdd(grid, ...ringBox(deck.ring), deck);
  return {
    surfaceAt(x, z, y) {
      let best = null;
      for (const deck of gridQuery(grid, x, z, 0)) {
        if (!onDeck(deck, x, z)) continue;
        const surface = deck.heightAt(x, z);
        if (bridgeAccepts(surface, y) && (best === null || surface > best)) best = surface;
      }
      return best;
    }
  };
}

const nearBank = (deck, x, z) => deck.banks.some((bank) => bank.some(([bx, bz]) => Math.hypot(bx - x, bz - z) <= BANK_GAP));

// The outline cut into straight chunks of at most WALL_CHUNK m: [[a, b], ...].
function outlineChunks(ring) {
  const chunks = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / WALL_CHUNK));
    for (let k = 0; k < steps; k++) {
      const at = (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
      chunks.push([at(k / steps), at((k + 1) / steps)]);
    }
  }
  return chunks.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6);
}

/** The unit normal of the chunk a -> b that points out of the deck. */
export function outwardNormal(deck, [a, b]) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return pointInRing(mid[0] + n[0] * 0.1, mid[1] + n[1] * 0.1, deck.ring) ? [-n[0], -n[1]] : n;
}

/**
 * The outline chunks that get a parapet: { a, b, n (outward), y }. Open where the outline lies on a bank, or where a carriageway
 * meets it (`roadSurfaceAt(x, z, y)`: the height of a road there, or -Infinity; the game's parapetBlocksRoad).
 */
export function parapetChunks(deck, roadSurfaceAt) {
  const chunks = [];
  for (const [a, b] of outlineChunks(deck.ring)) {
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (nearBank(deck, ...mid)) continue;
    const y = deck.heightAt(...mid);
    if (parapetBlocksRoad(y, roadSurfaceAt(mid[0], mid[1], y))) continue;
    chunks.push({ a, b, n: outwardNormal(deck, [a, b]), y });
  }
  return chunks;
}

/** Parapet chunks (parapetChunks) as collision walls ({ ring, y }), just outside the outline as those of the bridge pieces. */
export function chunkWalls(chunks) {
  return chunks.map(({ a, b, n, y }) => {
    const out = (p) => [p[0] + n[0] * WALL_THICK, p[1] + n[1] * WALL_THICK];
    return { ring: [a, b, out(b), out(a)], y };
  });
}
