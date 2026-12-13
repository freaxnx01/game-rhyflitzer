# GWR build year in the debug height labels (#1970) — design

## Intent

In the debug overlay (Ctrl+D / `?debug`) the height label over each building near the car shows `12.3 m +4.1 dsm`.
The owner wants the **GWR build year** there too, so cases like #1961 (modern buildings still standing in the
1952 layer, or old ones missing) can be checked in the game instead of in the register.

## Today

- `debug.js:29-35` `heightText(b)` / `heightLabels(buildings)` build the label text from the raw world building
  entries; `game.js:9914-9916` places them for buildings within 60 m. `buildingLines` (`debug.js:43`) repeats
  the nearest label in the HUD.
- `world.js:147` passes `w.buildings` through untouched, so any new key in the world file reaches `heightText`.
- `pipeline/era_1952.py:129-151` `apply` matches GWR register points (year `GBAUJ`, period code `GBAUP`, from
  the `gwr_ch.py fetch` cache) to Swiss footprints (+2 m `MATCH_PAD`), but only writes `modern: true`.
- `pipeline/gwr_ch.py:93-97` `_oldest` already picks "oldest known year" for footprints with several points
  (#1485, Zürich PoC).
- `data/world_hochrhein.json`: 7,439 buildings, 9.4 MB.

## Goals

- `era_1952.py` writes the GWR build year (or, without a year, the build period) onto every Swiss building
  with at least one register point. German buildings and Swiss buildings without a point get nothing.
- `heightText` appends ` · <year text>` when present: `12.3 m +4.1 dsm · 1967`, `9.0 m osm · vor 1919`.
- The committed `data/world_hochrhein.json` carries the new keys.

## Non-goals

- No label outside debug mode, no change to the 1952 verdicts (`modern`), no i18n of the debug label (it is
  developer-only and already untranslated: `m`, `dsm`, `osm`).
- `world_ehrendingen.json` and the Zürich PoC are out of scope (no `era_1952` step there).

## Anti-goals

- Regenerating the world file must not flip any existing `modern` flag (the register may have changed since the
  last build, and `era_roads` / `era_fields` depend on those flags).

## Design

### Data keys (per building, written by `era_1952.py`)

| key | type | when |
|---|---|---|
| `gy` | int | oldest known GWR year among the building's points |
| `gyMax` | int | newest known year, only when it differs from `gy` |
| `gp` | string | no point has a year: the text of the oldest period code, e.g. `"vor 1919"`, `"1946-1960"` |

At most one of `gy` / `gp`. Unknown period codes (not in the table) write nothing. The keys are removed and
rewritten on every run (idempotent), and appended as the last keys of the building (like `modern`).

Period table (`GBAUP`, BFS catalogue): 8011 `vor 1919`, 8012 `1919-1945`, 8013 `1946-1960`, 8014 `1961-1970`,
8015 `1971-1980`, 8016 `1981-1985`, 8017 `1986-1990`, 8018 `1991-1995`, 8019 `1996-2000`, 8020 `2001-2005`,
8021 `2006-2010`, 8022 `2011-2015`, 8023 `2016-2020`, 8024 `2021-2025`.

### Pipeline

- New pure function `era_1952.years(buildings, gwr_xz, swiss)` → `{building id: {"gy": …} | {"gyMax": …} | {"gp": …}}`
  using the same point matching as `_decide_matched` (STRtree, `fp.buffer(MATCH_PAD)`, `contains`), Swiss
  footprints only.
- New `annotate_years(world, gwr_rows, outline_lv95)` writes those keys (pop old ones first). `apply` calls it, so
  a full rebuild keeps the years.
- CLI flag `--years-only`: runs only `annotate_years` (no verdicts, no `era`, no source line change), so the
  committed world can be updated without touching `modern`.

### Game

- `debug.js` `yearText(b)` → `'1967'`, `'1905-1967'`, `'vor 1919'` or `''`; `heightText` appends `· ${yearText}`
  when non-empty. Nothing in `game.js` changes.

### Size

About 5,000 Swiss buildings × ~10 bytes (`,"gy":1967`) ≈ 50-70 KB on 9.4 MB (< 1 %).

## Approaches

1. **Years in the world file, label in `debug.js` (chosen).** Small data, pure function, unit-testable.
2. Separate sidecar file (`gwr.json` like the Zürich `join`). Rejected: another fetch in the game for a debug
   feature, and the issue asks for the world file.
3. Store the full point list per building. Rejected: larger file, the label shows one value.

## Left to the builder

- Exact key order inside the building object beyond "last keys".
- Fetching `cache/gwr/hochrhein.json` (`python gwr_ch.py fetch --out cache/gwr/hochrhein.json --canton ag`,
  ~76 MB download) to regenerate the committed world.
