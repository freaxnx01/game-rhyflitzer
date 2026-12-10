# Mountains on the horizon for generated worlds (#1309)

## Intent

Generated worlds (`?world=<id>`, region editor) have measured terrain only inside their 4 × 4 km frame and an empty
horizon. For Swiss places that loses the most recognisable thing about them: from Spiez (`?world=ccaa98cb540b`) the
Niesen, the Stockhorn and the Bernese Alps (Eiger, Mönch, Jungfrau ~30–35 km away) are simply missing. The Hochrhein
region already has a horizon backdrop (#593, #617); generated worlds should get the same, scaled for Alpine distances
and heights.

## Goals

- Every newly built generated world ships a `backdrop.mmh` next to `terrain.mmh`, and the game draws it.
- Alpine peaks 20–45 km away are visible as recognisable silhouettes, not dissolved into the haze.
- High ground reads as rock and snow, not as Black Forest green.

## Non-goals

- Drivability of steep terrain inside the frame (hillsides, the Niesen foot) — separate concern.
- Snow on the play terrain or a winter look (#1302).
- Backfilling worlds that are already built: they get a backdrop when they are rebuilt.
- Putting the backdrop into the saved-world zip (`worlds.js` `PARTS`, `LIMITS`).

## Anti-goals

- A failed Copernicus read must never fail a world build. The horizon is decoration.
- The Hochrhein look (#617 tuning) must not change.

## Approaches

1. **Reuse `pipeline/backdrop.py` in the worker build (chosen).** `region.build_world` calls the existing grid,
   DEM and heights functions with a larger pad, writes `backdrop.mmh`, the API serves it, and the game fetches it
   like the Hochrhein one. Small change: one more file and the same code path the game already uses.
2. **A separate, coarser "far ring" (e.g. 1 km grid out to 80 km) on top of today's 18 km pad.** Covers more
   distance for fewer triangles, but needs two meshes, two files and seam handling. Too much for the gain: 45 km
   already covers the Bernese Alps from the Thunersee.
3. **Client-side DEM fetch (browser reads Copernicus COGs).** No worker change, but a slow, network-heavy start on
   every load, CORS dependence on AWS, and no cache. Rejected.

## Design

### Pipeline (`pipeline/region.py`, `pipeline/backdrop.py`)

- New `backdrop.build(play_hdr, play_h, out, cache, pad, haze_len)` in `backdrop.py` that does what `main()` does
  (grid → `copernicus_dem` → `heights` → `write_mmh`) and adds `hazeLen` to the header. `main()` calls it with the
  Hochrhein defaults, so the Hochrhein file is reproducible unchanged (no `hazeLen` there → game default).
- Generated worlds: `PAD_GENERATED = 45000.0`, `STEP = 250` (unchanged), `HAZE_LEN_GENERATED = 30000.0`.
- `region._world` builds the backdrop right after `_terrain` (inside the existing `terrain` progress step — no new
  step name, so `editor/api.js` `BUILDING` needs no change). Wrapped in `try/except Exception`: on failure it logs a
  warning and the world builds without a backdrop.
- When the backdrop is built, `world["sources"]` gets `backdrop.SOURCE` (Copernicus licence notice), so `meta.json`
  and the licence text carry it. When it fails, no Copernicus source.
- `"copernicus"` joins `region.TILE_CACHES`, so the per-bbox mosaic cache (~15 MB per world) is pruned like the
  swisstopo tile caches.
- `build_world` returns `"backdrop"` in its file dict only when the file exists.

### Service (`service/rhyflitzer_api/app.py`)

- `FILES["backdrop.mmh"] = ("application/octet-stream", "public, max-age=86400")`, same CORS as `terrain.mmh`.
- A ready world without `backdrop.mmh` (built before this change, or the backdrop failed) answers
  `404 unknown "no such file"` for it — **not** the `expired` answer the vanished-folder check gives today, which
  would be wrong for an optional file.

### Game (`worlds.js`, `regions.js`, `game.js`, `backdrop.js`)

- `worldUrls(host, id).backdrop = ${host}/worlds/${id}/backdrop.mmh`.
- The backdrop fetch at `game.js:10277` drops its `!GEN` guard: a generated world fetches
  `worldUrls(worldHost(location.href), WORLD_ID).backdrop` (also for a world opened from a saved file — a 404 is
  ignored as today); a fixed region keeps `REGION.backdrop`.
- **Draw scale per backdrop.** `backdropScale(hdr, far)` in `backdrop.js` returns
  `min(BACKDROP_SCALE, 0.95 * far / reach)` where `reach` is the hole centre's distance to the farthest grid corner
  plus the hole's half diagonal (the camera can stand anywhere in the frame). Hochrhein stays at 0.08; a 45 km pad
  gives ~0.058. `buildBackdrop` stores it; the per-frame update uses it instead of the constant.
- **Haze length per backdrop.** `hazeAt(d, y, len = HAZE.len)`; the shader's `len` uniform is set from
  `hdr.hazeLen ?? HAZE.len`. At 35 km: 0.95 haze with 10 km (today), ~0.84 with 30 km — the snow-lit crests stand
  out of the sky's horizon colour, the lower ridges still layer.
- **Rock and snow.** `backdropMesh` tints by relative height as today, then blends towards rock (`#7b776f`) from
  1800 m a.s.l. and snow (`#eef1f4`) from 2400 m a.s.l., using `y + hdr.base` (blend over 300 m each). The Hochrhein
  backdrop never reaches 1800 m a.s.l., so its tints are unchanged (asserted in a test).
- `horizon()` (debug probe) searches out to the grid's reach instead of a fixed 40 km.

## Constraints

- Worker build: 3 GB resident cap, 600 s job timeout. Estimated DEM mosaic for a 94 × 94 km box at 2″ is
  ~1500 × 2300 floats (~14 MB) plus a filtered copy — far below the cap. The Copernicus read is a handful of
  anonymous range reads on up to 6 COG tiles; expect 10–60 s.
- Buildless game: no new dependency. Copernicus data is free and anonymous (AWS Open Data); no credentials.

## Acceptance

- A generated world build writes `backdrop.mmh` (MMH1, `kind: "backdrop"`, `hole` = the play extent, `hazeLen`),
  and the Copernicus source appears in `meta.json` `sources`.
- A Copernicus failure (exception from the DEM read) still produces a ready world without `backdrop.mmh` and
  without the Copernicus source.
- `GET /worlds/<id>/backdrop.mmh` serves the file with the terrain cache/CORS headers; a world without it answers
  404 `unknown`, never `expired`.
- In the game, a generated world with a backdrop shows it (`__mm.backdrop().loaded && visible`), with
  `scale` below 0.08; without one, the game starts normally and `loaded` is false.
- Hochrhein: same scale (0.08), same haze, same tints as before.

## Left to the builder

- Exact rock/snow colours and blend widths (tune by eye in a playtest of Spiez).
- Whether to log the backdrop's build time in the worker log (recommended: yes, one line).
