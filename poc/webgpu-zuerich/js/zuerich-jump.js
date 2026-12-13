// #1538: the Zürich jump directory (J): spots, landmarks, stations (#1568) and streets, searchable, each with a pose for the car.
// #1569: house numbers are a second step per street (numbersFor); every entry knows its Kreis and Quartier (zuerich-districts.js).
// Pure: no three.js, no DOM, so node --test can load it.
import { SPOTS } from './zuerich-spots.js';
import { startPose } from './zuerich-start.js';
import { nearestRoadPoint, ROAD_REACH } from './zuerich-beam.js';
import { foldText, wordsOf, keysOf } from './zuerich-text.js';
import { districtsOfPoints, districtLabel, parseFilter, mergeFilters, passes } from './zuerich-districts.js';

export { foldText };

export const GROUP_ORDER = ['Orte', 'Wahrzeichen', 'Bahnhöfe', 'Tunnels', 'Strassen'];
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

// #1551: the landmarks and places of the whole frame; the tiler resolves the OSM ids (it fails on a missing one).
export const FRAME_LANDMARKS = [
  ...LANDMARKS,
  { name: 'Prime Tower', id: 47122541, address: 'Hardstrasse 201' },
  { name: 'Mobimo Tower', id: 55001867, address: 'Turbinenstrasse 18' },
  { name: 'Sihlcity', id: 28566567, address: 'Kalanderplatz 1' },
  { name: 'Masoala Regenwald', id: 23463043, address: 'Rolf-Balsiger-Strasse 18' },
  // #1782: the rest of the landmarks the page draws as models (assets/landmarks/index.json); ids from replaces.json, the address
  // from the building's own street and house number in its tile
  { name: 'Kunsthaus', id: 3768127, address: 'Heimplatz 1' },
  { name: 'Kunsthaus Erweiterungsbau', id: 506741267, address: 'Heimplatz 5' },
  { name: 'Sternwarte Urania', id: 78574952, address: 'Uraniastrasse 9' },
  { name: 'Wasserkirche', id: 112795856, address: 'Limmatquai 29' },
  { name: 'Helmhaus', id: 89974133, address: 'Limmatquai 31' },
  { name: 'Kongresshaus und Tonhalle', id: 21997088, address: 'Beethovenstrasse 1–8' },
  { name: 'Schauspielhaus Pfauen', id: 276558284, address: 'Rämistrasse 34' },
  { name: 'Kirche Enge', id: 28660060, address: 'Bürglistrasse 15' },
  { name: 'Liebfrauenkirche', id: 5937142, address: 'Weinbergstrasse 32' }
];

// Zürich Altstetten is no place: it comes from stations.json (group Bahnhöfe).
export const FRAME_PLACES = [
  { name: 'Zoo Zürich', osm: 'r9344765' },
  { name: 'Hardbrücke', osm: 'w377214522' },
  { name: 'Stadion Letzigrund', osm: 'w28733849' },
  { name: 'Zürichhorn', osm: 'n7780852122' }
];

const HOUSE_RE = /^(\d+)([a-z]?)$/i;
const NUMBER_QUERY_RE = /^\d+[a-z]?$/i;
export const MIDDLE_LABEL = 'Strasse (Mitte)';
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

/** `alias` is a second spelling that matches as well (a station without its 'Zürich ' prefix); `points` give its Kreis and Quartier. */
export function makeEntry(group, label, ref, { sub = '', alias = '', points = [], districts = null } = {}) {
  const found = districtsOfPoints(points, districts);
  return {
    group, label, sub, ref, keys: keysOf(label), aliasKeys: alias ? keysOf(alias) : null,
    kreise: found.kreise, quartiere: found.quartiere, where: districtLabel(found)
  };
}

const CITY_PREFIX = /^Zürich\s+/;

const centroid = (ring) => [[ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length]];

// #1568: data/stations.json -- railway stations and halts of the slice, merged by name by pipeline/stations_osm.py
function stationEntries(stations, districts) {
  return (stations ?? [])
    .filter((s) => s.name && Number.isFinite(s.x) && Number.isFinite(s.z))
    .map((s) => makeEntry('Bahnhöfe', s.name, { kind: 'station', x: s.x, z: s.z },
      { sub: s.kind ?? '', alias: s.name.replace(CITY_PREFIX, ''), points: [[s.x, s.z]], districts }));
}

function streetEntries(roads, districts) {
  const pointsByName = new Map();
  for (const road of roads) {
    if (!road.n) continue;
    if (!pointsByName.has(road.n)) pointsByName.set(road.n, []);
    pointsByName.get(road.n).push(...road.pts);
  }
  return [...pointsByName.keys()].sort((a, b) => a.localeCompare(b, 'de'))
    .map((name) => makeEntry('Strassen', name, { kind: 'street', street: name }, { points: pointsByName.get(name), districts }));
}

function buildingsByStreet(buildings) {
  const byStreet = new Map();
  for (const building of buildings) {
    if (!building.st || !building.addr) continue;
    if (!byStreet.has(building.st)) byStreet.set(building.st, []);
    byStreet.get(building.st).push(building);
  }
  return byStreet;
}

/** The house numbers of one street, naturally sorted (2, 2a, 4 ... 10), the street's middle first: entries of the number step. */
function numberEntries(street, buildings, districts) {
  const chosen = new Map();   // number -> { building, span, area }
  for (const building of buildings) {
    const span = narrowness(building.addr);
    for (const no of expandHouseNumbers(building.addr)) {
      const known = chosen.get(no);
      if (known && (known.span < span || (known.span === span && known.area >= ringArea(building.ring)))) continue;
      chosen.set(no, { building, span, area: ringArea(building.ring) });
    }
  }
  const middle = { group: 'Hausnummern', label: MIDDLE_LABEL, title: street, ref: { kind: 'street', street }, keys: keysOf('mitte'), aliasKeys: null, kreise: [], quartiere: [] };
  const numbers = [...chosen].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true })).map(([no, { building }]) => {
    const found = districtsOfPoints(centroid(building.ring), districts);
    return {
      group: 'Hausnummern', label: no, title: `${street} ${no}`, ref: { kind: 'building', id: building.id, ring: building.ring },
      keys: keysOf(no), aliasKeys: null, kreise: found.kreise, quartiere: found.quartiere
    };
  });
  return [middle, ...numbers];
}

/**
 * The whole directory: { entries (group order), missing (landmarks not in the slice), numbersFor(street), districts }.
 * world is { roads, buildings }; stations (#1568) and the prepared districts (#1569) are optional.
 */
export function buildIndex(world, stations = [], districts = null, { landmarks: landmarkList = LANDMARKS, places = [] } = {}) {
  const byId = new Map(world.buildings.map((building) => [building.id, building]));
  const missing = [];
  const landmarks = [];
  for (const landmark of landmarkList) {
    const building = byId.get(landmark.id);
    if (!building) {
      missing.push(landmark.name);
      continue;
    }
    landmarks.push(makeEntry('Wahrzeichen', landmark.name, { kind: 'building', id: building.id, ring: building.ring },
      { sub: landmark.address, points: centroid(building.ring), districts }));
  }
  const spots = SPOTS.map((spot) => makeEntry('Orte', spot.name, { kind: 'street', street: spot.street },
    { points: world.roads.filter((road) => road.n === spot.street).flatMap((road) => road.pts), districts }));
  const placeEntries = [];
  for (const place of places) {
    if (!Number.isFinite(place.x) || !Number.isFinite(place.z)) {
      missing.push(place.name);
      continue;
    }
    placeEntries.push(makeEntry('Orte', place.name, { kind: 'place', osm: place.osm, x: place.x, z: place.z }, { points: [[place.x, place.z]], districts }));
  }
  const entries = [...spots, ...placeEntries, ...landmarks, ...stationEntries(stations, districts), ...streetEntries(world.roads, districts)];
  const byStreet = buildingsByStreet(world.buildings);
  const cache = new Map();
  const numbersFor = (street) => {
    if (!cache.has(street)) cache.set(street, numberEntries(street, byStreet.get(street) ?? [], districts));
    return cache.get(street);
  };
  return { entries, missing, numbersFor, districts };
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
  [entry.keys, entry.aliasKeys].filter(Boolean).forEach((keys) => {
    ['ae', 'plain'].forEach((mode, i) => {
      const rank = matchRank(wordsOf(foldText(queryText, mode)), keys[i]);
      if (rank >= 0 && (best < 0 || rank < best)) best = rank;
    });
  });
  return best;
}

function ranked(entries, text, limit) {
  const hits = [];
  for (const entry of entries) {
    const rank = rankOf(entry, text);
    if (rank >= 0) hits.push({ entry, rank });
  }
  hits.sort((a, b) => a.rank - b.rank
    || GROUP_ORDER.indexOf(a.entry.group) - GROUP_ORDER.indexOf(b.entry.group)
    || a.entry.label.length - b.entry.label.length
    || a.entry.label.localeCompare(b.entry.label, 'de', { numeric: true }));
  return hits.slice(0, limit).map((hit) => hit.entry);
}

function searchIn(entries, query, districts, extra, limit) {
  const parsed = parseFilter(query, districts);
  const filtered = (filter) => entries.filter((entry) => passes(filter, entry));
  const text = parsed.text;
  if (parsed.quartierOnly) {   // 'rathaus' is a landmark as well as a Quartier: a place of that name wins, else list the Quartier
    const named = ranked(filtered(extra), query, limit);
    if (named.length) return named;
  }
  const pool = filtered(mergeFilters(parsed.filter, extra));
  return wordsOf(foldText(text, 'ae')).length ? ranked(pool, text, limit) : pool.slice(0, limit);
}

/**
 * Up to MAX_RESULTS entries for the query: every word a word start, best match first; an empty query lists the start of the directory.
 * Filter tokens in the query (`k1`, `kreis 4`, a Quartier name) and `extra` (a { kreise, quartiere } filter of Sets, the dialog's chips)
 * restrict the result to those districts.
 */
export function search(index, query, limit = MAX_RESULTS, extra = null) {
  return searchIn(index.entries, query, index.districts, extra, limit);
}

/**
 * The first step of the dialog: { rows, number }. A query that ends in a house number ('limmatquai 76') finds nothing as text; its rows
 * are then the streets of the words before it and `number` is the number to jump to (or to start the number step with).
 */
export function searchWithNumber(index, query, extra = null) {
  const rows = search(index, query, MAX_RESULTS, extra);
  if (rows.length) return { rows, number: null };
  const text = parseFilter(query, index.districts).text.trim().split(/\s+/);
  const last = text.at(-1);
  if (text.length < 2 || !NUMBER_QUERY_RE.test(last)) return { rows, number: null };
  const lead = query.replace(new RegExp(`\\s*${last}\\s*$`), '');
  const streets = search(index, lead, MAX_RESULTS * 4, extra).filter((entry) => entry.group === 'Strassen' || entry.group === 'Orte');
  return { rows: streets.slice(0, MAX_RESULTS), number: streets.length ? last : null };
}

/** The number step: the street's house numbers (and its middle) that match the typed text and the district filters. */
export function searchNumbers(index, street, query, extra = null) {
  const parsed = parseFilter(query, index.districts);
  const pool = index.numbersFor(street).filter((entry) => entry.label === MIDDLE_LABEL || passes(mergeFilters(parsed.filter, extra), entry));
  const text = parsed.text.trim();
  if (!text) return pool;
  const folded = foldText(text, 'plain');
  return pool.filter((entry) => entry.label !== MIDDLE_LABEL && foldText(entry.label, 'plain').startsWith(folded));
}

/** The number entry of a street whose label is exactly `number`, else null. */
export function findNumber(index, street, number) {
  const wanted = foldText(number, 'plain');
  return index.numbersFor(street).find((entry) => entry.label !== MIDDLE_LABEL && foldText(entry.label, 'plain') === wanted) ?? null;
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

// The road point `hit` with its heading turned along the road towards (tx, tz).
function facing(hit, tx, tz) {
  const ahead = Math.cos(hit.th) * (tx - hit.x) + Math.sin(hit.th) * (tz - hit.z);
  return { x: hit.x, z: hit.z, th: ahead < 0 ? hit.th + Math.PI : hit.th, distance: hit.distance };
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
  return facing(best, cx, cz);
}

/** #1568: the drivable road point nearest a station, heading along the road towards it. */
export function stationPose({ x, z }, roads) {
  const hit = nearestRoadPoint(x, z, roads);
  return hit ? facing(hit, x, z) : null;
}

function streetPose(street, roads) {
  const pieces = roads.filter((road) => road.n === street);
  const drivable = pieces.filter((road) => !UNDRIVABLE.has(road.cls));
  const pose = startPose(drivable.length ? drivable : pieces, street);
  return { ...pose, distance: 0 };
}

/** Where the car goes for an entry: { x, z, th, distance } (distance: metres from the building, 0 for a street) or null. */
export function poseFor(entry, world) {
  const { ref } = entry;
  if (entry.pose !== undefined) return entry.pose;   // from jump.json
  if (ref.kind === 'street') return streetPose(ref.street, world.roads);
  if (ref.kind === 'station' || ref.kind === 'place') return stationPose(ref, world.roads);
  return ref.ring ? frontPose(ref.ring, world.roads) : null;
}

const FRONT_REACH = 120;   // m: the roads a house's front pose looks among

function poseWithView(entry, world, view) {
  const { ref } = entry;
  if (ref.kind === 'street') return poseFor(entry, world);
  if (ref.kind === 'building') {
    const [cx, cz] = centroid(ref.ring)[0];
    return frontPose(ref.ring, view.roadsNear(cx, cz, FRONT_REACH));
  }
  return stationPose(ref, view.roadsNear(ref.x, ref.z, ROAD_REACH));
}

const slimRef = (ref) => (ref.kind === 'building' ? { kind: 'building', id: ref.id } : ref);

/** #1551: the whole directory as plain JSON (jump.json): entries with poses, house numbers without, the prepared districts. */
export function jumpData(index, world, view) {
  const entries = index.entries.map((entry) => {
    const pose = poseWithView(entry, world, view);
    return { ...entry, ref: slimRef(entry.ref), pose: pose ? { x: pose.x, z: pose.z, th: pose.th, distance: pose.distance } : null };
  });
  const numbers = {};
  for (const [street, buildings] of buildingsByStreet(world.buildings)) {
    const rows = index.numbersFor(street).filter((entry) => entry.label !== MIDDLE_LABEL).map((entry) => {
      const [cx, cz] = centroid(entry.ref.ring)[0];
      return [entry.label, entry.ref.id, cx, cz];
    });
    if (rows.length && buildings.length) numbers[street] = rows;
  }
  return { entries, numbers, districts: index.districts };
}

/** #1551: the index of buildIndex's behaviour from jump.json. A house number has no pose: it is computed when picked. */
export function indexFromJumpData(data) {
  const districts = data.districts ?? null;
  const cache = new Map();
  const numbersFor = (street) => {
    if (!cache.has(street)) cache.set(street, numberEntriesFromRows(street, data.numbers[street] ?? [], districts));
    return cache.get(street);
  };
  return { entries: data.entries, missing: data.missing ?? [], numbersFor, districts };
}

function numberEntriesFromRows(street, rows, districts) {
  const middle = { group: 'Hausnummern', label: MIDDLE_LABEL, title: street, ref: { kind: 'street', street }, keys: keysOf('mitte'), aliasKeys: null, kreise: [], quartiere: [] };
  const numbers = rows.map(([no, id, cx, cz]) => {
    const found = districtsOfPoints([[cx, cz]], districts);
    return {
      group: 'Hausnummern', label: no, title: `${street} ${no}`, ref: { kind: 'building', id, cx, cz },
      keys: keysOf(no), aliasKeys: null, kreise: found.kreise, quartiere: found.quartiere
    };
  });
  return [middle, ...numbers];
}
