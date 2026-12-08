// altitude.js — #539: the altitude above sea level. The game's y counts from a zero point per region, so the height
// over the sea is y plus the terrain header's base (284 Hochrhein, 405 Ehrendingen), whole metres, negative honestly
// (the hideout lies below). Pure module: no DOM, so node --test can import it.
import { numberLocale } from './loading.js';

// base comes from the .mmh header (REAL.hdr.base); anything that is not a finite number means no measured zero,
// so there is nothing honest to show
export function altitudeAsl(y, base) {
  if (typeof base !== 'number' || !Number.isFinite(base)) return null;
  return Math.round(y + base) || 0;   // folds -0 to 0
}

// the number only, grouped by the OS region like formatMetres (#1337); the unit word comes from strings.js
export function formatAltitude(m, lang, navLang) {
  return new Intl.NumberFormat(numberLocale(lang, navLang), { maximumFractionDigits: 0 }).format(m);
}
