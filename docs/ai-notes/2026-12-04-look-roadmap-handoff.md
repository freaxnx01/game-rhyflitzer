# Look roadmap: Original, Smooth, WebGPU — handoff (2026-12-04)

Summary of a planning chat (3–4 Dec 2026) between the maintainer and Claude about
making Rhyflitzer look better. Everything decided is filed as issues; this note is
the map and the context the issues do not repeat. The issues are the source of
truth — if an issue and this note disagree, the issue wins.

## Decisions

1. **Three variants in parallel, one codebase.** `rhyflitzer.ch/` stays WebGL with
   the styles Original and Smooth. A WebGPU page (`/webgpu/`) runs the *same* game
   from the same modules, with a different importmap (`three` → `three.webgpu.js`).
   No fork of the game code. `poc/webgpu-sisseln/` stays the look reference only.
2. **Original stays true to the MM2 clone look.** It gets only improvements an MM2-era
   game could have had: baked AO, small photo facade tiles (128–256 px), diffuse
   HDRI light without reflections. No real-time shadows, reflections, post-processing
   or tone mapping in Original.
3. **Smooth gets the modern-but-WebGL look**: HDRI with reflections, standard
   materials, better shadows. **Real-time AO and bloom are not built in Smooth** —
   they need `EffectComposer`, which `WebGPURenderer` does not support; they are
   built once, in the WebGPU-only style (#1378).
4. **Facade textures come from Mapillary** (CC BY-SA 4.0, open API), not Google
   Street View (terms forbid reuse). Hauptstrasse Sisseln is covered (checked by the
   maintainer). The same rectified crops serve Original (small) and Smooth (~512 px).
   Derived textures stay CC BY-SA, with attribution.
5. **The Mapillary pipeline runs on agent-dev** in a Claude Code session, as automated
   as possible; a human only reviews what the automatic checks flag.
6. **three.js r170 → r187** approved by the maintainer (#1375), so both pages run the
   same version the WebGPU PoC already uses.
7. **Unreal Engine is a separate desktop experiment outside this repo** (City Sample
   to learn; the maintainer's PC: Radeon RX 7700 XT 12 GB, 32 GB RAM — RAM is the
   bottleneck). Not tracked here.

## Issue map and order

All in milestone `backlog` unless noted.

| Order | Issue | What | Status 2026-12-04 |
|---|---|---|---|
| 1 | #1375 | three.js r170 → r187 | dispatched (`ai-implement`), PR to be merged by the maintainer |
| 1 | #631 | split `index.html` into modules (also needed for the WebGPU page) | **not started on purpose**, see Open points |
| 1 (parallel) | #1367 | Mapillary → rectified facade photos for Hauptstrasse Sisseln (pipeline) | to be started on agent-dev |
| 2 Original | #1366 | baked AO in vertex colours (all styles) | open |
| 2 Original | #1374 | diffuse HDRI ambient light for Original | open |
| 2 Original | #1368 | small photo facade tiles by building type (Original + Smooth) | open, needs #1367 |
| 3 Smooth | #1369 | HDRI + standard materials + CSM shadows for Smooth | open |
| 4 WebGPU | #1376 | WebGPU entry page running the same game | open, needs #631 + #1375 |
| 4 WebGPU | #1377 | port `ShaderMaterial` / `onBeforeCompile` / `WebGLRenderTarget` to TSL | open |
| 4 WebGPU | #1378 | WebGPU-only look style from the Sisseln PoC (incl. GTAO, bloom) | open |
| 4 WebGPU | #1379 | Playwright suite against both entry pages | open |
| 4 WebGPU | #1370 | settings switch WebGL / WebGPU (Beta) | open |

## Open points

- **#631 timing.** It rewrites most of `index.html` (~8 900 inline lines), so every
  job touching `index.html` at the same time will conflict, including the open PRs
  #1104, #1056, #1350. Plan: merge #1375 first (it changes the importmap too), then
  start #631 in a quiet window when no other jobs run. Suggested labels for this XL
  refactor: `agent:claude` + `model:opus` rather than the default GLM. Waiting for the
  maintainer's go.
- **#1367 start.** Cannot run in the GitHub pipeline: the runners have no Passbolt and
  no Mapillary token. Start it in a Claude Code session on agent-dev (prompt below).

## Infos a session needs

- **Mapillary token**: only the *Access token* (starts with `MLY|`); App ID and
  Client secret are not needed. Stored in Passbolt, resource id
  `c97a0094-2a65-404a-b581-1e8cab3f8ced`. Read it into `MAPILLARY_TOKEN`; never commit
  it, never paste it into a chat or an issue.
- Mapillary API: `GET https://graph.mapillary.com/images`, bbox under 0.01 deg², max
  2000 results per call. Fields used: `id, thumb_2048_url, computed_geometry,
  computed_compass_angle, camera_parameters, camera_type, captured_at, is_pano`.
- WebGL-only shader code to port for WebGPU (#1377): `skyMat`, `backdropMat`,
  `CAR_ENV.mat` (`ShaderMaterial`), `TREE_MAT.crown.onBeforeCompile` and the one next
  to it, `tyres.js`, `MIR.rt` (mirror `WebGLRenderTarget`). No `EffectComposer` in use.
- Texture budget for iPhone Safari: keep facade textures well under ~50 MB on the GPU;
  KTX2 (Basis Universal) keeps textures compressed on the GPU.
- New terms (AO, HDRI, PBR, KTX2, CSM, TSL, rectification, …) are in
  `docs/05-glossary.md` (#1380).

## Prompt to start #1367 on agent-dev

> Implement issue #1367 in `game-rhyflitzer`. Read the Mapillary token from Passbolt
> (resource c97a0094-2a65-404a-b581-1e8cab3f8ced) into `MAPILLARY_TOKEN`. Read
> `docs/ai-notes/2026-12-04-look-roadmap-handoff.md` first. Start with a test run for
> Hauptstrasse Sisseln only and show me the review sheet before going further.
