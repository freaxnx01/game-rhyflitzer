# Rhyflitzer 2 — one game, several worlds, WebGPU

Date: 2026-12-10 · Status: design, awaiting maintainer approval

## Intent and why

The maintainer wants **Rhyflitzer 2**: the Rhyflitzer driving game with a WebGPU renderer and
several worlds — **Hochrhein**, **Zürich** and later **Basel**. The Zürich WebGPU PoC
(`poc/webgpu-zuerich/`, live since #1551) proved the world side: streamed 500 m tiles,
facades, WebGPU look. The main game (Rhyflitzer 1, "Hochrhein") holds everything that makes
it a game: ~25 cars plus bus, tanker/trailer, heli, train, on foot; race, time trial, blitz,
hunt, delivery, cruise, tutorial, hideout, Postauto; WebRTC multiplayer; sound, radio, HUD,
i18n, saves. Rhyflitzer 2 brings both together.

**Rhyflitzer 1 must stay graphically unchanged.**

## Goals

- One repo, **two entry pages**: Rhyflitzer 1 at `rhyflitzer.ch/` (today's page, WebGL),
  Rhyflitzer 2 at `rhyflitzer.ch/2/` (`three/webgpu`, WebGPU with its WebGL2 fallback).
- Game logic (physics, vehicles, modes, multiplayer, sound, HUD, i18n, saves) is **shared**:
  a logic fix lands in both games.
- Game systems talk to the world only through a **world interface** (`WorldView`, the PoC's
  contract in `poc/webgpu-zuerich/js/zuerich-worldview.js`, extended as needed). Hochrhein and
  Zürich (later Basel) are implementations of it.
- **First milestone:** in Rhyflitzer 2, pick Zürich in the menu and drive freely with every
  car. Hochrhein is also playable in Rhyflitzer 2.

## Non-goals

- No new graphics in Rhyflitzer 1. No backport of the WebGPU look to it.
- Zürich/Basel are not playable in Rhyflitzer 1 (their tile materials are node/TSL materials
  that need `three/webgpu`).
- No rewrite of `game.js` in one go; no new framework, bundler or `package.json` (buildless
  stack rules still apply).
- Modes in Zürich/Basel are not part of the first milestone.

## Anti-goals (a failure even if it works)

- Rhyflitzer 1 looks or behaves different after any step: its screenshot/visual tests and the
  full browser suite are the gate; a red visual test in R1 blocks the step.
- The game is unplayable for weeks: every PR leaves both entry pages playable.
- Two code bases that drift apart (a fork, or copying modules into `r2/`).

## Constraints

- Buildless static site on GitHub Pages; three.js r187 via importmap (both games pin the
  same version).
- Existing browser test suite (~2 h full, GPU browser) and node tests stay green after every
  PR; tests are never loosened.
- `game.js` (~10.3k lines; builds `WebGLRenderer` at module top level, loaded as one module script) is edited by many feature PRs: refactor PRs must be small and land
  quickly to limit conflicts.
- WebGL GLSL code that does not run under `three/webgpu`: `ShaderMaterial` sky, backdrop and
  car environment (game.js ~2946/2952/3451), `onBeforeCompile` patches (tree crowns ~3226/3246,
  tyres.js:216). These stay as they are for R1 and get TSL equivalents for R2.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Rebuild the main game in place: split `game.js` along the seams R2 needs, Hochrhein as first `WorldView`, a second (WebGPU) render path for R2, Zürich tiles through the same interface | Game and tests stay green throughout, live rollout in steps; long refactor phase before Zürich is drivable in the game |
| B | The PoC becomes Rhyflitzer 2: port game systems into the PoC | Modern base at once, but everything is rebuilt without the behaviour test net; two games for a long time; fixed bugs return |
| C | New repo | Cleanest structure, most expensive, nothing playable for months |

For coexistence of R1 and R2: **one repo, two entry pages** (chosen) vs freezing R1 as a tag
(no more fixes for R1) vs a fork (drift, double fixes).

The maintainer chose A, one repo with two entry pages, R2 at `/2/`, and the first milestone
"drive in Zürich".

## The how (as decided)

Target layout (names are the builder's call):

```text
index.html        → Rhyflitzer 1   WebGLRenderer, GLSL, Hochrhein   (look unchanged)
2/index.html      → Rhyflitzer 2   three/webgpu, TSL, Hochrhein + Zürich (+ Basel later)
shared            → world interface, physics, vehicles, modes, net, sound, HUD, i18n, saves
R1 only           → today's WebGL render setup and shaders
R2 only           → WebGPU render setup (look from poc/webgpu-sisseln and poc/webgpu-zuerich),
                    tile streamer, world selection
```

Phases (estimates from current pipeline + subagent throughput; ranges, not promises):

1. **World access** (~8–12 PRs, 1–2 weeks). Move the world queries out of `game.js` into a
   Hochrhein world module that implements `WorldView`: `terrainH`, `groundH`,
   `surfaceGroundH`, `nearestRoadPoint`, `bridgeSurfaceAt`, `waterLevelAt`, `heliGround`,
   `caveInside`, the road/OBB grids and `LEVELS`. All callers in `game.js` and modules switch
   to the interface. Behaviour identical; R1 unchanged.
2. **Second render path** (~5–8 PRs, 1–2 weeks). Separate rendering from game logic in
   `game.js` (scene setup, materials, sky, lights, post) behind a small render interface.
   R1 keeps today's WebGL implementation untouched. R2 gets a `three/webgpu` implementation
   with TSL equivalents of the GLSL pieces. The R2 page runs Hochrhein.
3. **Zürich in R2** (~6–10 PRs, 1–2 weeks). World selection in the R2 menu; the PoC's tiled
   world (`createTiledWorld`, streamer, tile data in `poc/webgpu-zuerich/data/`) becomes the
   Zürich `WorldView`; start pose, minimap/map, all cars drivable. **Milestone.**
4. **Afterwards** (ongoing): vehicle special cases (train, on foot, trailer, heli) through the
   interface; modes per world with routes/checkpoints as world data; multiplayer per world;
   the PoC's WebGPU look (facades, TSL materials) as R2's look for Hochrhein too.
5. **Basel** (parallel, independent of 1–3): data pipeline like Zürich (OSM, buildings,
   terrain, facades), then a third `WorldView`.

During phases 1–2, new features that touch `game.js` are scheduled around the refactor
(not frozen, but sequenced to avoid conflicts).

## Decisions from the builder check

Maintainer decided:
- **First milestone vehicles:** all ~25 cars including their special physics (nitro, tip-over, crash/wreck, underwater) **plus the bus**. Tanker/trailer, heli, train and on foot come later (phase 4).
- **R2 look for Hochrhein:** first a 1:1 port of R1's look to TSL (phase 2; gate: R2-Hochrhein screenshots compared against R1's baselines at fixed views), the PoC's WebGPU look afterwards, step by step.
- **Devices:** desktop/laptop first (WebGPU, or `three/webgpu`'s WebGL2 fallback); phones run if they run (the PoC already uses 1000 m tile range on touch); quality tiers later.

Answered by the PoC (Zürich world contract):
- **Unloaded tiles:** world queries stay synchronous; where a tile's detail is not built the coarse terrain answers (never a hole). The start ring is loaded before play starts; jumps/teleports await `ensureLoaded`. Tile range 1500 m (1000 m on touch), unload 300 m further out.

My calls (maintainer may override when reading):
- **World chosen per page load** (`/2/?map=zuerich`, menu writes it and reloads; `?world=` is taken by R1's generated worlds), no live switching: the `WorldView` is injected once; a Zürich session never loads Hochrhein data.
- **Hochrhein-bound systems are off in Zürich** for the milestone: Postauto/timetable, deliveries, hideouts, caves/levels, Rhine specials, region radio logic, tutorial triggers. On in Zürich: sound, HUD, the PoC's minimap/map and jump search.
- **Storage:** language and settings shared (same origin; `gg-lang` already is); R2 records/saves under their own key namespace (`r2.*`) so R1's save format never has to change for R2.
- **Multiplayer:** rooms separate per game for the milestone; a world id joins the room handshake when multiplayer comes to R2.
- **Gate per PR:** targeted browser tests for what the PR touches plus R1's visual tests whenever rendering code is touched; the full suite runs in the nightly (Linux + Windows GPU runners). R2 gets its own browser tests on the GPU browser from phase 2 on.
- **PWA/service worker:** if R1 has one, R2 gets its own scope under `/2/`.

## Left to the builder

- Module and file names, the exact `WorldView` extensions Hochrhein needs, how the render
  interface is cut, the order of PRs inside each phase.
- How R2 shares modules with R1 (relative imports from `2/index.html`, importmap entries).
- How `rhyflitzer.ch/2/` is linked from R1 (a menu entry is enough at first).
- The PoC stays as the workbench for world and look until phase 3 consumes it; whether its
  directory moves or is imported in place.
