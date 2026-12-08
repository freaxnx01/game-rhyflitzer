// #1538: the Zürich jump directory (J): spots, landmarks, streets and addresses, searchable, each with a pose for the car.
// Pure: no three.js, no DOM, so node --test can load it.
import { SPOTS } from './zuerich-spots.js';
import { startPose } from './zuerich-start.js';
import { nearestRoadPoint } from './zuerich-beam.js';

export const GROUP_ORDER = ['Orte', 'Wahrzeichen', 'Strassen', 'Adressen'];
export const MAX_RESULTS = 50;
const MAX_RANGE_SPAN = 140;   // a house-number range wider than this keeps only its two ends
const UNDRIVABLE = new Set(['footway', 'steps', 'path', 'cycleway']);

// The OSM buildings of world.json, found by their address (st + addr); ids are the buildings' OSM ids.
export const LANDMARKS = [
  { name: 'Hauptbahnhof', id: 5708936, address: 'Bahnhofplatz 1–15' },
  { name: 'Landesmuseum', id: 4281153, address: 'Museumstrasse 2' },
  { name: 'Grossmünster', id: 36916418, address: 'Grossmünsterplatz 7' },
  { name: 'Fraumünster', id: 89967877, address: 'Münsterhof 2' },
  { name: 'St. Peter', id: 24701951, address: 'St. Peterhofstatt 1' },
  { name: 'ETH Hauptgebäude', id: 192151232, address: 'Rämistrasse 101' },
  { name: 'Universität', id: 123300, address: 'Karl-Schmid-Strasse 4–71' },
  { name: 'Rathaus', id: 30067765, address: 'Limmatquai 55' },
  { name: 'Opernhaus', id: 31966519, address: 'Sechseläutenplatz 1' }
];

/** Lower case, umlauts as ae/oe/ue ('ae') or as the bare vowel ('plain'), ß as ss, other accents dropped. */
export function foldText(text, mode = 'ae') {
  let s = String(text ?? '').toLowerCase().replace(/ß/g, 'ss');
  if (mode === 'ae') s = s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const wordsOf = (folded) => folded.split(/[^a-z0-9]+/).filter(Boolean);

const HOUSE_RE = /^(\d+)([a-z]?)$/i;
const letters = (from, to) => {
  const out = [];
  for (let c = from.charCodeAt(0); c <= to.charCodeAt(0); c++) out.push(String.fromCharCode(c));
  return out;
};

function expandRange(startText, endText) {
  const a = HOUSE_RE.exec(startText);
  const b = HOUSE_RE.exec(endText);
  if (!a || !b) return [startText, endText];
  const from = +a[1];
  const to = +b[1];
  if (to < from) return [startText, endText];
  if (to - from > MAX_RANGE_SPAN) return [startText, endText];
  if (from === to) {
    const first = a[2].toLowerCase();
    const last = b[2].toLowerCase();
    if (!last || last < first) return [startText];
    return [startText, ...letters(first ? String.fromCharCode(first.charCodeAt(0) + 1) : 'a', last).map((l) => `${from}${l}`)];
  }
  const out = [startText];
  for (let n = from + 1; n < to; n++) out.push(String(n));
  out.push(endText);
  return out;
}

/** '34' -> ['34']; '34,36' -> ['34', '36']; '3–5' -> ['3', '4', '5']; '6a-6d' -> ['6a'..'6d']; '65/1' stays one number. */
export function expandHouseNumbers(text) {
  const out = [];
  for (const part of String(text ?? '').split(/[,;]/).map((p) => p.trim()).filter(Boolean)) {
    const range = /^(\S+?)\s*[–—-]\s*(\S+)$/.exec(part);
    out.push(...(range ? expandRange(range[1], range[2]) : [part]));
  }
  return [...new Set(out)];
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % ring.length];
    sum += x1 * z2 - x2 * z1;
  }
  return Math.abs(sum) / 2;
}

const narrowness = (addr) => {
  const nums = String(addr).match(/\d+/g)?.map(Number) ?? [0];
  return Math.max(...nums) - Math.min(...nums);
};

function makeEntry(group, label, ref, sub = '') {
  return {
    group, label, sub, ref,
    keys: ['ae', 'plain'].map((mode) => wordsOf(foldText(label, mode)))
  };
}

function addressEntries(buildings) {
  const chosen = new Map();   // label -> { building, span }
  for (const building of buildings) {
    if (!building.st || !building.addr) continue;
    const span = narrowness(building.addr);
    for (const no of expandHouseNumbers(building.addr)) {
      const label = `${building.st} ${no}`;
      const known = chosen.get(label);
      if (known && (known.span < span || (known.span === span && known.area >= ringArea(building.ring)))) continue;
      chosen.set(label, { building, span, area: ringArea(building.ring) });
    }
  }
  return [...chosen]
    .sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true }))
    .map(([label, { building }]) => makeEntry('Adressen', label, { kind: 'building', id: building.id, ring: building.ring }));
}

function streetEntries(roads) {
  const names = [...new Set(roads.filter((road) => road.n).map((road) => road.n))].sort((a, b) => a.localeCompare(b, 'de'));
  return names.map((name) => makeEntry('Strassen', name, { kind: 'street', street: name }));
}

/** The whole directory: { entries (group order), missing (landmarks not in the slice) }. world is { roads, buildings }. */
export function buildIndex(world) {
  const byId = new Map(world.buildings.map((building) => [building.id, building]));
  const missing = [];
  const landmarks = [];
  for (const landmark of LANDMARKS) {
    const building = byId.get(landmark.id);
    if (!building) {
      missing.push(landmark.name);
      continue;
    }
    landmarks.push(makeEntry('Wahrzeichen', landmark.name, { kind: 'building', id: building.id, ring: building.ring }, landmark.address));
  }
  const spots = SPOTS.map((spot) => makeEntry('Orte', spot.name, { kind: 'street', street: spot.street }));
  const entries = [...spots, ...landmarks, ...streetEntries(world.roads), ...addressEntries(world.buildings)];
  return { entries, missing };
}

// Greedy match of every query word to a word start of the entry: in order (from the first word, anywhere), else in any order.
function matchRank(queryWords, words) {
  const inOrder = [];
  let at = 0;
  for (const q of queryWords) {
    while (at < words.length && !words[at].startsWith(q)) at++;
    if (at >= words.length) return anyOrder(queryWords, words);
    inOrder.push(at++);
  }
  if (queryWords.length === words.length && queryWords.every((q, i) => words[i] === q)) return 0;
  return inOrder[0] === 0 && inOrder.every((w, i) => w === i) ? 1 : 2;
}

function anyOrder(queryWords, words) {
  const used = new Set();
  for (const q of queryWords) {
    const at = words.findIndex((w, i) => !used.has(i) && w.startsWith(q));
    if (at < 0) return -1;
    used.add(at);
  }
  return 3;
}

function rankOf(entry, queryText) {
  let best = -1;
  ['ae', 'plain'].forEach((mode, i) => {
    const queryWords = wordsOf(foldText(queryText, mode));
    const rank = matchRank(queryWords, entry.keys[i]);
    if (rank >= 0 && (best < 0 || rank < best)) best = rank;
  });
  return best;
}

/** Up to MAX_RESULTS entries for the query: every word a word start, best match first; an empty query lists the start of the directory. */
export function search(index, query, limit = MAX_RESULTS) {
  if (!wordsOf(foldText(query, 'ae')).length) return index.entries.slice(0, limit);
  const hits = [];
  for (const entry of index.entries) {
    const rank = rankOf(entry, query);
    if (rank >= 0) hits.push({ entry, rank });
  }
  hits.sort((a, b) => a.rank - b.rank
    || GROUP_ORDER.indexOf(a.entry.group) - GROUP_ORDER.indexOf(b.entry.group)
    || a.entry.label.length - b.entry.label.length
    || a.entry.label.localeCompare(b.entry.label, 'de', { numeric: true }));
  return hits.slice(0, limit).map((hit) => hit.entry);
}

// Sample points along a ring: every vertex and the points every ~8 m on its edges.
function ringSamples(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 8));
    for (let s = 0; s < steps; s++) out.push([ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps]);
  }
  return out;
}

/** The road point in front of a building: the drivable road nearest its outline, heading along the road towards the house. */
export function frontPose(ring, roads) {
  let best = null;
  for (const [sx, sz] of ringSamples(ring)) {
    const hit = nearestRoadPoint(sx, sz, roads);
    if (hit && (!best || hit.distance < best.distance)) best = hit;
  }
  if (!best) return null;
  const cx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const cz = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const ahead = Math.cos(best.th) * (cx - best.x) + Math.sin(best.th) * (cz - best.z);
  return { x: best.x, z: best.z, th: ahead < 0 ? best.th + Math.PI : best.th, distance: best.distance };
}

function streetPose(street, roads) {
  const pieces = roads.filter((road) => road.n === street);
  const drivable = pieces.filter((road) => !UNDRIVABLE.has(road.cls));
  const pose = startPose(drivable.length ? drivable : pieces, street);
  return { ...pose, distance: 0 };
}

/** Where the car goes for an entry: { x, z, th, distance } (distance: metres from the building, 0 for a street) or null. */
export function poseFor(entry, world) {
  return entry.ref.kind === 'street' ? streetPose(entry.ref.street, world.roads) : frontPose(entry.ref.ring, world.roads);
}
