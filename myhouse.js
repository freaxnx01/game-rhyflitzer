// #1340: "my house" -- the facade, shutter, window-frame and garage-door colours of one building, picked in the
// editor's done card and carried in the world link as my=<id>.<facade>.<shutters>.<frames>.<garage>. Shared by the
// editor and the game, the #1313 jumptargets.js pattern: pure, no DOM, no three.js, node-tested.
// Nothing here ever reaches the build service: the colours live in the link and in this device's localStorage.

export const MY_PARTS = ['facade', 'shutters', 'frames', 'garage'];

const ID_RE = /^-?\d{1,15}$/;
const HEX_RE = /^#?[0-9a-fA-F]{6}$/;

const hex = (v) => (typeof v === 'string' && HEX_RE.test(v.trim()) ? v.trim().replace('#', '').toLowerCase() : null);

// '<id>.<facade>.<shutters>.<frames>.<garage>', each colour 6 lower-case hex without '#' or '-' when unset.
// '' when the house has no colour at all: then nothing rides in the link.
export function encodeMyHouse(house) {
  if (!house) return '';
  const colours = MY_PARTS.map((part) => hex(house.colours && house.colours[part]));
  if (!colours.some(Boolean)) return '';
  return [String(house.id), ...colours.map((c) => c || '-')].join('.');
}

// the strict reverse: an id of at most 15 digits, exactly four colour fields, at least one of them set.
// Anything else (markup, a short hex, too few or too many fields) -> null, so a hand-edited link is simply ignored.
export function decodeMyHouse(str) {
  const parts = String(str ?? '').split('.');
  if (parts.length !== MY_PARTS.length + 1 || !ID_RE.test(parts[0])) return null;
  const colours = {};
  let any = false;
  for (let i = 0; i < MY_PARTS.length; i++) {
    const raw = parts[i + 1];
    if (raw === '-') { colours[MY_PARTS[i]] = null; continue; }
    const c = hex(raw);
    if (!c || raw.startsWith('#')) return null;   // the link carries bare hex; '#' would have to be escaped
    colours[MY_PARTS[i]] = `#${c}`; any = true;
  }
  return any ? { id: parts[0], colours } : null;
}

export const myHouseKey = (worldId) => `mm.my.${worldId}`;

// the house of a world: the link's my= (saved for the next visit), else what this device saved for the world.
// Untrusted input: always decodeMyHouse, and only a decoded house is ever written back. Never throws.
export function loadMyHouse(search, storage, worldId) {
  try {
    const fromLink = new URLSearchParams(search).get('my');
    if (fromLink !== null) {
      const house = decodeMyHouse(fromLink);
      if (house) try { storage.setItem(myHouseKey(worldId), encodeMyHouse(house)); } catch (e) { /* a blocked store only loses the next-visit memory */ }
      return house;
    }
    return decodeMyHouse(storage.getItem(myHouseKey(worldId)));
  } catch (e) { return null; }
}

// marks the player's building in a world's building list: the facade colour as b.fc (the #1316 colour tag, which both
// draw paths already honour) and the other three as b.own. Returns the building, or null when this world has no such id.
export function applyMyHouse(buildings, house) {
  if (!house || !Array.isArray(buildings)) return null;
  const b = buildings.find((x) => String(x.id) === house.id);
  if (!b) return null;
  if (house.colours.facade) b.fc = house.colours.facade;
  b.own = { shutters: house.colours.shutters, frames: house.colours.frames, garage: house.colours.garage };
  return b;
}

export const GARAGE = { w: 2.4, h: 2.1 };   // m, the garage door game.js draws; #2349: houseplate.js keeps the number off it
// the window column the garage door goes in: right of the front door, else left of it, else none (a face with one column)
export function garageColumn(columns, doorColumn) {
  if (doorColumn + 1 < columns) return doorColumn + 1;
  return doorColumn - 1 >= 0 ? doorColumn - 1 : null;
}

// the mean of the in-bounds pixels of the 5 x 5 box at (x, y) of an RGBA ImageData.data -- the photo eyedropper
export function averageColour(data, width, height, x, y) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const px = x + dx, py = y + dy;
    if (px < 0 || py < 0 || px >= width || py >= height) continue;
    const i = (py * width + px) * 4;
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
  }
  if (!n) return '#000000';
  return `#${[r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}`;
}
