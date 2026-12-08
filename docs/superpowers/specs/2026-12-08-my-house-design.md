# "My house": facade, shutters, window frames and garage door of one building (#1340)

## Intent

A player who generates a colleague's Gemeinde in the region editor hands them the link, and the colleague drives
to their own house first. Shape and roof come from swisstopo/OSM, the ground and roof colour from SWISSIMAGE (#1338),
but the **facade** cannot come from data (no open oblique imagery). So the person who builds the world picks the
house in the editor and colours it: facade, shutters, window frames, garage door, optionally with an eyedropper on a
phone photo. The choice rides along with the world link and is remembered on the device, so the house looks like
theirs every time.

## Goals

- On the editor's done card, a **My house** section: load the world's building outlines onto the map, click one,
  set up to four colours (facade, shutters, window frames, garage door), each optional.
- Optional **photo eyedropper**: pick a local image, click on it, the 5 × 5 px average fills the active colour field.
  The photo never leaves the device and is not stored.
- The Drive and Share links carry the choice as `my=`; the game applies it to that building in the generated world
  and remembers it per world on the device (`localStorage mm.my.<worldId>`), exactly like the jump targets (#1313).
- In the game the house shows: the facade colour on its walls, coloured frames and shutters around every window,
  and a garage door beside the front door when a garage colour is set.

## Non-goals

- No change to the build service, the `MMW1` world.json or the `MMR1` world zip: worlds are shared by frame
  (`S.exists`, `editor/editor.js:146`), so one person's colours must not land in everyone's world.
- No roof colour (that is #1338's SWISSIMAGE sample), no garden/bushes, no facade photo texture.
- No more than one house per world link.
- Bundled worlds (Hochrhein, Ehrendingen without `?world=`) are untouched.

## Anti-goals

- The seeded world shifting: every other building must keep its exact colours (the `rr()`/`rnd()` sequence).
- The photo or the colours leaking: nothing goes to the build service or Umami.
- A broken world from a bad link: an invalid `my=` is ignored silently.

## Constraints found in the repo

- `#1313` is the template: `jumptargets.js` is a pure module shared by editor and game; `editor/api.js:23-26` adds
  `jt=` to `shareUrl`/`driveUrl`; `game.js:4813` reads it with `loadTargets(location.search, localStorage, WORLD_ID)`
  (link wins and is saved, else the device's copy).
- A building is `{id, h, roof, palette, rect, ring, st?, fc?, rc?}` (`pipeline/world_buildings.py:197`); `id` is the
  OSM id. `ring`/`rect` are game coordinates: `x = E - origin.E`, `z = origin.N - N` (`pipeline/osm.py:168`).
- `b.fc` already overrides the wall colour on both paths (`game.js:1541`, `game.js:1561`, #1316) and makes
  `facadeType` return `null` (`facadetiles.js:22`), so a coloured house leaves the photo-tile path.
- The window look is the canvas `TEX.facade` / `TEX.facadeDoor` (`game.js:239-240`): light surround `#e8e4da` = the
  **window frame**, dark glass, panes, sill. It has **no shutters** and there is **no garage door** anywhere.
- `noise()` (`game.js:226`) draws with `rr()`: painting an extra texture with it would shift the seeded world.
  `TEX.concrete` (`game.js`, #426) shows the local-LCG pattern to use instead.
- Pitched houses draw their walls in `gableHouseWalls` (`game.js:1474`): role `wall` (window tiles), one door
  column `j` on the street face `k`, plain `plaster` elsewhere. Flat houses use `extrudeFootprint(..., 'wall' | 'hall' | 'hallBand', ...)`.
- Materials come from `STYLES[*].mat(role)` (`game.js:3786`, `game.js:3791`). In the smooth style `wall` is a flat
  colour without vertex colours, so `fc` and the windows do not show there today.
- The editor's done card has `world.json` at `fileUrl(id, 'world.json')` (used by `downloadWorld`, `editor/editor.js:226`).
  Playwright reaches the done card with the `Api` stub of `tests/test_editor.py`; the game test fixture is
  `make_world` in `tests/test_world.py` (Ehrendingen data, `data/world_ehrendingen.json`).

## Approaches considered

1. **Link parameter + device memory, applied by the game at world build (chosen).** Same shape as #1313. No service,
   world format or zip change; works for every world already built; private by construction.
2. **Write the colours into the server world.** One world per frame is shared by everyone who builds that frame, and
   it needs a new service endpoint (a public interface change). Rejected.
3. **Pick and colour the house inside the game** (drive there, press a key). Matches "I am in front of it" well, but
   the issue asks for the editor, where the person preparing the world for a colleague works. A later issue can add it
   on top of the same `my=` format.

## Design

### A. `myhouse.js` (pure, shared, `node --test`)

- `MY_PARTS = ['facade', 'shutters', 'frames', 'garage']`.
- `encodeMyHouse({ id, colours })` → `"<id>.<facade>.<shutters>.<frames>.<garage>"`, each colour 6 lower-case hex
  without `#`, or `-` when unset. Returns `''` when no colour is set.
- `decodeMyHouse(str)` → `{ id, colours: { facade: '#rrggbb' | null, ... } }` or `null`. Strict: `id` is
  `-?\d{1,15}`, exactly four colour fields, at least one set. Anything else → `null`.
- `myHouseKey(worldId)` → `mm.my.<worldId>`; `loadMyHouse(search, storage, worldId)` (link wins and is saved,
  else storage; never throws) — the `loadTargets` pattern.
- `applyMyHouse(buildings, house)` → the matched building or `null`; on a match sets `b.fc` (when facade set) and
  `b.own = { shutters, frames, garage }` (colours or `null`). Called once, before the buildings are drawn.
- `garageColumn(n, j)` → `j + 1` if `< n`, else `j - 1` if `>= 0`, else `null` (the garage door column).
- `averageColour(data, width, height, x, y)` → `#rrggbb`: mean of the in-bounds pixels of the 5 × 5 box at (x, y)
  of an RGBA `ImageData.data`.

### B. Editor (`editor/`)

- `api.js`: `shareUrl(id, targets, house)` / `driveUrl(id, targets, house)` add `&my=<encodeMyHouse(house)>` when it
  is non-empty (after `jt=`).
- `geo.js`: `ringToLatLngs(ring, origin)` → `[[lat, lng], ...]` via `lv95ToWgs(origin.E + x, origin.N - z)`.
- Done card (`index.html` `#result`): a `#myhouse` block with a **Pick my house** button (`#mhload`). It fetches
  `world.json`, draws every building ring as a thin Leaflet polygon on an `L.canvas()` renderer, and zooms to the
  frame. Click → that building is selected (highlighted, `#mhname` shows the street + number if `st`/address exist,
  else "Building selected"). If the world has no buildings or no `origin`, the block says so.
- Four rows, one per part: a checkbox "set" + `<input type="color">`. The facade input starts at the building's
  `fc` if it has one (OSM `building:colour`, #1316), else `#efe4cf`; shutters `#5a6b4a`, frames `#ffffff`, garage
  `#8a8f96`. Only checked rows count.
- **Photo eyedropper**: `<input type="file" accept="image/*">` → drawn scaled into a `<canvas>` (max 480 px wide);
  the row last focused is the target; a click calls `averageColour` and sets that colour (and ticks its checkbox).
  No upload, no storage, the object URL is revoked.
- Drive and Share update on every change. **Clear** (`#mhclear`) drops the selection. No Umami event carries the id
  or colours (same rule as #1094).
- `strings.js`: en/de for every new text.

### C. Game (`game.js`, `facadetiles.js`)

- At world build, only when `REGION.generated`: `MY_HOUSE = loadMyHouse(location.search, storage, WORLD_ID)`,
  then `applyMyHouse(L.buildings, MY_HOUSE)` right before the building loop (`game.js:2816`). No `rr()`/`rnd()` call is added or
  removed; the palette draws for the own house still happen and are then overridden.
- `facadeType` returns `null` for `b.own` too (own house always takes the canvas path).
- `paintFacade(g, w, h, { frame, shutter, door }, lr)`: the `TEX.facade` / `TEX.facadeDoor` drawing with the frame
  colour as the window surround and, when `shutter` is set, a 14 px shutter leaf left and right of each window
  (slats as 3 px darker lines). Noise from a local LCG (seed 1340), never `rr()`. `TEX.facade`/`facadeDoor` stay as
  they are.
- `OWN_TEX = { wall, wallDoor, garage }`, built only when an own house was matched. Roles `ownWall`, `ownDoor`,
  `ownGarage` in both `STYLES.mat` (texture map + vertex colours in both styles, so the house also shows in smooth).
  `depthOffsetFor` treats them like `wall`.
- `gableHouseWalls`: for the own house the window role is `ownWall`, the door role `ownDoor`. When `own.garage` is
  set, a garage door plane (2.4 m × 2.1 m, `ownGarage`, sectional-panel texture tinted with the colour) is placed on
  the street face `k`, ground floor, centred in column `j + 1`, else `j - 1`; if neither exists the garage is
  skipped (`__mm.myHouse().garage === 'skipped'`). The plain-plaster column behind it stays.
- Flat own houses (`extrudeFootprint` path, `wall` role only): `ownWall` instead of `wall`; no garage door.
- Debug hook `window.__mm.myHouse()` → `{ id, found, fc, roles: [...], garage: 'placed' | 'skipped' | null, seedAfter }`,
  `seedAfter` = the world seed right after the building loop (`game.js:2816`), the proof that no draw moved.

### D. Docs

`CHANGELOG.md` entry (player-facing, timestamped, de/en not needed there). README section on the editor gets one
line about **My house** and the privacy rule (photo stays on the device).

## Left to the builder

- Exact shutter/slat pixel layout and the garage door panel texture, as long as they read at 20 m from the car.
- Whether the done-card polygons use one `L.geoJSON` or many `L.polygon`s (both on the canvas renderer).

## Acceptance criteria

- `myhouse.js` round-trips encode/decode, rejects malformed `my=`, and `loadMyHouse` prefers the link and saves it.
- `shareUrl`/`driveUrl` carry `my=` only when a colour is set.
- On the editor done card, **Pick my house** draws the buildings from `world.json`; clicking one and setting a
  facade colour puts a valid `my=` into the Drive and Share links; Clear removes it; the photo eyedropper sets the
  active colour; no request carries the photo and Umami gets neither id nor colour.
- In a generated world opened with `my=`, `__mm.myHouse()` reports `found: true`, the building's `fc` equals the
  facade colour, `ownWall` is among its roles, and a garage colour yields `garage: 'placed'` or `'skipped'`.
- Every other building keeps its colours: `__mm.myHouse().seedAfter` is identical with and without `my=`.
- A malformed `my=` loads the world normally with no console error, `__mm.myHouse().found === false`.
- en/de strings for every new editor text.
