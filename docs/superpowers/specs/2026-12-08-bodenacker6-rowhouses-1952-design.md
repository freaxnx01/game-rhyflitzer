# Bodenackerstrasse 6 and the Rhyblick row houses gone in 1952 — design (#1241)

## Intent

Tester feedback (2026-11-27): in the 1952 layer (Ctrl+Y) Bodenackerstrasse 6 and the
Rhyblick row houses in Sisseln still stand, though they were built after 1952. The
maintainer decided to hide them. PR 2 of #530 kept them on purpose (special models)
and named this follow-up: "a follow-up hides them, together with their interiors."

## What exists today

- `game.js:2811` — `clearExempt(L.buildings, b => isRowHouse(b) || isBodenacker6(b) || CH_LM_BY_OSM.has(b.id))`
  deletes the `modern` flag of the 16 row houses (`world.js:983` `ROW_HOUSE_IDS`) and of
  6a–6d (`bodenacker6.js:8`, id 171822634). All 17 carry `modern: true` in
  `data/world_hochrhein.json` (checked), so the register already says "not there in 1952".
- `game.js:2816` builds every building with `ERA_COLLECT = !!b.modern`: meshes go to
  `partsModern` (→ `ERA.group`), colliders via `pushOBB` (`game.js:1316`) to `ERA.solids`.
  `bodenackerBuilding` (`game.js:1710`) and the row-house walls/gables (`game.js:1538-1559`)
  run inside `osmBuilding`, so they follow the flag with no change.
- Entry lists already key on the flag: `enterableEntries` copies `b.modern`
  (`enterables.js:30,46`), `landmarkEntries` too (`landmarks.js:107`); `eraEnterables()`
  (`game.js:8180`) feeds the E prompt (`game.js:5306`), the map door marks
  (`game.js:8595`) and the Enterable chip (`game.js:8186`); `eraJumpEntries` drops the
  "Bodenackerstrasse 6" J row; plates drop via `eraShown` (`game.js:2913`).
- **Not** on the flag — the 6c interior (#411):
  - permanent scene meshes added straight to `scene`: `INT.housing`, `INT.housingPanel`,
    the hinged door leaf (`game.js:3173-3180`); `disposeInterior` re-shows the housing
    (`game.js:5583`);
  - the lazily built `INT.group` (`buildInterior`, distance hysteresis `game.js:5449`);
  - the hall walkways merged once into `WALKS` (`game.js:5150`), read by
    `collideWalkways`, `footFloorAt`, the jump ceiling (`game.js:5413,5415,5601`) and the
    hall's own `interiorFoot` / `updateInterior` (`game.js:5417-5440`).
- `toggleEra` (`game.js:8685`) moves the player out only when a *reappearing* solid holds
  them; going into 1952 it checks `ERA.pastSolids` only, so a walker inside 6c stays.

## Goals

1. In 1952 the row houses (incl. their row-house facades and gable ends) and 6a–6d are
   gone: meshes hidden, colliders off, plates/J row/map mark/E prompt/Enterable chip gone.
2. In 1952 the 6c interior is gone: no housing, panel or door leaf drawn, no interior
   group built, no hall floors, walls or stairs under the walker, no floor HUD.
3. A walker inside 6c (any storey, the lift, or the roof) when Ctrl+Y goes to 1952 is put
   on the nearest 1952 road, like the existing "back inside a reappearing building" rule.
4. Today's layer is unchanged; switching back restores everything.

Non-goals: the swissBUILDINGS3D landmarks stay exempt (`CH_LM_BY_OSM`); the Hallenbad
(#1240, done); the car parked on a modern roof; multiplayer peers' layers.

## Approaches

- **A — flag + one `hallGone()` gate (chosen).** Drop the two predicates from the
  exemption; let the existing flag machinery hide the shells and entries. Add one query
  `hallGone()` (= `ERA.on` and 6c's building is modern) and gate the interior glue on it:
  park the permanent 6c meshes under `ERA.group`, have `stepInterior` dispose / not build
  the group, read a walkway set without the hall pieces while gone, and move an indoor
  walker out in `toggleEra`. Smallest change, reuses every existing era path.
- B — rebuild the interior into the era layer (`ERA_COLLECT` around `buildInterior`).
  Rejected: the interior is built and disposed lazily by distance; the era layer is
  built once at load.
- C — keep the shells and only gray them out. Rejected: the maintainer decided "hide".

## Design

- `game.js:2811`: predicate becomes `b => CH_LM_BY_OSM.has(b.id)`.
- `timelayer.js`: pure `hallGoneIn(on, building)` → `!!(on && building && building.modern)`,
  unit-tested in `tests/timelayer.test.mjs`. `game.js` keeps `INT.modern` (set in
  `bodenackerBuilding` from `b.modern`) and `const hallGone = () => hallGoneIn(ERA.on, { modern: INT.modern })`.
- Permanent 6c meshes (`INT.housing`, `INT.housingPanel`, door leaf, door plug if
  permanent) are added to `ERA.group` instead of `scene` when `INT.modern`; the group's
  visibility hides them.
- `stepInterior`: when `hallGone()`, dispose the interior if built, keep the door shut,
  reset `INT` to outdoors (`indoors/area/onRoof/bodyOff/prompt`), hide `#mapfloor`, return.
  `interiorFoot` and `updateInterior` return early when gone.
- Walkways: a second set `WALKS_NO_HALL` (Plattform pieces only, same objects) and
  `const walks = () => hallGone() ? WALKS_NO_HALL : WALKS` at the three call sites. The
  `__mm.walkways` test hook keeps writing `WALKS`.
- `toggleEra`: before the existing rules, when switching **to** 1952 with `INT.indoors`
  (computed before the flip) and not flying, `placeOnRoad(nearestJumpable(...))`, counted
  as `placed`.
- Debug hook `__mm.interior()` gains `gone: hallGone()` for the tests.

## Tests (Playwright, `tests/test_era_toggle.py`, foreground)

- the 17 buildings' solids are off and their plates gone in 1952, on again today;
- the J list (and the Enterable chip) has no "Bodenackerstrasse 6" in 1952;
- no E prompt at the 6c porch in 1952; `__mm.interior().built` false near the porch;
- a walker placed inside the hall at an upper storey, Ctrl+Y → on a road, not indoors;
- `window.__mm.counts.eraExempt` equals the landmark-only count (17 fewer than before).

## Left to the builder

Exact hook into `ERA.group` for the door leaf/plug, and whether `toggleEra`'s new rule
also needs `LIFT_RIDE`-style cancellation for the tower lift (`INT.lift`) — reset what
leaves the walker stuck, nothing more.
