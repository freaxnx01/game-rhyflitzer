# Depot: long vehicles get real models, no model → box → model loop (#1032)

## Intent

At the vehicle depot the parked vehicles come in late, turn back into grey covers and then load again, and the long
vehicles (bus, Fizz, mixer, Blaze, tanker, harvester) stay grey covers although they fill the view. The fix ends both:
a vehicle the player is looking at becomes a real model and stays one while the player is at the depot.

## Still true after the depot moved (#1301)

The issue was written for the DSM car park. The depot now sits on the meadow at x 400, z 170 (`depot.js:9`), but the
logic is the same and so is the bug. Measured with `depotLayout` + `depotWants` over the real vehicle table (node, no
browser):

| Player at | `load` (6 real models) |
|---|---|
| west end (`depotStart`, 338/170) | estate, newbeetle, modelt, hyper, mclaren, coupe |
| strip centre (400/170) | wobbler, delorean, tumbler, knight, mini, beetle |
| car-row middle (370/180) | beetle, mini, bulldog, knight, rally, tumbler |
| east part (430/165) | harvester, tanker, blaze, fizz, mixer, bus |

From the centre the long row (x 443–463, 45–63 m away, 7.8–18.3 m long) is all covers, while six 2 m cars 15–30 m away
get the models. There are now **six** long vehicles (the tanker #1103 joined).

Causes (unchanged from the issue, now in `game.js`):

- `depot.js:64` `depotWants` ranks by distance only; the margin is a count (`nearMax 6` → `keepMax 8`).
- `game.js:8217` `freeDepotSlot` evicts the downloaded file (`evictVehicleModel`) the moment a slot leaves `keep`, so
  coming back downloads it again (seconds of grey on GitHub Pages).
- `game.js:8223` `requestDepotModel` downloads through one `loadChain`, one file after the other.

## Goals

- From the strip centre, the long vehicles that look biggest get real models.
- Walking/driving back and forth inside the depot never downloads a file twice.
- A built model is not dropped by a small step; when it is dropped and comes back, it is rebuilt from the cached
  file (one frame), not downloaded.
- Several files download at once.

## Non-goals

- No change to the cover shapes (#1045), the layout, the boarding, the solids, the 1952 hiding.
- No change to how far the depot is built or shown (`build`, `show`).

## Anti-goals

- More real models alive at once than today's ceiling (`keepMax 8`) — #807 exists because all 21 at once crashed a
  weak GPU.
- Files that stay cached after the player has left the depot (the #807 test at 600 m must still see `cached = []`).

## Approaches considered

1. **Rank by apparent size (span ÷ distance), one budget** — the long vehicles win on their own when they look big,
   the cars win when the player stands by them. One rule, same ceiling. **Chosen.**
2. Own budget for the long row (e.g. 6 cars + 3 long) — simple, but raises the number of live models to 9+ and still
   ranks the long row by distance, so from the car row the 3 nearest long ones load even when tiny on screen.
3. Real frustum test (what the camera sees) — most precise, but needs the camera in a pure module and changes every
   frame the player turns, which brings the flicker back.

## Design

### 1. `depotWants` ranks by apparent size (`depot.js`)

- score = `s.span / max(d, 1)`, d = distance from the player to the slot origin (as today). `span` is already on every
  slot (`depotLayout` → `placed`). A slot without a finite `span` throws (fail fast).
- Candidates for `load`: slots within `near` (unchanged), never the driven id, sorted by score descending (stable),
  the first `nearMax`.
- `keep` (hysteresis by score, not only count): `cutoff` = the score of the last `load` entry when `load` is full
  (`nearMax` entries), else 0. `keep` = slots within `keep` radius whose score ≥ `cutoff × keepRatio`, sorted by score,
  capped at `keepMax`. New config `keepRatio: 0.6`. `load ⊆ keep` always.
- Return shape unchanged: `{ load: string[], keep: Set<string> }`.

### 2. Files stay cached while at the depot, LRU-capped (`depot.js` + `game.js`)

- New pure function `depotEvictions(owned, lastWanted, keep, now, dist, cfg)` returns the ids whose file to give back:
  - all of `owned` when `dist > cfg.show` (the player left the depot);
  - otherwise, when more than `cfg.cacheMax` (new, 12) are owned: the least recently wanted ones not in `keep`, until
    `cacheMax` remain. `lastWanted` is a `Map<id, time>` updated each frame for every id in `keep`.
- `game.js`: `freeDepotSlot` only removes the parked mesh; it no longer evicts the file. `stepDepot` stamps
  `DEPOT_S.lastWanted` for every id in `keep`, then evicts what `depotEvictions` returns (still guarded by `canEvict`).

### 3. Parallel downloads (`game.js`)

- `DEPOT.loadMax: 3`. `requestDepotModel` puts the id in `DEPOT_S.queued`; a pump starts downloads while fewer than
  `loadMax` run, in the current `wants.load` order; each finished download pumps again. A queued id no longer in
  `wants.load` when its turn comes is dropped (as today).

### Debug hook

`window.__mm.depot()` adds `downloads` (a running count of depot-started downloads since page load) and `loading`
(in flight now), so a test can prove a file was not fetched twice.

## Assumptions left to the builder

- Distance to the slot origin, not the footprint centre — the difference (≤ 3 m for the tanker) changes no ranking
  that matters.
- Exact numbers `keepRatio 0.6`, `cacheMax 12`, `loadMax 3` are first guesses; a playtest may tune them.
