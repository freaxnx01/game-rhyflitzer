# Port the WebGL-only shaders to TSL for the WebGPU page (#1377) — design

Status: approved in headless quick mode (`/enrich 1377 --quick --headless --accept-low`).

## Intent

On the WebGPU page from #1376 (`webgpu/index.html`, three r187 `WebGPURenderer`) the sky, the horizon backdrop, the
cars' environment sky, the tree crowns (wind), the season billboards, the tyre stacks and the rear-view mirror look
exactly as they do on the WebGL page. The WebGL page keeps its current GLSL code byte for byte.

## Depends on

#1376 (not merged at the time of writing): `renderbackend.js` (`isWebGPUBuild`), `webgpu/index.html` and
`game.js` calling `createRenderer`. Without it there is no WebGPU page to port for.

## Goals

- One new module `nodeport.js`: pure colour math (node-testable) plus TSL material builders that take the three
  namespace (`THREE.TSL`, exported by `three.webgpu.js` r187, so no `three/tsl` importmap entry and no second three
  instance).
- `game.js` / `tyres.js` pick the node version when `isWebGPUBuild(THREE)`, the current code otherwise.
- Each node material exposes the same `.uniforms.<name>.value` shape the game already writes to (a TSL `UniformNode`
  has `.value`), so the per-frame and per-style code (`game.js:4057`, `:4087`, `:4104`, `:6823`, `buildCarEnv`)
  does not change.
- No `NodeBuilder: Material "…" is not compatible` warning on the WebGPU page.

## Non-goals

- A WebGPU-only look (#1378), the general two-page Playwright suite (#1379), the settings switch (#1370).
- Replacing the GLSL on the WebGL page with the TSL version (WebGPURenderer is not used there).

## Facts found in the repo and in three r187

- Inventory: `skyMat` `game.js:3169`; `backdropMat` `game.js:3175`; `TREE_MAT.crown.onBeforeCompile` `game.js:3450`;
  `seasonBillboardShader` `game.js:3468` (called from the style's `mat('tree')`, `game.js:4030`); `MIR.rt`
  (`WebGLRenderTarget`) `game.js:3150`; `CAR_ENV.mat` `game.js:3693`; `buildTyreMaterial` `tyres.js:236`.
- The three `ShaderMaterial`s have no tone-mapping / colour-space includes, so WebGL writes their value **raw** to the
  sRGB canvas. The backdrop applies tone mapping + colour space itself (`shown()`), mixes in display space and writes
  that raw too.
- r187 `WebGPURenderer.needsFrameBufferTarget` is true whenever the output colour space is not the working space
  (`outputColorSpace = SRGBColorSpace`, `game.js:3087`), so every canvas frame goes through one global output pass
  (tone mapping + sRGB). `material.toneMapped` is not read by the node pipeline. Rendering into a render target skips
  that pass (as WebGL skips tone mapping for render targets).
- Styles: `original` uses `NoToneMapping`, `smooth` `ACESFilmicToneMapping` (`game.js:4027-4036`, set in `applyStyle`).
- r187 `NodeMaterial.setupPosition` applies instancing **before** `positionNode`, so `positionLocal` there is already
  instance-transformed; GLSL `transformed` is before `instanceMatrix`.
- r187 `setupDiffuseColor` multiplies `colorNode` by `vertexColor()` (if `vertexColors`) and by `instanceColor` (if the
  mesh has one) **after** `colorNode`; the GLSL patches of the billboards and tyres apply the instance colour only to
  part of the texel.
- Tree crowns are only used in `InstancedMesh` (`game.js:3493`), with matrix `T · R_y(yaw) · S(sx, sy, sx)`.

## Approach (chosen)

**Raw output through the output pass:** a node material that must reproduce a raw GLSL value `c` on the canvas
outputs `undoOutput(c)` = inverse ACES (only while the renderer tone-maps with ACES) of the sRGB-decoded `c`, so the
global output pass turns it back into `c`. A uniform `toCanvas` (1 for the main frame, 0 while `renderMirrorTarget`
draws into `MIR.rt`) switches the undo off for render targets, where WebGL also writes raw. The inverse ACES is exact:
three's `RRTAndODTFit` is a ratio of quadratics, so each channel is one quadratic root between two constant matrix
inverses.

Rejected: (2) rendering with `NoToneMapping` and tone-mapping per material — changes every other material on the page;
(3) post-processing the sky in a separate pass — extra pass per frame and no exact match.

**Per subject:**

- Sky / car env: `MeshBasicNodeMaterial`, `colorNode` = the GLSL formula over `normalize(positionGeometry)`. Car env
  renders into PMREM's render target: raw, no undo.
- Backdrop: `positionNode` does the curvature drop on `positionGeometry` and is **not** mixed with instancing (the
  backdrop is a plain mesh); `vH`, `vP`, `vC` as `varying`s; `shown()` = `sRGBTransferOETF(acesFilmicToneMapping(c,
  exposure))` when ACES else `sRGBTransferOETF(c)`; the mixed display value goes through `undoOutput`.
- Tree crowns: a per-instance attribute `treeWind` = `(x·0.17 + z·0.23, sx·cos yaw, sx·sin yaw)` added in
  `speciesMeshes` on the WebGPU page only; `positionNode` = `positionLocal + R·S·d`, with `d` the GLSL displacement
  and `K = positionGeometry.y²`.
- Billboards / tyres: `vertexColors: false` and a `colorNode` that pre-divides by `instanceColor` where the GLSL did
  not apply it, so three's later multiplication restores the GLSL result.
- Mirror: `THREE.RenderTarget` on the WebGPU page; the quad's `colorNode` undoes only the tone mapping (WebGL's quad
  with `toneMapped: false` gets sRGB but no tone mapping).

## Verification

- Node tests for the pure math (`srgbDecode`/`srgbEncode`, `acesFilmic`/`inverseAcesFilmic` round trip, `treeWind`).
- A debug hook `window.__mm.shaderProbe(subject)` draws one subject alone in a fixed scene, so the two pages are
  compared on exactly the ported material, not on every other converted material.
- `tests/test_webgpu_shaders.py` (GPU browser): per subject and style, `/` and `/webgpu/` probe frames differ in at most
  1 % of pixels by more than 8/255; no `is not compatible` warning on the WebGPU page.

## Left to the builder

- Exact probe camera poses and the tyre-stack / mirror spots (follow `tests/test_tyres.py`, `tests/test_mirror.py`).
- If a subject needs a slightly looser tolerance because of rasterisation differences, record the measured numbers
  in the test docstring.
