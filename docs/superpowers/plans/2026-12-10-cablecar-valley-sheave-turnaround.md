# Cable car valley wheel and cabin turnaround (#1730) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the ropes end on a wheel in the valley hall too, and the scenery cabins travel round both wheels instead of jumping between the ropes.

**Architecture:** `cablecar.js` (pure, node-tested) gains `valleySheaveAt()` and a `scenicCabin()` that walks a closed loop in metres (up rope, top half-circle, down rope, valley half-circle) and returns a heading `th`. `cablecarmesh.js` draws a second wheel and yaws the scenery cabins by `th`. `game.js` only reports the new wheel on the debug hook.

**Tech Stack:** vanilla ES modules, three.js, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-cablecar-valley-sheave-turnaround-design.md`

## Global Constraints

- Buildless stack: no new files outside tests/docs, no package changes, `const`/`let` only, no flag arguments.
- Do not change `ropeAt`, `ropeLength`, `sheaveAt`, `rideStep`, `canBoard`, `boardRide`, `SUPPORTS`, the halls, masts, solids, board or rope meshes.
- Wheel radius is `c.rope.gauge / 2` (2.7 m) at both ends; the valley wheel is centred at `(c.valley.x, c.valley.y, c.valley.z)`.
- Scenery cabins keep `c.speed` (6 m/s) everywhere, including round the wheels; `c.cabins` (8) stay evenly spaced over the loop.
- Run browser tests in the foreground, never `run_in_background`, under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`. Run only `node --test tests/cablecar.test.mjs` and `python3 -m pytest tests/test_cablecar.py`, not the full suite.

## Review Focus

- Loop wrap at `s = P` (valley arc back onto the up rope): no jump. Pinned by the continuity test sampling across several loops.
- Negative or huge `time` (sim clock): `s` must stay in `[0, P)`. Pinned by the continuity test starting at `time = -50`.
- Arc direction: the top arc must pass north of the top support (beyond the ropes' ends), the valley arc south of the valley support, not back over the line between the ropes. Pinned by the far-side test.
- Yaw on the straight: on the up rope `th` must equal the line angle, so the existing look of a cabin on the line does not change. Pinned by the heading test.
- Scenery cabins round the valley wheel pass the waiting boarding cabin: already hidden by the overlap check in `setCableCabins`; covered by the browser test that no error is thrown and the existing boarding tests still pass.

---

### Task 1: the loop and the valley wheel's numbers (pure, TDD)

**Files:** `cablecar.js`, `tests/cablecar.test.mjs`

**Interfaces:**
- Produces: `valleySheaveAt(c = CABLECAR) -> { x, y, z, r }`; `scenicCabin(i, time, c = CABLECAR) -> { x, y, z, th }` (`th` in radians, world heading, forward = (cos th, sin th)).

- [ ] **Step 1: Write the failing tests** in `tests/cablecar.test.mjs` (add `valleySheaveAt` to the import):

```js
const A = Math.atan2(CABLECAR.top.z - CABLECAR.valley.z, CABLECAR.top.x - CABLECAR.valley.x);
const R = CABLECAR.rope.gauge / 2;

test('valleySheaveAt: the valley wheel sits on the line at the valley support and both rope starts lie on its rim', () => {
  const s = valleySheaveAt(), start = ropeAt(0);
  assert.deepEqual([s.x, s.y, s.z, s.r], [CABLECAR.valley.x, CABLECAR.valley.y, CABLECAR.valley.z, R]);
  for (const off of [R, -R]) {
    const ex = start.x - Math.sin(A) * off, ez = start.z + Math.cos(A) * off;
    assert.ok(Math.abs(Math.hypot(ex - s.x, ez - s.z) - s.r) < 1e-6, `rope start ${off} is off the rim`);
  }
});

test('scenicCabin: a cabin never jumps, it goes round both wheels', () => {
  const dt = 0.05, step = CABLECAR.speed * dt;
  let prev = scenicCabin(0, -50), roundTop = 0, roundValley = 0;
  for (let time = -50 + dt; time < 400; time += dt) {   // several whole loops, across the wrap
    const q = scenicCabin(0, time);
    const d = Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z);
    assert.ok(d < step * 2, `jump of ${d.toFixed(2)} m at t=${time.toFixed(2)}`);
    if (Math.abs(Math.hypot(q.x - CABLECAR.top.x, q.z - CABLECAR.top.z) - R) < 1e-6 && q.y === CABLECAR.top.y) roundTop++;
    if (Math.abs(Math.hypot(q.x - CABLECAR.valley.x, q.z - CABLECAR.valley.z) - R) < 1e-6 && q.y === CABLECAR.valley.y) roundValley++;
    prev = q;
  }
  assert.ok(roundTop > 10 && roundValley > 10, { roundTop, roundValley });
});

test('scenicCabin: the turns pass beyond the rope ends, north at the top and south in the valley', () => {
  const fwd = (q, s) => (q.x - s.x) * Math.cos(A) + (q.z - s.z) * Math.sin(A);   // metres along the line past s
  let top = -Infinity, valley = Infinity;
  for (let time = 0; time < 300; time += 0.05) {
    const q = scenicCabin(0, time);
    top = Math.max(top, fwd(q, CABLECAR.top));
    valley = Math.min(valley, fwd(q, CABLECAR.valley));
  }
  assert.ok(Math.abs(top - R) < 0.05, `top turn reaches ${top}`);
  assert.ok(Math.abs(valley + R) < 0.05, `valley turn reaches ${valley}`);
});

test('scenicCabin: heading is the line on the up rope, reversed on the down rope', () => {
  const norm = (t) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const L = ropeLength(), P = 2 * L + 2 * Math.PI * R, at = (s) => scenicCabin(0, s / CABLECAR.speed);
  assert.ok(Math.abs(norm(at(L / 2).th) - norm(A)) < 1e-9);                       // up rope, mid-way
  assert.ok(Math.abs(norm(at(L + Math.PI * R + L / 2).th) - norm(A + Math.PI)) < 1e-9);   // down rope, mid-way
  assert.ok(Math.abs(norm(at(L + Math.PI * R / 2).th) - norm(A + Math.PI / 2)) < 1e-9);   // half-way round the top wheel
  assert.ok(P > 2 * L);
});
```

The existing test "the scenery cabins circulate: eight of them…" must still pass unchanged.

- [ ] **Step 2: Run, expect FAIL** (`valleySheaveAt` not exported, `th` undefined): `node --test tests/cablecar.test.mjs`

- [ ] **Step 3: Implement** in `cablecar.js`:
  - `export function valleySheaveAt(c = CABLECAR)` next to `sheaveAt`, returning `{ x: c.valley.x, y: c.valley.y, z: c.valley.z, r: c.rope.gauge / 2 }`, with a comment (#1730) that it is the top wheel's twin.
  - Rewrite `scenicCabin(i, time, c = CABLECAR)` per the spec's "Pure" section: `L = ropeLength(c)`, `r = c.rope.gauge / 2`, `P = 2 * L + 2 * Math.PI * r`; `s = (((time * c.speed + i * P / c.cabins) % P) + P) % P`; four segments as the spec lists, `side = (−sin a, cos a)`, `forward = (cos a, sin a)`, `a` = the line angle. Split into small helpers (e.g. `onRope(t, off, th, c)` and `roundWheel(centre, phi, sign, th, c)`) so each stays under ~20 lines. Update the comment above it (it no longer says "2/n of a loop").

- [ ] **Step 4: Run, expect PASS:** `node --test tests/cablecar.test.mjs` (whole file).

- [ ] **Step 5: Commit** `feat(cablecar): scenery cabins go round both wheels (#1730)`

### Task 2: the valley wheel mesh and turning cabins

**Files:** `cablecarmesh.js`

**Interfaces:**
- Consumes: `sheaveAt(c)`, `valleySheaveAt(c)`, `scenicCabin(...).th` from Task 1.
- Produces: `buildCableCar(...)` returns `valleySheave` (a `THREE.Group` at the valley wheel centre) alongside the existing `sheave`.

- [ ] **Step 1: Change `sheave(c, base, mats)` to `sheave(s, base, mats)`** where `s` is `{ x, y, z, r }`; it no longer calls `sheaveAt` itself. Same disc, rim and pillar as today. Update its comment to cover both halls (#1684, #1730).
- [ ] **Step 2: In `buildCableCar`** build `wheel = sheave(sheaveAt(c), ground(c.top.x, c.top.z), mats)` and `valleyWheel = sheave(valleySheaveAt(c), ground(c.valley.x, c.valley.z), mats)`, add both to `group`, return `valleySheave: valleyWheel` in the handle and in the doc comment's return list.
- [ ] **Step 3: In `setCableCabins`** set `m.rotation.y = -(q.th + Math.PI / 2)` for each scenery cabin after positioning it. Update the comment above the function.
- [ ] **Step 4: Verify** `node --test tests/cablecar.test.mjs` still passes (the mesh module is covered by Task 3's browser test).
- [ ] **Step 5: Commit** `feat(cablecar): a wheel in the valley station, cabins turn round it (#1730)`

### Task 3: debug hook and browser test

**Files:** `game.js`, `tests/test_cablecar.py`

**Interfaces:**
- Consumes: `CABLE.handle.valleySheave` from Task 2.
- Produces: `window.__mm.cablecar().valleySheave -> { x, y, z } | null`.

- [ ] **Step 1: Write the failing test** in `tests/test_cablecar.py`, after `test_the_ropes_end_on_a_wheel_in_the_top_station`:

```python
def test_the_ropes_start_on_a_wheel_in_the_valley_station(server):      # #1730
    with sync_playwright() as p:
        b, page, errors = boot(p, server, terrain=True)
        c = page.evaluate(CABLECAR)
        start_cruise(page)
        page.evaluate("() => window.__mm.setFuture(true)")
        s = page.evaluate("() => window.__mm.cablecar().valleySheave")
        b.close()
    assert s is not None, "no wheel in the valley station"
    assert abs(s["x"] - c["valley"]["x"]) < 0.01 and abs(s["z"] - c["valley"]["z"]) < 0.01, s
    assert abs(s["y"] - c["valley"]["y"]) < 0.01, s
    assert errors == []
```

- [ ] **Step 2: Run, expect FAIL** (`valleySheave` is undefined → `None`): `python3 -m pytest tests/test_cablecar.py -k valley_station -x`
- [ ] **Step 3: Add `valleySheave`** to the `window.__mm.cablecar` hook in `game.js` (the line with `sheave:` around `game.js:6301`), built the same way as `sheave` from `CABLE.handle.valleySheave.position`.
- [ ] **Step 4: Run, expect PASS**, then the whole file once: `python3 -m pytest tests/test_cablecar.py -x`
- [ ] **Step 5: Commit** `test(cablecar): the valley wheel stands where the ropes start (#1730)`

### Task 4: look check and changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1: Look check** (GPU browser if `PW_CDP_ENDPOINT` is set, else headless): `?mode=future`, `setFuture(true)`, look into the valley hall from its open north front (about x 1046, z -170, looking south) and into the top hall from its south front. Both rope pairs end on a wheel; step the sim (`window.__mm.stepped(true)`, `tick`) and confirm a scenery cabin goes round a wheel and leaves turned round, with no jump. Save screenshots to your own `mktemp -d` and describe what you saw in the PR text.
- [ ] **Step 2: Changelog** under `[Unreleased]` → `### Fixed` (create the subsection if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` The **cable car**'s ropes now start on a **steel wheel** in the valley station too, and the cabins travel **round the wheels** at both stations instead of jumping from one rope to the other.
```

- [ ] **Step 3: Commit** `docs(cablecar): changelog for the valley wheel and turnaround (#1730)`, open the PR with `Closes #1730`.

## Done when

`node --test tests/cablecar.test.mjs` and `python3 -m pytest tests/test_cablecar.py` pass, the look check shows wheels at both ends and cabins turning round them, and the PR is open.
