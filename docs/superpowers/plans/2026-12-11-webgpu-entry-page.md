# WebGPU entry page running the same game (#1376) — implementation plan

**Goal:** `rhyflitzer.ch/webgpu/` runs the same `game.js` on three.js r187 `WebGPURenderer`; `rhyflitzer.ch/` stays
WebGL and unchanged.

**Architecture:** `webgpu/index.html` is generated from `index.html` by a pure transform (`<base href="../">`,
importmap `three` → `three.webgpu.js`, title tag). A node test keeps it in sync. A new module `renderbackend.js`
creates the renderer for whichever three build the importmap loaded, gates the WebGPU page on a real adapter
(redirecting to `/` otherwise) and papers over the one API difference the game hits (`capabilities.getMaxAnisotropy`).

**Spec:** [`docs/superpowers/specs/2026-12-11-webgpu-entry-page-design.md`](../specs/2026-12-11-webgpu-entry-page-design.md)

## Global constraints

- Buildless: no `package.json` dependencies, no bundler. Node tests run with `node --test tests/*.test.mjs`.
- Do not change what the WebGL page renders. `index.html` itself is not edited.
- Do not port `ShaderMaterial` / `onBeforeCompile` code — that is #1377. On the WebGPU page those objects are
  simply not drawn.
- Game code lives in `game.js` (AGENT-NOTES, #631). Line numbers below are as of `e63026d`.
- Every Playwright run in the foreground, never in the background (stack overlay).

---

### Task 1: `renderbackend.js` pure helpers

**Files:** `renderbackend.js`, `tests/renderbackend.test.mjs`

- [ ] **Step 1: Write the failing test** — `tests/renderbackend.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { isWebGPUBuild, rootUrl, hasWebGPUAdapter, maxAnisotropy, backendName, createRenderer } from '../renderbackend.js';

test('isWebGPUBuild: true only when the build exports WebGPURenderer', () => {
  assert.equal(isWebGPUBuild({ WebGPURenderer: class {} }), true);
  assert.equal(isWebGPUBuild({ WebGLRenderer: class {} }), false);
});

test('rootUrl: drops the webgpu/ segment, keeps query and hash', () => {
  assert.equal(rootUrl('https://rhyflitzer.ch/webgpu/'), 'https://rhyflitzer.ch/');
  assert.equal(rootUrl('https://rhyflitzer.ch/webgpu/index.html?world=zuerich#x'), 'https://rhyflitzer.ch/?world=zuerich#x');
  assert.equal(rootUrl('http://127.0.0.1:8000/webgpu/?a=1'), 'http://127.0.0.1:8000/?a=1');
  assert.equal(rootUrl('https://github.freaxnx01.ch/game-rhyflitzer/webgpu/'), 'https://github.freaxnx01.ch/game-rhyflitzer/');
});

test('hasWebGPUAdapter: false without navigator.gpu, a null adapter or a rejecting request', async () => {
  assert.equal(await hasWebGPUAdapter({}), false);
  assert.equal(await hasWebGPUAdapter({ gpu: { requestAdapter: async () => null } }), false);
  assert.equal(await hasWebGPUAdapter({ gpu: { requestAdapter: async () => { throw new Error('x'); } } }), false);
  assert.equal(await hasWebGPUAdapter({ gpu: { requestAdapter: async () => ({}) } }), true);
});

test('maxAnisotropy: WebGL capabilities, WebGPU getMaxAnisotropy', () => {
  assert.equal(maxAnisotropy({ capabilities: { getMaxAnisotropy: () => 16 } }), 16);
  assert.equal(maxAnisotropy({ getMaxAnisotropy: () => 8 }), 8);
});

test('backendName: webgpu only for a WebGPU backend', () => {
  assert.equal(backendName({ backend: { isWebGPUBackend: true } }), 'webgpu');
  assert.equal(backendName({ capabilities: {} }), 'webgl');
});

test('createRenderer: WebGL build constructs WebGLRenderer with the params', async () => {
  class WebGLRenderer { constructor(p) { this.p = p; } }
  const r = await createRenderer({ WebGLRenderer }, { antialias: true });
  assert.ok(r instanceof WebGLRenderer);
  assert.deepEqual(r.p, { antialias: true });
});

test('createRenderer: WebGPU build awaits init and refuses a WebGL2 fallback backend', async () => {
  class Ok { constructor(p) { this.p = p; this.backend = { isWebGPUBackend: true }; } async init() { this.ready = true; } }
  const r = await createRenderer({ WebGPURenderer: Ok, WebGLRenderer: class {} }, { antialias: true });
  assert.equal(r.ready, true);
  class Fallback { constructor() { this.backend = { isWebGLBackend: true }; } async init() {} }
  await assert.rejects(createRenderer({ WebGPURenderer: Fallback }, {}), /WebGPU/);
});
```

- [ ] **Step 2: Run it, see it fail** — `node --test tests/renderbackend.test.mjs` → module not found.

- [ ] **Step 3: Implement `renderbackend.js`**:

```js
// renderbackend.js (#1376): one factory for the renderer. Which one is decided by the three build the page's importmap
// loaded: index.html maps `three` to three.module.js (WebGL), webgpu/index.html to three.webgpu.js (WebGPU).
// Pure apart from the THREE / navigator objects passed in, so node --test can import it.
const WEBGPU_SEGMENT = /webgpu\/(index\.html)?$/;

export function isWebGPUBuild(THREE) { return typeof THREE.WebGPURenderer === 'function'; }

export function rootUrl(href) { const u = new URL(href); u.pathname = u.pathname.replace(WEBGPU_SEGMENT, ''); return u.href; }

export async function hasWebGPUAdapter(nav) {
  if (!nav.gpu) return false;
  const adapter = await nav.gpu.requestAdapter().catch(() => null);
  return !!adapter;
}

export async function createRenderer(THREE, params) {
  if (!isWebGPUBuild(THREE)) return new THREE.WebGLRenderer(params);
  const renderer = new THREE.WebGPURenderer(params);
  await renderer.init();
  if (renderer.backend.isWebGPUBackend !== true) throw new Error('WebGPURenderer fell back to WebGL2: not a WebGPU page');
  return renderer;
}

export function maxAnisotropy(renderer) {
  return renderer.capabilities ? renderer.capabilities.getMaxAnisotropy() : renderer.getMaxAnisotropy();
}

export function backendName(renderer) { return renderer.backend && renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl'; }
```

- [ ] **Step 4: Run it, see it pass** — `node --test tests/renderbackend.test.mjs`.
- [ ] **Step 5: Commit** — `feat(render): renderer factory for WebGL and WebGPU builds (#1376)`.

### Task 2: `game.js` uses the factory and the gate

**Files:** `game.js`, `tests/renderbackend.test.mjs`

- [ ] **Step 1: Write the failing test** — append to `tests/renderbackend.test.mjs` (source checks, the repo's usual
  way of pinning game wiring, via `PAGE_SOURCE`):

```js
import { PAGE_SOURCE } from './source.mjs';

test('game.js: the renderer comes from the factory, never new WebGLRenderer directly', () => {
  assert.doesNotMatch(PAGE_SOURCE, /new THREE\.WebGLRenderer\(/);
  assert.match(PAGE_SOURCE, /const renderer = await createRenderer\(THREE, \{ canvas, antialias: true, powerPreference: 'high-performance' \}\)/);
  assert.doesNotMatch(PAGE_SOURCE, /renderer\.capabilities\.getMaxAnisotropy\(\)/);
});

test('game.js: a WebGPU build without an adapter redirects to the root page before loading anything', () => {
  const gate = PAGE_SOURCE.indexOf('location.replace(rootUrl(location.href))');
  assert.ok(gate > 0, 'gate present');
  assert.ok(gate < PAGE_SOURCE.indexOf("await loadStage('map')"), 'gate runs before the first load stage');
  assert.match(PAGE_SOURCE, /window\.__mm\.renderBackend = \(\) => backendName\(renderer\)/);
});
```

- [ ] **Step 2: Run it, see it fail** — `node --test tests/renderbackend.test.mjs`.
- [ ] **Step 3: Implement in `game.js`**:
  - After the last import (`game.js:176`) add
    `import { isWebGPUBuild, hasWebGPUAdapter, rootUrl, createRenderer, maxAnisotropy, backendName } from './renderbackend.js';   // #1376`
    and, as the first statement after the imports:
    ```js
    // #1376: the WebGPU page needs a real adapter -- without one go to the WebGL page instead of a silent WebGL2 fallback
    if (isWebGPUBuild(THREE) && !(await hasWebGPUAdapter(navigator))) { location.replace(rootUrl(location.href)); await new Promise(() => {}); }
    ```
  - `game.js:3081`: replace `new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })`
    with `await createRenderer(THREE, { canvas, antialias: true, powerPreference: 'high-performance' })` (keep the
    `renderer.outputColorSpace = THREE.SRGBColorSpace;` after it).
  - `game.js:3082` and `game.js:3680`: `renderer.capabilities.getMaxAnisotropy()` → `maxAnisotropy(renderer)`.
  - Next to `window.__mm.renderInfo` (`game.js:6379`): `window.__mm.renderBackend = () => backendName(renderer);   // #1376`
- [ ] **Step 4: Run the full node suite** — `node --test tests/*.test.mjs`, all green (other source checks may grep
  the renderer line; fix the implementation, not those tests, unless a test pins `new THREE.WebGLRenderer` literally —
  then update only that pin to the factory call and say so in the PR).
- [ ] **Step 5: Commit** — `feat(render): game.js creates its renderer through the factory (#1376)`.

### Task 3: generated `webgpu/index.html`

**Files:** `tools/webgpuentry.mjs`, `webgpu/index.html`, `tests/webgpuentry.test.mjs`

- [ ] **Step 1: Write the failing test** — `tests/webgpuentry.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webgpuEntry } from '../tools/webgpuentry.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const SRC = read('index.html');

test('webgpuEntry: base to the site root right after the charset', () => {
  assert.match(webgpuEntry(SRC), /<meta charset="utf-8">\n<base href="\.\.\/">\n/);
});

test('webgpuEntry: importmap maps three to the WebGPU build, addons unchanged', () => {
  const out = webgpuEntry(SRC);
  assert.match(out, /"three":"https:\/\/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/build\/three\.webgpu\.js"/);
  assert.doesNotMatch(out, /three\.module\.js/);
  assert.match(out, /"three\/addons\/":"https:\/\/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/examples\/jsm\/"/);
});

test('webgpuEntry: still loads the one shared game.js', () => {
  assert.match(webgpuEntry(SRC), /<script type="module" src="\.\/game\.js"><\/script>/);
});

test('webgpuEntry: title says WebGPU', () => {
  assert.match(webgpuEntry(SRC), /<title>Rhyflitzer – Map Madness \(WebGPU\)<\/title>/);
});

test('webgpuEntry: throws when index.html no longer has an anchor it rewrites', () => {
  assert.throws(() => webgpuEntry('<html></html>'), /webgpuEntry/);
});

test('webgpu/index.html is exactly webgpuEntry(index.html): run node tools/webgpuentry.mjs after editing index.html', () => {
  assert.equal(read('webgpu/index.html'), webgpuEntry(SRC));
});
```

- [ ] **Step 2: Run it, see it fail** — `node --test tests/webgpuentry.test.mjs`.
- [ ] **Step 3: Implement `tools/webgpuentry.mjs`**:

```js
// tools/webgpuentry.mjs (#1376): webgpu/index.html is index.html with three swaps -- never edit it by hand.
// After any change to index.html run `node tools/webgpuentry.mjs`; tests/webgpuentry.test.mjs fails until you do.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SWAPS = [
  ['<meta charset="utf-8">\n', '<meta charset="utf-8">\n<base href="../">\n'],   // assets, fetches and game.js resolve at the site root
  ['/build/three.module.js"', '/build/three.webgpu.js"'],                            // the importmap picks the renderer
  ['<title>Rhyflitzer – Map Madness</title>', '<title>Rhyflitzer – Map Madness (WebGPU)</title>'],
];

export function webgpuEntry(html) {
  let out = html;
  for (const [from, to] of SWAPS) {
    if (!out.includes(from)) throw new Error(`webgpuEntry: index.html has no ${JSON.stringify(from)}`);
    out = out.replace(from, to);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL('../', import.meta.url);
  mkdirSync(new URL('webgpu/', root), { recursive: true });
  writeFileSync(new URL('webgpu/index.html', root), webgpuEntry(readFileSync(new URL('index.html', root), 'utf8')));
}
```

- [ ] **Step 4: Generate** — `node tools/webgpuentry.mjs`, then `diff index.html webgpu/index.html` shows exactly the
  three swaps.
- [ ] **Step 5: Run the full node suite** — `node --test tests/*.test.mjs`, all green.
- [ ] **Step 6: Commit** — `feat(render): webgpu/ entry page generated from index.html (#1376)`.

### Task 4: browser checks for the WebGPU entry

**Files:** `tests/test_webgpu_entry.py`

- [ ] **Step 1: Write the tests** — `tests/test_webgpu_entry.py`. Follow `tests/test_poc_webgpu.py` for the browser
  setup and `tests/conftest.py` (`server`, `start_ready`) for the game:

```python
"""WebGPU entry page (#1376): the redirect without WebGPU, and the game booting on a WebGPU backend.
Slow (Playwright): run in the foreground."""
import os

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


@pytest.fixture
def page(server):
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        pg = browser.new_context(viewport={"width": 1280, "height": 720}).new_page()
        pg.server = server
        yield pg
        browser.close()


def test_no_webgpu_redirects_to_webgl_page_keeping_query(page):
    page.add_init_script("delete Navigator.prototype.gpu; delete navigator.gpu;")
    page.goto(f"{page.server}/webgpu/?world=hochrhein#x")
    page.wait_for_url(f"{page.server}/?world=hochrhein#x", timeout=30000)


def test_webgl_page_reports_webgl_backend(page):
    page.goto(f"{page.server}/")
    page.wait_for_function(start_ready(), timeout=180000)
    assert page.evaluate("window.__mm.renderBackend()") == "webgl"


@pytest.mark.skipif(not os.environ.get("PW_GPU_LOCAL_CHECKS"), reason="needs a real WebGPU adapter: set PW_GPU_LOCAL_CHECKS=1 (AGENT-NOTES #1551)")
def test_webgpu_page_boots_on_webgpu_backend(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{page.server}/webgpu/")
    page.wait_for_function(start_ready(), timeout=180000)
    assert page.url.startswith(f"{page.server}/webgpu/")
    assert page.evaluate("window.__mm.renderBackend()") == "webgpu"
    assert errors == []
```

  If the `page` fixture name collides with a project-wide fixture, rename it (`entry_page`). If the GPU hook in
  `conftest.py` already routes `chromium.launch` to the GPU browser, keep that; do not add a second mechanism.

- [ ] **Step 2: Run them** — `python -m pytest tests/test_webgpu_entry.py -q` (foreground). The redirect and WebGL
  tests pass on SwiftShader; the WebGPU boot test is skipped unless `PW_GPU_LOCAL_CHECKS=1`.
- [ ] **Step 3: Commit** — `test(render): WebGPU entry redirect and backend checks (#1376)`.

### Task 5: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Added` (create the subsection if missing), newest first, timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` The **same game on WebGPU**: open `rhyflitzer.ch/webgpu/` to drive with three.js' **WebGPU renderer** next to the usual WebGL page. Sky, trees and tyre shaders are not drawn there yet. Without WebGPU in the browser the page sends you to the normal game.
```

- [ ] **Step 2: Commit** — `docs(changelog): WebGPU entry page (#1376)`.

### Task 6: verification

**Files:** none (verification only)

- [ ] `node --test tests/*.test.mjs` — all green.
- [ ] `python -m pytest tests/test_webgpu_entry.py -q` — green (WebGPU boot skipped without `PW_GPU_LOCAL_CHECKS`).
- [ ] `diff index.html webgpu/index.html` — exactly the three swaps.
- [ ] `git grep -n "new THREE.WebGLRenderer(" -- '*.js'` in the root modules — none left in `game.js`.
