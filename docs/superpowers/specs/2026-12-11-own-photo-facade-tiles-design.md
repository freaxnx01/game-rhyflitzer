# Photo facade tiles for the six building types (#1396)

Status: **blocked on B1 and B2** (no source photos exist yet that an unattended run can use). The design below is complete; the plan is written once B1/B2 are decided.

## Intent

Fill the #1368 scaffold so the facades along the Hauptstrasse change on screen. Today `FACADE_TILES` (`facadetiles.js:9-11`) ships only `farm: { variants: 1, door: false }`, cut from a Mapillary crop of Hauptstrasse 20 (PR #1405, `textures/facades/LICENSE.md`). The other five types (`house`, `low`, `block`, `public`, `industrial`) still draw with the canvas textures.

## Goals

- Every one of the six types in `FACADE_TYPES` (`facadetiles.js:14`) has 2-3 tile variants in `textures/facades/` (`<type>_<n>.png` + `@2x`), plus `_door` tiles for `farm`, `house` and `public` where a door photo exists.
- `pipeline/facade_tiles.json` holds one entry per tile (quad per photo, `layout: "bay"` for `industrial`, `door_quad` where a door photo exists). `python -m pipeline.facade_tiles --photos <dir>` regenerates `textures/facades/` from it.
- `FACADE_TILES` lists every type with its variant count and `door` flag. `game.js:397-404` loads them with no code change.
- Every shipped tile has a licence/source line in `textures/facades/LICENSE.md` and `CREDITS.md`.

## Non-goals

- Changes to `facadeType()`, the classifier. Data fixes (e.g. Hauptstrasse 25/27/18 pitched in reality) are separate issues.
- Taking or storing raw photos in the repo. Raw photos stay on the NAS.
- The gable ridge direction (#1389).

## Design

Data only, three steps per tile set:

1. **Quads.** For each photo, pick the TL/TR/BR/BL pixel corners of one window module, one storey high (or a whole wall bay, ground to eaves, for `industrial`), and the door leaf where one exists. Add them to `pipeline/facade_tiles.json` with `type`, `variant`, `photo`, `quad`, optional `layout`, `door_quad` and `source` (format: `pipeline/facade_tiles.py:1-16`). Variant numbering per type starts at 1. `farm_1` stays as it is.
2. **Tiles.** Run `python -m pipeline.facade_tiles --photos <dir> --manifest pipeline/facade_tiles.json --out textures/facades` and commit the PNGs.
3. **Manifest.** Set `FACADE_TILES` to the shipped set, update the comment above it, and update the pinning test `FACADE_TILES_shipped_isFarmOnly` (`tests/facadetiles.test.mjs:41`) to the new manifest. `FACADE_TILES_shipped_everyTileFileExists` (`:43`) then checks the files.

Then a look check in Original and Smooth along the Hauptstrasse Sisseln, a `LICENSE.md`/`CREDITS.md` line per tile, and a CHANGELOG entry for the player.

## Why it is blocked

The whole issue depends on photo pixels, and none an unattended pipeline run can reach exist yet:

- **Own photos** (the issue's source): the maintainer has to photograph them on site. They are not in the repo, and their NAS folder is not reachable from a pipeline runner.
- **Mapillary crops** (allowed since PR #1405, CC BY-SA 4.0 with attribution): `pipeline/facades.py` fetches them only "from a maintainer session with MAPILLARY_TOKEN set; never in CI" (`pipeline/facades.py:4`). The crops are not committed. The vision review in `pipeline/facades_sisseln.json` accepted crops only for `farm` (Hauptstrasse 22, 20, 14) and `low` (25, 27, 18). `house` (Hauptstrasse 17 rejected: "outline off, shop canopy"), `block`, `public` and `industrial` have none.

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [high] Data-only change: quads, tiles, `FACADE_TILES`, the pinning test. Rejected: any `game.js` change. The loader already reads every manifest entry and its `door` flag (`game.js:397-404`), and `tileFor` picks the variant (`facadetiles.js:55-60`).
- **A2** [med] `farm_1` (Mapillary, Hauptstrasse 20) stays; own `farm` photos become `farm_2`, `farm_3`. Rejected: replacing it. PR #1405 shipped it with the maintainer's OK, and replacing it would change ~1040 buildings' look in one go.
- **A3** [med] Photos with a door close-up set `door: true` for that type only if every variant of the type has a door tile. Rejected: a per-variant door flag. `FACADE_TILES` holds `door` per type (`facadetiles.js:10`), and the loader loads `<type>_<n>_door.png` for every `n` (`game.js:402`), so a missing file would be a 404.
- **A4** [low] A type with fewer photos than planned ships with what exists (1-2 variants). Rejected: holding the whole type back. `facadeVariant` works for any count >= 1 (`facadetiles.js:45-52`).
- ⛔ **B1** Blocked: **no source photos.** The maintainer has to provide them. Options:
  1. **Own photos (the issue's plan):** take the photo list in the issue, then put the files where the implementing run can read them. That means a maintainer session (not the pipeline), or committing reduced photos to a path the runner can read.
  2. **Mapillary crops for `farm` and `low` now** from a maintainer session with `MAPILLARY_TOKEN` (`pipeline/facades.py:4`). The other four types wait for own photos, in a follow-up issue.
  3. **Park the issue** until the photos exist.
- ⛔ **B2** Blocked: **picking quads needs eyes on the photo.** The quad corners are pixel coordinates in each photo, and choosing a clean window module and door leaf is a visual judgement. Options:
  1. **Maintainer session** (recommended): implement in an interactive session with the photos on hand, and show screenshots before the PR, as in PR #1405.
  2. **Pipeline run** with the photos committed (B1 option 1) and a vision step that picks the quads. Not tried before; the result is unchecked until review.

## Consequences

- Shipped Mapillary tiles stay CC BY-SA 4.0 and need a line each in `LICENSE.md` and `CREDITS.md`. Own photos are licensed with the game (`CREDITS.md:44`).
- Every typed building changes its look at once: ~1040 `farm` buildings already do. The other five types add the rest of the Hauptstrasse and the Sisslerfeld halls.
- Each variant adds two PNGs (plus two per door) that load at start, whether the player sees the type or not (`game.js:401-403`).
- The R1 look baselines (`tests/test_r1_look.py`) change on purpose wherever a typed building is in view. #1802 phase 1/2 forbids re-recording them, so this has to be sequenced like #1389.
