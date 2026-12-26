// #1717: one shared church facade rule, for every church selected from OSM (pipeline/churches_osm.py) instead of a
// hand-written LANDMARK_LOOK/LANDMARK_STYLE entry per model. Pure: no three.js, no DOM.
import { GOTHIC_NAVE, ROUND_NAVE, belfry } from './zuerich-landmark-plan.js';

const WALLS = [0xb0957a, 0xcdc2a7, 0xd2c3a8];   // by osm % 3
const ROOF = 0x7a4c38;
const SPIRE_COPPER = 0x5e9683;
const SPIRE_DARK = 0x6a5e55;
const SPIRE_COPPER_SINCE_YEAR = 1850;
const SPIRE_MIN_HEIGHT = 25;       // m: below this, no helmet/spire faces are told apart from the roof
const SPIRE_FROM_SHARE = 0.6;      // of the model's height over the ground, where the spire starts

const GOTHIC_OR_NEO_GOTHIC = (year) => year < 1530 || (year >= 1840 && year <= 1914);
const MODERN_SINCE_YEAR = 1950;

/** The shape of a church's openings by its GWR year: Gothic and neo-Gothic pointed, modern slits, round otherwise/unknown. */
export function openingShape(year) {
  if (year == null) return 'arch';
  if (GOTHIC_OR_NEO_GOTHIC(year)) return 'pointed';
  if (year >= MODERN_SINCE_YEAR) return 'slit';
  return 'arch';
}

/** LANDMARK_LOOK-shaped look for one church: `top`/`groundY` are world y, so `spireFrom` only appears on a tall enough model. */
export function churchLook({ osm, year }, top, groundY) {
  const height = top - groundY;
  const look = { wall: WALLS[osm % 3], roof: ROOF };
  if (height >= SPIRE_MIN_HEIGHT) {
    look.spire = year == null || year >= SPIRE_COPPER_SINCE_YEAR ? SPIRE_COPPER : SPIRE_DARK;
    look.spireFrom = groundY + SPIRE_FROM_SHARE * height;
  }
  return look;
}

const SLIT_NAVE = { kind: 'single', when: { minLength: 4, minHeight: 8 }, bay: 1.6, minBay: 1.2, width: 0.5, sill: 1.2, head: 1.2, maxHeight: 14 };
const FRAME = 0xc3b59c;

/** LANDMARK_STYLE-shaped style for one church: a belfry rule near the top of a tower, then one nave rule below it. */
export function churchStyle({ year }, height) {
  const shape = openingShape(year);
  if (shape === 'slit') return { frame: FRAME, notched: true, rules: [SLIT_NAVE] };
  const minTop = Math.max(18, Math.round(0.55 * height * 100) / 100);
  const nave = shape === 'pointed' ? GOTHIC_NAVE : ROUND_NAVE;
  return { frame: FRAME, notched: true, rules: [belfry({ minTop, maxLength: 12 }, 1.3, 3.4, shape), nave] };
}
