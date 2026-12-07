# Debug panel: runtime info (device, memory "n/a") — design

Issue: #655. Enriched headless (`/enrich --quick --headless --accept-low`), no human review of this doc before dispatch.

## Intent

The maintainer wants the debug panel (<kbd>Ctrl</kbd>+<kbd>D</kbd>, <kbd>F3</kbd>, `?debug`) to show runtime info
for diagnosing slow or crashing devices: JS heap, GPU resources, FPS / frame time, and the device itself.

## What already exists (#1069, PR #1070)

Most of the request shipped after the issue was filed:

- `fpsLine(fps, ms)` — `fps 60 · 16.8 ms`, averaged over ~1 s by `countDebugFrame` (`game.js:8586-8592`)
- `gpuLine(renderer.info)` — `gpu 470 calls · 2.94 M tris · 812 geo · 41 tex` (`debug.js:65`)
- `memLine(performance.memory)` — `mem 894 / 4096 MB`, **omitted** when the browser has no `performance.memory` (`debug.js:66-70`)
- wired in one `debugSection` at `game.js:8748`; labels `frame` / `GPU` / `memory` via `LINE_LABELS` (`debug.js:89`)

The issue's line numbers (`index.html ~4261`, `~4831`) are stale: the game logic moved to `game.js`.

## Remaining gap (this change)

1. **Device** — not shown at all: pixel ratio, window size, GPU name, CPU cores.
2. **JS heap "n/a"** — the issue asks for "n/a" where `performance.memory` is missing; today the line disappears.
3. **Legend** — the `?` legend (`dbgLegend`) explains none of the runtime lines.

## Design

Two new panel lines after `mem`, both built by pure helpers in `debug.js` (unit-testable, no DOM):

```
screen 1280 × 720 · ratio 2 · render 1.5
device 8 cores · ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)
```

- `screenLine(w, h, dpr, renderRatio)` — `innerWidth × innerHeight`, `devicePixelRatio` and the renderer's own
  `renderer.getPixelRatio()` (the look's `St.pixel` can lower it, `game.js:3713`). Ratios print with up to two
  decimals, trailing zeros dropped (`2`, `1.5`, `2.63`).
- `deviceLine(cores, gpuName)` — `navigator.hardwareConcurrency` (`n/a` when missing/0) and the GPU name (`n/a`
  when unknown). A name longer than 60 characters is cut to 59 plus `…`.
- `glRendererName(gl)` — `UNMASKED_RENDERER_WEBGL` through the `WEBGL_debug_renderer_info` extension when
  available, else `gl.getParameter(gl.RENDERER)`, else `null`; never throws. Called **once** and cached in
  `game.js` (a `getParameter` round-trip per 250 ms tick is wasteful and the value never changes).
- `memLine(undefined)` returns `['mem n/a']` instead of `[]`.
- `LINE_LABELS` gains `['screen ', 'dbgLabScreen']`, `['device ', 'dbgLabDevice']`; strings `screen`/`Bildschirm`,
  `device`/`Gerät`.
- `dbgLegend` (en + de) gains one `<br>` entry each for frame, GPU, memory, screen, device.

## Approaches

- **Chosen: two more lines in the existing #1069 section.** Same mechanism, same copy-to-clipboard, no new UI.
- Rejected: a separate collapsible "runtime" block in the panel — new markup/CSS for five values; the panel is
  already line-based and the issue asks only for the values to appear.
- Rejected: one combined `device` line — with a long ANGLE GPU name it wraps badly; splitting screen and device
  keeps each line short.

## Non-goals

- No change to the FPS sampler or the existing `fps`/`gpu` line formats.
- No persistence, no new key, no HUD outside the debug panel.
- No GPU-name prettifying beyond the length cut.

## Left to the builder

Exact legend wording (plain, one line per value, matching the existing style).
