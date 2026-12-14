// #2051: the NEW / NEU label's rules -- a vehicle or mode is "new" until the player picked / started it once, at most
// 30 days after its since date. Pure module: no DOM, no storage, so node --test can import it (like hints.js, A5).
export const NEW_DAYS = 30;
export const SEEN_KEY = 'mm.newSeen';
// A9: a mode id -> its since date; modes without an entry never get a label.
export const NEW_MODES = { future: '2026-12-06', era: '2026-12-13' };

// 'YYYY-MM-DD' and a real calendar date -- anything else (undefined, a locale format) means no label.
export function validSince(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return Number.isFinite(Date.parse(s));
}

// A10: today is the player's local calendar date, compared by whole days.
export function dayKey(d) {
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

// raw is JSON.parse input: null, garbage or a shape from an older version all fall back to empty stores.
export function seenFrom(raw) {
  let v = null;
  try { v = JSON.parse(raw); } catch (e) { return { v: {}, m: {} }; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { v: {}, m: {} };
  return { v: { ...v.v }, m: { ...v.m } };
}

export function markSeen(seen, kind, id) {
  return { ...seen, [kind]: { ...seen[kind], [id]: 1 } };
}

// A7/A8: no store (blocked storage) or an id already seen means no label; otherwise the days since must be 0..NEW_DAYS.
export function isNew(since, seen, kind, id, today) {
  if (!seen || !validSince(since) || Object.hasOwn(seen[kind], id)) return false;
  const days = (Date.parse(today) - Date.parse(since)) / 86400000;
  return days >= 0 && days <= NEW_DAYS;
}
