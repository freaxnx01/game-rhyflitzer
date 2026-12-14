// #1340: "my house" -- the colours of one building (facade, shutters, window frames, garage door), shared by the
// editor and the game like #1313's jumptargets.js. Pure: no DOM, no three.js. The link format is
// <id>.<facade>.<shutters>.<frames>.<garage> -- the OSM id, then one 6-digit lower-case hex colour per part or '-'
// when unset, at least one colour set. The colours ride in the world link as my= and are remembered per world on
// the device (mm.my.<worldId>); they are never sent to the build service or Umami (#1094).
export const MY_PARTS = ['facade', 'shutters', 'frames', 'garage'];

const ID_RE = /^-?\d{1,15}$/;
const HEX_RE = /^[0-9a-f]{6}$/;

function colourField(value) {   // '#E8D8B0' -> 'e8d8b0', anything else (null, junk) -> '-'
  const hex = String(value ?? '').replace('#', '').toLowerCase();
  return HEX_RE.test(hex) ? hex : '-';
}

export function encodeMyHouse(house) {
  if (!house) return '';
  const fields = MY_PARTS.map((part) => colourField(house.colours && house.colours[part]));
  if (fields.every((f) => f === '-')) return '';
  return `${house.id}.${fields.join('.')}`;
}

export function decodeMyHouse(str) {
  const parts = String(str ?? '').split('.');
  if (parts.length !== 1 + MY_PARTS.length) return null;
  const id = parts[0];
  if (!ID_RE.test(id)) return null;
  const colours = {};
  for (let i = 0; i < MY_PARTS.length; i++) {
    const field = parts[i + 1];
    if (field === '-') { colours[MY_PARTS[i]] = null; continue; }
    if (!HEX_RE.test(field)) return null;
    colours[MY_PARTS[i]] = `#${field}`;
  }
  if (!MY_PARTS.some((part) => colours[part])) return null;   // no colour set: nothing to say
  return { id, colours };
}

export const myHouseKey = (id) => `mm.my.${id}`;

// the house of a world: the link's my= (saved for the next visit), else what this device saved for the world.
// Untrusted input: always decodeMyHouse. Never throws.
export function loadMyHouse(search, storage, id) {
  const key = myHouseKey(id);
  try {
    const fromLink = new URLSearchParams(search).get('my');
    if (fromLink !== null) {
      const house = decodeMyHouse(fromLink);
      if (house) try { storage.setItem(key, encodeMyHouse(house)); } catch (e) { /* a blocked store only loses the next-visit memory */ }
      return house;
    }
    return decodeMyHouse(storage.getItem(key));
  } catch (e) { return null; }
}

// sets b.fc (only when a facade colour is set -- an OSM colour tag stays) and b.own = { shutters, frames, garage }
// on the one building whose id matches; returns it, or null when the house names none here.
export function applyMyHouse(buildings, house) {
  if (!house || !Array.isArray(buildings)) return null;
  const b = buildings.find((x) => String(x.id) === house.id);
  if (!b) return null;
  if (house.colours.facade) b.fc = house.colours.facade;
  b.own = { shutters: house.colours.shutters ?? null, frames: house.colours.frames ?? null, garage: house.colours.garage ?? null };
  return b;
}

// the garage door's window column beside the front door: right of the door (j + 1) when the face has one, else
// left (j - 1), else none -- a one-column face has no room beside the door.
export function garageColumn(n, j) {
  if (j + 1 < n) return j + 1;
  return j - 1 >= 0 ? j - 1 : null;
}

// the mean colour of the in-bounds pixels of the 5 x 5 box at (x, y) of an RGBA ImageData.data -> '#rrggbb'.
export function averageColour(data, width, height, x, y) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = -2; dy <= 2; dy++) {
    const py = y + dy;
    if (py < 0 || py >= height) continue;
    for (let dx = -2; dx <= 2; dx++) {
      const px = x + dx;
      if (px < 0 || px >= width) continue;
      const i = (py * width + px) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    }
  }
  const hex = (v) => Math.round(v / (n || 1)).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}
