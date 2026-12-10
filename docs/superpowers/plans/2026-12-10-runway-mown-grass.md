# Runway Mown Grass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Schupfart grass runway looks like the meadow around it, mown short: the style's own grass material, a little lighter, with lengthwise 2.5 m mowing stripes (#1677).

**Architecture:** `plane.js` gets the pure numbers (`STRIP`, `laneShades`). `planemesh.js` builds the ribbon lane by lane with `uv` and grey `color` attributes and takes the material from the caller. `game.js` derives that material from `STYLES[styleKey].mat('grass')` (`runwayMaterial()`), refreshes it in `applyStyle`, and exposes `__mm.runway()`.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, pytest + Playwright (swiftshader), buildless.

**Spec:** `docs/superpowers/specs/2026-12-10-runway-mown-grass-design.md`

## Global Constraints

- No new `makeTex`/`noise()` texture: `noise()` draws from `rr()` and shifts the seeded layout (#439).
- Boards and threshold bars (`planemesh.js:134-139`) unchanged. `RUNWAY`, `LIFT`, `STEP` unchanged.
- `groundCol` moves to module scope **unchanged** (`GC` with it), directly above the terrain block at `game.js:2421`.
- Playwright in the foreground under the cap: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_plane.py -k runway`. Commit and push before running it.
- CHANGELOG under `[Unreleased]` → `### Fixed`, German, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.

## Review Focus

- **Both styles**: in `original` the strip must share `MESH.grass.material.map`; in `smooth` it has no map. Covered by the new Playwright test.
- **Colour**: the strip's material colour equals the terrain's `hi` colour (original) / `MESH.grass.material.color` (smooth); only the vertex shades make it lighter. Covered by the test.
- **Seasons**: nothing hard-coded green; the colour comes from the grass material (`snowy`, `WINTER_GRASS`, `groundColours`).
- **Crisp stripes**: lanes share no vertices.

---

### Task 1: The pure numbers

**Files:**
- Modify: `plane.js` (after `inRunwayKeep`, ~line 109)
- Test: `tests/plane.test.mjs`

**Interfaces:**
- `export const STRIP = { lane: 2.5, lighten: 1.1, stripe: 0.04 }`
- `export function laneShades(width = RUNWAY.width, cfg = STRIP) → number[]`

- [ ] **Step 1: Write the failing test** (`tests/plane.test.mjs`, add `STRIP, laneShades` to the import)

```js
test('laneShades: 12 lanes over the 30 m, a lighter strip with alternating mowing stripes', () => {
  const s = laneShades(30);
  assert.equal(s.length, 12);
  assert.ok(s.every(v => v >= 1 && v <= 1.2), 'lighter than the meadow, never glowing');
  for (let i = 2; i < s.length; i++) assert.equal(s[i], s[i - 2], 'period 2');
  assert.ok(s[0] > s[1], 'even lanes brighter');
  assert.ok(Math.abs(s.reduce((a, b) => a + b) / s.length - STRIP.lighten) < 1e-9);
  assert.equal(laneShades(31).length, 13);   // a last, narrower lane
});
```

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` → fails (`laneShades` undefined).
- [ ] **Step 3: Implement**

```js
// #1677: the mown strip -- 2.5 m lanes across the width, the whole strip lighter than the meadow, even lanes brighter
export const STRIP = { lane: 2.5, lighten: 1.1, stripe: 0.04 };
export function laneShades(width = RUNWAY.width, cfg = STRIP) {
  const n = Math.ceil(width / cfg.lane - 1e-9);
  return Array.from({ length: n }, (_, k) => cfg.lighten * (1 + (k % 2 ? -cfg.stripe : cfg.stripe)));
}
```

- [ ] **Step 4: Run** `node --test tests/plane.test.mjs` → green. Commit `feat(plane): lane shades for the mown runway strip (#1677)`.

### Task 2: The ribbon in lanes

**Files:**
- Modify: `planemesh.js:118-133` (`buildRunwayMarks`), import `STRIP, laneShades` from `./plane.js`

**Interfaces:**
- `export function buildRunwayMarks(terrainH, groundUV, material)`; `groundUV(x, z) → [u, v]`; returns the group with `g.userData.strip`.

- [ ] **Step 1: Replace the 3-vertex ribbon** with lanes. Keep `at`, `half`, `n`, `LIFT`, `STEP`:

```js
const shades = laneShades(RUNWAY.width), pos = [], uv = [], colr = [], idx = [];
shades.forEach((s, k) => {
  const c0 = -half + k * STRIP.lane, c1 = Math.min(half, c0 + STRIP.lane), base = pos.length / 3;
  for (let i = 0; i <= n; i++) {
    const along = Math.min(len, i * STEP);
    for (const c of [c0, c1]) { const [x, z] = at(along, c); pos.push(x, terrainH(x, z) + LIFT, z); uv.push(...groundUV(x, z)); colr.push(s, s, s); }
    if (i) { const a = base + (i - 1) * 2, b = a + 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
});
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); geo.setIndex(idx); geo.computeVertexNormals();
const strip = new THREE.Mesh(geo, material); strip.receiveShadow = true;
```

Keep the triangle winding of today's code (`a, a+1, b, a+1, b+1, b`), so the strip still faces up. Set `g.userData.strip = strip` before `return g`. Update the comment above `LIFT` (lanes, vertex shades, material from the caller).

- [ ] **Step 2:** `node --check planemesh.js`. Commit `refactor(plane): build the runway strip lane by lane (#1677)` (the game does not load yet: Task 3 fixes the call).

### Task 3: The grass material and the hook

**Files:**
- Modify: `game.js:2428` (move `GC`/`groundCol` above `{` at 2421), `game.js:8460` (`buildPlane`), `game.js:3846` (`applyStyle`), `game.js:8526` area (hook), `CHANGELOG.md`

**Interfaces:**
- `function runwayMaterial() → THREE.Material`
- `window.__mm.runway() → { lanes, shades: [min, max], sharesGrassMap, colour }`

- [ ] **Step 1: Move the ramp.** Cut the line `const GC = snowGround(...), lo = ..., groundCol = (h, x, z) => {...}` out of the block and paste it unchanged directly above the `{` at `game.js:2421`.
- [ ] **Step 2: The material**, next to `buildPlane`:

```js
// #1677: the strip is the style's own grass (map and colour as the terrain), its vertex shades make it the mown, lighter lane pattern
function runwayMaterial() {
  const m = STYLES[styleKey].mat('grass'), mx = (RUNWAY.a[0] + RUNWAY.b[0]) / 2, mz = (RUNWAY.a[1] + RUNWAY.b[1]) / 2;
  m.vertexColors = true; m.polygonOffset = true; m.polygonOffsetFactor = m.polygonOffsetUnits = -2;
  if (m.map) m.color.copy(groundCol(terrainH(mx, mz), mx, mz));   // original: the terrain's vertex colour there (constant on the strip, h > 90 m)
  return m;
}
```

Add `RUNWAY, laneShades` to the `./plane.js` import at `game.js:17` (neither name exists in `game.js` yet; a clashing import kills the module silently). In `buildPlane`:

```js
PLANE.marks = buildRunwayMarks((x, z) => terrainH(x, z), (x, z) => [(x - TGRID.x0) / 20, (TGRID.z0 + TGRID.GD - z) / 20], runwayMaterial());
```

- [ ] **Step 3: Style switch.** At the end of `applyStyle`'s role loop add: `if (PLANE.marks) { const s = PLANE.marks.userData.strip; s.material.dispose(); s.material = runwayMaterial(); }`. `applyStyle('original')` at `game.js:9724` runs after `buildPlane`, so the strip is rebuilt once at start too; `buildPlane` running before the first `applyStyle` is fine (`styleKey` defaults to `'original'`).
- [ ] **Step 4: Hook**, next to `window.__mm.plane`:

```js
window.__mm.runway = () => { const s = PLANE.marks?.userData.strip; if (!s) return null; const c = s.geometry.attributes.color, sh = []; for (let i = 0; i < c.count; i++) sh.push(c.getX(i));
  return { lanes: laneShades().length, shades: [Math.min(...sh), Math.max(...sh)], sharesGrassMap: !!s.material.map && s.material.map === MESH.grass.material.map, hasMap: !!s.material.map, colour: '#' + s.material.color.getHexString() }; };
```

- [ ] **Step 5: Changelog** under `[Unreleased]` → `### Fixed`: `` - `<TZ=Europe/Zurich date '+%F %H:%M'>` Die **Graspiste** in Schupfart ist jetzt gemähtes **Gras** mit Mähstreifen statt einer grünen Fläche ``.
- [ ] **Step 6:** `node --check game.js`; `node --test tests/plane.test.mjs tests/cubshape.test.mjs`. Commit `fix(plane): the runway strip is the meadow's own grass, mown (#1677)`. Push.

### Task 4: Browser check

**Files:**
- Test: `tests/test_plane.py` (new test after `test_w_takes_off_...`)

- [ ] **Step 1: Write the test**

```python
@needs_world
def test_the_runway_is_the_meadows_grass_in_both_styles(server):
    with sync_playwright() as p:
        b, page = open_page(p, server)
        jump_to_airfield(page)
        r = page.evaluate("() => window.__mm.runway()")
        assert r["lanes"] == 12 and r["sharesGrassMap"] is True
        assert 1.0 <= r["shades"][0] < r["shades"][1] <= 1.2
        page.evaluate("() => window.__mm.setStyle('smooth')")
        r2 = page.evaluate("() => window.__mm.runway()")
        smooth_grass = page.evaluate("() => '#' + window.__mm.grassColour()")
        assert r2["hasMap"] is False and r2["colour"] == smooth_grass
        b.close()
```

Add `window.__mm.grassColour = () => MESH.grass.material.color.getHexString();` next to the hook from Task 3 Step 4 (one line in `game.js`). The test's terrain is blocked (flat ground, `MMH_ROUTE` 404), so it checks material identity and colour, not the look; the look is the screenshot in Step 3.

- [ ] **Step 2: Run** the single test in the foreground under the memory cap (Global Constraints). Fix until green; **never** change the thresholds.
- [ ] **Step 3: Screenshot** for the PR: from the same page, `page.keyboard.press("KeyE")`, wait 2 s, `page.screenshot(path=<own mktemp dir>/runway.png)`; attach it to the PR description. Commit `test(plane): the runway strip shares the meadow's grass (#1677)`, push, open the PR.
