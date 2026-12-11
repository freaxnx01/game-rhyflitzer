# Smooth style: HDRI environment and standard materials (#1369) — design, blocked

Date: 2026-12-11 · Status: **blocked, waiting for the maintainer** (headless `/enrich`, no plan written)

## Why this is blocked

#1369 (written 2026-12-04) asks for new graphics in the WebGL page's Smooth style: an HDRI as
`scene.environment`, standard materials and better sun shadows. Its stated purpose includes
"compare the result with `poc/webgpu-sisseln/` as input for the WebGL vs WebGPU decision".

Six days later the Rhyflitzer 2 design was approved
([`2026-12-10-rhyflitzer-2-design.md`](2026-12-10-rhyflitzer-2-design.md), epic #1802). It makes
that decision (WebGPU, at `/2/`) and sets:

- "**Rhyflitzer 1 must stay graphically unchanged.**" (line 15)
- Non-goal: "No new graphics in Rhyflitzer 1. No backport of the WebGPU look to it." (line 31)
- Anti-goal: "Rhyflitzer 1 looks or behaves different after any step" (line 40)
- Epic hold: while #1805/#1806 land, no other `game.js` PRs are dispatched or merged.

#1369 changes only `game.js` rendering code of Rhyflitzer 1, so it contradicts an approved design.
Only the maintainer can decide which one wins. The R1 look gate (`tests/test_r1_look.py`) would not
catch it: it renders the default Original style only, so a Smooth change passes it silently.

### The decision needed

1. **Close #1369 as superseded by Rhyflitzer 2** (recommended by this run). The HDRI/PBR look then
   arrives in R2's WebGPU look (phase 2 ports R1's look 1:1, phase 4 brings the PoC look), and the
   WebGL vs WebGPU comparison #1369 was meant to feed is already decided.
2. **Exempt Smooth from the freeze** and build #1369 in R1 anyway, after the #1805/#1806 hold.
   Then the R2 design's "R1 unchanged" needs a carve-out ("Original unchanged; Smooth may change"),
   and phase 2's 1:1 TSL port gets a moving target in Smooth.
3. **Narrow it** to the one part that also helps R2 unchanged (e.g. only the HDRI asset and its
   CREDITS line, consumed by R2 later), with no visible change in R1.

## What exists today (recon, for whoever picks this up)

- `STYLES.smooth.mat(role)` (`game.js:4020-4031`) **already returns `MeshStandardMaterial`** for
  every world role (roughness 0.95, water 0.35, metalness 0, flat shading); facade tiles too
  (#1368). Idea 2 of the issue is therefore done for the role materials.
- What is still Lambert: **76 hard-coded `MeshLambertMaterial`** in `game.js` (helicopter, props,
  landmarks, interiors) plus ~20 in other modules (`*mesh.js`, `tyres.js`, `knock.js`). They bypass `St.mat` and look the same in
  both styles.
- Environment: only the car's six materials get an env map, from a procedural sky scene through
  `PMREMGenerator` (`CAR_ENV`, `buildCarEnv`, `game.js:3683-3690`). The comment there says
  `scene.environment` is avoided on purpose because it would change every Smooth world material.
  No HDRI file is shipped; #1374 only shipped 9 SH coefficients (`hdriprobe.js`, from Poly Haven
  "The Sky Is On Fire", CC0, `pipeline/hdri_probe.py`).
- Shadows: one `DirectionalLight` with a 2048² map over a ±180 m ortho box (`game.js:3158-3159`);
  `camTail` already keeps the sun at a fixed offset from the car (`game.js:6790`), so the shadow
  camera follows the car. Idea 3's "shadow camera following the car" is done; CSM is the open part.
- three.js is r187 (`index.html:1233`), so `HDRLoader`/`RGBELoader` and `CSM` are available from
  `three/addons/`.

## Design if option 2 is chosen (sketch, not approved)

- `STYLES.smooth.env`: a 1k Poly Haven HDRI (CC0, vendored under `assets/hdri/`, credited in
  `CREDITS.md`), loaded once, prefiltered with `PMREMGenerator.fromEquirectangular`, set as
  `scene.environment` in `applyStyle('smooth')` and cleared for `'original'`. The car keeps
  `CAR_ENV` via its own `envMap` (a material env map wins over `scene.environment`).
- `scene.environmentIntensity` tuned so flat-ground luminance stays within a few percent of today's
  Smooth (hemi 0.55 + sun 1.6), checked by a pure-math unit test in the style of
  `tests/hdriprobe.test.mjs`; hemi reduced by the share the environment now carries.
- Underwater, cave, rooms and other levels set `scene.environment = null` (or the intensity to 0)
  wherever `ambient(...)` is called with probe weight 0 today.
- Hard-coded Lambert materials stay as they are (they ignore `scene.environment`); converting them
  is a follow-up issue, not this one.
- CSM: only if an iPhone fps check in Smooth holds; otherwise keep the single following shadow map
  and tighten its box. Original untouched: `tests/test_r1_look.py` and `test_sun_shadows.py`'s
  `test_smooth_unchanged` (which then needs updating by design) are the gates.
