# Region editor: search for a place or postcode (#1312)

## Goal

A search box in the region editor (`editor/`). Typing a place name or a Swiss postcode (PLZ) lists matches; picking one moves the map there and centres the frame on it, keeping the frame's current size. Navigation only: not #733 (OSM draft world), not the in-game J search (#221).

## Data source (probed 2026-12-03)

swisstopo SearchServer, called straight from the page (CORS works, `editor/api.js` already calls api3.geo.admin.ch):

`https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=<q>&type=locations&origins=zipcode,gg25,gazetteer&sr=2056&limit=8&lang=<de|en>`

Observed response shape (`Sisseln`, `4334`, `Basel`):

- `results[].attrs` carries `label`, `origin` (`zipcode` | `gg25` | `gazetteer`), `x`, `y`.
- **With `sr=2056`, `x` is the northing and `y` the easting** (Sisseln: x 1266924, y 2641072). The names are swapped against the usual E/N order. `parseSearch` maps `y` to E and `x` to N and validates the pair against the LV95 range of Switzerland.
- `label` contains HTML (`<b>`, `<i>`) and sometimes a newline. It is stripped to plain text and rendered with `textContent`, never `innerHTML`.
- Without `origins`, "4334" also returns cadastral parcels and "Basel" returns bus stops; the `origins` filter removes them. Gazetteer still returns motorway exits and the like; accepted, ranked by swisstopo.

## Behaviour

- Form at the top of the page (inside `#top`), above the map, so it is visible in the desktop and the phone layout. A combobox: input plus a results listbox below it.
- Input of at least 2 characters (a 4-digit PLZ qualifies) fires a request after a 300 ms debounce. A newer request supersedes an older one (sequence number plus `AbortController`); a stale answer is dropped.
- States: idle (list hidden), loading (nothing shown, no spinner), results, "No place found" (empty list), "Search is not available right now" (network error, non-2xx, unparseable JSON). All texts in `editor/strings.js`, de and en.
- Keyboard: Arrow Down/Up move the active option (`aria-activedescendant`), Enter picks the active option (or the first one when none is active), Escape closes the list. Mouse/touch: click an option. After picking, the input shows the chosen label and the list closes.
- Picking: `rectAround(point, currentRect)` gives a frame centred on the point, same size, snapped to the 250 m grid (new pure helper in `geo.js`). It goes through the existing `commit(rect)` in `editor.js` (which calls `frame.setRect`), then `map.fitBounds` on the frame polygon with the same padding the page uses for `?bbox=`. `frame.js` is not changed.
- Limits: the size stays within 1 x 1 to 4 x 4 km because it is the current size. The Switzerland-only rule is unchanged: if the centred frame reaches outside the outline (a border village) the existing "must lie inside Switzerland" message shows and Build stays disabled. The search does not nudge the frame inward.
- Only usable while the page is in the `edit` state; disabled during verifying/submitting/queued/building/done/failed (the frame must not move under a running build).

## Analytics and privacy

One Umami event `editor-search` on a pick, with `{ origin }` only (`zipcode`, `gg25` or `gazetteer`). Never the typed text, never the label, never coordinates. The typed text goes to swisstopo, like the map tiles and the Gemeinde lookup already do.

## Tests

- Node: `searchUrl`, `parseSearch` (swapped x/y, HTML strip, dedupe, out-of-range dropped, garbage), `rectAround` (size kept, grid snapped), strings parity.
- Playwright (`tests/test_editor_search.py`): network stubbed with `page.route` for SearchServer; no live swisstopo.
