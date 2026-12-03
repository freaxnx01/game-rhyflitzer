# Editor frame placing (#1306) Implementation Plan

**Goal:** the region editor frame is easy to move when zoomed out (handles hide when it is small on screen) and a tap or
click on the map puts it there. Spec: `docs/superpowers/specs/2026-12-03-editor-frame-placing-design.md`.

**Architecture:** two pure helpers in `editor/geo.js` (`handlesFit`, `centreRectAt`), wired in `editor/frame.js`
(`compact` class, `map.on('click')`), one CSS rule, the `hint` strings, one `canPlace` option from `editor/editor.js`.

**Global Constraints:**

- Use Test-Driven Development for every task: failing test, see it red, implement, green. Never edit a test to go green.
- No Playwright run is required in the dev loop; write the pytest tests, run only `node --test tests/editor-geo.test.mjs tests/editor-strings.test.mjs` locally. Memory-heavy commands under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Keep the footprint in `editor/editor.js` to one added option line (a parallel change adds a search box there).
- No new strings keys; no new dependencies; vanilla JS only.
- `tests/test_world.py::test_expired_link_offers_build_again` is a known red test (#977), not ours.

### Task 1: pure helpers in geo.js

**Files:** modify `editor/geo.js`, `tests/editor-geo.test.mjs`.

- [ ] Write the failing test (add to `tests/editor-geo.test.mjs`, extend the import with `HANDLE_MIN_PX, handlesFit, centreRectAt`):

```js
test('handlesFit: handles show only when the shorter on-screen side is at least 132 px', () => {
  assert.equal(HANDLE_MIN_PX, 132);
  assert.equal(handlesFit(400, 400), true); assert.equal(handlesFit(132, 500), true);
  assert.equal(handlesFit(131, 500), false); assert.equal(handlesFit(500, 20), false); assert.equal(handlesFit(0, 0), false);
});

test('centreRectAt: centres on the point, keeps the size, snaps to the 250 m grid', () => {
  const r = centreRectAt(EHR, [2680010, 1270010]);
  assert.deepEqual(r, [2679000, 1269000, 2681000, 1271000]);
  const big = centreRectAt([0, 0, 4000, 3000], [2680110, 1270130]);
  assert.equal(big[2] - big[0], 4000); assert.equal(big[3] - big[1], 3000);
  assert.ok(big.every((v) => v % GRID === 0));
});
```

- [ ] Run `node --test tests/editor-geo.test.mjs`: expect FAIL (missing exports).
- [ ] Implement in `editor/geo.js`:

```js
export const HANDLE_MIN_PX = 132;   // 3 x the 44 px touch target: below this the corner handles would cover the body
export const handlesFit = (wPx, hPx) => Math.min(wPx, hPx) >= HANDLE_MIN_PX;

export function centreRectAt([e0, n0, e1, n1], [E, N]) {   // same size, centred on the point, on the grid
  const w = e1 - e0, h = n1 - n0;
  return moveRect([e0, n0, e1, n1], snap(E - w / 2) - e0, snap(N - h / 2) - n0);
}
```

(`snap` is defined above in the file; place the code after `moveRect`.)

- [ ] Run the node test: PASS. Commit `feat(editor): geometry helpers for compact handles and tap placement (#1306)`.

### Task 2: compact mode (handles hide when small)

**Files:** modify `editor/frame.js`, `editor/editor.css`, `tests/test_editor.py`.

- [ ] Write the failing test (add to `tests/test_editor.py`, same style as `test_drag_moves_and_snaps...`):

```python
def test_zoomed_out_the_handles_hide_and_the_frame_can_be_moved(server):   # #1306
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, Api())
        zoomed_in = page.evaluate("() => getComputedStyle(document.querySelector('#frame .h.ne')).display")
        page.evaluate("() => window.__ed.map.setZoom(9, { animate: false })")
        page.wait_for_function("() => document.querySelector('#frame').classList.contains('compact')")
        hidden = page.evaluate("() => getComputedStyle(document.querySelector('#frame .h.ne')).display")
        bx = frame_box(page); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        r0 = page.evaluate("() => window.__ed.rect()")
        drag(page, cx, cy, cx + 60, cy + 40)
        r1 = page.evaluate("() => window.__ed.rect()")
        b.close()
    assert errs == []
    assert zoomed_in != "none" and hidden == "none"
    assert r1 != r0 and r1[2] - r1[0] == r0[2] - r0[0]   # moved, not resized
```

- [ ] Red: the class never appears. Implement: in `frame.js` import `handlesFit`; in `refresh()` after computing the box add
  `el.classList.toggle('compact', !handlesFit(Math.max(...xs) - x0, Math.max(...ys) - y0));`.
  In `editor.css` add `#frame.compact .h{display:none}`.
- [ ] Green via `node --test` for helpers (browser test runs in CI). Commit `fix(editor): hide corner handles when the frame is small on screen (#1306)`.

### Task 3: tap or click the map to place the frame

**Files:** modify `editor/frame.js`, `editor/editor.js` (one option), `tests/test_editor.py`.

- [ ] Write the failing test:

```python
def test_clicking_the_map_puts_the_frame_there_and_keeps_its_size(server):   # #1306
    with sync_playwright() as p:
        b, page, errs = open_page(p, server, Api())
        mb = page.locator("#map").bounding_box(); fb = frame_box(page)
        x, y = (mb["x"] + 40, mb["y"] + 40) if fb["x"] > mb["x"] + 120 else (mb["x"] + mb["width"] - 40, mb["y"] + mb["height"] - 40)
        before = page.evaluate("() => window.__ed.rect()")
        page.mouse.click(x, y)
        after = page.evaluate("() => window.__ed.rect()")
        page.mouse.move(mb["x"] + mb["width"] / 2, mb["y"] + mb["height"] / 2); page.mouse.down(); page.mouse.move(mb["x"] + mb["width"] / 2 + 80, mb["y"] + mb["height"] / 2 + 60, steps=4); page.mouse.up()
        panned = page.evaluate("() => window.__ed.rect()")
        b.close()
    assert errs == []
    assert after != before and after[2] - after[0] == 2000 and all(v % 250 == 0 for v in after)
    assert panned == after   # a drag pans the map, it does not place the frame
```

(If the centre point is inside the frame the pan starts on the frame; the test uses the map centre only after the frame has moved to a corner, so it is clear of it.)

- [ ] Red. Implement in `frame.js`: add `canPlace = () => true` to the options destructuring, import `centreRectAt`, and before `map.on('move zoom...')`:

```js
  map.on('click', (e) => {   // a click or tap, never after a pan: put the frame (same size) where the user pointed
    if (!rect || !canPlace()) return;
    commit(clampRect(centreRectAt(rect, toLv95(e.latlng)), 'sw'));
  });
```

  In `editor/editor.js` add `canPlace: () => S.state === 'edit',` to the `createFrame(...)` options (before `onCommit`).
- [ ] Commit `feat(editor): click or tap the map to place the frame (#1306)`.

### Task 4: hint text, changelog

**Files:** modify `editor/strings.js`, `CHANGELOG.md`.

- [ ] Failing check first: extend `tests/test_editor.py::test_phone_layout_de` assertion (line ~376) with `and "Karte" in got["hint"]`; red.
- [ ] `editor/strings.js` `hint` (en): `'Drag the frame, pull a corner to resize, or tap the map to put the frame there. Arrow keys move it, Shift + arrows resize it.'`; (de): `'Verschiebe den Rahmen, zieh an einer Ecke, um die Grösse zu ändern, oder tippe auf die Karte, um den Rahmen dorthin zu setzen. Pfeiltasten verschieben, Shift + Pfeile ändern die Grösse.'`.
- [ ] Run `node --test tests/editor-strings.test.mjs tests/editor-geo.test.mjs`: PASS.
- [ ] Add under `### Added` in `[Unreleased]` of `CHANGELOG.md` (newest first):
  `- `2026-12-03 15:39` Im **Editor** setzt ein Tipp oder Klick auf die Karte den Rahmen dorthin, und weit herausgezoomt verschwinden die Eck-Griffe, damit sich der **Rahmen** wieder verschieben lässt. Mit <kbd>Shift</kbd> und den Pfeiltasten änderst Du die Grösse.`
- [ ] Commit `docs(editor): hint and changelog for frame placing (#1306)`.
