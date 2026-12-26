# Zürich `cutting_ends_shots.py` runs again: design (#2672)

## Intent

`poc/webgpu-zuerich/tools/cutting_ends_shots.py` is the look gate for the Zürich cutting ends (#2404). It must run again,
and a later change to `patrol_shots.open_page` must not break it unnoticed.

## Root cause

The tool passes its own argparse namespace to `patrol_shots.open_page`. Since #2631 and #2633 `open_page` also reads
`args.game` and `args.report_service`, which only `patrol_shots.parse_args` defines. The first pass stops with:

    AttributeError: 'Namespace' object has no attribute 'game'

Reproduced on 2026-12-26 by calling `shoot_pass` with a mocked browser and the tool's own `parse_args`. With both
attributes set, the same call returns the shot name and opens `/poc/webgpu-zuerich/?webgl=1`.

CI did not notice: nothing tests the tool, and a change to `patrol_shots.py` selects only the PoC page tests.

## Approaches

1. **The tool sets both values in its `parse_args` (chosen).** `ap.set_defaults(game="zuerich", report_service=None)`.
   One line in the broken tool; the nightly patrol's code stays as it is.
2. `getattr` defaults inside `open_page`. Hides what `open_page` needs and touches the code the nightly patrol runs.
3. Explicit keyword parameters instead of `args`. Cleaner contract, but it rewrites both patrol call sites for one caller.

## Design

- The two values are fixed defaults, not command line options: the tool only ever photographs the Zürich PoC and reports
  nothing. With `report_service=None`, `open_page` never puts `ANOMALY_TOKEN` into the page.
- `tests/test_cutting_ends_shots.py` calls `shoot_pass` with the namespace from the tool's own `parse_args` and a mocked
  browser. No GPU, no network. Any further attribute `open_page` starts to read makes it fail.
- `tests/test-map.json` maps both tools to that test, so a PR that changes only `patrol_shots.py` runs it.

## Non-goals

- Changing `patrol_shots.py`, the shots, the spots or the contact sheets.
- Speeding up `cutting-end-spots.mjs`.
- Mapping `tests/test_patrol_shots_report.py` to `patrol_shots.py` (same selection gap, separate finding).
