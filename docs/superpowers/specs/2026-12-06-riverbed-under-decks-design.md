# Riverbed carved under bridge decks (#336) — design

## Problem

Under water, a ridge of terrain about 6 m high runs along the Fridolinsbrücke. The drawn riverbed directly under
the deck stays at DEM level while the Rhine beside it is carved down to the 6 m bed.

## Cause (measured 2026-12-06, headless, measured-terrain world)

| Point | `__mm.bed(x, z).drawn` | `__mm.probe` |
|---|---|---|
| Fridolinsbrücke piers 1–3 | -1.68 / -1.72 / -1.64 | `terrain` same value, `water: null`, `bridge: true` |
| Rhine 20 m beside the deck (-1330.9, 483.4) | -7.17 (bed -7.62, water -1.62) | water present |
| Transect across the middle pier, ±20 m | -7.68 … -1.72 … -7.62 | `bridge: true` from -4 m to +4 m |

The drawn ground comes from `groundVertex` (`game.js:2270`). It asks `waterLevelAt(x, z, 1e4)`
(`game.js:1091`), which returns `null` whenever `onBridge(x, z, 1e4)` hits a deck. With `y = 1e4`,
`bridgeAccepts` (`world.js:841`) always accepts, so every ground vertex under a deck is treated as dry land
and keeps the terrain height. The ground mesh has 16 m cells (`MESH_CELL`, `world.js:37`), so one row of
vertices under the 8.4 m Fridolinsbrücke deck makes a ~30 m wide tent-shaped ridge.

The Holzbrücke deck is only 5.2 m wide, so most 16 m vertices miss it: its piers 2–5 show the carved bed
(-7.49). Pier 1 (-2.02) and pier 6 (-5.97) still show a partial ridge, so the same fix applies there.

Physics is already right: `surfaceGroundH` (`game.js:1117-1122`) uses `waterSurface(...)` directly, not
`waterLevelAt`, so a car under the deck already stands on the carved bed. Only the drawn mesh is wrong.

## Design

1. Split `waterLevelAt` in `game.js`:
   - new `openWaterAt(x, z)`: today's body without the `onBridge` check (keeps the `LEVELS.isSurface()`
     gate, the `waterSurface` lookup and the `streamH` fallback);
   - `waterLevelAt(x, z, y)` becomes `onBridge(x, z, y) ? null : openWaterAt(x, z)`. Same answers as today.
2. `groundVertex` carves wherever there is open water under it, deck or not. Abutments stay uncarved:
   `onBridge(x, z, 1e4)` returning `b.approach` or `fill` keeps the vertex at the terrain, as today.
3. `window.__mm.bed(x, z)` gains a `carved` field: `openWaterAt(x, z) - bedDepth(riverDist(x, z))`, or
   `null` on land. `water`, `depth`, `ground`, `drawn` keep their meaning (tests rely on `water` being
   `null` under a deck).
4. CHANGELOG `[Unreleased]` → `### Fixed` entry for the player.

Rejected:

- Special-casing the stone bridge (`b.kind === 'stone'`): the Holzbrücke and every other Rhine deck have the
  same defect where a vertex falls under the deck.
- Passing a low `y` instead of `1e4` to `waterLevelAt`: `bridgeAccepts` would still accept a deck whose surface is
  within 1.5 m of that `y`, and abutments return regardless of `y`. That depends on deck heights, so it is fragile.
- Changing `__mm.bed().water` to ignore decks: existing tests document `water: null` under a deck.

## Acceptance criteria

- Under each Fridolinsbrücke pier, `__mm.bed(x, z).drawn` lies within 1.0 m of `carved` (measured terrain).
- Across the deck at the middle Fridolinsbrücke pier (±20 m, 2 m steps) the drawn bed varies by less than
  1.5 m, so there is no ridge.
- Under each Holzbrücke pier, `drawn` lies within 1.0 m of `carved`.
- The existing pier tests (`base < drawn - 1`) for both bridges still pass.
- `tests/test_underwater.py` and the rest of `tests/test_fridolinsbruecke.py` / `tests/test_holzbruecke.py` still pass.
- CHANGELOG has a `Fixed` entry.

## Consequences

- Every Rhine bridge deck now has the carved bed under it, not only the Fridolinsbrücke. That includes the rail decks and
  the generic road decks.
- The stone piers' feet (`pierBase`, 1.5 m under the deepest bed) now show only 1.5 m of buried pier. Before, they
  were hidden in the ridge.
- Fish schools and wrecks still avoid points under a deck (`inWater` at `game.js:2861` checks `onBridge` itself), so their placement does not change.
