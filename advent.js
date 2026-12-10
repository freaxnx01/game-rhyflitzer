// advent.js — #1422: the Christmas tree's Advent calendar. Pure rules only: when the tree stands, which door is due,
// what is behind it, how long a gift lasts and where the opened days are kept. No DOM, no three.js, no RNG (#439).
// game.js keeps the glue (tree mesh, dialog, timers in the sim step); adventtree.js holds the geometry placements.

// the site: the meadow east of the vehicle depot. reach = where E offers the calendar, near = where the hint shows,
// keep = the circle free() holds free of trees and props (covers the 12 m crown and the 8 m box ring), sparkleEvery =
// seconds between two glitter puffs
export const ADVENT = { x: 490, z: 170, reach: 18, near: 60, keep: 16, sparkleEvery: 0.4 };

export const GIFT_KINDS = ['turbo', 'nitro', 'grip', 'moon', 'sparkle', 'repair'];
// how much a gift lifts the car, and for how long (seconds). One place to tune, so a door's line and its effect agree.
export const GIFT_SECS = { turbo: 90, nitro: 180, grip: 180, moon: 60, sparkle: 300, repairTurbo: 60, finale: 300 };
export const GIFT_MUL = { nitro: 1.25, grip: 1.5 };

const DAY_KINDS = ['turbo', 'sparkle', 'grip', 'nitro', 'moon', 'turbo', 'sparkle', 'grip', 'nitro', 'repair',
  'moon', 'turbo', 'sparkle', 'grip', 'nitro', 'turbo', 'moon', 'sparkle', 'grip', 'nitro', 'turbo', 'sparkle', 'moon'];
const FINALE = ['turbo', 'nitro', 'grip', 'sparkle'];

// a repair door hands out the repair plus a short turbo, so no door feels empty (spec: Gifts)
function kindsFor(day) {
  if (day === 24) return FINALE.map(kind => ({ kind, secs: GIFT_SECS.finale }));
  const kind = DAY_KINDS[day - 1];
  if (kind === 'repair') return [{ kind: 'repair', secs: 0 }, { kind: 'turbo', secs: GIFT_SECS.repairTurbo }];
  return [{ kind, secs: GIFT_SECS[kind] }];
}

// the fixed table: the same gift on the same day for every player, so children can compare (spec A5)
export const GIFTS = Array.from({ length: 24 }, (_, i) => ({ day: i + 1, kinds: kindsFor(i + 1) }));

export const ZERO_GIFT = { turbo: 0, nitro: 0, grip: 0, moon: 0, sparkle: 0 };
const TIMED_KINDS = Object.keys(ZERO_GIFT);

// ---------- when the tree stands ----------

// a January day still belongs to the December before it, so the opened doors of one Advent share one store key
export function seasonYear(date) {
  return date.getMonth() === 0 ? date.getFullYear() - 1 : date.getFullYear();
}

const off = (date) => ({ shown: false, day: null, year: seasonYear(date) });

// ?advent=N (1..24) forces the tree on with that day, ?advent=0 forces it off, anything else falls back to the date
export function adventFor(date, param = null) {
  if (param === '0') return off(date);
  const forced = /^\d+$/.test(String(param ?? '')) ? Number(param) : null;
  if (forced !== null && forced >= 1 && forced <= 24) return { shown: true, day: forced, year: seasonYear(date) };   // out of range ('99') and garbage ('x') fall back to the date rule

  const month = date.getMonth(), day = date.getDate();
  if (month === 11) return { shown: true, day: Math.min(day, 24), year: date.getFullYear() };
  if (month === 0 && day <= 6) return { shown: true, day: 24, year: date.getFullYear() - 1 };
  return off(date);
}

// ---------- the doors ----------

export function doorState(day, opened, door) {
  if (door > day) return 'locked';
  if (opened.includes(door)) return 'opened';
  return 'due';
}

// every due door is clickable, in any order, once ever; a locked or an already opened door does nothing (spec A3)
export function openDoor(day, opened, door) {
  if (doorState(day, opened, door) !== 'due') return null;
  return { opened: [...opened, door].sort((a, b) => a - b), gift: GIFTS[door - 1] };
}

// ---------- the opened days, per Advent season ----------

export const storageKey = (year) => `mm.advent.${year}`;

export function loadOpened(storage, year) {
  let raw = null;
  try { raw = storage ? storage.getItem(storageKey(year)) : null; } catch (e) { return []; }
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch (e) { return []; }
  if (!Array.isArray(parsed)) return [];
  const days = [...new Set(parsed.filter(d => Number.isInteger(d) && d >= 1 && d <= 24))];
  return days.sort((a, b) => a - b);
}

export function saveOpened(storage, year, opened) {
  const days = [...opened].sort((a, b) => a - b);
  try { if (storage) storage.setItem(storageKey(year), JSON.stringify(days)); } catch (e) { }
}

// ---------- the running gifts ----------

// a gift never shortens a longer timer that is still running
export function startGift(timers, gift) {
  const out = { ...timers };
  let repair = false;
  for (const { kind, secs } of gift.kinds) {
    if (kind === 'repair') { repair = true; continue; }
    out[kind] = Math.max(out[kind], secs);
  }
  return { timers: out, repair };
}

export function tickGifts(timers, dt) {
  const out = {};
  for (const kind of TIMED_KINDS) out[kind] = Math.max(0, timers[kind] - dt);
  return out;
}

// the gifts to show as chips: every running timer, in ZERO_GIFT's order so a chip never changes place
export function activeGifts(timers) {
  return TIMED_KINDS.filter(kind => timers[kind] > 0).map(kind => ({ kind, secs: timers[kind] }));
}

// m:ss of the seconds left, rounded up so a running gift never reads 0:00
export function giftClock(secs) {
  const whole = Math.max(0, Math.ceil(secs));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

// the drive values the car uses this frame; with no drive gift running it is the vehicle's own object, untouched
export function giftDrive(drive, timers) {
  if (timers.nitro <= 0 && timers.grip <= 0) return drive;
  const out = { ...drive };
  if (timers.nitro > 0) { out.topNitro = drive.topNitro * GIFT_MUL.nitro; out.accelNitro = drive.accelNitro * GIFT_MUL.nitro; }
  if (timers.grip > 0) out.grip = drive.grip * GIFT_MUL.grip;
  return out;
}

// sparkle is cosmetic: only a gift that makes the car faster or grippier blocks a record
export function driveGiftRunning(timers) {
  return timers.turbo > 0 || timers.nitro > 0 || timers.grip > 0 || timers.moon > 0;
}

export function inAdventSite(x, z, pad = 0, cfg = ADVENT) {
  return Math.hypot(x - cfg.x, z - cfg.z) <= cfg.keep + pad;
}
