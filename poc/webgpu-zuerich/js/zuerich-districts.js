// #1569: Stadtkreise (1-12) and Quartiere of the City of Zürich for the jump directory: point lookup in data/districts.json
// (pipeline/districts_osm.py) and the filter tokens of the search box. Pure: no three.js, no DOM.
import { keysOf, foldText } from './zuerich-text.js';

function boxOf(polys) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [outer] of polys) {
    for (const [x, z] of outer) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
  }
  return { minX, minZ, maxX, maxZ };
}

/** The districts of data/districts.json ready for lookups, or null when the file is missing or empty. */
export function prepareDistricts(data) {
  const kreise = (data?.kreise ?? []).map((k) => ({ number: k.kreis, name: k.name, polys: k.polys, box: boxOf(k.polys) }));
  const quartiere = (data?.quartiere ?? []).map((q) => ({ name: q.name, kreis: q.kreis, keys: keysOf(q.name), polys: q.polys, box: boxOf(q.polys) }));
  if (!kreise.length && !quartiere.length) return null;
  return { kreise, quartiere, kreisNumbers: kreise.map((k) => k.number).sort((a, b) => a - b) };
}

function insideRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function insideDistrict(x, z, district) {
  const { box } = district;
  if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) return false;
  return district.polys.some(([outer, ...holes]) => insideRing(x, z, outer) && !holes.some((hole) => insideRing(x, z, hole)));
}

/** The Kreise (numbers) and Quartiere (names) of the points, each sorted and without duplicates. */
export function districtsOfPoints(points, prepared) {
  const kreise = new Set();
  const quartiere = new Set();
  if (prepared) {
    for (const [x, z] of points) {
      for (const k of prepared.kreise) if (insideDistrict(x, z, k)) kreise.add(k.number);
      for (const q of prepared.quartiere) if (insideDistrict(x, z, q)) quartiere.add(q.name);
    }
  }
  return { kreise: [...kreise].sort((a, b) => a - b), quartiere: [...quartiere].sort((a, b) => a.localeCompare(b, 'de')) };
}

/** 'Kreis 1 · Lindenhof'; several: 'Kreis 1, 4 · Lindenhof, Langstrasse'; '' when the point is in no district. */
export function districtLabel({ kreise, quartiere }) {
  const parts = [];
  if (kreise.length) parts.push(`Kreis ${kreise.join(', ')}`);
  if (quartiere.length) parts.push(quartiere.join(', '));
  return parts.join(' · ');
}

export const emptyFilter = () => ({ kreise: new Set(), quartiere: new Set() });
export const hasFilter = (filter) => Boolean(filter && (filter.kreise.size || filter.quartiere.size));

/** Union of two filters (the typed tokens and the chips). */
export function mergeFilters(a, b) {
  return { kreise: new Set([...(a?.kreise ?? []), ...(b?.kreise ?? [])]), quartiere: new Set([...(a?.quartiere ?? []), ...(b?.quartiere ?? [])]) };
}

/** An entry passes when it lies in one of the chosen Kreise (if any) and in one of the chosen Quartiere (if any). */
export function passes(filter, entry) {
  if (!hasFilter(filter)) return true;
  if (filter.kreise.size && !(entry.kreise ?? []).some((k) => filter.kreise.has(k))) return false;
  return !filter.quartiere.size || (entry.quartiere ?? []).some((q) => filter.quartiere.has(q));
}

const sameWords = (tokens, words) => tokens.length === words.length && tokens.every((t, i) => t === words[i]);

function quartierAt(tokens, at, prepared) {
  let best = null;
  for (const q of prepared.quartiere) {
    const n = q.keys[0].length;
    if (at + n > tokens.length || (best && best.words >= n)) continue;
    const slice = tokens.slice(at, at + n);
    const matched = ['ae', 'plain'].some((mode, i) => sameWords(slice.map((t) => foldText(t, mode)), q.keys[i]));
    if (matched) best = { name: q.name, words: n };
  }
  return best;
}

/**
 * Splits a query into filter tokens and search text: `kreis 1` / `k1` / `kreis1`, and a Quartier name (any number of words, umlauts
 * folded: `lindenhof gasse`, `muehlebach`). `quartierOnly`: the whole query is a Quartier name, which may as well be a place called so.
 */
export function parseFilter(query, prepared) {
  const filter = emptyFilter();
  const text = [];
  const tokens = String(query ?? '').trim().split(/\s+/).filter(Boolean);
  const hasKreis = (n) => prepared?.kreisNumbers.includes(n);
  for (let i = 0; i < tokens.length; i++) {
    const plain = foldText(tokens[i], 'plain');
    const short = /^k(?:reis)?(\d{1,2})$/.exec(plain);
    const next = /^\d{1,2}$/.test(tokens[i + 1] ?? '') ? Number(tokens[i + 1]) : null;
    if (prepared && short && hasKreis(Number(short[1]))) filter.kreise.add(Number(short[1]));
    else if (prepared && plain === 'kreis' && next !== null && hasKreis(next)) { filter.kreise.add(next); i++; }
    else {
      const quartier = prepared ? quartierAt(tokens, i, prepared) : null;
      if (quartier) { filter.quartiere.add(quartier.name); i += quartier.words - 1; } else text.push(tokens[i]);
    }
  }
  return { text: text.join(' '), filter, quartierOnly: !text.length && !filter.kreise.size && filter.quartiere.size > 0 };
}
