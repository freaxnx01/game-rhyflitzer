# Road-cut deck boxes: one swept slab instead of 10 m boxes (#1614) — Design

## Intent

#1044 gave every road deck over a kept road cut a 1.2 m concrete box (`game.js:2740-2751`), so the underpass reads as a
real bridge seen from the cut. The box is built from flat, unpitched `box()` pieces, one per 10 m of deck, each clipped
once at its midpoint. Three visible leftovers in #1614 follow from that construction:

- **Humped / sloped decks:** each piece's top sits under the lowest of three samples (ends, middle). Between them the
  deck surface rises above the box top by up to the hump, and the 0.6 m slab strip under the road
  (`game.js:2719-2720`) no longer reaches down to it: a slit to the sky seen from the cut.
- **Kaistenbergstrasse** (w4985554 / w4985555, the A3 carriageways, overlapping 2.7 m in plan): a piece is clipped to
  its share of the gap at its **midpoint** only (`dualClip(b.r, twins, mx, mz, …)`), while the asphalt ribbon clips per
  vertex. Where the pair converges along a piece, the box end reaches over the twin's road (reported 0.1 m above it;
  #1328 fixed the 0.66 m version and tests `over <= 0.1`, `tests/test_kaistenberg_decks.py:45`).
- **Murgtal viaduct** (w154394930, east end (4371.9, -1187.9)): only decks in `ROAD_CUT_DECKS` get a box. The viaduct
  goes on as w374239097, which is not over a cut, so the 1.2 m underside steps to the 0.6 m slab at the join.

## Scope of #1614 after this enrichment

#1614 listed five independent defects and allowed a further split. This spec covers the **three deck-box defects**,
which share one block of code. The other two move to their own issues (created during this enrichment, linked from
#1614's body):

- **Hebelweg crest** (cut arm at w319322076): cause unknown, needs a headless reproduction before any design.
- **Wall-foot wedges** (every cut, rail too): a change to the 1 m cut mesh (`CUT_N`, `PATCH_BLEED`, `cellFlips`) that
  touches every cut and the build time.

## Goals

1. **One swept slab per deck, following the deck.** Replace the per-10 m `box()` loop for road-cut decks with a closed
   slab swept along the deck at 1 m rows: at every row the top is `surface - 0.02`, the bottom `surface - UNDERPASS.deck`,
   so the slab follows humps and slopes exactly (no row-to-row error beyond the 1 m chord of the surface).
2. **Per-row twin clip.** Each row's left / right reach is `min(half, dualClip(...))` evaluated **at that row**, the
   same clip the deck's asphalt ribbon uses (`game.js:2716`), so the slab never reaches past where the drawn road
   becomes the twin's.
3. **Joined decks get the slab too.** The slab set is `ROAD_CUT_DECKS` plus every `ROAD_DECKS` deck joined to one
   end-to-end (an end within `DECK_END_JOIN` = 0.5 m of an end of a deck already in the set), transitively. The
   Murgtal underside is then one 1.2 m slab across w154394930 → w374239097.
4. **Measurable.** A debug hook `__mm.deckSlabs()` exposes the slab rows; Playwright asserts the invariants on the real
   world, node tests assert them on synthetic decks.

## Non-goals

- Rail-deck stone boxes (`game.js:2731-2738`): not reported, unchanged.
- The slab strip, parapets and seat pads of generic decks (`game.js:2716-2728`): unchanged.
- Trough wall tops (`decksOver`, `game.js:2760`): they read `UNDERPASS.deck`, not the box, and are unchanged.
- Hebelweg and the wedges (split out, above).

## Anti-goals

- Any change in the kept-cut set, floors or seats: `tests/test_road_underpass.py`, `tests/test_deck_end_discs.py`,
  `tests/test_kaistenberg_decks.py` and `tests/test_world_fingerprint.py` stay unedited and green. The slab is drawn
  geometry only; no physics or height query reads it.
- A slab that lowers a joined deck's underside onto the ground or a road below it.

## Approaches considered

- **Swept slab from per-row samples (chosen).** One pure function computes the rows (position, normal, reach, top,
  bottom); `game.js` turns them into a closed mesh (bottom, two sides, two end caps). Fixes all three defects at the
  root, testable in node, fewer draw pieces than today's boxes (one mesh per deck).
- **Shorter boxes (resample at 2 m instead of 10 m).** Cheapest diff, but still flat boxes: a 2 m piece on a 5 %
  slope still leaves a 0.1 m step at every joint, the midpoint clip still misses converging twins, and Murgtal is
  untouched.
- **Pitched boxes (rotate each piece to the chord).** Fixes slope, not humps or the clip; `box()` has no pitch, so it
  needs a new helper anyway, for less than the swept slab gives.

## Design

### `deckSlabRows(pts, { step, surfaceAt, clipAt, half, depth, gap })` — `world.js`, pure

- Resample `pts` at `step` (1 m) along its length (rows at every original vertex too, so corners are kept).
- Per row: `{ x, z, nx, nz, l, r, clipL, clipR, top, bottom }`. `(nx, nz)` the unit left-to-right normal, averaged over the two
  adjacent segments (a mitre, as `ribbonGeo` does). `l` / `r` = `min(half, clip.l)` / `min(half, clip.r)` with
  `clip = clipAt(x, z, nx, nz)` (`{ l: Infinity, r: Infinity }` when not twinned). `top = surfaceAt(x, z) - gap`,
  `bottom = surfaceAt(x, z) - depth`.
- Callers pass `half = b.r.w / 2 + 0.6` (today's box width), `depth = UNDERPASS.deck`, `gap = 0.02`.

### `deckSlabChain(seeds, decks, join)` — `world.js`, pure

- `seeds`, `decks`: arrays of objects with `pts`. Returns a `Set` of `decks` entries: the seeds plus every deck whose
  first or last point lies within `join` of the first or last point of a deck already in the set, repeated until no
  deck is added.
- `DECK_END_JOIN = 0.5`: export it from `world.js` next to `DECK_END_GAP` if #1057 has not landed it yet (#1057 goal 3
  adds exactly this constant); import it if it exists.

### `game.js`

- `SLAB_DECKS`: `deckSlabChain` over `ROAD_CUT_DECKS` (seeds) and `ROAD_DECKS`, mapped back to the deck objects.
- `deckSlabGeo(rows)`: the closed mesh from the rows (bottom face facing down, the two side faces facing out, the end
  caps), pushed as role `'retaining'`, colour `#c6c5c1`, like today's box. Normals per face, uv by arc length / 6 m
  as the box tiles `[6, 6]`.
- The old box loop is removed; `SLAB_DECKS` are drawn instead, inside the same `ERA_COLLECT` context as today's loop
  (today's loop runs after `ERA_COLLECT = false`).
- `__mm.deckSlabs()`: `[{ id, joined, half, rows: [{ x, z, l, r, clipL, clipR, top, bottom, surface }] }]` per slab deck, `joined` true
  when the deck is in the set only through the chain.

## Acceptance criteria

1. Node: `deckSlabRows` on a humped synthetic deck (parabola, 3 m rise over 40 m) gives `top = surface - 0.02` and
   `bottom = surface - 1.2` at every row; rows ≤ 1 m apart; rows at both ends.
2. Node: on two synthetic converging twins, every row's reach on the twin's side is ≤ its `dualClip` share at that row.
3. Node: `deckSlabChain` adds a deck whose end is 0.3 m from a seed's end, transitively (A–B–C), and not one 0.8 m
   away; an unjoined deck stays out.
4. Playwright (`tests/test_deck_slab.py`): for every slab deck, consecutive rows differ in `top - surface` by
   ≤ 0.001 m (no slit) and `bottom = surface - 1.2 ± 0.001`.
5. Playwright: w374239097 is a slab deck (`joined: true`), and at the w154394930 / w374239097 join the bottoms of the
   two decks' end rows differ by ≤ 0.05 m.
6. Playwright: on every `joined` deck, every row's `bottom` lies ≥ 0.5 m above `__mm.ground(x, z, bottom - 0.1)`
   (the slab does not reach the ground or a road below).
7. Playwright: on w4985554 and w4985555 every row's `l` / `r` is ≤ the `dualClip` share at that row (`clipL` /
   `clipR` in the hook), and at least one row of each is clipped (`l < half` or `r < half`).
8. `tests/test_road_underpass.py`, `tests/test_kaistenberg_decks.py`, `tests/test_deck_end_discs.py`,
   `tests/test_world_fingerprint.py` and `node --test tests/*.test.mjs` green, unedited.
9. CHANGELOG `[Unreleased]` entry for the player.

## Left to the builder

- The exact face winding and uv of `deckSlabGeo` (match the `'retaining'` material: `FrontSide`).
- Whether `deckSlabRows` takes `surfaceAt` per `(x, z)` (as today's `hs`) or per arc length; per `(x, z)` matches the
  existing helpers.
