# Cable car: the Rhine stays visible through clear glass Implementation Plan (#1957, #2110)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Looking out of the cable car cabin, the Rhine is drawn and keeps its colour in every look direction (#1957), and the window panes are clearly transparent (#2110).

**Architecture:** One cause for both issues: the cabin panes write depth and share `renderOrder` 0 with the 6 km river mesh, whose sort centre lies 1–2.5 km away; looking away from it, the water is drawn after the panes and fails the depth test behind them. The panes get their own material (`depthWrite: false`, `FrontSide`, opacity 0.12, colour 0xdcebf2) and `renderOrder` 3, from numbers in the pure `cablecar.js`. A test hook records the real draw order.

**Tech Stack:** Vanilla JS ES modules, three.js r187, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-15-cablecar-glass-and-water-design.md`

## Global Constraints

- Only the boarding cabin's panes change (`shell()` in `cablecarmesh.js`). The station halls keep `mats.glass`; scenery cabins are untouched. No change to the water material, `roleMesh`, or any other `renderOrder` in `game.js`.
- Numbers: pane colour `0xdcebf2`, opacity `0.12`, `depthWrite: false`, `side` FrontSide (the three.js default; do not pass `DoubleSide`), `renderOrder` `3`. The panes keep `userData.glass = true` and their geometry.
- The new hook goes next to `window.__mm.cableView` in `game.js` (search `window.__mm.cableView = `). It must restore every `onBeforeRender` it sets.
- Only the affected tests, foreground: `node --test tests/cablecar.test.mjs` and `tests/test_cablecar.py` (no new Playwright file, no `shard_durations.json` change). Page tests use `PW_CDP_ENDPOINT` (GPU browser); never take screenshots on SwiftShader.
- If `board(page, c)` in `tests/test_cablecar.py` has changed (tour order, #2112), use it as it is now; do not re-implement the boarding.
- Buildless game: no package.json changes, no framework. Surgical edits.

## Review Focus

- The panes' material has `depthWrite === false` and the panes' `renderOrder` is above the water's (0) and the current's (2).
- `cableDrawOrder` only counts the main pass (`renderer.getRenderTarget() === null`, the mirror pass renders into a target) and deletes its per-instance `onBeforeRender` afterwards.
- The new Playwright test fails on the code before Task 3 (the water is drawn after the panes for the north/east yaws). If it passes before the fix, it does not test the bug: stop and report.
- Existing ray tests still see the glass (`userData.glass`, FrontSide inner faces face the rider).

---

### Task 1: Pane numbers in `CABLECAR` (TDD)
**Files:** `cablecar.js`, `tests/cablecar.test.mjs`

- [ ] **Step 1: Write the failing test** at the end of `tests/cablecar.test.mjs`:

```js
test('the cabin glass is clear and drawn after the river (#1957, #2110)', () => {
  const g = CABLECAR.glass;
  assert.equal(g.colour, 0xdcebf2);
  assert.equal(g.opacity, 0.12);
  assert.ok(g.opacity > 0.05 && g.opacity <= 0.15);   // clearly transparent, still a pane
  assert.ok(g.order > 2);                              // the water draws at 0, its current at 2 (game.js roleMesh)
});
```

- [ ] **Step 2: Run** `node --test tests/cablecar.test.mjs`, expect FAIL (`CABLECAR.glass` undefined).
- [ ] **Step 3: Implement** in `cablecar.js`, inside `CABLECAR` right after the `cabin:` line:

```js
  // #1957 / #2110: the boarding cabin's window panes -- a pale, clear tint, never writing depth, drawn after the river
  // (water renderOrder 0, current 2): with depth written and the same order, the 6 km river mesh sorted behind the
  // panes whenever its far-off centre was behind the camera, and the Rhine vanished from the windows
  glass: { colour: 0xdcebf2, opacity: 0.12, order: 3 },
```

- [ ] **Step 4: Run** `node --test tests/cablecar.test.mjs`, expect PASS (all tests in the file).
- [ ] **Step 5: Commit** `fix(cablecar): pane numbers for clear cabin glass (#1957, #2110)`.

### Task 2: Draw-order hook and the failing sweep test
**Files:** `game.js`, `tests/test_cablecar.py`

- [ ] **Step 1: Add the hook** in `game.js` directly after the `window.__mm.cableView = () => { ... };` block:

```js
// #1957: the next main-pass frame's draw order of the river (MESH.water) and the own cabin's panes, and the panes'
// material -- tests sweep the look and check the water is never drawn after the glass
window.__mm.cableDrawOrder = () => new Promise((done) => {
  if (!CABLE.handle || !MESH.water) { done(null); return; }
  const panes = [], seen = [], rec = { on: false };
  CABLE.handle.boardCabin.traverse((o) => { if (o.userData.glass) panes.push(o); });
  const tap = (o, tag) => { o.onBeforeRender = () => { if (rec.on && renderer.getRenderTarget() === null) seen.push(tag); }; };
  tap(MESH.water, 'water'); panes.forEach((p) => tap(p, 'pane'));
  requestAnimationFrame(() => { rec.on = true; requestAnimationFrame(() => {
    rec.on = false; for (const o of [MESH.water, ...panes]) delete o.onBeforeRender;   // back to Object3D's own no-op
    const m = panes[0].material;
    done({ water: seen.indexOf('water'), panes: seen.flatMap((t, i) => (t === 'pane' ? [i] : [])), drawn: seen.length,
      pane: { colour: m.color.getHex(), opacity: m.opacity, depthWrite: m.depthWrite, front: m.side === THREE.FrontSide, order: [...new Set(panes.map((p) => p.renderOrder))] } });
  }); });
});
```

- [ ] **Step 2: Write the test** in `tests/test_cablecar.py`, after `test_the_cabin_has_a_floor_walls_and_windows_from_inside` (add `import math` at the top):

```python
def test_the_rhine_shows_through_clear_glass_in_every_look_direction(server):   # #1957, #2110
    """Over the river, the water is drawn before the cabin's panes whatever the look direction: before the fix the
    panes wrote depth and the 6 km river mesh sorted after them whenever its centre was behind the camera."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        c = page.evaluate(CABLECAR)
        mouse = page.evaluate("async () => (await import('./foot.js')).WALKER.mouse")
        start_tour(page)
        board(page, c)
        page.evaluate("() => window.__mm.cableRideSim(45)")
        frames = []
        for k in range(16):                                              # north, then clockwise round
            th = -math.pi / 2 + k * math.pi / 8
            f = page.evaluate("() => window.__mm.foot()")
            page.evaluate("([dx, dy]) => window.__mm.footLook(dx, dy)", [(th - f["th"]) / mouse, (f["pitch"] + 0.25) / mouse])
            order = page.evaluate("() => window.__mm.cableDrawOrder()")
            frames.append({**order, "k": k, "z": page.evaluate("() => window.__mm.foot().z")})
        b.close()
    for f in frames:
        assert -610 < f["z"] < -435, f                                   # still over the river
        assert f["water"] >= 0, f                                        # the river is drawn in every frame
        assert all(f["water"] < i for i in f["panes"]), f                # and always before the glass
    assert sum(1 for f in frames if f["panes"]) >= 12, frames            # the panes are in view for most yaws
    pane = frames[0]["pane"]                                             # #2110: clear, no depth, drawn last
    assert pane == {"colour": 0xdcebf2, "opacity": 0.12, "depthWrite": False, "front": True, "order": [3]}, pane
    assert errors == []
```

- [ ] **Step 3: Run** `python -m pytest tests/test_cablecar.py -k clear_glass -x` (foreground, GPU browser), expect FAIL on `water < panes` for some of the north/east yaws (k 0–5 and 14–15 in the reproduction). If it fails only on the `pane ==` assertion, or passes, the test does not reproduce the bug: stop and report.
- [ ] **Step 4: Commit** `test(cablecar): water drawn before the cabin glass in every look direction (#1957)` (hook + red test; Task 3 makes it green).

### Task 3: Clear panes that draw last
**Files:** `cablecarmesh.js`

- [ ] **Step 1:** In `buildCableCar`'s `mats`, add after `glass: ...`:

```js
    pane: lambert(c.glass.colour, { transparent: true, opacity: c.glass.opacity, depthWrite: false }),   // #1957/#2110: the cabin's windows, FrontSide
```

- [ ] **Step 2:** In `shell()`, build both `pane` and `end` with `mats.pane` instead of `mats.glass`, and give them the order:

```js
    pane.userData.glass = end.userData.glass = true; pane.renderOrder = end.renderOrder = c.glass.order; g.add(pane, end);
```

  Update the comment above `shell()` to say the panes are clear, never write depth and draw after the river (#1957, #2110). Leave `station()` on `mats.glass`.
- [ ] **Step 3: Run** `node --test tests/cablecar.test.mjs` and `python -m pytest tests/test_cablecar.py` (whole file, foreground). Expect all PASS, including `test_the_cabin_has_a_floor_walls_and_windows_from_inside` and the `seat_view_clear` checks.
- [ ] **Step 4: Commit** `fix(cablecar): the Rhine stays visible through clear cabin glass (#1957, #2110)`.

### Task 4: GPU-browser look
**Files:** none (verification only)

- [ ] **Step 1:** With a script on the GPU browser (`chromium.connect_over_cdp(PW_CDP_ENDPOINT)`, the worktree served by `python3 -m http.server <port> --bind 0.0.0.0`, stopped at the end): `?mode=future`, start the tour, board as in `board()`, `__mm.cableRideSim(52)`, then look east (`th` 0) and west (`th` π) at pitch −0.22 and screenshot both at 1280×720.
- [ ] **Step 2:** Both screenshots show the **blue Rhine** through the panes with the same colour; the panes read as clear glass (frame posts and lower walls visible, a faint tint only). Attach both to the PR description.

### Task 5: Changelog
**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Get the time: `TZ=Europe/Zurich date '+%F %H:%M'`. Add at the top of `## [Unreleased]` → `### Fixed`:

```markdown
- `YYYY-MM-DD HH:MM` In der **Seilbahn** bleibt der **Rhein** beim Umschauen immer sichtbar und blau, und die **Scheiben** der Kabine sind jetzt klar durchsichtig.
  - en: In the **cable car** the **Rhine** now stays visible and blue whichever way you look, and the cabin's **windows** are clear glass.
```

- [ ] **Step 2: Commit** `docs(changelog): cable car glass and Rhine fix (#1957, #2110)`.
