// Zürich roofs from the air: which colour a building's roof gets. The slice was one orange. Since #1630 the colour the aerial
// bake measured in the SWISSIMAGE photo comes first (world.json `pc`, with `pm` naming what a flat roof is made of), then an
// OSM roof colour (`rc`, already a validated hex from roof:colour / roof:material), then a palette picked per building by GWR
// year band, roof shape and building class, with a stable hash of the building id so a house keeps its roof and neighbours
// differ a little. Pure: no three.js, no DOM.

const hex = (value) => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255);
const tone = (kind, value) => ({ kind, rgb: hex(value) });

/** The palette: sRGB 0..1 per named tone, and the family (`kind`) it belongs to. */
export const ROOF_TONES = {
  // weathered Biberschwanz clay. Three reds (aged red-brown, as red as the old orange in hue but far darker, so the sun does
  // not lift it to orange or pink) and, #1785, six tiles that no longer read as red from the air: brown, greyed by soot,
  // mossy, and the dark engobed tile. Red is one option among several.
  clayRed: tone('clay', '#4e2b20'),
  clayWarm: tone('clay', '#553426'),
  clayNew: tone('clay', '#583424'),
  clayDark: tone('clay', '#3a2c27'),
  clayBrown: tone('clay', '#3f322c'),
  clayUmber: tone('clay', '#4a3c33'),
  clayGrey: tone('clay', '#474039'),
  clayMoss: tone('clay', '#423d31'),
  clayAnthracite: tone('clay', '#35312f'),
  // fibre cement (Eternit) and slate
  eternit: tone('eternit', '#4c4d4c'),
  eternitDark: tone('eternit', '#52514e'),
  eternitWarm: tone('eternit', '#575149'),
  slate: tone('eternit', '#514f4b'),
  // sheet metal (zinc, tin) and patinated copper
  sheet: tone('sheet', '#5c5f60'),
  copper: tone('copper', '#4f7565'),
  copperDark: tone('copper', '#42645a'),
  // flat roofs: gravel, extensive greening, bitumen. The gravel is a near neutral grey (#1785): a warm one turns red-brown
  // in the evening light.
  gravel: tone('gravel', '#56554f'),
  gravelLight: tone('gravel', '#666560'),
  gravelDark: tone('gravel', '#494845'),
  green: tone('green', '#434d36'),
  greenDry: tone('green', '#524f3b'),
  bitumen: tone('bitumen', '#2c2d2f'),
  bitumenWarm: tone('bitumen', '#343230')
};

/** The kinds that read as grey from the air. */
export const GREY_KINDS = new Set(['eternit', 'sheet']);

// [tone, weight] per year band; the weights of a list need not add up to anything in particular
const PITCHED = {
  old: [['clayDark', 16], ['clayBrown', 16], ['clayRed', 15], ['clayUmber', 12], ['clayGrey', 12], ['clayWarm', 10], ['clayMoss', 8], ['clayAnthracite', 5], ['slate', 3], ['eternitWarm', 2], ['sheet', 1]],
  early: [['clayRed', 14], ['clayDark', 14], ['clayBrown', 14], ['clayWarm', 12], ['clayUmber', 10], ['clayGrey', 10], ['clayAnthracite', 6], ['clayMoss', 5], ['eternitWarm', 5], ['eternit', 4], ['slate', 4], ['sheet', 2]],
  postwar: [['clayNew', 9], ['clayBrown', 9], ['clayUmber', 8], ['clayRed', 7], ['clayGrey', 7], ['clayAnthracite', 7], ['clayWarm', 5], ['eternit', 18], ['eternitDark', 12], ['eternitWarm', 10], ['sheet', 8]],
  recent: [['clayNew', 9], ['clayAnthracite', 9], ['clayUmber', 7], ['clayBrown', 7], ['clayGrey', 6], ['clayRed', 5], ['eternit', 17], ['eternitDark', 15], ['eternitWarm', 8], ['sheet', 17]]
};
// A roof the page draws flat is never tile-coloured (#1785): gravel, sheet metal, bitumen or greened, in every year band. A flat
// roof from before 1950 is often a pitched one whose shape the data does not know, but a red flat roof reads wrong from the air.
const FLAT = {
  old: [['gravel', 24], ['gravelDark', 14], ['gravelLight', 12], ['sheet', 20], ['bitumen', 12], ['bitumenWarm', 6], ['green', 7], ['greenDry', 5]],
  postwar: [['gravel', 26], ['gravelLight', 16], ['gravelDark', 14], ['bitumen', 14], ['bitumenWarm', 6], ['green', 10], ['greenDry', 6], ['sheet', 8]],
  recent: [['gravel', 22], ['gravelLight', 14], ['gravelDark', 10], ['green', 20], ['greenDry', 12], ['bitumen', 10], ['sheet', 12]]
};
PITCHED.unknown = PITCHED.early;
FLAT.early = FLAT.old;
FLAT.unknown = FLAT.old;
const COPPER = [['copper', 3], ['copperDark', 2]];

const CHURCH_GKLAS = 1272;                                             // GWR: buildings for worship
const PUBLIC_GKLAS = new Set([1261, 1262, 1263, 1264, 1265, 1274]);    // culture, museums, schools, hospitals, sport, other
const COPPER_SHARE = { church: 0.35, public: 0.1 };
// how much of a roof the slow patches of soot and moss may take, [least, most] per kind
const WEATHER = { clay: [0.2, 0.6], eternit: [0.1, 0.35], sheet: [0.05, 0.2], copper: [0.1, 0.3], gravel: [0.1, 0.3], green: [0.35, 0.75], bitumen: [0.05, 0.2] };
const OLD_CLAY_WEATHER = 0.15;     // roofs from before 1900 carry this much more
const LIGHTNESS_SWING = 0.1;       // a building's roof is up to this much lighter or darker than its tone
const WARMTH_SWING = 0.035;        // and this much warmer or cooler
const OSM_SATURATION = 0.45;       // a mapped roof colour is taken, but no brighter or louder than a weathered roof
const OSM_VALUE = [0.15, 0.42];

/** GWR year of construction -> 'old' (before 1900), 'early' (to 1949), 'postwar' (to 1979), 'recent', or 'unknown'. */
export function yearBand(year) {
  if (!Number.isFinite(year)) return 'unknown';
  if (year < 1900) return 'old';
  if (year < 1950) return 'early';
  return year < 1980 ? 'postwar' : 'recent';
}

/** A pitched roof in reality (the page draws a hipped one flat, but it is tiled all the same). */
export const isPitched = (building) => building.roof !== 'flat';

/** A number in [0, 1) from a building id; `salt` gives independent draws for the same building. */
function hash01(id, salt) {
  let h = ((Number(id) % 4294967296) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pick(weighted, draw) {
  const total = weighted.reduce((sum, [, weight]) => sum + weight, 0);
  let left = draw * total;
  for (const [name, weight] of weighted) {
    left -= weight;
    if (left < 0) return name;
  }
  return weighted[weighted.length - 1][0];
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const between = ([low, high], draw) => low + (high - low) * draw;

function copperShare(row) {
  if (row?.gklas === CHURCH_GKLAS) return COPPER_SHARE.church;
  return PUBLIC_GKLAS.has(row?.gklas) && row.year < 1950 ? COPPER_SHARE.public : 0;
}

function toneFor(building, row) {
  const band = yearBand(row?.year);
  if (!isPitched(building)) return pick(FLAT[band], hash01(building.id, 1));
  if (hash01(building.id, 2) < copperShare(row)) return pick(COPPER, hash01(building.id, 1));
  return pick(PITCHED[band], hash01(building.id, 1));
}

/** The tone's colour as this building wears it: a little lighter or darker, a little warmer or cooler. */
function worn(rgb, id) {
  const light = 1 + (hash01(id, 3) * 2 - 1) * LIGHTNESS_SWING;
  const warm = (hash01(id, 4) * 2 - 1) * WARMTH_SWING;
  return [clamp(rgb[0] * light * (1 + warm), 0, 1), clamp(rgb[1] * light, 0, 1), clamp(rgb[2] * light * (1 - warm), 0, 1)];
}

const isHex = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

/** How much of the photo colour a roof keeps (#1630): the scene's light lifts it by a bit under a factor of two; the bake adds chroma, see `roof_photo.CHROMA_BOOST`. */
export const PHOTO_GAIN = 0.6;
/** The family a flat roof's measured material (`pm`) belongs to. */
export const PHOTO_KIND = { green: 'green', gravel: 'gravel', tiles: 'clay', metal: 'sheet' };
const PHOTO_WEATHER = 0.5;         // the photo already shows the soot and the moss: the material only adds its grain

/** The family a measured or mapped roof colour belongs to, by how grey, dark, green or blue it is. */
function colourKind(rgb, pitched) {
  const [r, g, b] = rgb;
  const high = Math.max(r, g, b);
  if (high - Math.min(r, g, b) < 0.15 * high) {
    if (high < 0.3) return 'bitumen';
    return pitched ? 'eternit' : 'gravel';
  }
  if (g === high) return pitched ? 'copper' : 'green';
  return b === high ? 'sheet' : 'clay';
}

/** An OSM roof colour, pulled into the range of a weathered roof: its hue stays, loudness and brightness are capped. */
function tamed(rgb) {
  const high = Math.max(...rgb);
  if (high === 0) return rgb.map(() => OSM_VALUE[0]);
  const value = clamp(high, ...OSM_VALUE);
  const saturation = (high - Math.min(...rgb)) / high;
  const keep = saturation > OSM_SATURATION ? OSM_SATURATION / saturation : 1;
  return rgb.map((channel) => (1 - (1 - channel / high) * keep) * value);
}

/** The roof as the aerial bake measured it (#1630): the photo colour damped, the material class as its family. */
function photoStyle(building, pitched) {
  const rgb = hex(building.pc);
  const kind = PHOTO_KIND[building.pm] ?? colourKind(rgb, pitched);
  return { kind, tone: 'photo', base: rgb.map((channel) => clamp(channel * PHOTO_GAIN, 0, 1)), weather: WEATHER[kind][0] * PHOTO_WEATHER };
}

/**
 * The roof of one building: `{ kind, tone, base, weather }`. `building` is a world.json building ({ id, roof, pc?, pm?, rc? }),
 * `row` its GWR row ({ year, gkat, gklas }) or undefined. `kind` is the family (clay, eternit, sheet, copper, gravel, green,
 * bitumen), `tone` the palette entry of ROOF_TONES it was drawn from ('photo' for the colour the aerial bake measured, 'osm'
 * for a mapped one), `base` its sRGB colour 0..1 and `weather` (0..1) how much of the roof the patches of soot and moss take.
 * The photo comes first, then the OSM colour, then the palette.
 */
export function roofStyle(building, row) {
  const pitched = isPitched(building);
  if (isHex(building.pc)) return photoStyle(building, pitched);
  const mapped = isHex(building.rc) ? hex(building.rc) : null;
  const name = mapped ? 'osm' : toneFor(building, row);
  const kind = mapped ? colourKind(mapped, pitched) : ROOF_TONES[name].kind;
  const aged = kind === 'clay' && yearBand(row?.year) === 'old' ? OLD_CLAY_WEATHER : 0;
  return {
    kind,
    tone: name,
    base: mapped ? tamed(mapped) : worn(ROOF_TONES[name].rgb, building.id),
    weather: clamp(between(WEATHER[kind], hash01(building.id, 5)) + aged, 0, 1)
  };
}
