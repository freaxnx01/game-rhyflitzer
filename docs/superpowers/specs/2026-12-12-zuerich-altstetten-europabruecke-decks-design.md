# Zürich PoC: Altstetten station ramp and Europabrücke decks (#1790)

## Problem

Tester feedback 2026-12-10 on the live Zürich PoC:

- Station Altstetten (LV95 2679398/1249460, world x -3977, z -2085): the ramp ends in the air in front of a building.
- Near the Europabrücke (LV95 2679575/1249662, world x -3800, z -2287): road decks cross with stray barrier pieces in the
  carriageway and overlapping parapets.

Still reproduces on `main` after PR#1938 (tiles rebuilt 2026-12-12 16:33 UTC); screenshots on the GPU browser show both.

## Cause (measured on the committed tiles and `pipeline/tlm_structures.json.gz`)

**1. Station ramp: the OSM bridge way is shorter than the structure.** The service ramp 1284235041 (+ 683225869) climbs to
the Europabrücke. Its west end (-3963.7, -2071.4) has the swissTLM3D height 9.8 while the terrain there is 6.7: the deck end
hangs 3.1 m in the air. The TLM bridge axis goes on 34 m further west to (-3997, -2081) at 7.2; OSM draws that stretch as
the ground road 29976079. `endOf` (`js/zuerich-bridges.js:125-139`) tries `seatOn` (the bank does not climb) and `reachOn`
(the bank never comes up to the deck, `:87-98`), both null, so the end keeps its height with no run. Frame-wide, 17 open
deck ends with a ground road going on hang more than 1 m above the terrain; 9 of them 1.1 to 3.8 m (among them the
Europabrücke north ramps 30442422 and 157976727 at (-3881, -1903), 3.1 and 3.4 m), 8 of them 4.3 to 6.8 m.

**2. Drawn parapets ignore the openings.** `parapetWalls` (`js/zuerich-bridges.js:228-257`) leaves a collision wall chunk
out where a carriageway meets it, but `addParapets` in `js/zuerich-bridge-mesh.js:84-92` (and `addRailings`, `:99-117`)
draws both sides over the whole deck. In the box x -3900…-3650, z -2450…-2000, 160 m of drawn road parapet stands 1 m or
more inside another road deck at its height (|dy| < 1 m), mostly at the Würzgrabenstrasse / Hönggerrampe junction (60795695,
8406390, 14361173, 1283678886, 1283000273, ...); no collision wall stands there. These are the "stray barrier pieces".

**3. Sidewalks as separate pieces.** OSM draws the Europabrücke sidewalks as footway pieces of their own, 4.3 to 4.5 m from
the carriageway axis (road hw 3.5 to 4, sidewalk hw 1.5), so they overlap the carriageway deck:

- The road parapet stands in the sidewalk, 0.2 to 1.0 m from its axis (32 wall chunks of 60795696 in 622318250, 18 of
  74071531 in 622318255), and the sidewalk's own railing runs beside it: the "overlapping parapets". A road parapet is only
  opened towards road decks and ground roads (`addParapets`, `:385-390`), never towards a sidewalk deck.
- A sidewalk without a TLM profile (no `tlm` on 601078970 and 622318250 in the tiles) runs linear between its end
  heights (`finishPiece`, `:154-171`): 601078970 (471 m) runs 3.3 to 6.7 m under the carriageway
  27292996 for 200 m, its railing reaching up through the deck at the south end; 622318250 is up to 1.5 m off 60795696.

## Design

All in `poc/webgpu-zuerich/js/zuerich-bridges.js` and `js/zuerich-bridge-mesh.js`, then the committed tiles re-baked.

1. **Descent run.** An end with a known height, no seat and no reach, whose ground road goes on below it, runs on along
   that road down to the terrain: reach = `ceil(gap / DESCENT_GRADE)` metres (`DESCENT_GRADE = 0.10`, the TLM slope at the
   station is 9.3 %), only for a gap of `RUN_SLACK` (0.3) to `DESCENT_MAX_DROP` (4.0) m and a reach of at most `DESCENT_MAX`
   (40 m), the run ending on the terrain there. Only real ground roads, never the axis fallback. The run is drawn and driven
   as the existing runs (slab down to the ground, no parapet, deck index). Ends with a bigger gap keep today's behaviour.
2. **Sidewalks follow their deck.** A foot piece without a profile takes, at each `SAMPLE_STEP` sample, the surface of a
   profiled road deck it runs beside (`deckBeside` distance, foot point inside the deck's runs, not at its clamped end,
   direction |cos| >= 0.9); between such samples and its ends it stays linear as today.
3. **Road parapet open towards a sidewalk.** A road piece's parapet is also left open where a foot deck lies at its height
   (`parapetBlocksRoad`). The sidewalk's outer railing is then the edge; the car may drive onto the sidewalk deck.
4. **Drawn parapets and railings follow the walls.** Each wall gets `side` (1 / -1) and `t` ([from, to] arc length,
   0.01 m). The mesh draws parapets and railing bars only over the merged `t` stretches of each side's walls, and railing
   posts only inside them. Area decks are unchanged (they already draw `area.parapets`).
5. **Re-bake the tiles** with #1789's `tools/rebridge-tiles.mjs`, extended by `--all` (re-resolve every bridge road, rewrite
   the tiles whose baked `bridges` changed, update `index.json`). Its reconstruction self-check runs on the unchanged code
   first. No OSM rebuild, no `agent-jobs`.

## Sequencing

#1789 adds `tools/rebridge-tiles.mjs` and rewrites tiles, `index.json` and the README `## Bridges` section: #1790 runs only
after #1789 is merged, never at the same time.

## Out of scope

- The 8 ends with a gap over 4 m (four around (-1640, -860), (-1720, -705), (-1495, 3669), (-1687, 2815), (-3714, -2625)): listed in
  the README, not fixed.
- Overlapping parallel motorway decks elsewhere (Sihlhochstrasse, Brunau: #1789): they change only through rule 4.
- The TLM matcher (`pipeline/world_tlm.py`, #1789's file).

## Testing

- `tests/poc-zuerich-bridges.test.mjs`: descent run, sidewalk follows deck, road parapet open towards a sidewalk, wall `side`/`t`.
- `tests/poc-zuerich-bridge-steps.test.mjs`: parapets drawn only where walls stand.
- `tests/poc-zuerich-altstetten-decks.test.mjs` on the committed tiles: the three ends within 0.3 m of the terrain; no
  wall 1 m inside another road deck at its height in the box; the two sidewalks within 0.5 m of their carriageway.
- Full `node --test tests/*.test.mjs`; no Playwright file (the data tests measure what the screenshots showed).
