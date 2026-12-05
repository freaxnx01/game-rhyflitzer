# three.js r170 to r187 (#1375)

## Intent

The game pins three.js r170 (0.170.0). npm latest is **0.187.0** (checked 2026-12-05). The pin sits in two places that can drift:
the importmap (`index.html:1096`) and the Draco decoder path (`index.html:3610`). Move to exactly 0.187.0 and leave one place
that names the version. This also removes the r170 vs r187 split with the WebGPU PoCs and the base for #1377 (WebGPU port) and the
Original HDRI probe (#1374).

Scope: the version move, the single pin, and fixes for breaking changes that hit the game. Anything else found goes to the issue
tracker, not into this PR.

## Decisions

1. **Target exactly 0.187.0**, never a range or `@latest`. The CDN URL stays jsDelivr.
2. **The importmap is the one place.** The Draco path becomes `import.meta.resolve('three/addons/libs/draco/gltf/')`. The importmap
   maps the prefix `three/addons/`, so this resolves to `.../three@0.187.0/examples/jsm/libs/draco/gltf/` (trailing slash kept).
   `import.meta.resolve` is sync in Chrome 105+, Firefox 106+, Safari 16.4+, and honours import maps. The game already needs
   import maps and dynamic `import()`, so no new browser floor. It runs in the inline `<script type="module">` (the only
   `DRACOLoader` user; root `*.js` modules never name the CDN).
   Rejected: a `const THREE_VERSION` that builds both URLs. The importmap is JSON and cannot read it, so the version would
   still be written twice.
3. **Leave `scripts/vasa/build.mjs`** (own pin `THREE_VERSION = '0.170.0'`, Node tool, output is committed). Changing it could change
   committed geometry. Park as an issue if the maintainer wants it aligned.
4. **No test pins the version string.** Nothing to update in `tests/`.
5. **No CHANGELOG entry** unless the before/after screenshots show a change a player would see (then one entry, see plan Task 4).

## Every three.js reference in the repo

| Where | Decision |
|---|---|
| `index.html:1096` importmap (two URLs) | **Update** to 0.187.0 |
| `index.html:3610` Draco decoder path | **Update**: derive from the importmap (decision 2) |
| `index.html:2809`, `3840`, `hideout.js:52`, `tests/test_hideout.py:470` (comments "r170") | Leave. They describe behaviour that still holds |
| `docs/05-glossary.md:147` ("three.js 0.170.0") | **Update** to 0.187.0 |
| `scripts/vasa/build.mjs:7,26,36` | Leave (decision 3) |
| `poc/webgpu/index.html`, `poc/webgpu-sisseln/index.html` (own importmaps, 0.187.0) | Leave, already on 0.187.0 |
| `docs/superpowers/specs/*`, `plans/*` (history mentioning 0.170) | Leave |
| `editor.html`, `404.html`, `presse/`, `nfz/`, `tools/`, `vendor/`, `.github/` | No three.js URL. Nothing to do |
| root modules `*mesh.js` (`import 'three'`, BufferGeometryUtils) | Use the importmap. Nothing to do |

## Breaking changes r171-r187 that hit the game

Source: the three.js Migration Guide wiki (sections r170 to r187, read in full for r170-r187; the last 16 000 characters of the page
were beyond the fetch window but cover older versions). Checked against the code by grep.

| Change | Where in the game | Effect and fix |
|---|---|---|
| r181 PBR indirect specular and energy conservation; rough materials (roughness above 0.5) look a little brighter | Smooth style: all world materials are `MeshStandardMaterial` (`STYLES.smooth`, `index.html:4501`) | Visible. Compare screenshots. If Smooth is clearly brighter, lower `hemi` / `sunI` there. No other fix |
| r181 and r187 PMREM rebuilt (reflection quality; PMREM on cube render targets, `CubeUVReflectionMapping` removed) | `CAR_ENV.pmrem.fromScene(...)` and `.rt.texture` / `.rt.dispose()` (`index.html:4163-4167`) | API used is unchanged. Car paint reflections may differ slightly. Check `test_car_look.py` |
| r182 `PCFShadowMap` is now soft; `PCFSoftShadowMap` deprecated | The game never sets `shadowMap.type` (`index.html:4532-4533`, default `PCFShadowMap`), so shadow edges get softer in Smooth | Visible only in Smooth. No code change. Check `test_shadow.py`; `sun.shadow.bias = -0.0005` (`:3660`) stays unless acne shows |
| r187 `setViewport` / `setScissor` stop scaling by pixel ratio when a render target is bound | `drawMirrorQuad` (`:6891-6894`) and the gallery thumbnail (`:7474`) | **Not hit**: both run with the canvas bound, `setRenderTarget(null)` first. Mirror RT pass uses no viewport call. Check `test_mirror.py`, `test_car_gallery.py` |
| r185 `Object3D.updateWorldMatrix` honours `matrixWorldNeedsUpdate` | `S.cssRoot` has `matrixAutoUpdate = false` (`:4865`) | **Not hit**: `:4876` already sets `matrixWorldNeedsUpdate = true` after copying the matrix |

No hit (grepped, absent): `THREE.Clock` (r183 deprecation), `Timer`, `RGBELoader`, `Matrix3.translate/scale/rotate`, `Object3D`
subclasses (r186 `dispose`), `toTrianglesDrawMode`, `setDecoderConfig`, `PCFSoftShadowMap`, `scene.environment` / `background`
rotation (r184), `inverseTransformDirection` in shaders, `USE_LOGDEPTHBUF` defines, `MultiplyBlending`, `CapsuleGeometry`,
`Sky`, `LightProbe` (the Original HDRI probe, #1374, is not merged). `HemisphereLight` (`index.html:3658`, `:7452`) and
`PointLight` / `DirectionalLight` have no listed change. `InstancedMesh` / `InstancedBufferAttribute`, `CSS3DRenderer`,
`Mesh.raycast` (the position-only pick at `:3852`), `mergeGeometries`: no listed change.
GLTFLoader: r176 dropped its own WebP/AVIF detection; the hideout GLB (WebP textures) must still load. r185 Draco prefers WASM;
the decoder directory at 0.187.0 still has `draco_decoder.wasm`, `draco_decoder.js`, `draco_wasm_wrapper.js` (checked on jsDelivr).

### Shader chunks (`onBeforeCompile`)

All replaced chunks exist in 0.187.0 (`src/renderers/shaders/ShaderChunk/*.glsl.js`, fetched and checked):
`common`, `color_vertex`, `begin_vertex`, `uv_vertex`, `color_fragment`, plus `tonemapping_fragment` and `colorspace_fragment` in
the backdrop `ShaderMaterial`. The chunk text still carries `USE_INSTANCING_COLOR` and `vMapUv` that the patches read or write.

| File:line | Patch | Status |
|---|---|---|
| `tyres.js:216-219` | `common`, `color_vertex`, `instanceColor` | ok |
| `index.html:3939-3947` | `common`, `begin_vertex`, `instanceMatrix[3]` | ok |
| `index.html:3959-3968` | `common`, `color_vertex`, `uv_vertex` (`vMapUv`), `color_fragment` | ok |
| `index.html:3670-3682` | `tonemapping_fragment`, `colorspace_fragment` includes | ok |

A rename would show as a GLSL compile error or a missing tree wind, tyre paint, or bare-winter tree. Task 2 checks this in a real browser.

## Verification

- `node --test tests/*.test.mjs` (pure logic, no three.js; guards against collateral edits).
- Targeted Playwright (the full suite takes about 2 h; **CI runs it on the PR anyway**): `test_smoke.py` (the three SMOKE cases),
  `test_trees.py` (tree wind, seasons), `test_tyres.py`, `test_car_look.py`, `test_shadow.py`, `test_mirror.py`,
  `test_car_gallery.py`, `test_hideout.py`, `test_ch_landmarks.py` (GLTF + Draco), `test_rally_model.py` (CSS3D),
  `test_backdrop.py`, `test_house_facades.py`, `test_cpu_geometry.py`, `test_gpu_geometry.py`.
- Screenshots of Original and Smooth at fixed spots, before (r170) and after (r187), with `__mm.setStyle(k)` and
  `__mm.place(x, z, th)`.
- Browser check that `import.meta.resolve` returns the 0.187.0 Draco URL and a Draco landmark loads without console errors.

## Non-goals

No WebGPU or TSL move, no `LightProbe`, no vasa tool change, no retuning beyond the Smooth `hemi` / `sunI` numbers when the
screenshots call for it.
