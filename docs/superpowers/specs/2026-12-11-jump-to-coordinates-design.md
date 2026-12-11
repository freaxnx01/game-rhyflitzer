# Jump to coordinates from a Google Maps URL (#1314) — design

## Intent

Tester feedback: a player who finds a spot in Google Maps wants to go there in the game. Pasting the
Google Maps URL (or plain coordinates) into the J dialog should jump the car there. Today the game
parses no WGS84 input at all; J only searches landmark names.

## Goals

- The J search field (`#jumpq`, `game.js:9262`) accepts:
  - a Google Maps URL — the target is the **last** `!3d<lat>!4d<lon>` pair (the dropped pin);
  - plain decimal `47.5458, 7.950813` (comma or whitespace between);
  - DMS `47°32'44.9"N 7°57'02.9"E` (also URL-encoded, as in the `/place/` segment).
- A parsed coordinate shows as the **only** row of the list: `Coordinates 47.545800, 7.950813`.
  Enter (or a click) jumps there — the car lands on the nearest jumpable road, exactly as a minimap click
  does (`placeFromMap` → `jumpTo`, `game.js:9602`, `game.js:5095`).
- Outside the loaded world the row says so (`… · outside this world`); Enter shows a toast and does
  **not** jump and does not close the dialog.
- Analytics (#1094): the jump reports `{ target: 'coords' }`, never the numbers.
- `de` and `en` strings.

## Non-goals

- No coordinate input in the O (drive) and I (navi) modes — J only.
- No other map providers' URL formats beyond what the generic decimal/DMS parse picks up.
- No change to how the landing spot is chosen (nearest jumpable road, like the minimap).

## Approaches

1. **Pure parser module + one synthetic row in the J list (chosen).** A new pure module `coordjump.js`
   (parse text → `{lat, lon}`, WGS84 → game x/z, inside-world test), unit-tested with `node --test`;
   `jumpRows()` returns a single coordinate row when the query parses. Fits the existing pattern
   (`jumptargets.js` for #1313 is the same shape: pure module, list rows, `entryKind`).
2. A separate "Go to coordinates" dialog/key. Rejected: a new surface and key for something the issue
   explicitly wants in J.
3. Parse inside `game.js` inline. Rejected: untestable without a browser; game.js is already 10k lines.

## Design

### `coordjump.js` (new, pure, no DOM)

- `parseCoords(text)` → `{ lat, lon } | null`
  1. Decode: `+` → space, then `decodeURIComponent` (guarded with try/catch; on a malformed escape use the
     raw text).
  2. If any `!3d(-?\d+(\.\d+)?)!4d(-?\d+(\.\d+)?)` pairs exist → the **last** pair.
  3. Else a DMS pair: `D°M'S"[NS]` then `D°M'S"[EW]` (accepts `′ ″` too, optional spaces, seconds may be
     decimal). S/W negate.
  4. Else `@lat,lon` (a URL with only a viewport, no pin) → the viewport centre (fallback).
  5. Else a plain decimal pair: the whole trimmed text matches `^-?\d+(\.\d+)?\s*[,\s]\s*-?\d+(\.\d+)?$`.
  6. Reject `|lat| > 90` or `|lon| > 180` or non-finite → `null`.
  Order matters: the issue URL holds a viewport `@…`, a search-result `!3d…!4d…` and the pin as the last
  `!3d…!4d…`; step 2 picks the pin.
- `coordsToGame(origin, lat, lon)` → `{ x, z }` via `wgsToLv95` from `editor/geo.js` (reused, pure, no
  imports) and the frame rule in `debug.js:10-13`: `x = E - origin.E`, `z = origin.N - N`. Returns `null`
  without a numeric origin.
- `insideBbox(bbox, lat, lon)` → boolean; `bbox` is the world's WGS84 `[lonMin, latMin, lonMax, latMax]`
  (`L.bbox`, `game.js:148`; `data/world_hochrhein.json` has `[7.905, 47.5, 8.03, 47.572]`).
- `coordLabel(lat, lon)` → `'47.545800, 7.950813'` (6 decimals, ~0.1 m, like `debug.js` `positionLines`).

### `game.js`

- `jumpRows()`: in `'jump'` mode, if `parseCoords(JUMP.q)` returns a point, return exactly one row
  `{ n: tr('coordsRow', coordLabel(...)), g: null | tr('coordsOutside'), coords: true, x, z, outside }`.
  Without `L`/`L.origin`/`L.bbox` the row is marked outside (no world to jump into).
- `pickJump`: a `coords` row → if `outside` toast `tr('coordsOutsideToast')` and return (dialog stays open);
  else `jumpTo({ n: <row name>, x, z, kind: 'coords' })`. `jumpTo` passes `entryKind(p)` → `'coords'`
  (`jumptargets.js:24`; the row name does not parse as an address because of the comma).
- Render: the row renders like any other (escaped `n`, `g` in the side span).

### `analytics.js`

- `jumpData(name, kind)`: `kind === 'coords'` → `{ target: 'coords' }` (beside the `'address'` rule,
  `analytics.js:64`).

### `strings.js` (en / de)

- `coordsRow`: `Coordinates ${s}` / `Koordinaten ${s}`
- `coordsOutside`: `outside this world` / `ausserhalb dieser Welt`
- `coordsOutsideToast`: `These coordinates are outside this world` /
  `Diese Koordinaten liegen ausserhalb dieser Welt`
- `jumpSearch` (placeholder/aria): `Search landmarks or paste coordinates` /
  `Wahrzeichen suchen oder Koordinaten einfügen`

## Constraints

- Buildless; ES module import from `game.js`, no new packages.
- Delivery mode: `placeOnRoad` already refuses (`game.js:5093`) — no extra rule.
- Unit tests in `tests/coordjump.test.mjs`; one Playwright test in `tests/test_jump.py` (foreground).

## Left to the builder

- Exact regex shapes, as long as the unit tests below pass.
- Where in `strings.js` the keys sit (beside `jumpSearch` in each language block).
