# Cable car cabin interior (#1685) Implementation Plan

**Goal:** the rider sees a floor, walls/frame and windows from inside the cabin, view over the Rhine still free.
**Spec:** `docs/superpowers/specs/2026-12-10-cablecar-cabin-interior-design.md`. Cause: the cabin is one closed
front-face box; seen from inside, all faces are back faces and culled.

**Constraints:** buildless; edit `cablecarmesh.js` (and test hooks); no new files, no deps. Run only the cable car
Playwright file (`tests/test_cablecar.py`) plus `node --test tests/cablecar.test.mjs`. Changelog entry by hand.

## Task 1: Test first (tests/test_cablecar.py, game.js cableView)

Files: `game.js` (`window.__mm.cableView`, ~line 5984), `tests/test_cablecar.py` (`seat_view_clear`, the ride test).

- [ ] In `cableView`, add rays: pitch `-1.2` (down) at 8 azimuths, and return per ray `glass: hit ? !!hit.object.userData.glass : false`. Keep existing pitches `-0.25, 0, 0.25`.
- [ ] Rewrite `seat_view_clear` so that glass hits are ignored and opaque own hits are bounded:

```python
def seat_view_clear(view, c):
    near = [r for r in view["rays"] if r["dist"] is not None and r["dist"] < 3 and not r["own"]]
    side = [r for r in view["rays"] if r["pitch"] in (0, 0.25)]
    opaque_own = [r for r in side if r["own"] and not r["glass"]]
    ok = not near and len(opaque_own) <= len(side) * 0.25
    return ok and (view["scenicMin"] is None or view["scenicMin"] > c["cabin"]["d"]), near
```

- [ ] Add a test `test_the_cabin_has_a_floor_walls_and_windows_from_inside` modelled on the ride test (`board(page, c)` then `cableRideSim(5)`, `cableView()`): assert every pitch `-1.2` ray has `own` true and `dist < 2.2`; every pitch `0` ray has `own` true and `dist < 2.2`; and at least 10 of the 16 pitch-`0.25` rays have `own and glass` or `dist is None or dist > 2.2` (not an opaque wall).
- [ ] Run `python -m pytest tests/test_cablecar.py -k floor_walls` (foreground, GPU browser env). Expected: FAIL (down rays hit nothing / dist null) on the current cabin.

## Task 2: Hollow player cabin (cablecarmesh.js `cabin()`)

- [ ] Add a `glass` material in `buildCableCar` mats: `lambert(COLOURS.band, { transparent: true, opacity: 0.25, side: THREE.DoubleSide })`, pass `mats` as today.
- [ ] In `cabin(c, mats, open)`: keep the current solid box and band boxes for `open === false` (scenery). For `open === true` build the shell instead (origin = rope grip, floor at `-hang`; local x = width, z = depth):

```js
function shell(c, mats, g) {
  const { w, d, h, hang } = c.cabin, t = 0.08, lower = 0.9, y0 = -hang;
  g.add(boxAt(w, 0.12, d, 0, y0 - 0.12, 0, mats.roof));                       // floor, top at y0
  for (const s of [-1, 1]) {
    g.add(boxAt(t, lower, d, s * (w / 2 - t / 2), y0, 0, mats.cabin));          // lower side walls
    g.add(boxAt(w, lower, t, 0, y0, s * (d / 2 - t / 2), mats.cabin));          // lower end walls (door wall too)
    const pane = boxAt(0.02, h - lower - 0.15, d - 0.2, s * (w / 2 - t / 2), y0 + lower, 0, mats.glass);
    const end = boxAt(w - 0.2, h - lower - 0.15, 0.02, 0, y0 + lower, s * (d / 2 - t / 2), mats.glass);
    pane.userData.glass = end.userData.glass = true; g.add(pane, end);
    for (const e of [-1, 1]) g.add(boxAt(0.1, h - 0.15, 0.1, s * (w / 2 - 0.05), y0, e * (d / 2 - 0.05), mats.cabin));   // corner posts
  }
  g.add(boxAt(w, 0.1, d, 0, y0 + h - 0.1, 0, mats.roof));                        // roof slab, below the hanger
}
```

- [ ] The open-door boxes at `d / 2 + 0.03 / 0.1` stay (outside the closed end wall); keep the hanger and `g.rotation.y`.
- [ ] Heights: the existing roof box sat at `-hang + h`; the shell's roof top equals that, so the hanger still joins.
- [ ] Run the Task 1 test: PASS. Run `python -m pytest tests/test_cablecar.py` and `node --test tests/cablecar.test.mjs`: all PASS.

## Task 3: Changelog

- [ ] `CHANGELOG.md` under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: ``- `<ts>` In the **cable car** you now see the cabin's **floor**, walls and windows from inside; the view over the Rhine stays clear.``
- [ ] Commit `fix(cablecar): hollow cabin so floor, walls and windows show from inside (#1685)`.
