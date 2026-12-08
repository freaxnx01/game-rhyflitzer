// #1504: the per-building facade values read from the Limmatquai photos (data/facade-params.json) -- pure, no three.js,
// no DOM. Unit-tested with `node --test tests/*.test.mjs`. A missing file or a bad entry never throws: that building
// simply stays procedural.
export const SHAPE_CODE = { rect: 0, arch: 1, band: 2 };
export const GROUND_CODE = { shop: 0, arcade: 1, plain: 2 };
const WINDOW_W = [0.15, 0.95];
const WINDOW_H = [0.15, 0.8];

const clamp = (value, [low, high]) => Math.min(high, Math.max(low, value));
const toLinear = (channel) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** '#rrggbb' (sRGB) to linear [r, g, b] in 0..1; null for anything else. */
export function hexToLinear(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  return [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16)));
}

function parseEntry(raw) {
  if (!raw || typeof raw !== 'object' || !raw.window || typeof raw.window !== 'object') return null;
  const plaster = hexToLinear(raw.plaster);
  const frame = hexToLinear(raw.frame);
  const shutters = raw.shutters === null || raw.shutters === undefined ? null : hexToLinear(raw.shutters);
  const bays = Math.round(Number(raw.bays));
  const w = Number(raw.window.w);
  const h = Number(raw.window.h);
  if (!plaster || !frame || !Number.isFinite(bays) || bays < 1 || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (raw.shutters !== null && raw.shutters !== undefined && !shutters) return null;
  if (!Object.hasOwn(GROUND_CODE, raw.ground)) return null;
  const shape = Object.hasOwn(SHAPE_CODE, raw.window.shape) ? raw.window.shape : 'rect';
  return {
    plaster, frame, shutters, bays, w: clamp(w, WINDOW_W), h: clamp(h, WINDOW_H), shape,
    cornice: raw.cornice === true, balcony: raw.balcony === true, ground: raw.ground
  };
}

/** The parsed `facade-params.json` as a Map of building id (string) to look; bad or missing input gives fewer or no entries. */
export function parseFacadeParams(json) {
  const parsed = new Map();
  const rows = json?.buildings;
  if (!rows || typeof rows !== 'object' || Array.isArray(rows)) return parsed;
  for (const [id, raw] of Object.entries(rows)) {
    const look = parseEntry(raw);
    if (look) parsed.set(id, look);
  }
  return parsed;
}

/** Whole bays of about `bayWidth` on a wall of `wallLength`; a wall shorter than half a bay is plain. */
export function fitBaysTo(wallLength, bayWidth) {
  if (!Number.isFinite(wallLength) || !Number.isFinite(bayWidth) || wallLength <= 0 || bayWidth <= 0) return { bays: 0, bayWidth: 0 };
  const bays = Math.round(wallLength / bayWidth);
  return bays > 0 ? { bays, bayWidth: wallLength / bays } : { bays: 0, bayWidth: 0 };
}

export const MIN_DERIVED_BAY = 1.5;   // m: a window axis with its piers

/**
 * #1572: the bays of a street wall `length` metres long whose photo showed `bays` window axes: the photo's count, but no bay under
 * MIN_DERIVED_BAY (the footprint's street edge can be a short piece of the photographed front), and at least one.
 */
export function streetBays(bays, length) {
  return Math.max(1, Math.min(bays, Math.floor(length / MIN_DERIVED_BAY)));
}

const MODE_ORDER = ['photo', 'derived', 'procedural'];

/** `mode` itself when it is a facade mode with houses (`counts` = houses per mode), else 'procedural'. */
export function usableFacadeMode(mode, counts) {
  return mode === 'photo' || mode === 'derived' ? (counts[mode] > 0 ? mode : 'procedural') : 'procedural';
}

/** The mode after `mode` on the F key: Foto, Abgeleitet, Prozedural, skipping a mode that has no houses. */
export function nextFacadeMode(mode, counts) {
  const at = MODE_ORDER.indexOf(mode);
  for (let step = 1; step <= MODE_ORDER.length; step++) {
    const candidate = MODE_ORDER[(at + step) % MODE_ORDER.length];
    if (usableFacadeMode(candidate, counts) === candidate) return candidate;
  }
  return 'procedural';
}
