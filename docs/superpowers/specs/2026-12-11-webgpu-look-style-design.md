# WebGPU-only look style from the Sisseln PoC (#1378) — design, blocked

Date: 2026-12-11 · Status: **blocked, waiting for the maintainer** (headless `/enrich 1378 --quick --headless --accept-low`, no plan written)

## What #1378 asks for

A third style next to Original and Smooth, switched through `applyStyle()` (`game.js:4040`) and offered **only on
the WebGPU entry page** of #1376 (`webgpu/index.html`, the same game on `WebGPURenderer`). It ports the look of
`poc/webgpu-sisseln/` (`js/lighting.js` 324 lines, `js/post-processing.js` 89, `js/poc-look.js` 20,
`js/vehicle-lights.js`): times of day (Golden Hour, Mittag, Blaue Stunde, Nacht), wet roads, street lamps and car
lights as real lights, node-based post-processing with GTAO and bloom. It builds on #1366 (baked AO, closed),
#1368 (facade tiles, closed) and #1369 (Smooth HDRI/materials), and is blocked by #1376 and #1377.

## Why no plan was written

#1378 was written on 2026-12-04, together with #1369, #1370, #1376 and #1377. On 2026-12-10 the Rhyflitzer 2
design was approved ([`2026-12-10-rhyflitzer-2-design.md`](2026-12-10-rhyflitzer-2-design.md), epic #1802). It
decides where the PoC's WebGPU look goes, and it is not where #1378 puts it:

- "No new graphics in Rhyflitzer 1. **No backport of the WebGPU look to it.**" (design line 31)
- The second entry page is `rhyflitzer.ch/2/` (`three/webgpu` with its WebGL2 fallback), not `/webgpu/` running the
  same game (lines 20, 76-80).
- The PoC look arrives in R2 in **phase 4**, after a 1:1 TSL port of R1's look in phase 2 (lines 99-100, 111):
  "the PoC's WebGPU look (facades, TSL materials) as R2's look for Hochrhein too".
- During phases 1-2, new features that touch `game.js` are sequenced around the refactor (line 104). A new style
  lives in `STYLES` / `applyStyle` in `game.js`, right where phase 2 cuts the render interface.

#1378's `/webgpu/` page is R1's code on another renderer, so a style there is the WebGPU look backported into R1's
code base, only gated by page. On top of that, two of its inputs are not settled:

- #1376 / #1377 are enriched (specs and plans of 2026-12-11) but open and unmerged; their `/webgpu/` premise is the
  same one the #1370 enrichment flagged as superseded by `/2/`
  ([`2026-12-11-renderer-switch-settings-design.md`](2026-12-11-renderer-switch-settings-design.md)).
- #1369 (Smooth HDRI/materials, which #1378 "uses as it lands") is `needs-human` for the same R2 conflicts
  ([`2026-12-11-smooth-hdri-standard-materials-design.md`](2026-12-11-smooth-hdri-standard-materials-design.md)).

### The decision needed (⛔ B1)

1. **Close #1378 as superseded by epic #1802** and file "PoC look for Hochrhein in R2" under phase 4 once R2's
   render path (phase 2) exists. *(this run's recommendation — it is exactly what the R2 design already plans.)*
2. **Re-target #1378 at R2** (`/2/`, R2's render interface instead of R1's `STYLES`) and park it until phase 2
   delivers the page; re-enrich then.
3. **Keep #1378 as written** — a WebGPU-only style on `/webgpu/` next to R2 — which needs a carve-out in the R2
   design ("no WebGPU look in R1" does not cover the `/webgpu/` page), #1376/#1377 merged first, and sequencing after
   the phase 1-2 `game.js` refactor.

## Recon for whoever plans it later

- Style switch: `STYLES` (`game.js:4026`) holds per style `mat(role)`, `sky`, `fog()`, `hemi`, `sunI`, `shadows`,
  `shadowRadius`, `tone`, `pixel`; `applyStyle(k)` (`game.js:4040`) re-materials `MESH`, `ERA.mesh`,
  `ERA.pastMesh`, `FUTURE.mesh`, trees and forest billboards, sky uniforms, fog, hemi/sun, shadows, tone mapping,
  `buildCarEnv(St)`, and re-applies underwater/cave/below looks. A new style has to answer all of those, and the
  underwater/cave/level looks must not fight its lighting.
- PoC pieces worth porting: time-of-day presets and lights (`poc/webgpu-sisseln/js/lighting.js`), the TSL post
  chain (`js/post-processing.js`), the look wiring (`js/poc-look.js`), car head/tail lights (`js/vehicle-lights.js`).
  Its geometry/slice code (`sisseln-*.js`) is not to be ported — the game's own world build is used.
- The game has no post-processing today (no `EffectComposer` in `game.js`); GTAO/bloom would be the first post pass,
  through three r187's node `PostProcessing` (needs `WebGPURenderer`).
- R1's identity gate: `tests/test_r1_look.py` renders Original only, so a change in another style passes it silently.
