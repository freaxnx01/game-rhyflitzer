# Weak-hardware performance measurement (#550) — 2026-12-11

Before a possible newspaper mention, issue #550 asks for numbers, not impressions: how long the game
takes to load on a weak device, how expensive the heavy scenes are, how much memory it needs, and what a
reader without WebGL sees. This note is the committed report of `scripts/perfprobe.py`'s run; the raw
JSON stays in the probe's `--out` directory (not committed). The follow-up issues at the end are
**proposals, not filed**.

## Setup

- **When / where:** 2026-12-11, GitHub-hosted Linux runner (4 vCPU EPYC 7763, 16 GB RAM), headless
  Chromium (Playwright 1.63) with SwiftShader (`shots.ARGS`), cache disabled — a cold first visit per profile.
- **What:** game code at `main` 59b3e32 (the probe changes no game code; the probe itself is at 09984f1).
  `python3 scripts/perfprobe.py --out <dir>` serves the repo, throttles via CDP, drives the real game
  (goto → start screen → Start → world), then measures 10 s per heavy scene. Rerun it after every
  performance follow-up for before/after numbers.
- **Read the fps column as a floor, not a device's fps.** SwiftShader is software GL; headless it draws
  under 1 fps — slower than any real device. The ranking below therefore leans on the hardware-independent
  numbers: load-stage ms under CPU throttling, bytes, draw calls, triangles, sim EMA, JS heap. Real fps
  comes from the checklist at the end.

| Profile | CPU throttle | Network down / up / RTT | Viewport |
|---|---|---|---|
| `baseline` | 1× | none | 1280×720, DPR 1 |
| `laptop` | 4× | 10 / 2 Mbit/s, 40 ms | 1280×720, DPR 1 |
| `phone` | 6× | 4 / 1 Mbit/s, 150 ms | 412×915, DPR 2.625, touch |

Scenes: the Sisseln drive (Hinterdorfstrasse, x 1620 / z −468, <kbd>W</kbd> held), the Hideout (placed at
`hideout().mouth`), the prop yard (at `yard().start`, the Crash-Platz rows). `physMs` is the game's own EMA
of the simulation step (`game.js:10199`); on SwiftShader only a handful of frames tick per window, so those
values are early-EMA **lower bounds** — the throttle scaling is the signal, not the absolute number.

## Results

From the probe's `summary.md` (fps floor = SwiftShader, not a device):

| Profile | Start screen | World loaded | Transferred | Heap | sisseln: fps floor (SwiftShader) / calls / tris / sim ms | hideout: fps floor (SwiftShader) / calls / tris / sim ms | props: fps floor (SwiftShader) / calls / tris / sim ms |
|---|---|---|---|---|---|---|---|
| baseline | 34.5 s | 37.2 s | 25.2 MB | 653 / 215 MB | 0.1 fps · 407 calls · 6.8 M tris · 1.4 ms sim | 0.1 fps · 572 calls · 6.9 M tris · 1.9 ms sim | 0.5 fps · 755 calls · 6.9 M tris · 1.6 ms sim |
| laptop | 145.0 s | 150.5 s | 25.9 MB | 659 / 217 MB | 0.1 fps · 415 calls · 6.8 M tris · 10.6 ms sim | 0.1 fps · 574 calls · 6.9 M tris · 10.3 ms sim | 0.3 fps · 797 calls · 7.0 M tris · 10.1 ms sim |
| phone | 234.2 s | 241.7 s | 25.9 MB | 612 / 218 MB | 0.3 fps · 188 calls · 6.7 M tris · 20.4 ms sim | 0.2 fps · 260 calls · 6.7 M tris · 19.9 ms sim | 0.8 fps · 409 calls · 6.8 M tris · 15.2 ms sim |

Per-stage build times (the game's own console lines; the `map` stage includes fetching the 9.4 MB world
JSON, the `terrain` stage the 4.8 mmh plus its IndexedDB write):

| Stage | baseline (1×) | laptop (4×) | phone (6×) |
|---|---|---|---|
| map | 0.4 s | 8.6 s | 20.7 s |
| terrain | 12.3 s | 49.5 s | 80.0 s |
| ground | 4.9 s | 21.9 s | 32.3 s |
| roads | 1.7 s | 6.4 s | 9.8 s |
| markings | 4.1 s | 18.3 s | 27.6 s |
| bridges | 0.6 s | 2.6 s | 3.9 s |
| houses | 1.5 s | 6.5 s | 9.7 s |
| props | 0.4 s | 1.8 s | 2.6 s |
| trees | 1.3 s | 5.3 s | 7.9 s |
| signs | 0.4 s | 0.6 s | 1.1 s |
| river | 1.8 s | 7.1 s | 10.7 s |
| cars | 0.4 s | 1.5 s | 2.3 s |
| paint | 3.9 s | 11.2 s | 15.9 s |
| **sum** | **33.6 s** | **141.4 s** | **224.4 s** |

The five largest requests were the same in all three profiles:

| Request | Bytes |
|---|---|
| `data/world_hochrhein.json` | 9.4 MB |
| `data/terrain_hochrhein.mmh` | 4.8 MB |
| `assets/music/pulsing-arpeggio.mp3` (menu track) | 4.0 MB |
| `assets/models/eiffel_tower.glb` (hideout room, lazy) | 3.1 MB |
| `game.js` | 1.1 MB |

Further observations:

- **No crashes, no console errors, no page errors in any profile** — the build is slow under throttling,
  but stable.
- **Start screen and world loaded are nearly the same moment** (34.5 → 37.2 s baseline): the game builds
  the whole world before the mode bar appears (`endLoading()`, `game.js:10263`), so the reader watches the
  "Building the world" box for the entire load. The 2.7–7.5 s gap to *world loaded* is the Start click
  plus the wait for the start car's glTF (`#startbtn` stays disabled until it loads, #840/#1745).
- **Wire bytes are pessimistic for text assets:** the probe's local server sends everything raw, while
  GitHub Pages serves text compressed (brotli), so on the real site the 9.4 MB JSON travels as roughly
  1 MB. The 4.8 mmh (float32), the mp3 and the GLBs barely compress. Parse costs are unaffected by the
  wire, and they are what the stage times measure.
- **The hideout's Eiffel-tower room model (3.1 MB) loads lazily** the first time the car comes within
  400 m of the cavern (`EIFFEL.loadWithin`, `hideout.js:24`) — on the phone profile that download was
  still running half a minute after the hideout scene. A one-time hitch on a first visit, cached afterwards.
- **Memory:** the JS heap reads ~650 MB right after the build (612–659 across profiles, before the first
  major GC) and settles to ~215–218 MB with the scenes running; DOM ~3.4 k nodes. GPU memory — often the
  real limit on integrated graphics — is not visible headless.

## WebGL not available

With `--disable-webgl --disable-3d-apis` the probe's bounded 60 s wait never sees the start screen. What a
reader without WebGL actually gets (`webgl-off.json`):

- The **"Building the world" box, frozen** at *"Screwing on street signs and village signs …"* with the
  progress bar at ~80 % (the `signs` stage is the last one before the renderer, `game.js:2960`; `river`,
  `cars` and `paint` come after it). The overlay stays up forever; there is no message, no button, no way
  forward.
- The error goes to the **console only**: `THREE.WebGLRenderer: Error creating WebGL context.` The module
  dies at `new THREE.WebGLRenderer(...)` (`game.js:2972`), which has **no try/catch** — the reader is left
  on a stuck loading screen.

## Biggest brakes

Ranked by what a reader feels (load time under the phone profile, then frame cost, then sim, then memory):

1. **The world build blocks the start screen: 234 s (phone) / 145 s (laptop) to the first interactive
   element.** The stages sum to 224 s at 6× CPU — worst: terrain 80.0 s (mmh parse + IndexedDB write),
   ground 32.3 s, markings 27.6 s, paint 15.9 s. The reader can do nothing but watch the bar.
2. **~26 MB cold visit, half of it world and terrain data** (9.4 + 4.8 MB). On the phone profile the wire
   alone is ~50 s at 4 Mbit/s (less on the real site for the JSON, see the compression note). The next
   biggest items are the 4.0 MB menu track and the 3.1 MB hideout tower.
3. **6.7–7.0 M triangles per frame in every heavy scene.** Draw calls are moderate (188–797; the small
   phone viewport culls about half of them) but the triangle count barely drops — the bulk is always-drawn
   geometry. This is the per-frame cost an integrated GPU must swallow; it is why the floor differs so
   little between Sisseln, the Hideout and the yard.
4. **The simulation alone approaches a weak CPU's frame budget:** the `physMs` EMA (a lower bound here,
   few frames per window) scales 1.4–2.0 ms (baseline) → 10.1–10.6 ms (laptop, 4×) → 15.2–20.4 ms
   (phone, 6×). At 4× the true per-frame sim cost is well above the recorded 10 ms — on a weak laptop CPU
   the physics, before any rendering, is most of a 60 fps frame.
5. **A ~650 MB JS-heap transient right after the build** (settling to ~216 MB). On a 2 GB Chromebook that
   peak plus the GPU-side buffers — which this probe cannot see — is the crash risk, and "WebGL nicht
   verfügbar" plus a reload is what an out-of-memory device may show.
6. **No WebGL = a silent, frozen loading screen** (see above): the one reader group the game loses without
   a word is exactly the old-laptop crowd the press article will bring.

## Proposed follow-up issues

Not filed — the human picks. One per brake, Conventional Commits titles:

- `perf(load): show the start screen while the world builds` — decouple the mode bar from the 13 build
  stages; on the phone profile this alone cuts ~4 minutes of staring at the bar to the first interaction.
- `feat(settings): graphics level (low/medium/high)` — cut per-frame triangles (tree/prop LOD, shadows)
  and the sim detail on weak devices; the probe's calls/tris/sim-ms columns are the before/after metric.
- `perf(world): slim or slice the 9.4 MB world JSON` — a binary or sliced format shrinks both the wire and
  the parse that make up the `map` stage (20.7 s at phone even before compression is considered).
- `perf(audio): defer the 4 MB menu track until after the world build` — it competes with world data on
  slow links during exactly the phase the reader is waiting.
- `fix(webgl): catch the missing-WebGL renderer and tell the reader` — try/catch around
  `new THREE.WebGLRenderer` (`game.js:2972`); a readable message instead of the frozen "signs" line.

## Real-device checklist

The probe's fps column is a SwiftShader floor; real numbers need real devices. Open
`https://github.freaxnx01.ch/game-rhyflitzer/?debug` (the debug panel: <kbd>Ctrl</kbd>+<kbd>D</kbd> or
<kbd>F3</kbd>; its `fps`, `gpu` and `mem` lines, `debug.js:65-71`) on an old laptop with integrated
graphics, a Chromebook, and an old phone or tablet, and note:

- with a stopwatch: time to the **start screen** (the mode bar) and to **driving** (the first frame after
  clicking Start);
- in each heavy place — **Sisseln** (the Hinterdorfstrasse), the **Hideout** (the Hübel tunnel), the
  **yard** (<kbd>J</kbd> lists the Crash-Platz) — the `fps`, `gpu` and `mem` lines after a few seconds of
  driving/standing there;
- any crash, reload or "WebGL" message.

| Device | To start screen | To driving | Sisseln: fps / gpu / mem | Hideout: fps / gpu / mem | Yard: fps / gpu / mem | Crashes / WebGL message |
|---|---|---|---|---|---|---|
| (old laptop) | | | | | | |
| (Chromebook) | | | | | | |
| (old phone) | | | | | | |
| (old tablet) | | | | | | |
