# GWR construction year and category for the Hochrhein world (#1489)

## Goal

Ship a committed sidecar `data/gwr_hochrhein.json` that gives every Swiss footprint of
`data/world_hochrhein.json` its GWR construction year, period, building category (`gkat`) and class (`gklas`),
in the exact shape the Zürich WebGPU PoC's `facadeLookup` already reads, so a later consumer (the Sisseln WebGPU
PoC first) can give the Hochrhein buildings era facades without any new pipeline work.

## What exists

- `pipeline/gwr_ch.py fetch --canton ag` streams the BFS Aargau extract into `cache/gwr/` (gitignored).
- `pipeline/gwr_ch.py join` (#1485) matches register points to world footprints (STRtree, `MATCH_PAD` 2 m, oldest
  year wins) and writes `{"source": "GWR © BFS", "buildings": {id: {year, gkat, gklas}}}`.
- `poc/webgpu-zuerich/js/zuerich-facade-rules.js:72` `facadeLookup(gwr, id)` takes that file (or its `buildings`
  map); a missing id gives era `unknown` / category `unknown`, a neutral look (line 2).
- `world_hochrhein.json` already carries the GWR-derived `modern` flag from `era_1952.py` (a retrofit), so the
  GWR source line and attribution are already in `world.sources` and `data/README.md`.

## Decisions

1. **Sidecar, not an MMW1 change.** `data/gwr_hochrhein.json` next to the world. No change to the world format,
   the game never loads it, and `facadeLookup` reads it unchanged. Building ids are OSM ids and survive a rebuild;
   a rebuild that adds buildings only needs a re-run of `join`.
2. **German side: no rule.** German buildings have no register row, so they are absent from the sidecar and a
   consumer gives them the neutral `unknown` look. No separate German rule in this issue.
3. **Canton AG only.** Every Swiss Gemeinde in `world.boundaries` (Eiken, Frick, Gipf-Oberfrick, Hellikon, Kaisten,
   Mumpf, Münchwilen, Obermumpf, Oeschgen, Schupfart, Sisseln, Stein, Wegenstetten, Zuzgen) is in Aargau.
4. **`join` also keeps `period`.** Many old Aargau buildings have only `GBAUP` (e.g. 8011 = before 1919) and no
   `GBAUJ`. `join` adds `period` to each row (additive: `facadeLookup` ignores it, the Zürich fixture stays valid).
   When none of a footprint's points has a year, the point with the earliest known period wins, instead of
   `rows[0]`.
5. **Data only.** This issue delivers the pipeline step, the committed sidecar and its docs. Wiring era facades into
   the Sisseln PoC (WebGPU, can import `zuerich-facade-rules.js`) and later the game (WebGL, cannot use the TSL
   facade material) are follow-ups.

## Output

`data/gwr_hochrhein.json`, compact JSON (`separators=(",", ":")`), `ensure_ascii=False`:

```json
{"source":"GWR © BFS","buildings":{"25049518":{"year":1856,"gkat":1060,"gklas":1241,"period":8011}}}
```

Produced by:

```bash
python pipeline/gwr_ch.py fetch --canton ag --out cache/gwr/hochrhein.json
python pipeline/gwr_ch.py join --world data/world_hochrhein.json --gwr cache/gwr/hochrhein.json --out data/gwr_hochrhein.json
```

`join` writes compact JSON (today it writes the default spacing).

## Checks

- Unit tests in `pipeline/tests/test_gwr_ch.py`: `period` is kept; the earliest period wins when no point has a year;
  a dated point still beats an undated one.
- Data test `tests/test_gwr_hochrhein.py` (root `tests/`, run in CI): the file exists, `source` is `GWR © BFS`,
  every key is a building id of `world_hochrhein.json`, no key belongs to a building whose ring centroid lies outside
  `pipeline/ch_outline.geojson`, and at least 60 % of the Swiss buildings matched (a floor, not a target: Zürich matched 98 %, but rural OSM sheds and garages often have no register entry; the measured rate goes into the docs).
- `data/README.md` gets a row for the file; `docs/11-pipeline-osm.md` gets a paragraph; `CHANGELOG.md` an entry.

## Out of scope

- Era facades in the Sisseln PoC or the game.
- A rule for German buildings.
- Regenerating the Zürich fixture `tests/fixtures/poc-zuerich/gwr.json`.
