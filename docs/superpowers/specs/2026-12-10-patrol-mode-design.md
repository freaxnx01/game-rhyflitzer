# Patrol mode in the game (port from the Zürich PoC) — design (#1698)

## Goal

`?patrol=1` lets the car drive the region on its own in loops around a centre and lists what looks wrong, in a findings
panel kept in `localStorage` with *copy* and *clear* — the PoC's patrol (`poc/webgpu-zuerich`, README "Patrol", #1535,
#1547), rebuilt on the game's own autopilot, road graph and ground probes instead of copying the PoC's.

## What exists (reuse, do not duplicate)

- **Road graph and A\***: `route.js` `buildGraph`, `snapToGraph`, `findRoute`, `cumulative`, `pointAt`, `routeSignals`
  (`route.js:114-207`). The game builds the graph once per layer state in `autoGraph()` (`game.js:5042`).
- **Autopilot driver**: `route.js` `autoStep(st, car, dt)` returns gas/brake/steer and `drive | arrived | off-route | stuck`
  (`route.js:307`); `game.js:5237` `autoInputs(dt)` feeds it into `stepCar` (`game.js:6303`). The patrol drives with the same
  `autoStep` on its own route object.
- **Ground probes (#1248)**: `groundscan.js` `roadProbes`, `scanProbes` and `game.js:6183` `rolesTopAt(roles)` — the
  nightly road-vs-ground scan. The patrol runs the same probe test, only near the car.
- **Heights**: `terrainH`, `groundH(x,z,y)`, `openWaterAt`, `roadSurfH` (`game.js:815, 1119-1150`); deck-end drops
  `__mm.deckEndDiscDrops` (`game.js:1446`).
- **#1248 visual patrol** (`scripts/patrol.py`): offline screenshots along a named route. Different tool, left alone.

The PoC modules are not imported: they read the PoC's world format (`world.json`, `plinthBase`, facade modes, WebGPU
vertex-buffer limits). Their pure parts are ported where they fit.

## Design

### Start and stop

- `?patrol=1` starts after load, centre = the car's start spot; `&pcx=..&pcz=..` (world metres) and `&pr=..` (radius,
  default 600 m) override. Prefixed names: `r`/`cx` are too generic for the game's growing query string.
- **No key.** Every letter A–Z is bound somewhere (`controls.js`, `pause.js` own `P` and `Escape`), and the patrol is a
  test tool, not a player feature.
- Any autopilot take-over key (`TAKE_OVER_KEYS`, `route.js:31`) or the panel's *Ende* stops it.
- `window.__mm.patrol` exposes `{ running, progress, findings, counts, start(opts), stop(), report(), copy(), clear() }`.

### Route (`patrolroute.js`, pure)

From the centre, one loop per 100 m of radius up to `r`; each loop is waypoints about 80 m apart on its circle, snapped to
the graph (`snapToGraph`, reach `max(30, 0.35·radius)`), chained with `findRoute`. A leg longer than 2.5× the straight
line + 120 m (the other bank of the Rhine) is skipped. Legs are joined into one route object with the same shape
`findRoute` returns (`pts, cum, road, len, joints`) plus `ring` per point, so `autoStep`, `routeSignals` and the Navi line
work on it unchanged. Deterministic.

### Driving

A `PATROL` state in `game.js` holds `{ on, st, findings, fall, scanner, t }`. `autoInputs` returns the patrol's inputs
while `PATROL.on` (`autoStep` on `PATROL.st`). On `stuck`: a *stuck* finding, the car is placed 10 m further along the
route (`pointAt`) and `stuckT` resets. On `off-route`: the car is placed back at `st.s`. On `arrived`: the patrol ends
with a toast.

### Checks (`patrolchecks.js`, pure; accessors passed in)

Run every 0.25 s for entries within 60 m of the car, each entry once (a scanner over a grid of entries).

| Kind | Measured | Threshold | From PoC |
|---|---|---|---|
| `house` Haus schwebt | OSM house base (min `terrainH` over its ring, as `osmBuildingDraw`) over the lowest `terrainH` along its drawn rect edges (1 m steps) | 0.5 m | yes |
| `water` Gelände im Wasser | `terrainH` over `openWaterAt` on a 6 m grid, not under a road surface | 0.3 m | yes |
| `deck` Brückenstufe | a deck end's disc drop (`deckEndDiscDrops` logic) | 0.4 m | yes |
| `road` Gras über Strasse | `roadProbes` probe: green top over road top (`scanProbes`) | `SCAN.tol` | replaces "Strasse vs. Gelände" with the #1248 test |
| `fall` Auto stürzt | landing y lower than take-off y | 1 m | yes |
| `sunk` Auto versinkt | `groundH` over the body's four corners (±2 m along, ±0.9 m aside, pitched as drawn) | 0.25 m | yes, merges "Auto im Gelände" |
| `stuck` Auto steckt fest | `autoStep` status `stuck` | — | yes |

Not ported: *Dach schwebt* (WebGPU's 8-vertex-buffer limit and facade modes do not exist here; `osmBuildingDraw` puts
the roof at `base + h` on the walls by construction), *Gelände an der Fassade* (needs the PoC's window-row data).

A finding is `{ kind, id, x, z, value, key }`; one per `kind:id` (water/fall/sunk/stuck: id = 24 m cell).

### Panel and storage (`patrolreport.js`, pure; markup in `index.html`)

Top-right `#patrol` panel (hidden unless running or findings exist): progress (`km of km`, loop n/N), a counter per kind,
findings newest first, buttons *Funde kopieren*, *Liste leeren*, *Ende*. Findings stay in `localStorage`
`mm.patrolFindings` (newest 500, try/catch) and come back after a reload; a new patrol adds to the list. Copy text: a
header (version from `version.js`, date, centre, radius, counts) and one line per finding, oldest first:
`Haus schwebt · 0.8 m · x 12.0 z -40.5 · id 4711 @12.0,-40.5 id=4711 kind=house`. Clipboard via `navigator.clipboard`, as
`copyDebug` (`game.js:9388`). Labels de/en in `strings.js`.

## Acceptance criteria

- `?patrol=1` drives loops around the start without input; `__mm.patrol.running` is true and progress grows.
- A take-over key or *Ende* stops it; the car is the player's again.
- Each check kind has a node test against a failing and a clean case.
- Findings survive a reload; *Funde kopieren* puts the report on the clipboard; *Liste leeren* empties panel and storage.
- No new import name collides with a top-level name in `game.js`; no new key binding.

## Consequences

- A patrol run re-poses the car (stuck, off-route): race timers are meaningless while it runs.
- The first patrol builds the road/green triangle indexes (`rolesTopAt`), a one-off cost of the nightly scan (seconds).
