// #1313: editor-defined jump targets (address: street + house number), shared by the editor and the game.
// Pure: no DOM, no three.js. parseHouse is delivery.js's own house-number rule, reused so a target and an
// address agree on what counts as a single door.
import { parseHouse } from './delivery.js';

export const MAX_TARGETS = 10;
const STREET_RE = /^[\p{L}][\p{L}\p{N} .'-]*$/u;

// 'Bahnhofstrasse 12' -> {street, no}; a range ('6a-6d'), an oddity ('65/1'), no number, a 1-char or 61-char
// street, or anything outside the street whitelist (e.g. markup) -> null
export function parseTarget(text) {
  const m = /^(.+?)\s+(\S+)$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const street = m[1].trim(), no = parseHouse(m[2]);
  if (!no || street.length < 2 || street.length > 60 || !STREET_RE.test(street)) return null;
  return { street, no };
}

export const encodeTargets = (list) => list.map((t) => `${t.street} ${t.no}`).join('|');

// #1094: one rule for "is this destination an address": an editor target, or any name that parses as street + number
export const entryKind = (entry) => (entry.kind === 'address' || parseTarget(entry.n) ? 'address' : entry.kind);

// loose on the street ('bahnhofstr.' == 'Bahnhofstrasse') and the house-number case ('36a' == '36A'); the stored spelling is kept
export const sameTarget = (a, b) => normStreet(a.street) === normStreet(b.street) && a.no.toLowerCase() === b.no.toLowerCase();

// drops invalid entries and duplicates, caps at MAX_TARGETS
export function decodeTargets(str) {
  const out = [];
  for (const part of String(str ?? '').split('|')) {
    const t = parseTarget(part);
    if (!t) continue;
    if (out.some((o) => sameTarget(o, t))) continue;
    out.push(t);
    if (out.length >= MAX_TARGETS) break;
  }
  return out;
}

// loose on the street ('bahnhofstr.' == 'Bahnhofstrasse'), case-insensitive on the house number
function normStreet(s) {
  let n = String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  if (n.endsWith('.')) n = n.slice(0, -1);
  if (n.endsWith('str')) n = `${n.slice(0, -3)}strasse`;
  return n;
}

// addresses: delivery.js buildAddresses() output. A target's own place/label is dropped (#1313 A8: no Gemeinde chip).
export function resolveTargets(targets, addresses) {
  const found = [], missing = [];
  for (const t of targets) {
    const match = addresses.find((a) => sameTarget(a, t));
    if (match) found.push({ n: `${match.street} ${match.no}`, g: null, x: match.x, z: match.z, kind: 'address' });
    else missing.push(t);
  }
  return { found, missing };
}

export const targetsKey = (id) => `mm.jt.${id}`;

// the targets of a world: the link's jt= (saved for the next visit), else what this device saved for the world. Untrusted input: always decodeTargets.
export function loadTargets(search, storage, id) {
  const key = targetsKey(id);
  try {
    const fromLink = new URLSearchParams(search).get('jt');
    if (fromLink !== null) {
      const list = decodeTargets(fromLink);
      if (list.length) try { storage.setItem(key, encodeTargets(list)); } catch (e) { /* a blocked store only loses the next-visit memory */ }
      return list;
    }
    return decodeTargets(storage.getItem(key));
  } catch (e) { return []; }
}
