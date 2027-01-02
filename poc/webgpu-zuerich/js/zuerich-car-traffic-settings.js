// #2787: the switch of the Zürich PoC's car traffic -- whether it is on (the link parameter `traffic=0|1`, the remembered choice, the
// default), how many cars the device gets, the key and the texts (de/en). Pure: no three.js, no DOM, so node --test loads it.

export const TRAFFIC_KEY = 'KeyO';
export const TRAFFIC_STORE_KEY = 'zh-traffic';

/** Cars at most alive at once, by profile; chosen from the frame times measured at Bellevue, Bahnhofquai and a motorway (README, Car traffic). */
export const TRAFFIC_COUNTS = Object.freeze({ normal: 60, light: 24 });

const STRINGS = {
  de: { hint: 'Verkehr', label: 'Autoverkehr (O)', on: 'Verkehr an', off: 'Verkehr aus', loading: 'Verkehr wird geladen …' },
  en: { hint: 'Traffic', label: 'Car traffic (O)', on: 'Traffic on', off: 'Traffic off', loading: 'Loading traffic …' }
};

export const trafficStrings = (lang) => (lang === 'de' ? STRINGS.de : STRINGS.en);

export function isTrafficKey(event) {
  return event.code === TRAFFIC_KEY && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
}

/** `'1'`, `'0'` or null for the link parameter `traffic`. */
export function trafficParam(search) {
  const value = new URLSearchParams(search ?? '').get('traffic');
  return value === '1' || value === '0' ? value : null;
}

function stored(storage) {
  try {
    const value = storage?.getItem(TRAFFIC_STORE_KEY);
    return value === '1' || value === '0' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Whether the traffic is on at load: the link parameter wins, then the remembered choice, then the default -- on, except in an
 * automated browser (`webdriver`: the page tests' fresh-load state and the scripted drives run without traffic unless they ask).
 */
export function trafficWanted({ search = '', storage = null, webdriver = false } = {}) {
  const asked = trafficParam(search) ?? stored(storage);
  if (asked !== null) return asked === '1';
  return !webdriver;
}

/** Remembers the choice; a full or blocked storage must not break the switch. */
export function saveTraffic(storage, on) {
  try {
    storage.setItem(TRAFFIC_STORE_KEY, on ? '1' : '0');
  } catch { /* the switch works without being remembered */ }
}

/** `'light'` on a phone or tablet (a coarse pointer), a weak machine (4 cores or fewer, 4 GB or less) or with `?light=1`; else `'normal'`. */
export function trafficProfile({ search = '', coarsePointer = false, cores = 8, memory = 8 } = {}) {
  const light = new URLSearchParams(search).get('light');
  if (light === '1') return 'light';
  if (light === '0') return 'normal';
  return coarsePointer || cores <= 4 || memory <= 4 ? 'light' : 'normal';
}

/** How many cars the profile gets; `?cars=N` (0..200) overrides it for measuring. */
export function trafficCount({ search = '', profile = 'normal' } = {}) {
  const asked = Number(new URLSearchParams(search).get('cars'));
  if (Number.isFinite(asked) && asked > 0) return Math.min(200, Math.floor(asked));
  return TRAFFIC_COUNTS[profile] ?? TRAFFIC_COUNTS.normal;
}
