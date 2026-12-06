# Plan: change vehicle from the train stages the parked car (#951)

Spec: docs/superpowers/specs/2026-12-07-carsel-stage-from-train-design.md

Goal: `stageAt()` returns the parked car's pose in the train, so the preview stands at the car, on the ground, and the car mesh is never teleported to the loco.

Global constraints: buildless vanilla JS, no new dependency. `stagePose` stays unchanged. One Playwright file at a time, foreground. Do not run the full browser suite.

## Task 1: failing unit test for `parkedCarOf`

Files: `tests/carselect.test.mjs` (add `parkedCarOf` to the import on line 4).

Step 1 - write the failing test, append after the `stagePose` tests:

```js
// ---- #951: from the train the stage frames the parked car, not the loco ----
test('parkedCarOf_OnFoot_ReturnsTheParkedCar', () => {
  const car = { x: 1, y: 2, z: 3, th: 0 };
  assert.equal(parkedCarOf({ on: true, car }, { on: false, car: null }), car);
});

test('parkedCarOf_InTheTrain_ReturnsTheCarTheTrainKeeps', () => {
  const car = { x: 1883, y: 21.6, z: -291, th: 3.14 };
  assert.equal(parkedCarOf({ on: false, car: null }, { on: true, car }), car);
});

test('parkedCarOf_Driving_ReturnsNull', () => {
  assert.equal(parkedCarOf({ on: false, car: null }, { on: false, car: null }), null);
});
```

Step 2 - run `node --test tests/carselect.test.mjs`; expect the three new tests to fail (`parkedCarOf` is not exported).

## Task 2: the helper

Files: `carselect.js` (after `stagePose`, near line 157).

```js
// #951: the parked car's pose when the player is not in it: on foot FOOT.car, in the loco TRAIN.car; null when driving (P is the car)
export function parkedCarOf(foot, train) { return foot.on ? foot.car : train.on ? train.car : null; }
```

Run `node --test tests/carselect.test.mjs`; expect all green.

## Task 3: use it in `game.js`

Files: `game.js` line 57 (import list: add `parkedCarOf` after `stagePose`), line 6684.

Replace:

```js
const stageAt = () => stagePose(FOOT.on ? FOOT.car : null, P);   // #903: on foot P is the walker
```

with:

```js
const stageAt = () => stagePose(parkedCarOf(FOOT, TRAIN), P);   // #903: on foot P is the walker; #951: in the loco it is the loco
```

`TRAIN` is declared at `game.js:4775`, before `stageAt` (6684); no TDZ issue.

## Task 4: Playwright regression test

Files: `tests/test_train.py` (uses `open_world`, `board`, `needs_world` already in the file).

Add after the boarding test:

```python
@needs_world
def test_carsel_from_the_train_stages_the_parked_car_not_the_loco(server):
    """#951: pause, change vehicle from the loco: the preview car stands at the parked car, on the ground, and stays there after Drive on."""
    pose = "() => window.__mm.carPose().pos"
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        page.keyboard.press("z"); page.wait_for_function("() => window.__mm.foot().on", timeout=60000)
        parked = page.evaluate("() => window.__mm.foot().car")
        t = page.evaluate("() => window.__mm.train()")
        side = t["th"] + math.pi / 2
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [t["x"] + math.cos(side) * 3.0, t["z"] + math.sin(side) * 3.0])
        page.keyboard.press("z"); page.wait_for_function("() => window.__mm.train().on", timeout=60000)
        page.evaluate("() => window.__mm.trainSim(10, ['KeyW'])")
        page.evaluate("() => window.__mm.trainSim(8.5, ['KeyS'])")
        page.keyboard.press("Escape")
        page.wait_for_function("() => window.__mm.pause().on", timeout=120000)
        page.evaluate("() => document.querySelector('#pausevehicle').click()")
        page.wait_for_function("() => window.__mm.carsel().open", timeout=120000)
        page.wait_for_timeout(1000)
        shown = page.evaluate(pose)
        ground = page.evaluate(f"() => window.__mm.ground({shown[0]}, {shown[2]}, -Infinity)")
        page.evaluate("() => document.querySelector('#csrace').click()")
        page.wait_for_function("() => !window.__mm.carsel().open && !window.__mm.pause().on", timeout=120000)
        after = page.evaluate(pose)
        b.close()
    assert abs(shown[0] - parked["x"]) < 0.01 and abs(shown[2] - parked["z"]) < 0.01, (shown, parked)
    assert abs(shown[1] - ground) < 0.1, (shown, ground)
    assert abs(after[0] - parked["x"]) < 0.01 and abs(after[2] - parked["z"]) < 0.01, (after, parked)
    assert errors == []
```

Step: before Task 3, run only this test (`python3 -m pytest tests/test_train.py -k carsel_from_the_train -x`, foreground, long timeout); it must fail with `shown` at the loco (about 2033/536 vs parked 1883/-291). After Task 3 it must pass. Run also `-k carsel_on_foot` in `tests/test_on_foot.py` (#903 guard). Nothing else.

## Task 5: changelog

Files: `CHANGELOG.md`, under `## [Unreleased]` / `### Fixed` (create the heading if missing), newest first. Timestamp `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` **Change vehicle** from the **steam train**: the preview car now stands at your parked car, no longer at the locomotive, and your car stays where you left it.
```

## Task 6: finish

`node --test tests/carselect.test.mjs` green; commit `fix(carsel): stage the parked car when changing vehicles from the train (#951)`; PR to `main`, `Closes #951`.
