# WebGPU entry page running the same game (#1376) — design

Status: approved in headless quick mode (`/enrich 1376 --quick --headless --accept-low`).

## Intent

Play the **same game** on three.js `WebGPURenderer` at `rhyflitzer.ch/webgpu/`, next to the unchanged WebGL page at
`rhyflitzer.ch/`, so both renderers can be compared side by side. One codebase, two entry pages; nothing in the game
forks except the renderer construction.

## Goals

- `webgpu/index.html`: the same markup as `index.html`, importmap pointing `three` at `three.webgpu.js` (r187, which
  re-exports the core), loading the same `game.js`.
- One small renderer factory (`renderbackend.js`) decides WebGL vs WebGPU **by which three build the importmap
  loaded** (`typeof THREE.WebGPURenderer === 'function'`). `game.js` calls it instead of `new THREE.WebGLRenderer`.
- On the WebGPU page: `navigator.gpu` + `await navigator.gpu.requestAdapter()`; no adapter → `location.replace` to
  the root page with query and hash kept. Never let three fall back to its WebGL2 backend silently.
- A debug hook `window.__mm.renderBackend()` returns `'webgpu'` or `'webgl'`.

## Non-goals

- Porting the WebGL-only shaders (`ShaderMaterial` sky/backdrop/car env, `onBeforeCompile` trees/tyres) — #1377.
  On the WebGPU page those objects are not drawn; three logs `NodeBuilder: Material "…" is not compatible.`
- The WebGPU-only look style (#1378), the Playwright suite on both entries (#1379), the settings switch (#1370).
- A `?webgl=1` override: the WebGL page is the comparison.

## Anti-goals

- No copy of game code (unlike `poc/webgpu-sisseln/`, which stays the look reference only).
- No hand-maintained second copy of the markup that can drift from `index.html`.
- No change to what the WebGL page renders.

## Constraints (found in the repo)

- Game code lives in `game.js` (AGENT-NOTES, #631); `index.html` is markup + importmap + one module script.
- `game.js` fetches with document-relative URLs (`game.js:560` `fetch(REGION.world)`, `game.js:3014`
  `fetch('assets/landmarks/index.json')`), so a page in `/webgpu/` must resolve relative URLs against the site root.
- `index.html` has no `href="#…"`/`href="?…"` links, so a `<base href="../">` changes nothing but the base.
- WebGPU `Renderer` in r187: needs `await renderer.init()` before `render()` (throws otherwise); has no
  `capabilities` property (uses `getMaxAnisotropy()`), used at `game.js:3082` and `game.js:3680`; `compile` is an
  alias of `compileAsync`; `shadowMap`, `info.render.calls`, `setRenderTarget`, `getContext` exist.
- Buildless stack: no bundler. A tiny node script generating the copy is fine (tools already exist under `tools/`).

## Approaches

1. **Generated copy + drift test (chosen).** `tools/webgpuentry.mjs` exports a pure `webgpuEntry(html)` that inserts
   `<base href="../">` after `<meta charset>`, swaps `build/three.module.js` for `build/three.webgpu.js` in the
   importmap and tags the `<title>` with `(WebGPU)`; its CLI writes `webgpu/index.html`. A node test fails when the
   committed file is not exactly `webgpuEntry(index.html)`. Static, no runtime cost, drift caught in CI.
2. Hand-maintained copy — rejected: 1,300 lines drift with every markup PR.
3. A stub page that fetches `index.html` and rewrites it at runtime — rejected: breaks the static-page model, delays
   start, and makes the importmap timing fragile.

## Design

- `renderbackend.js` (pure parts testable under `node --test`):
  - `isWebGPUBuild(THREE)` → boolean.
  - `rootUrl(href)` → the same URL with the trailing `webgpu/` path segment removed, query and hash kept.
  - `async hasWebGPUAdapter(nav)` → `!!(nav.gpu && await nav.gpu.requestAdapter().catch(() => null))`.
  - `async createRenderer(THREE, params)` → WebGL build: `new THREE.WebGLRenderer(params)`; WebGPU build:
    `new THREE.WebGPURenderer(params)`, `await r.init()`, and if `r.backend.isWebGPUBackend !== true` throw.
  - `maxAnisotropy(renderer)` → `renderer.capabilities ? renderer.capabilities.getMaxAnisotropy() : renderer.getMaxAnisotropy()`.
  - `backendName(renderer)` → `'webgpu'` / `'webgl'`.
- `game.js`, right after its imports: on a WebGPU build without an adapter, `location.replace(rootUrl(location.href))`
  and stop (`await new Promise(() => {})`) before any fetch. At `game.js:3081`
  `const renderer = await createRenderer(THREE, {…same params…})`; `:3082` and `:3680` use `maxAnisotropy(renderer)`.
- `window.__mm.renderBackend = () => backendName(renderer)`.

## Left to the builder

- Exact placement of the gate line among the first statements of `game.js` (before the first `await fetch`).
- Wording of the CHANGELOG entry.
