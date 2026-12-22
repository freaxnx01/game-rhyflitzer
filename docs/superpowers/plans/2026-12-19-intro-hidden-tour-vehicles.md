# Intro: hidden tour vehicles stay drawn (#2253) — implementation plan

**Goal:** a tour vehicle that leaves its scene is really hidden (`visible === false`), so the Mazda and the Ente no longer
stand parked on each other's road and every earlier scene's vehicle disappears from the Intro.

**Architecture:** `hideAttractVehicles` (`game.js:10418`) assigns `v.borrowed && FLY.on`, which is `undefined` for every
built clone. three.js 0.187 culls only on `visible === false`, so those clones are still rendered. Move the rule into
the pure `attract.js` as `parkedTourVisible(borrowed, flyOn)` (strict boolean) and use it. Add a read-only hook
`window.__mm.attractNodes()` for the page test.

**Global constraints:** buildless, no new packages. Run only `node --test tests/attract.test.mjs` and the one new
Playwright test (in the foreground, GPU browser via `PW_CDP_ENDPOINT` when set: `python3 -m pytest tests/test_attract.py -k
hides_the_last`), not the full suite. Commit and push before the browser check.

Lands before #2250 (see spec, "Landing order").

### Task 1: the strict-boolean rule in attract.js (TDD)

**Files:** `attract.js`, `tests/attract.test.mjs`

- [ ] **Step 1: Write the failing test.** Append to `tests/attract.test.mjs` and add `parkedTourVisible` to its import
  from `../attract.js`:

```js
test('parkedTourVisible_BuiltCloneOrBorrowedOnGround_StrictFalse', () => {
  // #2253: three.js skips a node only when visible === false -- undefined is drawn
  assert.equal(parkedTourVisible(undefined, false), false);
  assert.equal(parkedTourVisible(undefined, true), false);
  assert.equal(parkedTourVisible(true, false), false);
});

test('parkedTourVisible_BorrowedWhileFlying_True', () => {
  assert.equal(parkedTourVisible(true, true), true);
});
```

- [ ] **Step 2: Run it and see it fail.** `node --test tests/attract.test.mjs`. Expected: fails with
  `parkedTourVisible` not exported.
- [ ] **Step 3: Implement.** Append to `attract.js`:

```js
// a tour vehicle out of its scene (#2253): only a borrowed one (the parked helicopter) comes back, and only while the
// player flies it. Always a real boolean -- three.js skips a node only when visible === false, an undefined one is drawn.
export const parkedTourVisible = (borrowed, flyOn) => borrowed === true && flyOn === true;
```

- [ ] **Step 4: Run it and see it pass.** `node --test tests/attract.test.mjs`. Expected: all tests pass.
- [ ] **Step 5: Commit.** `git commit -am "fix(intro): a tour vehicle out of its scene is hidden with a real false (#2253)"`

### Task 2: use the rule in game.js and expose the raw node visibility (TDD)

**Files:** `game.js`, `tests/test_attract.py`

- [ ] **Step 1: Write the failing test.** Append to the "the live tour" section of `tests/test_attract.py` (after
  `test_both_planes_fly_the_rhine_scene`):

```python
def test_scene_change_hides_the_last_scenes_vehicles(server):
    """#2253: the Mazda of sisseln-car stayed drawn (visible undefined, not false) and stood on the Ente's road."""
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server)
        loaded(page)
        go(page, "sisseln-car")
        go(page, "postauto-thanks")
        nodes = page.evaluate("() => window.__mm.attractNodes()")
        b.close()
    assert len(nodes) >= 2, f"the Mazda and the bus are both cached: {nodes}"
    assert nodes.count(True) == 1, f"only the bus is out: {nodes}"
    assert all(v is True or v is False for v in nodes), f"a hidden tour vehicle is visible === false, never undefined: {nodes}"
    assert errors == []
```

- [ ] **Step 2: Add the hook** (needed for the test to run at all). In `game.js`, right after the
  `window.__mm.attractLed = …` line (`game.js:10542`):

```js
window.__mm.attractNodes = () => ATTRACT.group.children.map((n) => n.visible);   // #2253: the raw visible value of every cached tour vehicle (undefined is drawn by three.js), read-only for the test
```

- [ ] **Step 3: Run it and see it fail.** Expected: the last assert fails with a `None` in `nodes` (the Mazda clone).
- [ ] **Step 4: Implement.** In `game.js:118` add `parkedTourVisible` to the `./attract.js` import. In
  `hideAttractVehicles` (`game.js:10418`) replace

```js
  for (const v of ATTRACT.vehicles) v.node.visible = v.borrowed && FLY.on;   // the helicopter is the player's again (leaveVehicleSwap restores it the same way)
```

  with

```js
  for (const v of ATTRACT.vehicles) v.node.visible = parkedTourVisible(v.borrowed, FLY.on);   // #2253: a real false -- an undefined node is still drawn; the helicopter is the player's again (leaveVehicleSwap restores it the same way)
```

- [ ] **Step 5: Run it and see it pass.** The new test, then `node --test tests/attract.test.mjs`.
- [ ] **Step 6: Commit.** `git commit -am "fix(intro): earlier scenes' tour vehicles no longer stay drawn (#2253)"`

### Task 3: changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Fixed`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Im **Intro** fahren die **Ente** und der **Mazda** nicht mehr durcheinander durch: die Fahrzeuge früherer Szenen bleiben nicht mehr auf der Strasse stehen.
  - en: In the **Intro** the **Ente** and the **Mazda** no longer drive through each other: vehicles of earlier scenes no longer stay parked on the road.
```

- [ ] **Step 2: Commit.** `git commit -am "docs(changelog): Intro tour vehicles fix (#2253)"`

### Task 4: verify

**Files:** none (verification only)

- [ ] Push the branch first. Then, in the foreground with the GPU browser:
  `python3 -m pytest tests/test_attract.py -k "hides_the_last or postauto or planes" -q` (GPU browser via `PW_CDP_ENDPOINT` when set).
  Expected: all pass, no page errors.
- [ ] `node --test tests/attract.test.mjs`. Expected: all pass.
