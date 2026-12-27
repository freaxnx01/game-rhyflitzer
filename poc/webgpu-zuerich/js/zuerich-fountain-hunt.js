// #2686: the Brunnen-Sammler mode's pure state -- finds, counts, storage and text. No three.js, no DOM, so
// node --test can load it. A row is `[number, x, z, kind, mat, water, kreis]` (zuerich-fountains.js's fountainIndex).
import { worldToMap } from './zuerich-map-math.js';

// m: how close the car's centre must come to a fountain's centre to find it (#2686 A2: driving past is enough).
export const FOUND_REACH = 5;

const STORAGE_FOUND = 'zh-fountains';
const STORAGE_ON = 'zh-fountains-on';

/** The rows within FOUND_REACH of (x, z) whose number is not in `found` yet. */
export function newFinds(rows, found, x, z) {
  return rows.filter((row) => !found.has(row[0]) && Math.hypot(x - row[1], z - row[2]) <= FOUND_REACH);
}

/** `{ found, total, figures: { found, total }, kreise: [{ kreis, found, total }] }`, Kreise ascending, 0 last. */
export function countFinds(rows, found) {
  const isFound = (row) => found.has(row[0]);
  const figureRows = rows.filter((row) => row[3] === 2);
  const byKreis = new Map();
  for (const row of rows) {
    const kreis = row[6];
    if (!byKreis.has(kreis)) byKreis.set(kreis, { kreis, found: 0, total: 0 });
    const entry = byKreis.get(kreis);
    entry.total++;
    if (isFound(row)) entry.found++;
  }
  const kreise = [...byKreis.values()].sort((a, b) => (a.kreis === 0) - (b.kreis === 0) || a.kreis - b.kreis);
  return {
    found: rows.filter(isFound).length,
    total: rows.length,
    figures: { found: figureRows.filter(isFound).length, total: figureRows.length },
    kreise
  };
}

/** The found numbers of `storage`'s zh-fountains, or empty on missing/broken/non-array data. */
export function loadFound(storage) {
  try {
    const raw = storage.getItem(STORAGE_FOUND);
    const data = raw === null ? null : JSON.parse(raw);
    return new Set(Array.isArray(data) ? data : []);
  } catch {
    return new Set();
  }
}

export function saveFound(storage, found) {
  try {
    storage.setItem(STORAGE_FOUND, JSON.stringify([...found]));
  } catch {
    // storage blocked or full: progress just isn't persisted this time.
  }
}

export function loadHuntOn(storage) {
  try {
    return storage.getItem(STORAGE_ON) === '1';
  } catch {
    return false;
  }
}

export function saveHuntOn(storage, on) {
  try {
    storage.setItem(STORAGE_ON, on ? '1' : '0');
  } catch {
    // storage blocked: the mode's on/off state just isn't remembered this time.
  }
}

/** Rows inside `box` ({ x0, x1, z0, z1 }) as minimap dots, in pixels of a `pixels` x `pixels` canvas. */
export function miniDots(rows, found, box, pixels) {
  const layout = { box, w: pixels, h: pixels };
  const dots = [];
  for (const row of rows) {
    const [, x, z, kind] = row;
    if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) continue;
    const { x: px, y: py } = worldToMap(x, z, layout);
    dots.push({ x: px, y: py, kind, found: found.has(row[0]) });
  }
  return dots;
}

const KIND_NAMES = {
  de: ['Trogbrunnen', 'Säulenbrunnen', 'Figurenbrunnen'],
  en: ['Trough fountain', 'Column fountain', 'Figure fountain']
};
const MATERIAL_NAMES = {
  de: [null, 'Naturstein', 'Beton', 'Metall', 'Holz'],
  en: [null, 'natural stone', 'concrete', 'metal', 'wood']
};
const WATER_WORDS = {
  de: ['Wasser aus', 'Wasser an'],
  en: ['water off', 'water on']
};

export function huntStrings(lang) {
  return lang === 'de'
    ? {
        title: 'Brunnen', figures: '★ Figuren', kreise: 'Stadtkreise', kreis: 'Kreis', outside: 'Ausserhalb',
        chip: 'Brunnen-Sammler ein/aus (C)', failed: 'Brunnen konnten nicht geladen werden'
      }
    : {
        title: 'Fountains', figures: '★ Figures', kreise: 'City districts', kreis: 'District', outside: 'Outside',
        chip: 'Fountain hunt on/off (C)', failed: 'The fountains could not be loaded'
      };
}

/** The toast text for one or more finds (newest first): icon, kind, material (if known), water, then `· +N` more. */
export function findText(finds, lang) {
  const [, , , kind, mat, water] = finds[0];
  const icon = kind === 2 ? '★' : '⛲';
  const parts = [KIND_NAMES[lang][kind]];
  if (MATERIAL_NAMES[lang][mat]) parts.push(MATERIAL_NAMES[lang][mat]);
  parts.push(WATER_WORDS[lang][water]);
  const text = `${icon} ${parts.join(' · ')}`;
  return finds.length > 1 ? `${text} · +${finds.length - 1}` : text;
}
