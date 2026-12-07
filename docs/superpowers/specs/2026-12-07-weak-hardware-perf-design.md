# Weak-hardware measurement before the press article (#550) — design

## Intent

A newspaper may mention Rhyflitzer. Readers will open it on whatever they have: an old laptop with integrated
graphics, a Chromebook, an old phone or tablet. Before that happens we want **numbers**, not impressions: how long the
game takes to load, how smooth it runs in the heavy places (Sisseln with all buildings since #507, the Hideout, spots
full of props), how much memory it takes, and what a reader sees when WebGL is missing. From those numbers come a
short list of the **biggest brakes** and, from that, targeted follow-up issues (graphics levels in Settings, lazy model
loading, a clearer loading indicator, ...).

## Goals

- A repeatable, headless **measurement probe** (`scripts/perfprobe.py`) that runs the real game in Chromium under
  throttled "weak device" profiles and writes one JSON result per profile.
- A committed **report** (`docs/ai-notes/<run-date>-weak-hardware-perf.md`) with the measured table, the top brakes
  ranked, the WebGL-missing finding, proposed follow-up issues (title + one line each), and a short **manual checklist**
  for real devices using `?debug` (fps / gpu / mem lines already exist, `debug.js:65-71`).

## Non-goals

- No product-code changes. Fixing a brake is a follow-up issue, not this one.
- No filing of follow-up issues by the agent (the report proposes them; the human files them).
- No new browser dependency: Playwright + Chromium are already used by `scripts/shots.py` and `scripts/patrol.py`.
- Not a CI gate — the probe is run by hand / by the implementing agent, like `patrol.py`.

## Anti-goals

- Reporting SwiftShader frame rates as if they were a weak laptop's. Headless SwiftShader draws under 1 fps
  (CLAUDE.md "Animated cameras"), slower than any real device; its fps is recorded but labelled as a floor, and the
  brakes are ranked on hardware-independent numbers (load stage ms under CPU throttling, bytes, draw calls, triangles,
  sim ms, heap).

## How it works today (recon)

- Loading is staged: `loadStage()` (`game.js:187-198`) logs `Building the world: the <stage> stage took <N> ms.` to
  the console for each of `LOAD_STAGES` (`loading.js:4`). The probe parses these lines — no hook needed.
- `scripts/shots.py` already has the pieces: `serve()` (`:309`), `ARGS` for SwiftShader (`:171`), `READY` (`:173`,
  start screen up) and `LOADED` (`:174`, OSM world + real terrain).
- Debug hooks: `__mm.place(x, z, th)`, `__mm.renderInfo()` → draw calls / triangles (`game.js:5796`),
  `__mm.physMs` (EMA of the simulation step, `game.js:9057`), `__mm.hideout()` (`game.js:5784`, `mouth`, `centre`),
  `__mm.yard()` (`game.js:2164`, `start`, prop count), `__mm.counts.props`.
- Data size: `data/world_hochrhein.json` 8.3 MB + `data/terrain_hochrhein.mmh` 4.8 MB; `assets/` 158 MB in total
  (only part of it is fetched per session — the probe measures what is actually transferred).
- `new THREE.WebGLRenderer(...)` at `game.js:2788` has no try/catch: without WebGL the module throws and the reader is
  left on the loading screen. The probe confirms and records what is shown.

## Approaches

1. **Throttled headless probe + manual real-device checklist (chosen).** Automatable now, repeatable after each fix,
   reuses `shots.py`. Real-device fps comes from a human with `?debug`.
2. Wait for real devices only. Truest numbers, but nothing the pipeline can do, and not repeatable.
3. Lighthouse / WebPageTest. Good for page-load metrics, blind to in-game scenes (Hideout, props) and to our
   stage timings; adds a tool we do not use.

## Design

### Profiles (CDP, per page)

| id | CPU throttle | Network down / up / RTT | GL |
|---|---|---|---|
| `baseline` | 1× | none | SwiftShader |
| `laptop` | 4× | 10 / 2 Mbit/s, 40 ms | SwiftShader |
| `phone` | 6× | 4 / 1 Mbit/s, 150 ms | SwiftShader, viewport 412×915, DPR 2.625, touch |

`Emulation.setCPUThrottlingRate`, `Network.emulateNetworkConditions`, cache disabled (`Network.setCacheDisabled`),
so each load is a cold first visit.

### Measurements per profile

- **Load:** ms to `READY` (start screen), ms to `LOADED` (world built + terrain), the per-stage ms from the console,
  total transferred bytes and the 5 largest requests (CDP `Network.loadingFinished` `encodedDataLength`).
- **Scenes** — Sisseln drive (`x 1620, z -468`, heading east, KeyW held), Hideout (placed at `hideout().mouth`),
  props (placed at `yard().start`): for each, a real-time window of 10 s counting `requestAnimationFrame` callbacks
  (fps floor), plus `renderInfo()` calls / triangles and `physMs` at the end.
- **Memory:** `performance.memory.usedJSHeapSize` after load and after the scenes; CDP `Performance.getMetrics`
  (`JSHeapUsedSize`, `Nodes`). GPU memory is not measurable headless — the report says so.
- **Errors:** console errors, `pageerror`s, a crashed page (`page.on('crash')`).
- **WebGL missing:** one extra run with `--disable-webgl --disable-3d-apis`: what is visible (`#loadmsg` text,
  overlay), and the first page error.

### Output

`--out <dir>`: `<profile>.json` per profile, `webgl-off.json`, `summary.md` (the table, rendered by a pure function
`summary_table(results)`). The implementing agent copies `summary.md` into the report and writes the brakes,
proposals and checklist by hand from the numbers.

### Ranking the brakes

Rank by what a reader feels: (1) time to `LOADED` under `phone`, split by stage and by bytes; (2) per-scene draw calls /
triangles (the main GPU cost on integrated graphics); (3) `physMs` (CPU per frame, under 4×/6× throttling);
(4) heap. Each brake gets a proposed follow-up issue in Conventional Commits form.

## Left to the builder

- Exact Hideout/props placement details if the `place()` at `mouth` lands outside the cave (step inside along the
  portal using `hideout().centre`).
- The number of brakes listed (expect 3-6).

## Assumptions and consequences

See the `## Assumptions` and `## Consequences` sections of issue #550.
