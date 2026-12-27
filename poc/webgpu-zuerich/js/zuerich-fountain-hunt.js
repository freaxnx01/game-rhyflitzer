// #2686: the Brunnen-Sammler game mode's pure state -- which fountains (data/fountain-index.json rows
// `[number, x, z, kind, mat, water, kreis]`) are found, how to count and persist that, and the player-facing text.
// No three.js, no DOM, so node --test can load it.
import { worldToMap } from './zuerich-map-math.js';

export const FOUND_REACH = 5;
/** #2763: a church is found within this many metres of its footprint (the outline, not the centre). */
export const CHURCH_REACH = 25;

const FOUND_KEY = 'zh-fountains';
export const CHURCH_KEY = 'zh-churches';
const ON_KEY = 'zh-fountains-on';

/** Rows the car at (x, z) is within FOUND_REACH of and that are not in `found` yet. */
export function newFinds(rows, found, x, z) {
  return rows.filter((row) => !found.has(row[0]) && Math.hypot(row[1] - x, row[2] - z) <= FOUND_REACH);
}

const sortKreise = (groups) => groups.sort((a, b) => (a.kreis === 0 ? 1 : b.kreis === 0 ? -1 : a.kreis - b.kreis));

/** found / total for the whole city, the figure fountains and each Kreis carrying a fountain (ascending, 0 last). */
export function countFinds(rows, found) {
  let totalFound = 0;
  const figures = { found: 0, total: 0 };
  const kreise = new Map();
  for (const row of rows) {
    const [number, , , kind, , , kreis] = row;
    const isFound = found.has(number);
    if (isFound) totalFound++;
    if (kind === 2) {
      figures.total++;
      if (isFound) figures.found++;
    }
    if (!kreise.has(kreis)) kreise.set(kreis, { kreis, found: 0, total: 0 });
    const group = kreise.get(kreis);
    group.total++;
    if (isFound) group.found++;
  }
  return { found: totalFound, total: rows.length, figures, kreise: sortKreise([...kreise.values()]) };
}

/** The found numbers (church ids with `key` = CHURCH_KEY), from storage's `zh-fountains` -- empty on missing, broken or non-array JSON, or a blocked store. */
export function loadFound(storage, key = FOUND_KEY) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

/** Writes `found` (a Set of numbers or church ids) to storage's `zh-fountains` (or `key`); silently does nothing on a blocked store. */
export function saveFound(storage, found, key = FOUND_KEY) {
  try {
    storage.setItem(key, JSON.stringify([...found]));
  } catch {
    // blocked storage: progress just isn't persisted this time
  }
}

/** Whether the mode was on, from storage's `zh-fountains-on` -- false on missing or a blocked store. */
export function loadHuntOn(storage) {
  try {
    return storage.getItem(ON_KEY) === '1';
  } catch {
    return false;
  }
}

/** Writes whether the mode is on to storage's `zh-fountains-on`; silently does nothing on a blocked store. */
export function saveHuntOn(storage, on) {
  try {
    storage.setItem(ON_KEY, on ? '1' : '0');
  } catch {
    // blocked storage: the switch position just isn't persisted this time
  }
}

/** The rows inside `box` ({ x0, x1, z0, z1 }) as minimap dots in pixels (a `pixels` x `pixels` canvas). */
export function miniDots(rows, found, box, pixels) {
  const layout = { box, w: pixels, h: pixels };
  const dots = [];
  for (const [number, x, z, kind] of rows) {
    if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) continue;
    const { x: px, y: py } = worldToMap(x, z, layout);
    dots.push({ x: px, y: py, kind, found: found.has(number) });
  }
  return dots;
}

// #2763: churches. Rows of data/church-index.json: [id, name | null, cx, cz, kreis, x0, z0, x1, z1, footprint | 0], the
// footprint a flat [x, z, ...] ring, 0 for a landmark church (its model box is the outline then).
const [CH_ID, CH_NAME, CH_X, CH_Z, CH_KREIS, CH_X0, CH_Z0, CH_X1, CH_Z1, CH_RING] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

function segmentDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const along = dx * dx + dz * dz === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - (ax + along * dx), z - (az + along * dz));
}

function insideRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Metres from (x, z) to the church's footprint ring (0 inside it); for a church without one, to its box. */
export function churchDistance(row, x, z) {
  const ring = row[CH_RING];
  if (!ring) return Math.hypot(Math.max(row[CH_X0] - x, 0, x - row[CH_X1]), Math.max(row[CH_Z0] - z, 0, z - row[CH_Z1]));
  if (insideRing(x, z, ring)) return 0;
  let nearest = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    nearest = Math.min(nearest, segmentDistance(x, z, ring[j], ring[j + 1], ring[i], ring[i + 1]));
  }
  return nearest;
}

/** Churches the car at (x, z) is within CHURCH_REACH of and that are not in `found` yet. */
export function newChurchFinds(churches, found, x, z) {
  return churches.filter((row) => !found.has(row[CH_ID])
    && x >= row[CH_X0] - CHURCH_REACH && x <= row[CH_X1] + CHURCH_REACH && z >= row[CH_Z0] - CHURCH_REACH && z <= row[CH_Z1] + CHURCH_REACH
    && churchDistance(row, x, z) <= CHURCH_REACH);
}

/** found / total of all churches and of each Kreis carrying one (ascending, 0 last). */
export function countChurches(churches, found) {
  const kreise = new Map();
  let totalFound = 0;
  for (const row of churches) {
    const isFound = found.has(row[CH_ID]);
    if (isFound) totalFound++;
    if (!kreise.has(row[CH_KREIS])) kreise.set(row[CH_KREIS], { kreis: row[CH_KREIS], found: 0, total: 0 });
    const group = kreise.get(row[CH_KREIS]);
    group.total++;
    if (isFound) group.found++;
  }
  return { found: totalFound, total: churches.length, kreise: sortKreise([...kreise.values()]) };
}

/** The panel's per-Kreis rows: both collections side by side, every Kreis either one has (ascending, 0 last). */
export function kreisRows(fountainCounts, churchCounts) {
  const empty = { found: 0, total: 0 };
  const byKreis = new Map();
  for (const k of fountainCounts.kreise) byKreis.set(k.kreis, { kreis: k.kreis, fountains: { found: k.found, total: k.total }, churches: empty });
  for (const k of churchCounts.kreise) {
    const row = byKreis.get(k.kreis) ?? { kreis: k.kreis, fountains: empty, churches: empty };
    byKreis.set(k.kreis, { ...row, churches: { found: k.found, total: k.total } });
  }
  return sortKreise([...byKreis.values()]);
}

/** The churches inside `box` as minimap dots in pixels (their footprint centre). */
export function churchDots(churches, found, box, pixels) {
  const layout = { box, w: pixels, h: pixels };
  const dots = [];
  for (const row of churches) {
    const x = row[CH_X];
    const z = row[CH_Z];
    if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) continue;
    const { x: px, y: py } = worldToMap(x, z, layout);
    dots.push({ x: px, y: py, found: found.has(row[CH_ID]) });
  }
  return dots;
}

const CHURCH_PLACEHOLDER = { de: 'Kirche', en: 'Church' };

/** The toast text for churches found in one step: `⛪ name` (a placeholder name shows as plain "Kirche"), `· +N` for extra finds. No year: the data's year is the GWR one, not reliably the building year. */
export function churchText(finds, lang) {
  let text = `⛪ ${finds[0][CH_NAME] ?? CHURCH_PLACEHOLDER[lang] ?? CHURCH_PLACEHOLDER.en}`;
  if (finds.length > 1) text += ` · +${finds.length - 1}`;
  return text;
}

const KIND_NAMES = {
  de: ['Trogbrunnen', 'Säulenbrunnen', 'Figurenbrunnen', 'Wandbrunnen'],
  en: ['Trough fountain', 'Column fountain', 'Figure fountain', 'Wall fountain']
};

const MATERIAL_NAMES = {
  de: [null, 'Naturstein', 'Beton', 'Metall', 'Holz'],
  en: [null, 'natural stone', 'concrete', 'metal', 'wood']
};

const WATER_TEXT = {
  de: { on: 'Wasser an', off: 'Wasser aus' },
  en: { on: 'water on', off: 'water off' }
};

/** The player-facing strings outside any one find -- chip, panel and the failed-load toast. */
export function huntStrings(lang) {
  const strings = {
    de: {
      title: 'Brunnen', hint: 'Brunnen & Kirchen', figures: '★ Figuren', churches: '⛪ Kirchen', kreise: 'Stadtkreise', kreis: 'Kreis', outside: 'Ausserhalb',
      chip: 'Brunnen- und Kirchen-Sammler ein/aus (C)', failed: 'Brunnen konnten nicht geladen werden', churchesFailed: 'Kirchen konnten nicht geladen werden'
    },
    en: {
      title: 'Fountains', hint: 'Fountains & churches', figures: '★ Figures', churches: '⛪ Churches', kreise: 'City districts', kreis: 'District', outside: 'Outside',
      chip: 'Fountain and church hunt on/off (C)', failed: 'The fountains could not be loaded', churchesFailed: 'The churches could not be loaded'
    }
  };
  return strings[lang] ?? strings.en;
}

/** The toast text for one or more finds made in the same step: kind, material (if known) and water, then `· +N` for extra finds. */
export function findText(finds, lang) {
  const [, , , kind, mat, water] = finds[0];
  const icon = kind === 2 ? '★' : '⛲';
  const parts = [`${icon} ${KIND_NAMES[lang][kind]}`];
  const material = MATERIAL_NAMES[lang][mat];
  if (material) parts.push(material);
  parts.push(water ? WATER_TEXT[lang].on : WATER_TEXT[lang].off);
  let text = parts.join(' · ');
  if (finds.length > 1) text += ` · +${finds.length - 1}`;
  return text;
}
