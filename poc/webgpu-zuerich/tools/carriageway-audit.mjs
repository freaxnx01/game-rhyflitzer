// PoC Zürich (#2808): counts, over the whole frame, the metres on which opposite motorway carriageways lie on top of each other on
// one level -- as drawn roads (the tiles), as lanes (data/lanes.json) and as tunnel tubes (data/tunnels.json).
//
//     node poc/webgpu-zuerich/tools/carriageway-audit.mjs [data] [--list]
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { opposedOverlaps } from '../js/zuerich-carriageways.js';
import { withTable, laneWidth, nearestOnPolyline, pointAtLength } from '../js/zuerich-lane-geom.js';
import { parseLanes, LEVEL } from '../js/zuerich-lanes.js';
import { profileAlong } from '../js/zuerich-bridges.js';
import { tileHeightAt } from '../js/zuerich-portal-heights.js';

export const DATA = fileURLToPath(new URL('../data', import.meta.url));
const read = (data, name) => JSON.parse(readFileSync(join(data, name), 'utf8'));
const alongPts = (pts, valueAt) => {
  const line = withTable(pts);
  return (s) => {
    let i = 1;
    while (i < pts.length - 1 && line.cum[i] < s) i++;
    const span = line.cum[i] - line.cum[i - 1] || 1;
    const u = Math.max(0, Math.min(1, (s - line.cum[i - 1]) / span));
    return valueAt(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u, i, u);
  };
};

/** The motorway roads of the tiles as strips: { id, cls, bridge, pts, w, y }. `classes` is the set of road classes that count. */
export function roadStrips(data, classes = new Set(['motorway'])) {
  const index = read(data, 'index.json');
  const groundAt = tileHeightAt(index, (id) => {
    const file = join(data, 'tiles', `${id}.zth`);
    return existsSync(file) ? readFileSync(file) : null;
  });
  const strips = [];
  for (const id of Object.keys(index.tiles)) {
    const tile = read(data, `tiles/${id}.json`);
    const decks = new Map(tile.bridges.pieces.map((piece) => [`${piece.road.id}@${piece.start}`, piece]));
    for (const road of tile.roads) {
      if (!classes.has(road.cls)) continue;
      const deck = road.bridge ? decks.get(`${road.id}@${road.pts[0]}`) : null;
      const pts = deck ? deck.pts : road.pts;
      strips.push({ id: road.id, cls: road.cls, bridge: road.bridge, pts, w: road.w, y: deck ? (s) => profileAlong(deck, s) : alongPts(pts, groundAt) });
    }
  }
  return strips;
}

const RAMPS = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);

// The height of the road drawn under a point of a lane: the deck or ribbon of the lane's own level that runs its way, nearest first.
function heightUnder(roads, x, z, th, bridge) {
  let best = null;
  for (const { strip, line } of roads) {
    if (strip.bridge !== bridge) continue;
    const hit = nearestOnPolyline(strip.pts, x, z);
    if (hit.d > strip.w / 2 + 3 || (best && hit.d >= best.d)) continue;
    if (Math.cos(pointAtLength(line, hit.s).th - th) < 0.8) continue;
    best = { d: hit.d, y: strip.y(hit.s) };
  }
  return best ? best.y : NaN;   // no road under it: the level of the lane stands alone, and NaN never counts as another height
}

/** The lanes of the motorway class as strips one lane wide, as high as the road drawn under them; tunnel lanes are one level. */
export function laneStrips(data) {
  const net = parseLanes(read(data, 'lanes.json'));
  const roads = roadStrips(data, RAMPS).map((strip) => ({ strip, line: withTable(strip.pts) }));
  const strips = [];
  for (let id = 0; id < net.laneCount; id++) {
    const lane = net.lane(id);
    if (lane.cls !== 0) continue;
    const edge = net.edge(lane.edge);
    const [own, other] = lane.forward ? [edge.nF, edge.nB] : [edge.nB, edge.nF];
    const y = (s) => {
      if (lane.level === LEVEL.TUNNEL) return -1000;
      const p = net.posAt(id, s);
      return heightUnder(roads, p.x, p.z, p.th, lane.level === LEVEL.BRIDGE);
    };
    strips.push({ id, pts: net.rail(id).pts, w: laneWidth(edge.w, own, other), y });
  }
  return strips;
}

/**
 * The motorway tunnel tubes as strips. The Milchbucktunnel (`Autostrasse`) is one bore for both directions, whose two arms meet at its
 * fork, so it is no pair of carriageways.
 */
export function tubeStrips(data) {
  return read(data, 'tunnels.json').tunnels.filter((tube) => tube.kind === 'road' && tube.cls === 'Autobahn')
    .map((tube) => ({ id: tube.id, pts: tube.pts.map(([x, z]) => [x, z]), w: tube.w, y: alongPts(tube.pts, (_x, _z, i, u) => tube.pts[i - 1][2] + (tube.pts[i][2] - tube.pts[i - 1][2]) * u) }));
}

export function audit(data = DATA) {
  return { roads: opposedOverlaps(roadStrips(data)), lanes: opposedOverlaps(laneStrips(data)), tubes: opposedOverlaps(tubeStrips(data)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const data = args.find((arg) => !arg.startsWith('--')) ?? DATA;
  const result = audit(data);
  for (const [kind, { metres, samples }] of Object.entries(result)) {
    const pairs = new Map();
    for (const s of samples) {
      const key = s.id < s.other ? `${s.id}/${s.other}` : `${s.other}/${s.id}`;
      const pair = pairs.get(key) ?? { metres: 0, gap: 0, at: null };
      pair.metres += 5;
      if (s.gap < pair.gap) Object.assign(pair, { gap: s.gap, at: [Math.round(s.x), Math.round(s.z)] });
      pairs.set(key, pair);
    }
    console.log(`${kind}: ${metres} m overlapping, ${pairs.size} pairs, deepest ${Math.max(0, ...samples.map((s) => -s.gap)).toFixed(1)} m`);
    if (args.includes('--list')) for (const [key, p] of [...pairs].sort((a, b) => a[1].gap - b[1].gap)) console.log(`  ${key} ${p.metres} m, ${p.gap.toFixed(1)} at ${p.at}`);
  }
}
