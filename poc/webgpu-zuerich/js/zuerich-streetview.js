// #2162: the Street View link of the Zürich PoC. Pure: no three.js, no DOM. The target composes the existing conversion
// (debug.js: world to LV95 to WGS84) and URL builder -- no second implementation; the wiring lives in main.js.
import { debugPosition, streetViewUrl } from '../../../debug.js';
import { bearingDeg } from './zuerich-map-math.js';

export const STREETVIEW_KEY = 'KeyG';
/** Whether `event` is the plain G that opens Street View: no Ctrl/Alt/Meta, not a held key. */
export function isStreetViewKey(event) {
  return event.code === STREETVIEW_KEY && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
}

/**
 * The Street View target at `car`'s position and heading (as the debug window sees it: `flight.viewpoint`, the car or the
 * flying camera), or null without an LV95 origin. The URL is keyless (Google Maps URLs API).
 */
export function streetViewTarget(origin, car) {
  const spot = debugPosition(origin, car.root.position.x, car.root.position.z);
  if (spot.lat === null || spot.lon === null) return null;
  return { url: streetViewUrl(spot.lat, spot.lon, bearingDeg(car.heading)) };
}

// the language i18n.js detected (window.GG_LANG), with en as the fallback
export function currentLang() {
  return (typeof window !== 'undefined' && window.GG_LANG === 'de') ? 'de' : 'en';
}

// #2162: the strings of the link -- only these, the rest of the PoC stays German-only (A6)
const STRINGS = {
  de: {
    button: 'Street View',
    title: 'Google Street View an dieser Position öffnen (neuer Tab)',
    hint: 'Street View',
    noPosition: 'Keine Position bekannt'
  },
  en: {
    button: 'Street View',
    title: 'Open Google Street View at this position (new tab)',
    hint: 'Street View',
    noPosition: 'No position known'
  }
};

/** The link's strings in `lang` ('de' / 'en'; anything else falls back to en). */
export function streetViewStrings(lang) {
  return STRINGS[lang] ?? STRINGS.en;
}
