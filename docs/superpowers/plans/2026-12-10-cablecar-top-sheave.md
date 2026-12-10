# Cable car top sheave (#1684) Implementation Plan

**Goal:** both ropes end on a visible bull wheel inside the top station hall, so they no longer stop in mid-air.

**Spec:** `docs/superpowers/specs/2026-12-10-cablecar-top-sheave-design.md` (cause: the hall is built and the rope does
not overshoot; the ropes simply end at z -726 with nothing holding them).

**Files:**
- Modify `cablecar.js` (pure `sheaveAt`), `cablecarmesh.js` (`sheave` mesh, returned in the handle), `game.js` (hook field), `tests/cablecar.test.mjs`, `tests/test_cablecar.py`, `CHANGELOG.md`.
- Buildless stack: no new files, no package changes. Edit `index.html` only if it must change (it does not).

**Global constraints:** vanilla ES modules; `const`/`let`; small pure functions; no flag arguments; do not touch ropes, halls, solids, cabins, the ride or the valley end. Run the browser test in the foreground, never `run_in_background`; run only `tests/test_cablecar.py` and `node --test tests/cablecar.test.mjs`, not the full suite.

## Task 1: the wheel's numbers (pure, TDD)

**Files:** `cablecar.js`, `tests/cablecar.test.mjs`

**Interface:**

```js
// the bull wheel at the top station: centre on the line at the top support, radius half the rope gauge, so each rope
// ends on its rim at the tangent point. y is the rope's height.
export function sheaveAt(c = CABLECAR) { ... }  // -> { x, y, z, r }
```

- [ ] **Step 1: write the failing test** (append to `tests/cablecar.test.mjs`; add `sheaveAt` to the import on line 4)

```js
test('sheaveAt: the top wheel sits on the line at the top support and both rope ends lie on its rim', () => {
  const s = sheaveAt(), end = ropeAt(1);
  assert.equal(s.x, CABLECAR.top.x);
  assert.equal(s.z, CABLECAR.top.z);
  assert.equal(s.y, CABLECAR.top.y);
  assert.equal(s.r, CABLECAR.rope.gauge / 2);
  const a = Math.atan2(CABLECAR.top.z - CABLECAR.valley.z, CABLECAR.top.x - CABLECAR.valley.x);
  for (const off of [CABLECAR.rope.gauge / 2, -CABLECAR.rope.gauge / 2]) {     // the two ropes, as rope() in cablecarmesh.js shifts them
    const ex = end.x - Math.sin(a) * off, ez = end.z + Math.cos(a) * off;
    assert.ok(Math.abs(Math.hypot(ex - s.x, ez - s.z) - s.r) < 1e-6, `rope end ${off} is off the rim`);
  }
});
```

- [ ] **Step 2: run, expect FAIL** (`sheaveAt` is not exported): `node --test tests/cablecar.test.mjs`
- [ ] **Step 3: implement** in `cablecar.js`, after `ropeAt`:

```js
// the bull wheel the two ropes turn round in the top hall (#1684): centred on the line at the top support, as wide as
// the ropes are apart, so each rope ends tangent on its rim
export function sheaveAt(c = CABLECAR) {
  return { x: c.top.x, y: c.top.y, z: c.top.z, r: c.rope.gauge / 2 };
}
```

- [ ] **Step 4: run, expect PASS**; also run the whole file (`node --test tests/cablecar.test.mjs`).
- [ ] **Step 5: commit** `feat(cablecar): the top wheel's numbers (#1684)`

## Task 2: the wheel mesh

**Files:** `cablecarmesh.js`

**Interface:** `buildCableCar` returns one more field, `sheave` (a `THREE.Group`, world position = the wheel's centre at the rope height, `userData.role = 'cablecar'` on every mesh via the existing `mesh()` helper).

- [ ] **Step 1: add the import** `import { CABLECAR, ropeAt, scenicCabin, sheaveAt } from './cablecar.js';`
- [ ] **Step 2: add the builder** after `mast()`:

```js
// the bull wheel in the top hall: a flat steel disc at the rope height, a dark rim ring so it reads as a wheel from
// afar, and a pillar down to the hall floor. The ropes end tangent on its rim (sheaveAt). (#1684)
function sheave(c, base, mats) {
  const s = sheaveAt(c), g = new THREE.Group();
  const disc = mesh(new THREE.CylinderGeometry(s.r, s.r, 0.5, 32), mats.steel);
  const rim = mesh(new THREE.TorusGeometry(s.r, 0.16, 8, 32), mats.rope);
  rim.rotation.x = Math.PI / 2;
  const pillar = mesh(new THREE.CylinderGeometry(0.5, 0.7, s.y - 0.25 - base, 8), mats.steel);
  pillar.position.y = -(s.y - base) / 2 - 0.125;
  g.add(disc, rim, pillar);
  g.position.set(s.x, s.y, s.z);
  return g;
}
```

  Check the pillar maths when you write it: it must run from `base` up to the disc's underside (`s.y - 0.25`); its centre is `(base + s.y - 0.25) / 2 - s.y` relative to the group. Use that expression instead of the line above if they differ.
- [ ] **Step 3: build it in `buildCableCar`**: after the `towers` line add `const wheel = sheave(c, ground(c.top.x, c.top.z), mats);`, add `wheel` to `group.add(...)`, and add `sheave: wheel` to the returned object and to the doc comment above `buildCableCar`.
- [ ] **Step 4: `node --check cablecarmesh.js`** is not enough for an ES module with a bare `three` import: verify in the browser in Task 3.
- [ ] **Step 5: commit** `feat(cablecar): a bull wheel at the top station (#1684)`

## Task 3: the browser hook and test

**Files:** `game.js`, `tests/test_cablecar.py`

- [ ] **Step 1: hook.** In `window.__mm.cablecar` (game.js, the line starting `window.__mm.cablecar = () => ({`) add a field before `phase:`:

```js
sheave: CABLE.handle ? (() => { const p = CABLE.handle.sheave.position; return { x: p.x, y: p.y, z: p.z }; })() : null,
```

- [ ] **Step 2: failing test first** (append to `tests/test_cablecar.py`; copy the structure of `test_the_board_speaks_german`):

```python
def test_the_ropes_end_on_a_wheel_in_the_top_station(server):          # #1684
    with sync_playwright() as p:
        b, page, errors = boot(p, server, terrain=True)
        c = page.evaluate(CABLECAR)
        start_cruise(page)
        page.evaluate("() => window.__mm.setFuture(true)")
        s = page.evaluate("() => window.__mm.cablecar().sheave")
        b.close()
    assert s is not None, "no wheel in the top station"
    assert abs(s["x"] - c["top"]["x"]) < 0.01 and abs(s["z"] - c["top"]["z"]) < 0.01, s   # on the line, at the top support
    assert abs(s["y"] - c["top"]["y"]) < 0.01, s                                         # at the rope's height
    assert errors == []
```

  Run it BEFORE Tasks 1-2 are in place only if you work in that order; otherwise confirm it passes now: `python3 -m pytest tests/test_cablecar.py -k wheel -x` (foreground, generous `timeout`, under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`).
- [ ] **Step 3: also run** `python3 -m pytest tests/test_cablecar.py -x` once for the whole file.
- [ ] **Step 4: commit** `test(cablecar): the top wheel stands where the ropes end (#1684)`

## Task 4: look check and changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1: look check** (GPU browser if `PW_CDP_ENDPOINT` is set, else headless): `?mode=future`, `setFuture(true)`, fly or walk to the German side north of the top hall (about x 1046, z -790, looking south) and from the hall's south front. Both ropes must end on a visible wheel with a pillar below it; nothing ends in mid-air. Save the screenshot to your own `mktemp -d` and mention what you saw in the PR text.
- [ ] **Step 2: changelog**, under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` The cable car's two ropes on the German side now end on a **steel wheel** in the top station instead of stopping in mid-air.
```

- [ ] **Step 3: commit** `docs(cablecar): changelog for the top wheel (#1684)`, open the PR with `Closes #1684`.

## Done when

`node --test tests/cablecar.test.mjs` and `tests/test_cablecar.py` pass, the look check shows both ropes on a wheel, and the PR is open. Do not run the full Playwright suite.
