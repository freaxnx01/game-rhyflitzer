# Zürich PoC: Brunau junction decks at the right height (#1789)

## Why

Tester feedback 2026-12-10 on the live Zürich PoC: at the A3 junction Brunau (LV95 2681782/1244187, world x ≈ -1593,
z ≈ 3188, tiles `5_11` and neighbours) the motorway ramp decks overlap, cross at wrong heights and end in mid-air.

## What was measured (enrichment, 2026-12-12)

Read straight from the committed tiles (`poc/webgpu-zuerich/data/tiles/*_*.json`, `roads[].tlm` and
`bridges.pieces[].prof`):

| road (OSM way) | layer | deck profile | jumps (m along piece, Δy) |
|---|---|---|---|
| 30166658 motorway | 2 | 43.8 … 52.7 | (38, -8.7), (48, +8.5), (78, -8.2) … |
| 137477226 motorway | 3 | 37.5 … 53.1 | (20, -8.7), (32, +8.5), (204, -8.5), (234, +7.3) |
| 137477231 motorway | 3 | 37.8 … 54.5 | (394, -8.2), (414, +8.5) |

Every other deck within 500 m is smooth (no step over 1.5 m between 2 m samples).

**Cause.** `pipeline/world_tlm.py` gives each 2 m sample of a piece the height of the *nearest* parallel swissTLM3D
bridge axis within 8 m (`_match_sample`, `pipeline/world_tlm.py:149-156`). At Brunau the layer-2 and layer-3 decks
run within 8 m of each other in plan, nearly parallel, about 8.5 m apart in height. Wherever the other deck's axis is a
little nearer, the sample reads the other deck: the upper deck dips to the lower one for 10-30 m and the lower one
jumps up. That is "crossing at the wrong height", and slabs and parapets then cut through each other ("overlap").

**Not this cause.** Ten deck ends meet no other road at all: 30166658 at (-1595, 3221), 137477236, 1296447018 and
1296447019 around (-1560, 3310…3340), and 438296379 / 1177026548 around (-1972, 3108). They run into the Galerie
Brunau (TLM `Galerie` (-1482, 3462) → (-1611, 3214)) and towards the Uetlibergtunnel portal (TLM `Tunnel` ending at
x ≈ -2036). The pipeline drops tunnel roads (`pipeline/world_roads.py:27`), so those decks end in the air. Tunnels and
portals are #1590's scope.

## Goals

- No deck in the Brunau junction reads another deck's height: the profile of a piece is continuous along it.
- The fix sits where the error is made (the TLM matcher), so the next full rebuild gets it, and the committed tiles are
  repaired now, without a full OSM rebuild.

## Non-goals

- Deck ends at tunnel and gallery portals (#1590).
- The game's Hochrhein worlds: their committed `world_*.json` files are not regenerated (the matcher change reaches them
  only on their next rebuild).
- A step where three decks meet at one node (one measured: 2.2 m at (-1908, 3143), 137881933 against
  78508613/438296341). Recorded, not fixed (see Approaches).

## Approaches

1. **Continuity-aware matching in the pipeline + patch the affected tiles in place (chosen).** `world_tlm.py` picks,
   for the whole piece at once, the chain of axis readings that minimises lateral distance plus a penalty for height
   jumps between consecutive samples (a small Viterbi over each sample's candidates). A one-off tool re-matches the
   frame's bridge roads with the fixed matcher, then re-resolves and re-bakes only the decks whose `tlm` changed, the
   way #1786 patched 103 tiles with the cut's own rule. Fixes the cause and the shipped data.
2. **Despike at bridge resolution (JS, `zuerich-bridges.js`).** Drop samples that leave and return to the running
   height. Treats the symptom: where the wrong deck is the majority of a stretch it keeps the wrong one, and the tiles
   must be re-baked anyway. Rejected.
3. **Full rebuild of the frame.** Needs the Swiss OSM extract and `agent-jobs`; cannot run in the pipeline, and changes
   every tile. Rejected for now; it picks up the fix when it next runs.

## Design

### Matcher (`pipeline/world_tlm.py`)

- New `_match_chain(piece_line, samples, axes, tree, skip)` returns one `(axis index, z)` or `None` per sample.
  States per sample are its candidates (`_candidates`, minus `skip`); cost of a state = its lateral distance; cost of
  a transition = `JUMP_WEIGHT * |z_b - z_a|` with `JUMP_WEIGHT = 2.0` (an 8.5 m jump costs 17, more than the whole
  8 m matching radius, so a chain never jumps decks for a nearer axis; a real slope of 6 % over 2 m costs 0.24).
  A sample with no candidate breaks the chain; each run of consecutive matched samples is solved on its own.
- `apply` uses `_match_chain` in place of the per-sample `_match_sample` loop. `_claims`/`_foreign_axes`, the share
  rule, `tlmUnder` and the output format stay as they are.
- `_match_sample` is removed if nothing else uses it.

### Tile repair (`pipeline/tiles_tlm.py` + `poc/webgpu-zuerich/tools/rebridge-tiles.mjs`)

- `tiles_tlm.py` reads every tile's bridge roads (deduplicated by `origId`/`id` and first point), runs
  `world_tlm.apply` on them as one world with the committed `pipeline/tlm_structures.json.gz`, and writes
  `{"<id>@<x>,<z>": {"tlm": …, "tlmUnder": …}}` for the roads whose `tlm` changed, plus a count to stderr.
- `rebridge-tiles.mjs` reads that file and the tiles, rebuilds the tile road list and a `groundAt` from the tiles'
  terrain, puts the new `tlm` on the changed roads, runs `resolveBridges` and replaces only the baked pieces (and the
  homed road copies) of the changed roads; `index.json` gets the new byte counts. It **self-checks** first: re-resolving
  an unchanged road from the reconstructed input must reproduce its committed baked piece; if not, it stops with an
  error instead of writing.

### Tests

- pytest (`pipeline/tests/test_world_tlm.py`): two parallel axes 4 m apart in plan, 8.5 m apart in height, the piece
  nearer the lower axis for most of its length and nearer the upper one for 10 m in the middle: the profile stays on
  the lower one. A sloped single axis keeps its slope.
- pytest regression (`pipeline/tests/test_world_tlm_brunau.py`): the three Brunau ways (their points copied to
  `pipeline/tests/fixtures/brunau_decks.json`) matched against the committed TLM extract: no step over 1.0 m between
  consecutive samples.
- node (`tests/poc-zuerich-brunau-decks.test.mjs`): in the committed tiles, every motorway deck within the box x -2000 …
  -1500, z 2780 … 3360 has no profile step over 1.0 m per 2 m.

## Left to the builder

- How `rebridge-tiles.mjs` reconstructs `groundAt` from the tiles (the runtime's tile terrain reader is the model).
- Whether the changed set reaches beyond Brunau; the tool reports every changed road, and the README lists them.
