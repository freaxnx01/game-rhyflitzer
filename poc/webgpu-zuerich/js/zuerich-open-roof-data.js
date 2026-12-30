// PoC Zürich (#2853): the free-standing roofs of the frame (data/open-roofs.json, tools/open-roofs.mjs), loaded once with
// the module and handed out per tile. The file is asked for by the page alone: in node (the tests) there are no roofs. A
// missing or broken file, or `?roofs=0`, leaves the page without them.
const EMPTY = Object.freeze([]);

async function loadTiles() {
  if (typeof document === 'undefined') return {};
  if (new URLSearchParams(location.search).get('roofs') === '0') return {};
  try {
    const response = await fetch(new URL('../data/open-roofs.json', import.meta.url));
    return response.ok ? (await response.json()).tiles ?? {} : {};
  } catch (error) {
    console.warn('Zürich: the free-standing roofs failed to load; the page goes without them.', error);
    return {};
  }
}

const tiles = await loadTiles();

/** The roofs homed on tile `id` (rows `{ id, k, h, s?, r, o?, p? }`), an empty list for a tile without any. */
export const openRoofsOfTile = (id) => tiles[id] ?? EMPTY;
