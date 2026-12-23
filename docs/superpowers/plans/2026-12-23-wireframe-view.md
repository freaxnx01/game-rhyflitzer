# Wireframe View Implementation Plan (#2438)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ctrl+G or a ☰ menu entry shows the whole world as triangle edges, and the same toggle restores the normal look.

**Architecture:** A new module `wireframe.js` sets `scene.overrideMaterial`, background and fog in `scene.onBeforeRender` and undoes them in `scene.onAfterRender`. `tiles.js` gets a small keeper that can bring back the tile arrays the `light` profile drops after upload, because three.js needs them to build line indexes. `game.js` wires both to the key, the fog cull and a test hook.

**Tech Stack:** Vanilla ES modules, three.js 0.187 (CDN importmap), `node --test`, pytest with Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-wireframe-view-design.md`

## Global Constraints

- Never set `wireframe` on a game material and never swap `mesh.material`: a tile's `material` has a no-op setter, and three.js compiles flat shading differently for wireframes.
- Key: Ctrl+G, `e.code === 'KeyG' && e.ctrlKey`. A bare G stays the Gemeinde boundaries. Not F2: that is a browser key on Chromebooks.
- Look: lines `0x8fd8e8`, background and fog `0x07131f`, linear fog 60 m to 600 m.
- The view is not stored. A reload starts in the normal look.
- Every new string exists in `en` and `de`. The German help text must not contain "ton": `tests/test_help_filter.py` counts the rows matching it.
- Do not touch `version.js`, `.github/workflows/` or the Zürich PoC. No new package.
- `game.js` has very long lines. Edit by the anchors quoted here and do not reformat.
- Pipeline agents write the browser tests but do not run them (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is their evidence; say so in the PR body.
- The code in this plan was not run when it was written.
- PR body: `Closes #2438`.

## Review Focus

- `light` profile: a tile that is drawn for the first time while the view is on must not lose its array before three.js reads it. Pinned in Tasks 1 and 4.
- `light` profile: turning the view off must not null an array that was never uploaded, or the tile's first normal draw fails. Pinned in Task 1.
- A render that throws must not leave the wireframe fog behind as the "normal" one. Pinned in Task 2.
- Far houses are built after the start (stage 2), possibly while the view is on. They register through the same `tileRoleMesh`.

### Task 1: Keep and restore the tile arrays

**Files:** `tiles.js`, `tests/tiles.test.mjs`

- Modify: `tiles.js`
- Test: `tests/tiles.test.mjs`

**Interfaces:**

- Consumes: `splitTiles(geo, size)` from the same file.
- Produces: `createTopologyKeeper(size) -> { uploaded, add(role, tiles), hold(), release() }`
  - `uploaded`: a function for `BufferAttribute.onUpload`; three.js calls it with `this` = the attribute.
  - `role` and the entries of `tiles` are geometries: `{ index: { array } | null, attributes: { position: { array } } }`. `tiles` is in `splitTiles` order.

- [ ] **Step 1: Write the failing test**

In `tests/tiles.test.mjs` change the import to `import { splitTiles, createTopologyKeeper } from '../tiles.js';` and append:

```js
// #2438: the wireframe needs a tile's index (or, without one, its positions) that light drops after upload
const attr = (array) => ({ array });
const geoOf = (g) => ({ index: g.index ? attr(g.index) : null, attributes: { position: attr(g.position) } });
function tiledRole(keeper, src) {
  const tiles = splitTiles(src, 20).map(geoOf);
  keeper.add(geoOf(src), tiles);
  return tiles;
}
const flatStrip = () => { const s = strip(), position = new Float32Array(s.index.length * 3); s.index.forEach((v, i) => position.set(s.position.subarray(3 * v, 3 * v + 3), 3 * i)); return { position, index: null, attrs: {} }; };

test('topologyKeeper_NotHeld_UploadDropsTheArray', () => {
  const k = createTopologyKeeper(20), [t] = tiledRole(k, strip());
  k.uploaded.call(t.index);
  assert.equal(t.index.array, null);
});

test('topologyKeeper_Hold_BringsDroppedIndexesBack', () => {
  const k = createTopologyKeeper(20), tiles = tiledRole(k, strip()), before = tiles.map((t) => [...t.index.array]);
  for (const t of tiles) k.uploaded.call(t.index);
  k.hold();
  assert.deepEqual(tiles.map((t) => [...t.index.array]), before);
});

test('topologyKeeper_HoldNonIndexed_BringsPositionsBack', () => {
  const k = createTopologyKeeper(20), tiles = tiledRole(k, flatStrip()), before = tiles.map((t) => [...t.attributes.position.array]);
  for (const t of tiles) k.uploaded.call(t.attributes.position);
  k.hold();
  assert.deepEqual(tiles.map((t) => [...t.attributes.position.array]), before);
});

test('topologyKeeper_UploadWhileHeld_KeepsTheArrayUntilRelease', () => {
  const k = createTopologyKeeper(20), [t] = tiledRole(k, strip());
  k.hold();
  k.uploaded.call(t.index);
  assert.ok(t.index.array);
  k.release();
  assert.equal(t.index.array, null);
});

test('topologyKeeper_Release_LeavesATileThatWasNeverUploaded', () => {
  const k = createTopologyKeeper(20), [seen, unseen] = tiledRole(k, strip());
  k.uploaded.call(seen.index);
  k.hold();
  k.release();
  assert.equal(seen.index.array, null);
  assert.ok(unseen.index.array);   // its first normal draw still has to upload it
});
```

- [ ] **Step 2: Run it, expect a failure**

Run: `node --test tests/tiles.test.mjs`
Expected: FAIL, `createTopologyKeeper` is not exported.

- [ ] **Step 3: Implement**

Append to `tiles.js`:

```js
// #2438: three.js builds a wireframe's line index from a geometry's index array, or from its position array when it has
// none -- the very arrays a light tile drops after upload. The keeper brings them back while the wireframe view is on, by
// splitting the role mesh again (its own position and index stay on the CPU, and splitTiles is deterministic).
// role / tiles: geometries, the tiles in splitTiles' order.
const topologyOf = (g) => g.index || g.attributes.position;

export function createTopologyKeeper(size) {
  const entries = [];
  let held = false;
  function refill({ role, tiles }) {
    if (tiles.every((t) => topologyOf(t).array)) return;
    const again = splitTiles({ position: role.attributes.position.array, index: role.index ? role.index.array : null, attrs: {} }, size);
    tiles.forEach((t, i) => { const a = topologyOf(t); if (!a.array) a.array = again[i].index || again[i].position; });
  }
  return {
    uploaded() { this.onGpu = true; if (!held) this.array = null; },   // for BufferAttribute.onUpload: `this` is the attribute
    add(role, tiles) { entries.push({ role, tiles }); },
    hold() { if (held) return; held = true; entries.forEach(refill); },
    release() { held = false; for (const { tiles } of entries) for (const t of tiles) { const a = topologyOf(t); if (a.onGpu) a.array = null; } },   // one never uploaded still needs its array
  };
}
```

- [ ] **Step 4: Run it, expect a pass**

Run: `node --test tests/tiles.test.mjs`
Expected: PASS, the existing `splitTiles` tests included.

- [ ] **Step 5: Commit**

```bash
git add tiles.js tests/tiles.test.mjs
git commit -m "feat(render): bring the light tiles' index arrays back on demand"
```

### Task 2: The wireframe module

**Files:** `wireframe.js`, `tests/wireframe.test.mjs`

- Create: `wireframe.js`
- Test: `tests/wireframe.test.mjs`

**Interfaces:**

- Produces, from `wireframe.js` (no DOM, no three.js import):
  - `WIRE = { line, back, near, far }`
  - `isWireKey(e) -> boolean`
  - `drawsTriangles(object, material) -> boolean`
  - `createWireView({ scene, renderer, material, background, fog }) -> { fog, on, lines, setOn(on) }`; `on` and `lines` are getters, `lines` counts the last render to the screen

- [ ] **Step 1: Write the failing test**

Create `tests/wireframe.test.mjs`:

```js
// #2438: the wireframe view -- what it draws, and that a render leaves the scene as it found it
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WIRE, isWireKey, drawsTriangles, createWireView } from '../wireframe.js';

const mat = (o = {}) => ({ visible: true, opacity: 1, depthTest: true, fog: true, ...o });
const mesh = (material) => ({ isMesh: true, material });

function world() {
  const house = mat(), label = mat(), sky = mat({ isShaderMaterial: true, fog: false }), off = mat({ visible: false, fog: false });
  const objects = [mesh(house), { isSprite: true, material: label }, mesh(sky), mesh(off), { isGroup: true }];
  const scene = { background: null, fog: 'normal', overrideMaterial: null, traverseVisible: (f) => objects.forEach(f) };
  const renderer = { shadowMap: { enabled: true }, info: { render: { lines: 42 } }, target: null, getRenderTarget() { return this.target; } };
  const view = createWireView({ scene, renderer, material: 'wire', background: 'dark', fog: 'short' });
  return { scene, renderer, view, house, label, sky, off };
}

test('isWireKey_OnlyCtrlG', () => {
  assert.equal(isWireKey({ code: 'KeyG', ctrlKey: true }), true);
  assert.equal(isWireKey({ code: 'KeyG', ctrlKey: false }), false);   // the Gemeinde boundaries
  assert.equal(isWireKey({ code: 'KeyB', ctrlKey: true }), false);
});

test('drawsTriangles_WorldMeshesOnly', () => {
  assert.equal(drawsTriangles({ isMesh: true }, mat()), true);
  assert.equal(drawsTriangles({ isSprite: true }, mat()), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ isShaderMaterial: true })), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ fog: false })), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ depthTest: false })), false);
  assert.equal(drawsTriangles({ isMesh: true }, mat({ opacity: 0 })), false);
});

test('wireView_DuringARender_OverridesAndHidesTheRest', () => {
  const w = world(); w.view.setOn(true);
  w.scene.onBeforeRender();
  assert.deepEqual([w.scene.overrideMaterial, w.scene.background, w.scene.fog, w.renderer.shadowMap.enabled], ['wire', 'dark', 'short', false]);
  assert.deepEqual([w.house.visible, w.label.visible, w.sky.visible], [true, false, false]);
});

test('wireView_AfterARender_EverythingIsAsBefore', () => {
  const w = world(); w.view.setOn(true);
  w.scene.onBeforeRender(); w.scene.onAfterRender();
  assert.deepEqual([w.scene.overrideMaterial, w.scene.background, w.scene.fog, w.renderer.shadowMap.enabled], [null, null, 'normal', true]);
  assert.deepEqual([w.label.visible, w.sky.visible, w.off.visible], [true, true, false]);
  assert.equal(w.view.lines, 42);
});

test('wireView_RenderThrew_NextRenderAndOffStillRestoreTheOriginal', () => {
  const w = world(); w.view.setOn(true);
  w.scene.onBeforeRender();   // no onAfterRender: the render call threw
  w.scene.onBeforeRender();
  w.view.setOn(false);
  assert.deepEqual([w.scene.fog, w.scene.overrideMaterial, w.sky.visible], ['normal', null, true]);
});

test('wireView_MirrorRender_DoesNotCountAsTheScreen', () => {
  const w = world(); w.view.setOn(true);
  w.renderer.target = 'mirror';
  w.scene.onBeforeRender(); w.scene.onAfterRender();
  assert.equal(w.view.lines, 0);
});

test('wireView_Off_RemovesItsHooks', () => {
  const w = world(); w.view.setOn(true); w.view.setOn(false);
  assert.equal(w.view.on, false);
  assert.equal(Object.hasOwn(w.scene, 'onBeforeRender') || Object.hasOwn(w.scene, 'onAfterRender'), false);
});

test('WIRE_FogIsShortAndOrdered', () => {
  assert.ok(WIRE.near > 0 && WIRE.far > WIRE.near && WIRE.far <= 1000);
});
```

- [ ] **Step 2: Run it, expect a failure**

Run: `node --test tests/wireframe.test.mjs`
Expected: FAIL, cannot find `wireframe.js`.

- [ ] **Step 3: Implement**

Create `wireframe.js`:

```js
// wireframe.js (#2438): the wireframe view for the class visit -- the whole world as triangle edges. It sets one override
// material, a dark background and a short fog right before each render of the scene and takes them back right after, so no
// game material ever changes and the rest of the game never sees the swap. No three.js import: node --test runs it on fakes.
export const WIRE = Object.freeze({ line: 0x8fd8e8, back: 0x07131f, near: 60, far: 600 });   // metres; the view is see-through, so far things must fade

export const isWireKey = (e) => e.code === 'KeyG' && !!e.ctrlKey;   // G for "Gitter"; a bare G is the Gemeinde boundaries

// sprites, lines, points, the sky dome, the backdrop and overlays are not the world's triangles
export function drawsTriangles(object, material) {
  return !!object.isMesh && !material.isShaderMaterial && material.fog !== false && material.depthTest !== false && material.opacity > 0;
}

function hideTheRest(scene) {
  const hidden = [];
  scene.traverseVisible((o) => {
    for (const m of [].concat(o.material || [])) if (m && m.visible && !drawsTriangles(o, m)) { m.visible = false; hidden.push(m); }
  });
  return hidden;
}

export function createWireView({ scene, renderer, material, background, fog }) {
  let on = false, lines = 0, saved = null;
  function restore() {
    if (!saved) return;
    scene.overrideMaterial = saved.override; scene.background = saved.background; scene.fog = saved.fog;
    renderer.shadowMap.enabled = saved.shadows;
    for (const m of saved.hidden) m.visible = true;
    saved = null;
  }
  function before() {
    restore();   // a render that threw never reached after()
    saved = { override: scene.overrideMaterial, background: scene.background, fog: scene.fog, shadows: renderer.shadowMap.enabled, hidden: hideTheRest(scene) };
    scene.overrideMaterial = material; scene.background = background; scene.fog = fog;
    renderer.shadowMap.enabled = false;
  }
  function after() {
    if (renderer.getRenderTarget() === null) lines = renderer.info.render.lines;
    restore();
  }
  return {
    fog,
    get on() { return on; },
    get lines() { return lines; },
    setOn(next) {
      on = !!next; lines = 0;
      if (on) { scene.onBeforeRender = before; scene.onAfterRender = after; return; }
      restore();
      delete scene.onBeforeRender; delete scene.onAfterRender;   // back to Object3D's own no-ops
    },
  };
}
```

- [ ] **Step 4: Run it, expect a pass**

Run: `node --test tests/wireframe.test.mjs`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add wireframe.js tests/wireframe.test.mjs
git commit -m "feat(render): add the wireframe view module"
```

### Task 3: Menu entry, help row and strings

**Files:** `controls.js`, `strings.js`, `index.html`, `tests/controls.test.mjs`, `tests/wireframe.test.mjs`

- Modify: `controls.js`
- Modify: `strings.js`
- Modify: `index.html`
- Test: `tests/controls.test.mjs`
- Test: `tests/wireframe.test.mjs`

**Interfaces:**

- Produces: the menu command `ctrl+KeyG` (action `wireframe`) and the strings `keyWireframe`, `wireOn`, `wireOff`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/controls.test.mjs`:

```js
test('menuEntries_Wireframe_InEveryRunContext (#2438)', () => {
  for (const c of ['car', 'foot', 'indoors', 'heli', 'train', 'plane']) {
    const e = menuEntries(c).find(x => x.action === 'wireframe');
    assert.equal(e?.cmd, 'ctrl+KeyG', c);
    for (const lang of ['en', 'de']) assert.notEqual(translate(lang, e.label), e.label, `${lang} ${e.label}`);
  }
  assert.equal(actionFor('car', 'KeyG'), 'bounds');   // a bare G is unchanged
});
```

Append to `tests/wireframe.test.mjs`, with the two imports at the top of the file:

```js
import { commandEventInit } from '../helpfilter.js';
import { translate } from '../strings.js';

test('wireframeMenuCommand_IsTheWireKey', () => {
  assert.equal(isWireKey(commandEventInit('ctrl+KeyG')), true);
});

test('wireframeStrings_BothLanguages_OnNamesTheKey', () => {
  for (const lang of ['en', 'de']) {
    for (const k of ['wireOn', 'wireOff', 'keyWireframe']) assert.notEqual(translate(lang, k), k, `${lang}.${k}`);
    assert.match(translate(lang, 'wireOn'), /Ctrl\+G/);
  }
});
```

- [ ] **Step 2: Run them, expect a failure**

Run: `node --test tests/controls.test.mjs tests/wireframe.test.mjs`
Expected: FAIL in `menuEntries_Wireframe_InEveryRunContext` and `wireframeStrings_BothLanguages_OnNamesTheKey`. `wireframeMenuCommand_IsTheWireKey` already passes.

- [ ] **Step 3: Implement**

`controls.js`, after the `camPath` helper:

```js
const wireframe = () => menu('wireframe', ['ctrl+KeyG'], 'keyWireframe');   // #2438: 'ctrl+KeyG' is a helpfilter.js command, never an e.code, so actionFor's bare G stays the boundaries
```

Then add `wireframe()` to the tables:

- `CAR` and `WALK`: right after `menu('photo', ['KeyX'], 'keyPhoto'),` in each (one occurrence per table).
- `heli`: right after `entry('leaveHeli', …),`.
- `train`: right after `menu('trainReset', ['KeyR'], 'keyReset'),`.
- `plane`: right after `menu('planeReset', ['KeyR'], 'keyReset'),`.

In `MENU_ICONS`, on the line of `style`, add `wireframe: '🔺',`.

`strings.js`, in the `en` table after its `keyMono` line:

```js
  wireOn: 'Wireframe: everything is triangles · Ctrl+G for the normal view',   // #2438
  wireOff: 'Normal view',
  keyWireframe: 'wireframe: show the triangles the world is made of, and back',
```

In the `de` table after its `keyMono` line:

```js
  wireOn: 'Drahtgitter: alles besteht aus Dreiecken · Ctrl+G für die normale Ansicht',   // #2438
  wireOff: 'Normale Ansicht',
  keyWireframe: 'Drahtgitter: zeigt die Dreiecke, aus denen die Welt gebaut ist, und zurück',
```

`index.html`, in the help after the `ctrl+KeyB` row:

```html
      <kbd data-cmd="ctrl+KeyG">Ctrl · G</kbd><span data-i18n="keyWireframe">wireframe: show the triangles the world is made of, and back</span>
```

- [ ] **Step 4: Run the whole node suite**

Run: `node --test tests/*.test.mjs`
Expected: PASS. `conflicts_Table_IsEmpty` and the `#2390` icon tests cover the new entry.

- [ ] **Step 5: Commit**

```bash
git add controls.js strings.js index.html tests/controls.test.mjs tests/wireframe.test.mjs
git commit -m "feat(ui): list the wireframe view in the menu and the help"
```

### Task 4: Wire it into the game

**Files:** `game.js`, `tests/test_wireframe.py`, `tests/test_touch_controls.py`, `CHANGELOG.md`

- Modify: `game.js`
- Test: `tests/test_wireframe.py`
- Test: `tests/test_touch_controls.py`
- Modify: `CHANGELOG.md`

**Interfaces:**

- Consumes: `createTopologyKeeper` (Task 1), `WIRE`, `isWireKey`, `createWireView` (Task 2), the strings and `ctrl+KeyG` (Task 3).
- Produces: `window.__mm.wire() -> { on, lines }` and `window.__mm.setWire(on)`.

- [ ] **Step 1: Write the browser tests**

Create `tests/test_wireframe.py`:

```python
"""#2438: the wireframe view (Ctrl+G). Both profiles: light cuts the big meshes into tiles and drops their arrays after
upload, which three.js needs for the line index -- without the keeper in tiles.js the render call throws and the game
freezes. Slow (Playwright): run in the foreground."""
import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import needs_world

T = 300000
CHAPEL = (1775, -425, 3.14159)   # 30 m east of the Fridolinskapelle in Sisseln, looking west at it
ELSEWHERE = (300, 900, 0)        # kilometres away: tiles that no frame has drawn yet

GRAB = "() => window.__mm.tick(1 / 60, { grab: 'png' })"
# the mean difference per colour channel (0..255) between two canvas pictures
DIFF = """async ([a, b]) => {
  const px = async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
  const p = await px(a), q = await px(b); let s = 0; for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]); return s / (p.length * 0.75); }"""


def go(page, spot, ticks):
    page.evaluate("([x, z, th]) => window.__mm.place(x, z, th)", list(spot))
    page.evaluate("(n) => { for (let i = 0; i < n; i++) window.__mm.tick(1 / 60); }", ticks)


@needs_world
@pytest.mark.parametrize("gfx", ["light", "full"])
def test_wireframe_draws_lines_everywhere_and_off_restores_the_picture(server, gfx):
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_context(viewport={"width": 1024, "height": 640}).new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html?season=green&advent=0&gfx={gfx}")
        page.wait_for_selector("#startbtn", timeout=T)
        page.wait_for_function(start_ready(), timeout=T)
        page.click("#startbtn", timeout=180000)
        tiles = page.evaluate("() => window.__mm.tiles().tiles")
        page.evaluate("() => window.__mm.stepped(true)")
        go(page, CHAPEL, 120)                                   # the chase camera settles
        before = page.evaluate(GRAB)
        control = page.evaluate(GRAB)                           # what one frame of traffic and water changes by itself
        page.keyboard.press("Control+g")
        wired = page.evaluate(GRAB)
        on = page.evaluate("() => window.__mm.wire()")
        page.keyboard.press("Control+g")
        after = page.evaluate(GRAB)
        off = page.evaluate("() => window.__mm.wire()")
        noise, changed, restored = (page.evaluate(DIFF, [before, x]) for x in (control, wired, after))
        page.evaluate("() => window.__mm.setWire(true)")
        go(page, ELSEWHERE, 5)
        far = page.evaluate("() => window.__mm.wire()")
        page.evaluate("() => window.__mm.setWire(false)")
        go(page, ELSEWHERE, 5)                                  # tiles first drawn as a wireframe now draw normally
        go(page, CHAPEL, 5)                                     # and so do the ones whose arrays were brought back
        b.close()
    assert errors == []
    assert (tiles > 0) == (gfx == "light"), tiles               # light really runs the tiled path
    assert on["on"] and on["lines"] > 10000, on
    assert far["lines"] > 1000, far
    assert off == {"on": False, "lines": 0}
    assert changed > 15, changed
    assert restored < max(3 * noise, 2), (noise, restored)
```

Append to `tests/test_touch_controls.py`:

```python
def test_menu_toggles_the_wireframe_view(server):
    """#2438: the class demo may run on a tablet, so the ☰ row alone has to do it, both ways."""
    row = '#tMenuList button[data-cmd="ctrl+KeyG"]'
    with sync_playwright() as p:
        b, page, errors = open_phone(p, server)
        page.tap("#tMenu")
        page.wait_for_selector("#tMenuList", state="visible", timeout=T)
        label = page.text_content(f"{row} .t-menu-label")
        page.tap(row)
        page.wait_for_function("() => window.__mm.wire().on && window.__mm.wire().lines > 0", timeout=T)
        page.tap("#tMenu")
        page.wait_for_selector("#tMenuList", state="visible", timeout=T)
        page.tap(row)
        page.wait_for_function("() => !window.__mm.wire().on", timeout=T)
        b.close()
    assert errors == []
    assert label.startswith("Drahtgitter"), label
```

- [ ] **Step 2: Confirm they would fail**

In the pipeline do not run them. `grep -n "__mm.wire" game.js` prints nothing, so both fail on the missing hook.

- [ ] **Step 3: Let the tiles keep their arrays on demand**

In `game.js`:

1. Change the import to `import { splitTiles, createTopologyKeeper } from './tiles.js';` and add below it:

```js
import { WIRE, isWireKey, createWireView } from './wireframe.js';   // #2438
```

2. Directly after the `const TILE_SIZE = 512, …` line add:

```js
const TOPOLOGY = createTopologyKeeper(TILE_SIZE);   // #2438: brings the tiles' dropped index arrays back while the wireframe view is on
```

3. In `tileRoleMesh`, declare `const tiles = [];` before the `for (const t of splitTiles(…))` loop. In the loop, change the two upload callbacks and collect the geometry:

```js
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(t.position, 3).onUpload(t.index ? dropArray : TOPOLOGY.uploaded));
```

```js
    if (t.index) tg.setIndex(new THREE.BufferAttribute(t.index, 1).onUpload(TOPOLOGY.uploaded));
    tiles.push(tg);
```

The line for the other attributes between them keeps `dropArray`. After the loop, before `m.boundingSphere = NEVER_DRAWN`, add:

```js
  TOPOLOGY.add(g, tiles);
```

- [ ] **Step 4: Add the view, the toggle and the hook**

Directly after `function toggleMono() { … }`:

```js
// #2438: the wireframe view (wireframe.js) for the class visit -- the world as triangle edges, on Ctrl+G or the ☰ menu. Not remembered.
const WIRE_VIEW = createWireView({ scene, renderer, material: new THREE.MeshBasicMaterial({ color: WIRE.line, wireframe: true }), background: col(WIRE.back), fog: new THREE.Fog(WIRE.back, WIRE.near, WIRE.far) });
function setWire(on) {
  if (on) TOPOLOGY.hold();   // before the first wireframe render reads the arrays
  WIRE_VIEW.setOn(on);
  if (!on) TOPOLOGY.release();
  fogCullReset();   // the two views see differently far
}
function toggleWire() { setWire(!WIRE_VIEW.on); toast(tr(WIRE_VIEW.on ? 'wireOn' : 'wireOff')); }
window.__mm.wire = () => ({ on: WIRE_VIEW.on, lines: WIRE_VIEW.lines });
window.__mm.setWire = setWire;
```

In the `keydown` listener, directly before `if (isMonoKey(e)) {`:

```js
if (isWireKey(e)) { e.preventDefault(); if (!e.repeat) toggleWire(); return; }   /* #2438: before the bare G; Ctrl+G is also the browser's find-next */ 
```

In `stepFogCull` replace `FOGCULL.reach = fogReach(scene.fog);` with:

```js
FOGCULL.reach = fogReach(WIRE_VIEW.on ? WIRE_VIEW.fog : scene.fog);
```

- [ ] **Step 5: Add the changelog entry**

In `CHANGELOG.md`, first entry under `## [Unreleased]` / `### Added`. Take the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<YYYY-MM-DD HH:MM>` <kbd>Ctrl</kbd>+<kbd>G</kbd> (am Tablet: im Menü ☰) zeigt die ganze Welt als **Drahtgitter**: Häuser, Boden und Fahrzeuge bestehen aus lauter **Dreiecken**. Nochmals drücken bringt Dir die normale Ansicht zurück.
  - en: <kbd>Ctrl</kbd>+<kbd>G</kbd> (on a tablet: in the ☰ menu) shows the whole world as a **wireframe**: houses, ground and vehicles are all made of **triangles**. Press it again for the normal view.
```

- [ ] **Step 6: Run everything that needs no browser**

Run: `node --test tests/*.test.mjs`
Expected: PASS, `tests/worldaccess.test.mjs` included.

Where a GPU browser is available (`PW_CDP_ENDPOINT`), run in the foreground:
`python3 -m pytest tests/test_wireframe.py tests/test_touch_controls.py tests/test_help_filter.py tests/test_cpu_geometry.py -q`
Expected: PASS. In the pipeline the PR's `Tests` run does this.

- [ ] **Step 7: Commit**

```bash
git add game.js tests/test_wireframe.py tests/test_touch_controls.py CHANGELOG.md
git commit -m "feat(render): toggle the wireframe view with Ctrl+G or the menu"
```

### Task 5: Hand over the device check

**Files:** none (verification only)

- [ ] **Step 1: List the manual checks in the PR body**

Nobody but the maintainer has the school devices. Put this in the PR body as open checks, and do not claim a frame rate:

- At the Fridolinskapelle, on each school device: Ctrl+G or the ☰ entry, drive a round, and read the frame rate and the graphics profile (`light` or `full`) with Ctrl+D.
- If a device on `full` is too slow, try it with `?gfx=light`. Lowering `WIRE.far` speeds up `light` only.
- Is the chapel easy to recognise on the beamer? If the background is too busy, lower `WIRE.far`.
- How long does turning the view on hang on the slowest device, the first time and again later?
