# Hard landings cause damage again (#971) Implementation Plan

**Goal:** A fall with a sink speed of 20 m/s or more (about 9 m) damages the car; a normal Sprungschanze jump (about 15 m/s) stays free.

**Architecture:** `wreck.js` (pure) gets `landMin` 20. `game.js` `stepCar` asks `landingHurts` in the 0.6 m snap branch too, through one helper shared with the first landing branch.

**Spec:** `docs/superpowers/specs/2026-12-06-hard-landing-damage-design.md`

**Constraints:** buildless, no new files outside tests. Cause is measured: `game.js:5989` zeroes `vy` before `game.js:5988` sees it. Do not change the snap window or the #902 kerb/edge logic. Run every check in the foreground, one Playwright file at a time, no full suite (~2 h). Playwright goes to `ssh agent-jobs` (see ~/.claude/CLAUDE.md). Never change a test to green it, except `landingHurts` in `tests/wreck.test.mjs`, whose agreed constant moves by decision A3.

---

### Task 1: Threshold constant (TDD)

**Files:** `wreck.js` (line 6 and the comment line 25), `tests/wreck.test.mjs` (lines 41-46)

- [ ] **Step 1: Failing test.** Replace the `landingHurts` test with:

```js
test('landingHurts: only a fall faster than 20 m/s (#971)', () => {
  assert.equal(landingHurts(-14.5), false);   // a Sprungschanze jump from the J run-up
  assert.equal(landingHurts(-19.9), false);
  assert.equal(landingHurts(-20), false);
  assert.equal(landingHurts(-20.1), true);
  assert.equal(landingHurts(3), false);
});
```

Run: `node --test tests/wreck.test.mjs`. Expected: FAIL on `-19.9` (still 9).

- [ ] **Step 2: Implement.** In `wreck.js`: `landMin: 20,        // m/s of fall a landing survives for free: a Sprungschanze jump lands at ~15 m/s (#971)`. Keep the `landingHurts` comment as is.

- [ ] **Step 3:** `node --test tests/wreck.test.mjs`. Expected: PASS.

- [ ] **Step 4: Commit.** `fix(physics): raise the free landing speed to 20 m/s so Schanze jumps stay free (#971)`

### Task 2: The snap branch asks the landing check (TDD, Playwright)

**Files:** `tests/test_wreck.py` (append), `game.js` (line 4753 area, lines 5988-5989)

- [ ] **Step 1: Failing test.** Append to `tests/test_wreck.py` (hand layout, `open_hand`, `dmg` exist there). The probe: drop the car at rest from a height over flat ground, no keys, and read the damage. `sim` accumulates damage, so reset it first.

```python
LAND = """([h]) => { const m = window.__mm, x = 1236.5, z = -127, g = m.ground(x, z, -Infinity);
  m.setDamage(0); m.sim(x, z, 0, 0, 2.5, [], g + h); return m.damage().dmg; }"""


def test_a_hard_landing_costs_damage_even_inside_the_snap_window(server):
    """#971: the 0.6 m landing snap zeroed vy before landingHurts saw it, so no fall ever hurt (10 m drop: dmg 0 at 20.2 m/s)."""
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        hard = page.evaluate(LAND, [10])
        harder = page.evaluate(LAND, [15])
        b.close()
    assert hard == pytest.approx(0.24, abs=0.03), hard      # sink 20.2 m/s: strength 0.78 x 0.3
    assert harder == pytest.approx(0.30, abs=0.03), harder  # sink 25.3 m/s: full strength


def test_a_jump_sized_landing_stays_free(server):
    """#971 / #969: a Sprungschanze jump lands at ~15 m/s (a 6 m drop is 15.4); only a fall from a high edge hurts."""
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        soft = page.evaluate(LAND, [6])
        b.close()
    assert soft == 0, soft
```

Run (agent-jobs): `pytest tests/test_wreck.py -k "snap_window or jump_sized" -x`. Expected: the first FAILS with `0` (reproduces the bug), the second passes. If the hand layout has no flat ground at (1236.5, -127), pick any spot where `ground(x, z)` is within 0.2 m over 3 m around it, and note it in the commit.

- [ ] **Step 2: Implement in `game.js`.** After `crashHit` (line 4753) add:

```js
function landHit(vy) { if (landingHurts(vy)) { const s = impactStrength(-vy); crashHit(s); SFX.crash(s); } }   // #971: the one landing hit, asked by both stepCar branches
```

In `stepCar` line 5988 replace `if (landingHurts(P.vy)) { const s = impactStrength(-P.vy); crashHit(s); SFX.crash(s); } P.y = gh2;` with `landHit(P.vy); P.y = gh2;`. On line 5989 replace `else if (P.y - gh2 < 0.6 && P.vy <= 0.5) { P.y = gh2; P.vy = 0; }` with `else if (P.y - gh2 < 0.6 && P.vy <= 0.5) { landHit(P.vy); P.y = gh2; P.vy = 0; }  /* #971: the snap used to swallow the fall speed */`. Change nothing else on those lines.

- [ ] **Step 3:** `pytest tests/test_wreck.py -k "snap_window or jump_sized"`. Expected: both PASS. Then the rest of the file in one run: `pytest tests/test_wreck.py`. Expected: PASS (damage tests use `setDamage`, unaffected).

- [ ] **Step 4: Commit.** `fix(physics): a landing inside the 0.6 m snap window now counts as a landing (#971)`

### Task 3: The Schanze jump stays free (extend an existing test)

**Files:** `tests/test_jump.py` (`test_sprungschanze_run_up_launches_the_car`, line 470)

- [ ] **Step 1.** In that test, directly before the `samples = page.evaluate(...)` line add `page.evaluate("() => window.__mm.setDamage(0)")`, and directly after it (before `b.close()`) add `dmg = page.evaluate("() => window.__mm.damage().dmg")`. After the last existing assert add:

```python
    assert dmg == 0, f"the Sprungschanze jump landed at ~15 m/s and cost {dmg:.2f} damage (#971: only a high-edge fall may hurt)"
```

- [ ] **Step 2:** `pytest tests/test_jump.py -k run_up_launches`. Expected: PASS (the replayed samples run to 6 s, past the touchdown at ~4.5 s).

- [ ] **Step 3: Commit.** `test(jump): the Schanze jump takes no landing damage (#971)`

### Task 4: Changelog and wrap-up

**Files:** `CHANGELOG.md`

- [ ] **Step 1.** Under `## [Unreleased]`, newest first, stamp with `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<stamp>` Landing **hard** now hurts: a fall from a high edge (about **9 m** or more) damages the car, while the **Sprungschanze** jump still lands for free.
```

- [ ] **Step 2.** `node --test tests/wreck.test.mjs tests/vehicle.test.mjs` (the pure tests near the change). Expected: PASS.

- [ ] **Step 3: Commit** `docs(changelog): hard landings hurt, Schanze jumps do not (#971)`; open the PR with `Closes #971`.

### Done when

- `landingHurts(-20.1)` is true, `landingHurts(-19.9)` false (node test).
- A 10 m and a 15 m drop at rest cost damage 0.24 and 0.30; a 6 m drop costs 0 (Playwright, `tests/test_wreck.py`).
- The J run-up Sprungschanze jump ends with damage 0 (`tests/test_jump.py`).
- No other test file was run or changed.
