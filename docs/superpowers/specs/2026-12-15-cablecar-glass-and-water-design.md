# Cable car cabin: the Rhine stays visible through clear glass (#1957, #2110)

## Goal

Looking out of the cable car cabin (#581, hollow cabin #1685 / PR#1736) with the look-around, the Rhine stays drawn
and keeps one colour in every look direction (#1957), and the window panes are clearly transparent (#2110).

## Root cause (#1957, reproduced and measured)

**The two issues share one cause: the transparent sort between the cabin glass and the river water.**

- The cabin panes use `mats.glass` (`cablecarmesh.js:113`): `MeshLambertMaterial`, colour `COLOURS.band` (0x34495a, dark
  slate), `transparent: true`, `opacity: 0.25`, `DoubleSide`, and **`depthWrite` left at its default `true`**.
- The river is one merged mesh, `MESH.water` (`game.js:3400` `roleMesh`, material at `game.js:4069`): transparent,
  opacity 0.96, `DoubleSide`, `renderOrder` 0. Only `current` gets a render order (2).
- three.js (r187) draws transparent meshes back to front by `renderOrder`, then by the depth of each mesh's
  bounding-sphere centre. The water's bounding sphere is the whole map's river: radius **6081 m**, centre about
  1–2.5 km south-west of the cabin. Both meshes have `renderOrder` 0, so the order follows that centre.
- When the look direction turns away from that centre (north and east from over the river), the centre falls behind
  the camera, the water sorts as the nearest transparent mesh and is drawn **after** the glass. The glass has already
  written depth 1.3 m from the eye, so every water fragment behind a pane fails the depth test. Through the window
  one sees the riverbed and banks under the water (dark green-brown) instead of the blue Rhine. Turning back towards
  the south-west brings the water first again: blue. That is the tester's "turns blue, then another colour" and the
  original "disappears now and then".

Measurement (GPU browser, `?mode=future`, tour run, boarded, ride stepped over the river, 16 yaws × 3 pitches at
three points; per main-pass frame the draw order logged through `Material.prototype.onBeforeRender`):

- The water mesh is drawn in **every** frame (no frustum culling, no visibility switch). Candidates 1 and 3 of the
  issue are ruled out.
- Over the river the own-cabin glass is drawn before the water in 63 of 96 frames, and in exactly those frames the
  water's bounding-sphere centre is behind the camera (correlation 96/96). Pattern at pitch −0.35 along the yaw
  sweep (north → east → south → west): `XXXXXX........XX`.
- A/B in the same frame (screenshots `ab_east_now` / `ab_east_fix`): looking east over the river at pitch −0.22, the
  Rhine is missing behind the panes; setting the panes' `depthWrite = false` and `renderOrder = 3` at runtime draws
  the water first (draw index 278 < glass 282–285) and the river shows blue.

Why the glass reads too opaque (#2110): a dark slate tint at 0.25 opacity, and `DoubleSide` on a closed 2 cm box, so a
look through one pane can cross two faces (up to 1 − 0.75² ≈ 44 % darkening, depending on which face wins the depth
test that frame).

## Design

1. **The panes never write depth** and **draw after the world's transparent surfaces**: a separate cabin-pane material
   with `depthWrite: false`, and `renderOrder = 3` on each pane mesh (water 0, current 2, so the panes come last). Then
   whatever the sort key, the water is drawn first and blends under the glass. Its colour through the window is
   `water · 0.88 + pane · 0.12` in every direction.
2. **Clear glass**: pane colour **0xdcebf2** (pale blue-white), **opacity 0.12**, `side: FrontSide` (one face per
   look through a pane: from inside the inner face is the front face, from outside the outer one). Still
   `MeshLambertMaterial`, still `userData.glass = true`, same geometry.
3. The numbers live as `CABLECAR.glass = { colour: 0xdcebf2, opacity: 0.12, order: 3 }` in the pure `cablecar.js`
   (node-testable); `cablecarmesh.js` builds `mats.pane` from them.
4. **Station hall glass is unchanged** (`mats.glass` stays for the halls' walls).
5. A test hook `__mm.cableDrawOrder()` records, for the next main-pass frame, the draw index of `MESH.water` and of each
   own-cabin pane (per-instance `onBeforeRender`, only while `renderer.getRenderTarget() === null`, restored after),
   plus the pane material's `opacity`, `depthWrite`, `side`, and the panes' `renderOrder`.

## Assumptions

- **A1** [high] Fix the cause on the glass side (no depth write, render order 3). Rejected: giving the water a
  `renderOrder` or splitting the 6 km river mesh into tiles so its sort centre is local; both touch every water view
  in the game for a cabin-only problem. Evidence: `game.js:3400` (only `current` has an order), measured centre
  1–2.5 km away, sphere radius 6081 m.
- **A2** [high] Render order 3 for the panes. Rejected: 1 (ties with `roomBasin` water, `game.js:4379`) and 2 (ties
  with `current`, `game.js:3400`). The tunnel lining/veil (4–6, `game.js:4256`, `game.js:2131`) and sprites (10) stay
  above; none of them is seen through the cabin glass over the river.
- **A3** [med] Opacity 0.12 with a pale tint 0xdcebf2. Rejected: 0.25 (today, reads opaque), 0.05 (panes vanish; only
  the posts would say "window"), the world `glass` role's 0.35 (`game.js:4069`, building windows seen from outside).
  The user asked for "ziemlich transparent".
- **A4** [med] `FrontSide` for the panes. Rejected: keeping `DoubleSide` (with `depthWrite: false` it always draws both
  faces of the 2 cm box, doubling the tint). Evidence: `cablecarmesh.js:100-101` panes are closed boxes.
- **A5** [med] The station halls' glass walls (`cablecarmesh.js:33`) keep `mats.glass`. Rejected: changing them too;
  not asked for, and they are 30 cm boxes seen from outside. Their own depth-write is noted under Consequences.
- **A6** [high] Numbers in `cablecar.js` as `CABLECAR.glass`, so a node test pins them. Rejected: constants inside
  `cablecarmesh.js` (imports three, not node-tested, its header says so, `cablecarmesh.js:1`).
- **A7** [high] Regression test in `tests/test_cablecar.py` (yaw sweep over the river, water drawn before every pane in
  every frame), no new Playwright file. Rejected: a pixel-colour check through the window (fragile across GPUs).
- **A8** [med] The `needs-human` label on #1957 came from the unattended enrich run of 2026-12-12 (21:01–21:31, no
  comment left); most likely it stopped because an unknown-cause bug needed a GPU-browser reproduction. This spec
  supplies it, so the label can go.

## Consequences

- With the panes drawn last, any transparent thing outside (water, current, world glass, signs with `transparent`)
  is blended under the panes: correct for glass.
- Panes no longer occlude each other in depth: looking through the front pane at the far end pane shows both tints
  (2 × 0.12, about 23 %). Acceptable at this opacity.
- The station hall glass (`mats.glass`, `depthWrite` true, `DoubleSide`) can show the same kind of sort artefact
  against other transparent meshes when seen from very close; not reported, not changed here.
- `COLOURS.glass` (0x7f9fb0, `cablecarmesh.js:9`) is unused before and after; left alone.

## Acceptance criteria

- [ ] Riding over the Rhine, for 16 yaws at pitch −0.25, `MESH.water` is drawn in every main-pass frame and before
      every own-cabin pane (`__mm.cableDrawOrder`).
- [ ] The own-cabin panes have `opacity` 0.12, `depthWrite` false, `side` FrontSide, `renderOrder` 3; the colour is
      0xdcebf2.
- [ ] `node --test tests/cablecar.test.mjs` pins `CABLECAR.glass` (opacity ≤ 0.15, order > 2).
- [ ] The existing cable-car tests stay green (`seat_view_clear`, floor/walls/windows from inside: glass is still hit
      by rays and tagged).
- [ ] GPU-browser screenshot looking east over the river from the cabin shows the blue Rhine through the panes.
- [ ] CHANGELOG `[Unreleased]` / `Fixed` entry, German first with `  - en:`.
