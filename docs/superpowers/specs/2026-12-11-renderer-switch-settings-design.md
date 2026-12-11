# Renderer switch in the settings (#1370) — blocked

Date: 2026-12-11 · Status: **blocked**, waiting for a maintainer decision · Issue: #1370

## What #1370 asks for

A setting **Renderer: WebGL / WebGPU (Beta)** that reloads the game on the other entry page
(`/` ↔ `/webgpu/`), keeps place, vehicle and style where possible, is offered only with a WebGPU
adapter (disabled with a reason otherwise), is remembered in `localStorage` without auto-redirecting
from `/`, and has de/en strings under the house rule for settings controls.

## Why no plan was written

1. **The page it switches to does not exist.** #1370 is "Blocked by #1376" (WebGPU entry page
   `webgpu/index.html` running the same game). #1376 is open and itself still `needs-enrichment`;
   the repo has no `webgpu/` (or `2/`) directory. A plan written now would name files, URLs and
   behaviour (the adapter-less redirect, what state the page can restore) that #1376 has not decided.
2. **The target of the switch has moved.** #1370 and #1376 were written on 2026-12-04. The
   Rhyflitzer 2 design (`docs/superpowers/specs/2026-12-10-rhyflitzer-2-design.md`, approved
   2026-12-10, epic #1802) replaces their premise:
   - the second entry page is `rhyflitzer.ch/2/`, not `/webgpu/` (design line 20, 77);
   - it uses `three/webgpu` **with its WebGL2 fallback** (line 20, 112), whereas #1376 redirects to
     `/` when there is no adapter — so "offered only with a WebGPU adapter" no longer follows;
   - R2 is a different game build (TSL look, more worlds, `r2.*` save namespace, line 120), not
     "the same game on another renderer". A switch between them is closer to
     "Rhyflitzer 1 / Rhyflitzer 2" than "Renderer: WebGL / WebGPU", and "keep the place" has to
     cope with worlds (Zürich) that R1 cannot show (line 32-33).
   - Phase 2 of the epic (the `/2/` render path) has no issues yet; Phase 1 holds `game.js` while
     #1805/#1806 land.

## Decision needed (⛔ B1)

1. **Close #1370 (and re-scope or close #1376)** as superseded by epic #1802, and file a new
   "switch between Rhyflitzer 1 and 2" issue under Phase 2 once `/2/` exists. *(this run's
   recommendation)*
2. Keep #1370, re-target it at `/2/`, and park it until Phase 2 delivers the page; re-enrich then.
3. Keep #1370 as written: #1376 (`/webgpu/`, same game) is still wanted next to R2.

## Recon for whoever plans it later

- Settings panel: `#settings` dialog in `index.html:1029-1040`, rows `.st-row` with `.st-label`;
  switches are `role="switch"` buttons with a fixed label (`#musicbtn`, `index.html:826`) — the house
  rule's fixed-name control.
- Settings helpers and storage keys: `settings.js` (`SETTINGS_STORE`, `mm.*` keys); strings in
  `strings.js` (`setTitle`, `setMusic`, …).
- Language is already shared across both pages (`gg-lang`); the R2 design keeps settings shared on
  the same origin (design line 120), so a remembered renderer/game choice can live under an `mm.*`
  key read by both pages.
- Adapter check: `navigator.gpu?.requestAdapter()` is async; the disabled-with-reason state needs
  the result before the settings panel renders, or an update when it resolves.
