// The switch of the speed effect (speedview.js): the link parameter `fov=0|1`, the remembered choice, the default, the key and the
// texts (de/en). Pure: no three.js, no DOM, so node --test loads it.

export const SPEED_VIEW_STORE_KEY = 'zh-speed-view';

const STRINGS = {
  de: { hint: 'Tempoeffekt', on: 'Tempoeffekt an', off: 'Tempoeffekt aus' },
  en: { hint: 'Speed effect', on: 'Speed effect on', off: 'Speed effect off' }
};

export const speedViewStrings = (lang) => (lang === 'de' ? STRINGS.de : STRINGS.en);

/** Shift+V, beside V for the camera views. */
export function isSpeedViewKey(event) {
  return event.code === 'KeyV' && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
}

const flag = (value) => (value === '1' || value === '0' ? value : null);

function stored(storage) {
  try {
    return flag(storage?.getItem(SPEED_VIEW_STORE_KEY));
  } catch {
    return null;   // private mode: nothing remembered
  }
}

/**
 * Whether the effect is on at load: the link parameter wins, then the remembered choice, then the default -- on, except where the
 * device asks for less motion and in an automated browser (the page tests measure the plain camera unless they ask).
 */
export function speedViewWanted({ search = '', storage = null, reducedMotion = false, webdriver = false } = {}) {
  const asked = flag(new URLSearchParams(search).get('fov')) ?? stored(storage);
  if (asked !== null) return asked === '1';
  return !reducedMotion && !webdriver;
}

/** Remembers the choice; a full or blocked storage must not break the switch. */
export function saveSpeedView(storage, on) {
  try {
    storage.setItem(SPEED_VIEW_STORE_KEY, on ? '1' : '0');
  } catch { /* the switch works without being remembered */ }
}
