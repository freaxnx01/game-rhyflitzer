# Hallenbad, speed radar and Straussenfarm hidden in 1952 (#1240)

## Intent

The 1952 layer (#530, Ctrl+Y) hides everything that did not stand in 1952. Three special objects are built by their
own code paths and never joined the time layer, so they stay: the **Hallenbad Sissila**, the **smiley speed radar**
(#745) and the **Straussenfarm** (#846). The maintainer wants all three gone in 1952 ("bei 1952 weg"); the terrain
and whatever is built there in 1952 (field, meadow) shows instead.

## Goals

- In 1952 the three objects, their colliders, their J entries and their hint are gone; Ctrl+Y back restores them.
- Ostriches are not simulated while the layer is on (no per-frame cost for hidden birds).
- Reuse the #530 mechanism (`ERA_COLLECT`, `ERA.group`, `ERA.solids`, `modern` on the J entry), no new layer.

## Non-goals

- Bus stops in 1952 (#1242, enriched in parallel).
- A different 1952 look of the three places: they simply vanish.
- A pipeline change or world re-patch: the Hallenbad is not inside the industrial site, so `era_fields.flag_site`
  would not flag its anchor; the flag lives in client data.
- Keeping `free()` from clearing trees out of the paddock in 1952: trees are built once at load, the paddock stays
  tree-free in 1952 (cheap fix does not exist).

## Design

- **Hallenbad** (`index.html:3559`, traced fallback `:3521`): set `ERA_COLLECT = true` around `hallenbad(...)` like
  the DSM chimney (`:3553`). `box`, the pool and deck `push`es go to `partsModern`, `addOBB` goes to `ERA.solids`. The
  façade labels (`hallenbad()`, `signs.add(label)`) become `(ERA_COLLECT ? ERA.group : signs).add(label)`.
- **J entry:** `landmarks.js:46` gets `modern: true` (supported by `landmarkEntries`, as the depot at `:43`), so
  `eraShown` drops "Hallenbad Sissila" from the J list. The delivery target `lm:hallenbad` (`:7196`) needs nothing:
  delivery refuses the layer (`eraNoDelivery`).
- **Radar** (`speedDisplayBuild`, `:3073`): the group goes to `(ERA_COLLECT ? ERA.group : signs).add(g)`, the call
  at `:3558` is wrapped in `ERA_COLLECT = true/false`. It has no collider. `SPEEDSIGN.group = g` is kept for the test
  hook. `stepSpeedDisplay` returns early while `ERA.on` (no canvas redraws for a hidden panel).
- **Straussenfarm** (`:3736-3837`): `buildPaddock` stays one build at load. Fence solids go into `OST.fence` (an
  array; not `ERA.solids`, because they are not in `OBB` and `test_minimap_paints_traced_houses_only_in_1952`
  counts `ERA.solids` against minimap boxes). `toggleEra` calls `ostrichesEra()` which sets `o.off = ERA.on` on
  `OST.fence`. `stepOstriches` computes `show = !ERA.on && distance < OSTRICH.show`, so group and flock are hidden
  and not stepped in 1952 (the existing early return). `landmarks.js:54` gets `modern: true`; the hint condition
  `ostriches` (`:5945`) gets `!ERA.on` like `depot`.
- **Test hook:** `window.__mm.eraSpecials()` returns `{ hallenbad: { solidOff, shown }, radar: { shown },
  ostriches: { fenceOff, fenceTotal, visible, steps } }`, `shown` = the object and all its parents visible.

## Acceptance Criteria

- [ ] Today (layer off): Hallenbad solid on, radar shown, ostrich fence solids on, "Hallenbad Sissila" and "Straussenfarm Sisseln" in the J list.
- [ ] After Ctrl+Y: the Hallenbad mesh is hidden and its solid is `off`; the radar group is not shown.
- [ ] After Ctrl+Y: all `OST.fence` solids are `off`, the ostrich group is not visible.
- [ ] After Ctrl+Y: neither J entry is listed, and the `ostriches` hint does not fire inside the paddock.
- [ ] After Ctrl+Y near the paddock, the flock step counter `OST.steps` (hook `ostriches().steps`) does not advance.
- [ ] After Ctrl+Y again: all of the above is back (solids on, meshes shown, entries listed).
- [ ] `landmarkEntries` marks "Hallenbad Sissila" and "Straussenfarm Sisseln" `modern: true` (node test).
- [ ] `test_minimap_paints_traced_houses_only_in_1952`, `test_1952_hides_site_parking_and_dsm_landmarks` and `tests/test_ostriches.py` stay green; no page errors.
- [ ] `CHANGELOG.md` `[Unreleased]` has a German player entry.

## Assumptions

- **A1** [high] The Hallenbad flag is client-side: `ERA_COLLECT` at the call site plus `modern: true` in `landmarks.js`. Rejected: pipeline anchor flag (`flag_site` only covers the industrial site, `pipeline/era_fields.py:118`; needs a world re-patch). evidence `index.html:3559`, `landmarks.js:43`
- **A2** [high] Ostrich fence solids live in `OST.fence`, not `ERA.solids`. Rejected: `ERA.solids.push` (breaks the `modern - 28` minimap assertion since fences are not in `OBB`). evidence `tests/test_era_toggle.py:434`, `index.html:2389`
- **A3** [high] The paddock is built once and switched, not rebuilt per toggle. Rejected: build into `ERA.group` (solids need switching anyway; the flock steps need a guard). evidence `index.html:3837`
- **A4** [high] The radar has no collider, so only its group moves to the time layer. Rejected: adding an `off` solid. evidence `index.html:3073-3085`
- **A5** [medium] Trees stay out of the paddock in 1952 (`free()` unchanged). Rejected: era-aware `free()` (world built once, not per layer). evidence `index.html:2399`
- **A6** [medium] The Smile-Kreisel itself stays in 1952; only the radar goes. Rejected: hiding the roundabout (not requested). evidence `index.html:3558`
- **A7** [medium] Pausing the radar's reading clock while `ERA.on` is fine (it shows a short lag after switching back). Rejected: keep recording hidden. evidence `index.html:3088-3092`

## Consequences

- Sibling #1242 (bus stops in 1952) edits the same mechanism (`ERA_COLLECT` at call sites, `toggleEra`, `eraSpecials`-style hooks, `landmarks.js`): expect merge conflicts in `toggleEra` and near `index.html:3553-3559`; land one first.
- `pastModernBoxes` in `__mm.era()` grows by one (the Hallenbad OBB); the minimap test stays consistent because that box is in `OBB` too.
- The paddock stays tree-free in 1952 and its ground is not restored to field.
- A world without `era` (`eraAvailable` false) is unchanged: Ctrl+Y does nothing there.
