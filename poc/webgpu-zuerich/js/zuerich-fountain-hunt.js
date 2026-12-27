// #2686: the Brunnen-Sammler game mode's pure state -- which fountains (data/fountain-index.json rows
// `[number, x, z, kind, mat, water, kreis]`) are found, how to count and persist that, and the player-facing text.
// No three.js, no DOM, so node --test can load it.
import { worldToMap } from './zuerich-map-math.js';

export const FOUND_REACH = 5;

const FOUND_KEY = 'zh-fountains';
const ON_KEY = 'zh-fountains-on';

/** Rows the car at (x, z) is within FOUND_REACH of and that are not in `found` yet. */
export function newFinds(rows, found, x, z) {
  return rows.filter((row) => !found.has(row[0]) && Math.hypot(row[1] - x, row[2] - z) <= FOUND_REACH);
}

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
  const sorted = [...kreise.values()].sort((a, b) => (a.kreis === 0 ? 1 : b.kreis === 0 ? -1 : a.kreis - b.kreis));
  return { found: totalFound, total: rows.length, figures, kreise: sorted };
}

/** The found numbers, from storage's `zh-fountains` -- empty on missing, broken or non-array JSON, or a blocked store. */
export function loadFound(storage) {
  try {
    const raw = storage.getItem(FOUND_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

/** Writes `found` (a Set of numbers) to storage's `zh-fountains`; silently does nothing on a blocked store. */
export function saveFound(storage, found) {
  try {
    storage.setItem(FOUND_KEY, JSON.stringify([...found]));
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
      title: 'Brunnen', figures: '★ Figuren', kreise: 'Stadtkreise', kreis: 'Kreis', outside: 'Ausserhalb',
      chip: 'Brunnen-Sammler ein/aus (C)', failed: 'Brunnen konnten nicht geladen werden'
    },
    en: {
      title: 'Fountains', figures: '★ Figures', kreise: 'City districts', kreis: 'District', outside: 'Outside',
      chip: 'Fountain hunt on/off (C)', failed: 'The fountains could not be loaded'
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
