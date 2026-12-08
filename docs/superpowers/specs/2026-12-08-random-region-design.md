# Zufallsregion: a procedurally generated region per seed (#805)

**Status:** approved in quick/headless mode (accept-low policy on), 2026-12-08.

## Problem

The world is a fixed copy of the Hochrhein (and Ehrendingen, plus editor-built OSM worlds). The maintainer's idea (#805):
offer procedurally generated villages, roads and landscape, new per start or per seed.

## Decision in one paragraph

Phase 1 is a **separate world, "Zufallsregion"**, picked in the existing Worlds dialog, not an extension of the real
Hochrhein map. A pure module `procgen.js` turns an integer **seed** (`?seed=1..999999`) into the same three files an
editor-built world has (`world.json` MMW1, `terrain.mmh` MMH1, `meta.json` MMR1). The game validates them with the
existing `worlds.checkFiles` and boots them through the existing generated-world path (`GEN`, `generatedRegion`,
#167). Every system that already works for an editor world (Navi, map, place signs, J-jump list, race checkpoints,
best time per world) therefore works for a seed world with no special case. The seed is in the URL, so a region is
reproducible and shareable, and its best time is stored per seed.

## What is generated (phase 1)

| Part | How |
|---|---|
| Terrain | 3 km × 3 km (`x, z ∈ [-1500, 1500]`), 8 m grid (376 × 376), 4-octave value noise (≈ 75 m relief); inside 40 m road corridors the ground is lowered until neighbouring nodes differ by ≤ 8 % (a chamfer distance transform), so no road is steeper than 12 % |
| Villages | 4–6, at least 700 m apart, radius 250–450 m, names from Swiss-German syllables (`Oberwil`, `Haselikon`, …) |
| Roads | Main roads (`secondary`, 7 m): minimum spanning tree over the village centres, gently wobbled (no loops in phase 1). Village streets (`residential`, 5.5 m): 2–4 spokes per village |
| Buildings | Gable/hipped houses (`palette: 'village'`) on both sides of roads inside a village, never on a road, never overlapping, at most 400 |
| Forests | 6–10 jittered 12-gon rings away from the villages |
| Race | Checkpoints = village centres in spanning-tree order; start at the first village, finish at the last |
| Not generated | Water, rail, bridges, Postauto lines/timetable, landmarks, viewpoints, fields, parking, props |

## How it fits the systems that need real data

- **Navi, map, place signs, J-jump:** read `WORLD`/`REGION.villages`/`REGION.jlist`, which a seed world fills like an
  editor world does.
- **Postauto/timetable:** Hochrhein-only already (`REGIONS.hochrhein.timetable`); a seed world has none.
- **Multiplayer:** hidden for generated worlds already (`game.js:8063`); a seed world counts as generated.
- **GPS/debug map links, swissBUILDINGS3D landmarks:** keyed on `L.origin`; a seed world has `origin: null`, so they
  switch off (`game.js:2813`, `game.js:8910`).
- **Horizon backdrop:** `REGION.backdrop` is unset for generated worlds; none.

## Seed and identity

- `?seed=N`, `N` an integer 1–999 999. Anything else is ignored (as an unknown `?region=`). `?world=` wins over
  `?seed=`; `?seed=` wins over `?region=`.
- World id for `checkFiles`: `'5eed' + N.toString(16).padStart(8, '0')` (12 lowercase hex, passes `isWorldId`).
- Region: `seedRegion(seed, world)` = `generatedRegion(id, world)` with `id: 'seed:N'`, `seed: N`,
  `bestKey: 'mm.best2.seed.N'`, `idbKey: 'terrain:seed:N'` and its own strings (intro/blurb mention the seed).
- Generator version `procgen-1` is in `meta.pipelineVersion`. Changing the generator changes every seed's region;
  that is accepted for phase 1 (see Consequences).

## UI

The Worlds dialog's region row gets a third button **Zufallsregion / Random region** (`#region-seed`). Selecting it
previews "a new random region"; **Drive** loads `?seed=<fresh random seed>`. While a seed world is loaded, the row
shows `Zufallsregion #N` as the current selection, and the preview adds the share hint (the URL carries the seed).
The start screen's edition line shows the region name (largest village) — `editionText` already does that for
generated regions.

## Performance

Generation runs on the main thread during boot, before the terrain stage. Budget: ≤ 1.5 s in node on the CI runner
for `generateWorldFiles(seed)`, asserted by a test. A probe of the planned generator on 40 seeds (2026-12-08): ≤ 235 ms,
worst road grade 10.6 %, deepest road cut 1.7 m, 259–400 buildings, 4–6 villages, `world.json` ≈ 66 KB. The terrain is 376 × 376 floats (≈ 565 KB) — smaller than either
bundled region; ≤ 400 buildings keeps the mesh build below Ehrendingen's.

## Acceptance criteria

1. `generateWorldFiles(seed)` returns `{ worldText, terrain, metaText }` that pass `worlds.checkFiles(…, seedWorldId(seed))` for seeds 1, 42, 999999.
2. Same seed → byte-identical output; two different seeds → different village names or positions.
3. All villages are connected by roads (one connected component over the road graph).
4. No building rectangle intersects a road corridor (road half-width + 1 m); no two buildings overlap.
5. Sampled every 8 m along every road, terrain grade ≤ 12 %.
6. `generateWorldFiles` finishes in ≤ 1500 ms in node for seed 42.
7. `?seed=42` boots the game into the seed world: `window.__mm.world` reports `{ seed: 42 }`-style info, the HUD shows the region name, a race has the village checkpoints, and the console is empty.
8. The Worlds dialog has a Zufallsregion button; Drive loads a `?seed=` URL; reloading that URL gives the same region.
9. Best time is stored under `mm.best2.seed.N`, independent of other seeds and regions.
10. All new UI text exists in `de` and `en`.
11. All node tests pass; CHANGELOG `[Unreleased]` has a player-facing entry.

## Out of scope (follow-ups)

Generated rivers/lakes and bridges, rail, Postauto lines on generated roads, generated viewpoints, extending the real
Hochrhein map with generated villages at its edge, multiplayer in a seed world, time-trial leaderboards across
players, a Web Worker for generation.
