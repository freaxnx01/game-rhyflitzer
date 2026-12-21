# Light graphics profile and crash-loop guard (#2146, part B)

**Issue:** #2146 — school iPads hang in a loading loop (iOS memory kill, the world grew since #1065).
**Scope:** part **B** of the maintainer's proposal: a crash-loop guard, a light graphics profile, a device default and a
"Grafik: leicht / voll" switch in the settings dialog.
**Not in scope:**

- Part **A** (index the `meadow` / `field` meshes again, lossless, all devices) is **#2147**. This issue builds on it:
  both touch `fieldMeshes` in `game.js`, so it is dispatched after #2147 has merged.
- Part **C** (lower the load peak: merge and free one role at a time) is a follow-up issue, because it needs its own
  heap measurement per build stage first and would push this plan past the size limit.

## Problem

From the measurement on the issue (2026-12-15, main `da37187f`): ~0.79 GB settled, a load peak ≥ 1.0–1.3 GB, 7.5 M
triangles, 87 s to a driveable frame on the GPU browser and 402 s at 4× CPU. A 3–4 GB iPad kills the tab, Safari
reloads it, and the pupils see a loading loop. The game builds the whole world on every page load, with no way to ask
for less.

## Design

### Profiles

A new pure module `gfxprofile.js` (no DOM, `node --test` imports it) owns the rules:

| | `full` (today) | `light` |
|---|---|---|
| `fitN` — #1152 fit patch density per 16 m cell | 4 | 2 |
| `fieldRefine` — #1943 `refineDraped` on fields | on | off |
| `shadowMap` — sun shadow map size | 2048 | 1024 |
| `pixelRatio` | the style's (`STYLES[k].pixel`) | 1 |

Expected saving (measurement, estimates): fit patches −~45 MB GPU and −~1 M triangles, fields −~37 MB GPU, shadow
map −24 MB, pixel ratio a smaller frame buffer on high-DPI tablets. Roughly the `7705b63e` column: about −150 MB
settled, 7.5 → ~4.5 M triangles, about half the build time.

**The two 2048² textures** are the sun's shadow map, not new content. A probe on the GPU browser (wrapping
`texImage2D` / `texStorage2D`, recording a stack for every allocation ≥ 2048) found exactly two: the shadow map's
colour target (`WebGLShadowMap.render → setupRenderTarget → texImage2D`) and its depth texture
(`setupDepthTexture → texStorage2D`, format `DEPTH_COMPONENT24`). Both come from `sun.shadow.mapSize.set(2048, 2048)`
(`game.js:3195`). They appeared between `7705b63e` and `91ccd5ef` because #1375 moved three.js from r170 to r187, whose
shadow map allocates a depth texture next to the colour target. So "the two textures at 1024²" means a 1024² shadow
map in the light profile.

### Which profile a page load uses

`pickProfile({ query, stored, loadingLeft, ua, platform, maxTouchPoints, deviceMemory })` returns
`{ profile, reason }`, first match wins:

1. `?gfx=light` / `?gfx=full` in the URL → that profile, reason `query` (not stored; for tests and measurements).
2. The loading flag from the previous load is still set → `light`, reason `crash`.
3. A stored choice (`localStorage['mm.gfx']` is `light` or `full`) → that, reason `choice`.
4. `isIos(...)` from `iosinstall.js`, or `deviceMemory < 4` (a missing `deviceMemory` does not count) → `light`,
   reason `device`.
5. Otherwise `full`, reason `default`.

### Crash-loop guard

- Right after the profile is picked, at the top of `game.js` before `await loadStage('map')`: when the reason is
  `crash`, store `mm.gfx = light`, so the light profile sticks until the player switches back. Then set
  `localStorage['mm.worldLoading'] = '1'`.
- The flag is cleared once the game is driveable: the world is built (`endLoading()` has run), at least one frame has
  been rendered after it (the first render uploads every buffer to the GPU, a second peak), and the start car is not
  loading any more (the `start_ready` rule of `tests/conftest.py`: its glTF is `ready` or `failed`). A one-shot check in
  the frame loop does it.
- A reason `crash` load shows a toast on the start screen, 8 s:
  - de: „Das letzte Laden ist abgebrochen. Die Grafik steht jetzt auf «leicht» – umstellen unter Einstellungen.“
  - en: "The last load did not finish. Graphics are now set to light – change it in Settings."
- Every `localStorage` access is in `try/catch`. Without storage the guard does nothing and the device default applies.

### Settings switch

A row in the settings dialog's Display section, label „Grafik“ / "Graphics", a `<select id="setgfx">` with
„voll“ / "full" and „leicht“ / "light" (the pattern of `#setcourse`):

- Changing it stores `mm.gfx`. The world is built at page load, so the caption says the choice applies after a
  reload, and a button „Jetzt neu laden“ / "Reload now" (`#setgfxreload`) appears while the stored choice differs from
  the running profile. The game does not reload on its own: from the pause menu that would end a run unasked.
- The caption under the row says what light is for: „für Tablets und ältere Geräte“ / "for tablets and older devices".

### Wiring in `game.js`

- `createTerrain` (`hochrhein-terrain.js`) takes `fitN` (default 4); `createHochrheinWorld` passes it through a third
  argument `{ fitN }`. `FIT_N`, `FIT_MARGIN` and the patch building already read `HT.FIT_N`.
- `fieldMeshes`: `refineDraped` only when `GFX.fieldRefine`.
- `sun.shadow.mapSize.set(GFX.shadowMap, GFX.shadowMap)`.
- `applyStyle`: `renderer.setPixelRatio(GFX.pixelRatio ?? St.pixel)`.
- `window.__mm.gfx()` returns `{ profile, reason, fitN: FIT_N, fieldRefine, shadowMap, pixelRatio, loading }`, the
  debug hook the tests and the next measurement read.

## Assumptions

- **A1** [confirmed] Approach: "A sofort, B und C enrichen". This issue covers B; A is #2147; C is split into a
  follow-up issue because it needs its own heap measurement per build stage and would push the plan past 10 000
  characters.
- **A2** [confirmed] Crash-loop guard: "a localStorage 'world loading' flag set before the world build and cleared
  once driveable; found still set on the next start → load the light profile and show a short hint."
- **A3** [confirmed] Device default: "iPad/iPhone (existing detection in `iosinstall.js`) or
  `navigator.deviceMemory < 4` start in the light profile."
- **A4** [confirmed] Settings switch: "'Grafik: leicht / voll' in the settings dialog (#546 lists graphics quality;
  this issue may add just this switch)."
- **A5** [confirmed] Light profile content: "fewer terrain fit patches (#1152), no field refinement (#1943), the two
  2048² textures at 1024², pixel ratio 1. Delivery / J-list addresses must stay even where a house is not drawn."
- **A6** [confirmed] "The maintainer has only an Android tablet (no iPad); the school's iPad model is unknown." The
  acceptance check on a real device is the Android tablet over `chrome://inspect`, not an iPad.
- **A7** [high] The two 2048² textures are the sun shadow map (colour target + depth texture); light uses a 1024²
  shadow map. Rejected: looking for content textures to shrink. Evidence: the GPU-browser probe above (stacks through
  `WebGLShadowMap.render`), `game.js:3195`, and #1375's r170 → r187 bump between `7705b63e` and `91ccd5ef`.
- **A8** [high] "Fewer fit patches" is `FIT_N` 4 → 2: the same cells, a coarser lattice (6 instead of 30 triangles per
  cell). Rejected: fitting fewer roads, which would bring back the floating/buried road edges #1152 fixed. Evidence:
  `hochrhein-terrain.js:42`, `fitMargin(n)` already scales the margin with `n` (`world.js:662`), the measurement's
  proposal "half the `FIT_N` density".
- **A9** [med] The #1721 side-street buildings stay in the light profile. Rejected: drawing only buildings near main
  roads. The world file does not mark which buildings #1721 added, so the game would have to re-derive the pipeline's
  filter (`pipeline/world_buildings.py`, 30 m from trunk..tertiary) at runtime, and a delivery could then go to a house
  that is not drawn. Buildings outside the merged roles are +23 MB GPU since `91ccd5ef`, less than any light-profile
  item above. If the light profile is not enough on a real device, this is the next lever.
- **A10** [med] A crash switches the stored choice to `light` (sticky), not just the next load. Rejected: one light
  load, then full again, which on a small iPad repeats the kill on every visit.
- **A11** [med] "Driveable" = world built + one frame rendered after it + start car not loading. Rejected: clearing in
  `endLoading()`, which comes before the first render's GPU upload. Evidence: `endLoading()` `game.js:237`, the
  `start_ready` predicate `tests/conftest.py:32`.
- **A12** [med] The settings switch stores the choice and offers a reload button; it never reloads by itself.
  Rejected: an automatic reload, which would end a run when opened from the pause menu.
- **A13** [high] `?gfx=light|full` overrides for one load without storing. It costs one line in `pickProfile` and gives
  tests and measurements a fixed profile.
- **A14** [med] The profile is not synchronised in multiplayer; each peer builds its own world. Rejected: forcing the
  host's profile, which would bring the kill back on a guest's iPad.

## Consequences

- On a light peer, the ground beside a profiled road follows an 8 m lattice instead of 4 m: off the road it can differ
  from a full peer by some decimetres. Road surfaces come from the road profiles and are the same.
- Fields float a little where `refineDraped` used to split them (the measurement before #1943: up to 1.7 m beside the
  Staffelweg); roads drape on the coarser fit. This is the visual cost of the light profile.
- Shadows in light are softer and more blocky (half the shadow map resolution over the same 360 m box).
- Playwright tests that emulate an iPhone (`tests/test_iosinstall.py`) now load the light profile. Their assertions do
  not read the world, but they build a lighter world.
- `tests/test_world_fingerprint.py` must stay in the full profile; the GPU browser and the CI runners report
  `deviceMemory` ≥ 4, so it does unless a runner reports less.
- Closing the tab during the build (or a slow device being killed for being in the background) counts as a crash: the
  next load is light and says so. The player can switch back in Settings.
- The first load on an iPad after this ships is light even when the iPad could have managed full.

## Acceptance criteria

- `pickProfile` follows the five rules in order; `node --test tests/gfxprofile.test.mjs` covers each one.
- With `?gfx=light`, `__mm.gfx()` reports `fitN: 2`, `fieldRefine: false`, `shadowMap: 1024`, `pixelRatio: 1`; with
  `?gfx=full`, `4`, `true`, `2048` and the style's pixel ratio.
- After a load reaches driveable, `localStorage['mm.worldLoading']` is not set.
- A load that starts with the flag set uses `light`, reason `crash`, stores `mm.gfx = light` and shows the hint toast.
- The settings dialog has the Graphics row; changing it stores `mm.gfx` and shows the reload button; reloading uses
  the new profile.
- An iPhone user agent with no stored choice starts `light`, reason `device`.
- No page errors; `tests/test_world_fingerprint.py` unchanged and green in the default profile.
- CHANGELOG entry in German with an `- en:` line.
- Maintainer check on the Android tablet (`chrome://inspect`): the light profile loads, and killing the tab during
  the build makes the next start light with the hint.
