# Zürich PoC landmarks: opera columns and a warmer stone tone (#1653)

## Intent

From the batch-2 landmark review (#1652): the Opernhaus front stays plain where its model breaks into narrow faces
(panels under 2 m get no openings and nothing else), and the landmark stone walls read almost white at midday. Give the
opera a column rhythm and pull the landmark stone towards warm sandstone, so the landmarks read as dressed stone, not
concrete or render.

## Today

- `poc/webgpu-zuerich/js/zuerich-landmark-plan.js` holds per landmark `LANDMARK_LOOK` (wall/roof colours, sRGB hex) and
  `LANDMARK_STYLE` (the facade rules). `landmarkGeometry` cuts each model into wall panels (`wallPanels`) and lays out each
  panel by the first rule that fits (`panelOpenings`).
- The opera's rules (`LANDMARK_STYLE.opernhaus`) need `minLength: 5` (front) and `minLength: 2.2` (all walls). A panel
  shorter than that gets `NO_OPENINGS`: a blank wall in `LANDMARK_LOOK.opernhaus.wall` = `0xc2b59c`.
- Measured on `assets/landmarks/opernhaus.glb` (Draco-decoded, probe 2026-12-11): 368 panels, 323 of them plain, 241 shorter
  than 2.2 m. 11 panels are 0.7–2.2 m long and stand ≥ 8 m clear from their foot: the chamfered corners of the front
  (1.42 m, 1.15 m) and the faceted round parts (0.85 m), all running from ~7.6 m to 35–38 m world y. The facets under 0.7 m are
  turret rings (0.2 m) and slivers.
- The front rule already says "tall round-arched openings in a close rhythm *between the columns* of the front", but no
  column is drawn: the wall between the arches is plain wall colour.
- Wall luminance (linear, Rec. 709): `SANDSTONE 0xb0957a` 0.32, opera wall 0.47, opera frame 0.65, Pfauen 0.56,
  Kunsthaus extension 0.54, Liebfrauenkirche 0.54, Tonhalle 0.49. Everything over ~0.45 reads white under the midday sun.
- The walls are drawn by `createLandmarkFacadeMaterial` (`zuerich-facades.js`), which reads the per-vertex attributes
  `dPlaster`, `dFrame`, `dShape`, `dExtra`. `dShape.w` and `dFrame.w` are always 0 for landmarks today (free slots).

## Goals

1. The opera's front walls show **engaged columns** at the bay edges between the arched openings, over the height of the
   window rows: a shaft in the frame stone with a round shading, a base and a capital band.
2. Narrow tall opera panels (0.7–2.2 m, ≥ 8 m clear) are each drawn as **one column** standing in a dark loggia recess,
   instead of a blank wall: the faceted parts read as a colonnade.
3. Every **stone** landmark wall and frame colour is pulled towards warm sandstone and capped in brightness, in one place,
   so no landmark wall reads white at noon.

## Non-goals

- No new geometry (no cylinder meshes): columns are painted by the facade shader, like the openings.
- No change to roofs, helmets, domes or to the glass towers (`glass: true`: Prime Tower, Mobimo Tower).
- No change to the ordinary houses' facades or plaster palette.
- No re-export of the GLBs, no change to `landmarks.yaml`.

## Anti-goals

- Columns on every landmark or every short panel of every model (turret rings, slivers) — that is noise, not a rhythm.
- A stone so dark it reads as concrete or wet: the cap stays above `SANDSTONE`.

## Approaches

1. **Shader-painted columns + a stone transform in the plan (chosen).** Two new layout values ride in the free attribute
   slots: `dShape.w` = column shaft width (m, 0 = none), `dFrame.w` = 1 when the shaft stands mid-bay in a loggia
   (0 = at the bay edges). A pure `warmStone` in the plan rewrites wall and frame colours. Fits the existing pattern
   (every landmark detail is a rule in `LANDMARK_STYLE` plus a shader term), testable in `node --test`, no load cost.
2. **Real column meshes** placed from detected porch runs. Reads best up close, but needs a porch detector on noisy
   facets, a new mesh per landmark and a draw call; the model's facets do not reliably say where a porch is.
3. **Hand-edit each `LANDMARK_LOOK` hex** for the tone. Simple, but twenty numbers to keep consistent and nothing stops
   the next landmark from being white again. The transform plus a test guards it.

## Design

### Plan (`zuerich-landmark-plan.js`)

- `warmStone(hex, maxLuminance)` → sRGB hex: in linear RGB, keep the colour's luminance, blend its chromaticity 35 %
  towards `SANDSTONE`'s, then scale down if luminance exceeds `maxLuminance`. Constants `STONE_MAX_LUMINANCE = 0.40`
  (walls) and `FRAME_MAX_LUMINANCE = 0.50` (frames). Exported for tests.
- `landmarkGeometry` applies it to the wall colour and the frame colour unless `style.glass`. `LANDMARK_LOOK` values stay
  the authored colours; the transform is the single place of the tone.
- `panelOpenings`: a `storeys` rule may carry `columns` (m); the layout gets `columns` (default 0) and `loggia` 0.
- New rule kind `column` `{ when, width }`: the panel becomes one bay (`bayWidth = panel.length`), no window
  (`openings: 0`, `w/h` irrelevant), `columns = width × panel.length`, `loggia = 1`, from the foot to the top.
  `NO_OPENINGS` gains `columns: 0, loggia: 0`.
- Opera rules become: front `storeys` with `columns: 0.7`; then `{ kind: 'column', when: { minLength: 0.7, maxLength: 2.2,
  minHeight: 8 }, width: 0.62 }`; then the existing all-walls `storeys` rule.
- `landmarkGeometry` writes `dShape.w = layout.columns`, `dFrame.w = layout.loggia`.

### Shader (`zuerich-facades.js`)

- `createLandmarkFacadeMaterial` passes `columns: shape.w`, `loggia: frame.w` into the look.
- A `columnShaft(f, look, s, upper)` term in `facadeNodes` (only when `look.columns` is given; the house materials do not
  pass it, so their shader is unchanged): distance from the shaft axis = from the bay edge (`loggia` 0) or the bay centre
  (`loggia` 1); inside half the width a shaft in `s.stone` with a cylinder shade (`0.72 → 1.08 → 0.72` across, brighter
  towards the sun side via `f.sunAlong`), a 0.4 m base band and a 0.5 m capital band in `s.stone × 1.1`. Vertical extent:
  from the wall's foot (`max(rowStart, 0)`) to `min(rowsTop, wallTop − EAVES_BAND)`. With `loggia` 1 everything outside
  the shaft over that extent is the dark recess `s.stone × 0.35`.
- The column replaces the wall it covers; openings stay where they are (with `columns: 0.7` on a 3.3 m bay and openings
  0.56 wide, the pier is 1.45 m, so the shaft never meets a window).

## Assumptions

See the issue body (enrichment `## Assumptions`).

## Left to the builder

- The exact shading curve and band proportions, as long as the tests' layout values hold.
- Whether to verify visually with the existing Playwright fixture of `tests/test_poc_webgpu_zuerich.py` or by hand; a
  screenshot of the opera from Sechseläutenplatz at noon goes in the PR.
