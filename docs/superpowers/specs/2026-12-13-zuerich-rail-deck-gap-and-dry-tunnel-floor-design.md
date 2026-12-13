# Zürich PoC: blue slivers between the rail decks, glossy spots on the tunnel floor (#1983)

Issue: #1983 (split off #1940, item 3). Scope: `poc/webgpu-zuerich/` and `tests/`. The game, the tiles and the tiler stay as they are.

## What is wrong, measured

Measured 2026-12-13 on `main` (8895e708), GPU browser (WebGPU backend), `__poc.lookFrom` close-ups, and node probes over the
committed tiles. There are **two separate causes**.

### 1. Blue slivers between the tracks of the rail bridge over Tunnelstrasse

- Seen from above (eye -1000 / 34 / 390, looking at -1010.6 / 22 / 398.4, Golden Hour and Mittag alike), the slivers are
  **triangular holes in the ballast bed between the two tracks** of the bridge. Through them one sees the Tunnelstrasse 5.5 m
  below, which lies in the bridge's shadow and reads saturated blue (sky light only). They do not change with the road wetness.
- The two bridge tracks (tile `6_6`, `rail.tracks` indices 18 and 19, kind `bridge`, seat 25.1 to 25.7 m) run **5.4 m apart**.
- The bed is one surface cut out of a 2 m grid by the distance to the nearest track: a point is ballast when it lies within
  `TRACK.bedHalf` = 2.4 m of a track (`poc/webgpu-zuerich/js/zuerich-rail.js:18`, `:777`). Tracks up to 4.8 m apart share it.
  At 5.4 m a 0.6 m strip between them is outside, and the marching triangles on the 2 m grid
  (`zuerich-rail.js:834-873`) turn that narrow strip into a row of triangular holes. On the ground the terrain under the
  hole is the same colour as the ballast's surroundings; on a deck it is the road 5.5 m down.
- The slab under each raised stretch is as wide as its own bed (`deckSlabs`, `zuerich-rail.js:897-909`), so the two slabs
  leave the same 0.6 m gap from below.
- Raised track pairs closer than 7 m and farther than 4.8 m apart occur on 22 of the tiles (node probe over
  `data/tiles/*.json`, nearest raised sample of another track): the spacings cluster at 4.8 to 6.5 m. Above 7 m they are
  separate structures.

### 2. Glossy "water" spots on the tunnel floor and the road in the cutting

- Inside the Ulmbergtunnel, Golden Hour, HUD **"trocken"**: a **mirror puddle reflecting the blue sky** lies on the tunnel
  floor (screenshot diff against `uRoadWetness = 0`: 4539 changed pixels, all on the floor). At Mittag nothing changes.
- The tunnel floor uses the road material (`poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js:231`). That material draws damp
  stains and standing water from a noise field, driven by `cityUniforms.uRoadWetness` (`zuerich-materials.js:116-124`).
  Standing water is mirror-smooth and partly metallic (`zuerich-materials.js:173-184`), so it shows the baked sky of
  `scene.environment` (`lighting.js:264`), which nothing occludes in a tube.
- "trocken" is not dry: Shift+R off keeps the time preset's own wetness (`poc/webgpu-zuerich/js/poc-look.js:12-14`,
  `main.js:325`). Golden Hour is 0.28, Dämmerung 0.55, Mitternacht 0.62 (`lighting.js:43`, `:93`, `:118`): all of them
  have standing water (`roadWetMasks`: puddles from 0.1, full from 0.22). Golden Hour is the start preset (`main.js:313`).
  Mittag is 0.08: no puddles, few damp stains.
- The road in the cutting is the same material on open ground: the same spots, under the head wall's shade.

## Design

### Rail: two raised tracks close together share one deck

New constant `TRACK.deckJoin = 7` (m). Where two **raised** stretches of **different** tracks are at most `deckJoin` apart,
the strip between them is deck:

- **Bed.** The segment index answers the nearest raised segment of another track as well (`near2`). A point is inside the bed
  when `bedHalf - d1 >= 0` (as today) **or** both hits are raised, of different tracks, and `d1 + d2 <= deckJoin`. The signed
  value the bisection uses becomes `max(bedHalf - d1, (deckJoin - d1 - d2) / 2)` for such points. A point outside both tracks
  has `d1 + d2 = 2 * d1 + spacing >= 2 * bedHalf + 4.8 > deckJoin` once `d1 > bedHalf`, so the outer edges do not move.
  The height between the two is the seats interpolated by distance, `(y1 * d2 + y2 * d1) / (d1 + d2)`, never under the
  ground. Ground tracks are unchanged. The segment index's reach grows to `max(bedHalf + 2 * bedCell, deckJoin)` and the
  bed's cell walk to `deckJoin / 2` for raised segments, so the cells between a pair are visited and both hits are found.
- **Slab.** On the side that faces a raised stretch of another track within `deckJoin`, the slab reaches half way to it plus
  5 cm (`max(bedHalf, spacing / 2 + 0.05)`); the other side stays at `bedHalf`. Per point, through `offsetPolyline`'s
  function form (`world.js:104`).

### Road: dry means dry, and a tube never gets rain

- **Tunnel floor.** A new `createTunnelFloorMaterial()` in `zuerich-materials.js`: the road surface with wetness fixed at 0.
  `createRoadSurfaceMaterial(wetness = cityUniforms.uRoadWetness)` takes the wetness node as a parameter (not a flag);
  `roadWetMasks(field, drainage, wetness)` likewise. The tunnel floor part asks the cache for `'tunnel/floor'`.
- **"trocken".** In the Zürich copy of `poc-look.js`, `roadWetness(preset, false)` returns
  `Math.min(preset, DRY_ROAD_WETNESS)` with `DRY_ROAD_WETNESS = 0.08` (Mittag's own value: no standing water). "nass"
  (Shift+R) is unchanged at 0.9. The New York and Sisseln copies are not touched.

## Not part of this

- The blue cast of shaded road (sky light only, #1577). It made the holes stand out; it is not the hole.
- The portal, cutting and wing walls of #1940.

## Tests

- Node (`tests/poc-zuerich-rail.test.mjs`): synthetic pairs — raised 5.4 m apart: the midpoint is bed, at the seat height;
  raised 8 m apart: the midpoint is not bed; ground 5.4 m apart: the midpoint is not bed; the outer edge of a raised pair
  stays at `bedHalf`. Slab of a raised pair 5.4 m apart covers the midpoint from below; a single raised track's slab is
  `bedHalf` on both sides. The fixture bed and slab tests widen their reach for raised pairs to `deckJoin / 2`.
- Node (`tests/poc-zuerich-look.test.mjs`): `roadWetness` dry caps every preset at 0.08, wet stays 0.9.
- Node (`tests/poc-zuerich-tunnel-mesh.test.mjs`): the floor part asks the cache for `'tunnel/floor'`.
- Browser (`tests/test_poc_webgpu_zuerich.py`): after load (Golden Hour, trocken) `state().roadWetness` is 0.08.
- Look check on the GPU browser by hand: the two close-ups above, before and after.
