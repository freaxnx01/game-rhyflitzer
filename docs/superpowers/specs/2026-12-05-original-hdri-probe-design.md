# Diffuse HDRI ambient light for the Original style (#1374)

## Intent

Original lights the world with one `HemisphereLight` plus the sun. Every wall of one colour looks the same, whichever
way it faces. Games of the MM2 era had slightly varied, baked lighting per side. This issue gives Original a little
of that: walls on the sun side a touch warmer, walls on the sky side a touch cooler. The look stays flat-lit and
overall unchanged.

## Decision (maintainer, 2026-12-05)

Use **`THREE.LightProbe`** with 9 spherical-harmonics (SH) coefficients (L2, RGB). They are computed **offline** from a
CC0 HDRI (Poly Haven) and stored as a few numbers in code. In Original the probe replaces part of the hemisphere
light. No HDRI download at run time, no shader change, run-time cost one uniform array.

Rejected: baking per-face colours into vertex colours. It would only affect buildings and couples to #1366.

## Facts checked in the code

- `const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x6a5a40, 0.9)` at `index.html:3658`. The sun is a
  `DirectionalLight` from `(-300, 400, -200)` (`index.html:3659`).
- `STYLES.original` has `hemi: 0.95, sunI: 0.75`; `smooth` has `hemi: 0.55, sunI: 1.6` (`index.html:4498`, `4501`).
  `applyStyle` does not set the hemi intensity itself. `applyCaveLook(k)` does (`index.html:4524-4527`), and so do the
  surface/room/ring/spoke/underwater looks (`4554`, `4572`, `4579`). The day sky colour is `HEMI_SKY.dry` (`4576`).
- `keepBelow` lists the lights that survive a room change (`index.html:4597`); the probe must join it.
- The importmap pins **three r170** (`index.html:1096`). #1375 has not moved it. `LightProbe` is core in r170 and adds
  its irradiance in the common light chunk for every material that handles indirect diffuse, `MeshLambertMaterial`
  included. The builder re-checks this if #1375 lands first (r187 keeps the same API).
- Units: three's `shGetIrradianceAt` gives an **irradiance** (a constant radiance L gives pi * L), the hemisphere
  light gives `mix(ground, sky, 0.5 + 0.5 * n.y) * intensity` directly. The two are not in the same unit, so the
  coefficients are **normalised** to the hemisphere light (see Design), never compared raw.

## Goals

- In Original, ambient light depends on the wall direction: warmer toward the sun, cooler toward the sky.
- The overall palette stays: the mean ambient over the 4 horizontal directions plus up stays within 3 % of today's,
  and up and the horizontal mean each within 10 %. Both checked by a unit test.
- The offline tool in `pipeline/` that turns one HDRI into the 9 x 3 numbers, reproducible and tested.
- Smooth unchanged. In Smooth the probe is hidden and its intensity is 0.

## Non-goals

- Reflections, PBR materials, real-time shadows, post-processing, tone mapping. They belong to Smooth (#1369).
- Any HDRI file or texture at run time. Sky dome, fog and the sun disc stay as they are.
- Per-face baking, AO (#1366), per-material tint.
- A probe for rooms, caves, the ring, spokes or underwater. They keep their own hand-set hemisphere looks.

## Anti-goals

- Any visible palette shift. Same screenshots at a glance; only a gentle side-to-side gradient on walls.
- A shader hook (`onBeforeCompile`) or a second light model. `LightProbe` is core three.
- Re-adding the probe to the scene per frame, or changing `visible` while driving (it recompiles programs).
  `visible` switches only with the style; the cave fade changes `intensity` only.

## Design

**Data source.** Poly Haven "Kloofendal 48d Partly Cloudy (Pure Sky)", 1k `.hdr`, CC0, by Greg Zaal (original) and
Jarod Guest (sky edits). Sun about 48 degrees high, fits a sunny afternoon. File (HTTP 200 on 2026-12-05):
`https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_48d_partly_cloudy_puresky_1k.hdr`.

**Offline tool** `pipeline/hdri_probe.py` (numpy; `requests` is already in `pipeline/requirements.txt`). Nothing in
the requirements reads Radiance `.hdr`, so it carries a small RGBE reader (~30 lines, new-style RLE scanlines).
Steps: read, equirect directions (y up), solid-angle weights (`cos` of latitude), project onto the 9 real SH basis
functions, rotate about y so the brightest pixel (the sun) points to the game's sun azimuth `(-300, -200)` in x/z,
then scale each colour channel so the mean irradiance over {4 horizontal, up} equals the hemisphere's for
`#dfe8ff` / `#6a5a40` (linear). Output: a ready `export const PROBE_SH = [...]` line plus the measured up,
horizontal-mean and sun-side/shade-side values.

**Module** `hdriprobe.js` (ES module, pure, node-testable): `PROBE_SH` (9 x 3, linear RGB, normalised, intensity 1
means "as bright as the hemisphere on average"), `PROBE_SHARE = 0.5`, `HEMI_DAY`, and the pure functions
`shIrradiance`, `hemiIrradiance`, `lightSplit`. `shIrradiance` copies three's `shGetIrradianceAt` constants.

**Light split.** In Original day look: `hemi.intensity = St.hemi * (1 - PROBE_SHARE)`,
`probe.intensity = St.hemi * PROBE_SHARE`. Total ambient = `St.hemi * ((1 - s) * E_hemi + s * E_probe)`; the
normalisation makes the mean equal to today's. Colour differences by direction come only from the probe.

**Wiring in `index.html`.**

- Create `probe = new THREE.LightProbe()` next to `hemi`, fill `probe.sh.fromArray(PROBE_SH.flat())`, add it to the
  scene and to `keepBelow`.
- One helper `ambient(skyColour, groundColour, intensity, probeWeight)` replaces the eight `hemi.* = ...` sites. It
  sets the hemisphere (reduced by the share when `probeWeight > 0` in Original) and the probe. `probeWeight` is 1 in
  the surface look, `1 - k` in the cave fade, 0 in rooms, ring, spokes, underwater and in Smooth.
- `applyStyle`: `probe.visible = (k === 'original')`; in Smooth also `probe.intensity = 0`.

**Debug hook.** `window.__mm.probe()` returns `{ visible, intensity, hemi, sh: [27 numbers] }`.

**Credits.** One line in `CREDITS.md` for the HDRI (CC0, Poly Haven, author names, URL).

## Tests

- `tests/hdriprobe.test.mjs` (node:test), all on the shipped `PROBE_SH`:
  - constant coefficients (L0 only) give the same irradiance for every normal;
  - mean over {+x, -x, +z, -z, +y} of the total ambient is within 3 % of today's hemi per channel; up and the
    horizontal mean within 10 %;
  - sun-side horizontal normal is warmer than the shade side (red/blue ratio higher), the sky-facing normal is
    cooler than the sun side, and the sun/shade luminance ratio lies in 1.03 to 1.35;
  - `lightSplit` hemi plus probe intensity equals `St.hemi`, and `probeWeight 0` returns the plain hemisphere;
  - drift guard: `index.html` still contains `0xdfe8ff` / `'#dfe8ff'`, `0x6a5a40` and `import ... from './hdriprobe.js'`.
- `pipeline/tests/test_hdri_probe.py` (pytest): RGBE reader on a tiny synthetic file; constant environment gives
  only the L0 term; the gradient `1 + y` gives the known `c1(y)`; the sun rotation moves the brightest pixel to the
  given azimuth; normalisation hits the hemisphere mean.
- `tests/test_hdri_probe.py` (Playwright, foreground, pattern of `tests/test_house_facades.py`): in Original a
  `LightProbe` exists, is visible, has non-zero coefficients and `hemi + probe` intensity equals the style value;
  after `__mm.setStyle('smooth')` probe intensity is 0 and it is not visible; switching back restores it.
- Manual PR review: before/after screenshots at the same spots. Use `__mm.place(x, z, th)` at the three house spots
  of `tests/test_house_facades.py` plus one flat-roof block, 1280 x 720, Original, `main` against the branch. Expect
  a gentle gradient between facing directions, no change in overall brightness or hue.

## Left to the builder

- The exact `PROBE_SH` numbers (run the tool, paste its line) and the 1k or 2k file (1k is enough for L2).
- Whether the probe weight needs a rule for `HEMI_SKY.wet` (the wet hemisphere colour); a fixed dry probe is fine
  if the look does not clash.
- Tuning `PROBE_SHARE` (0.5 start) if the spread is too weak or too strong in the screenshots.
- Re-check the pinned three version and the `shGetIrradianceAt` constants against its `lights_pars_begin` chunk.
