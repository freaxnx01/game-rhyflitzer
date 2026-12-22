# Intro train scene: hide the parked loco - Implementation Plan

**Goal:** the tour's moving loco no longer drives through the parked loco. Spec: `docs/superpowers/specs/2026-12-19-intro-train-parked-loco-design.md`.

**Architecture:** one new field `ATTRACT.parkedLoco` holds the hidden parked-loco mesh; `placeAttractScene` hides it for the `train` scene, `hideAttractVehicles` restores it (every scene end and the tour end pass through that function).

## Global constraints

- Edit `game.js` only plus the one test file and the changelog. No new dependency.
- Run only the affected test: `tests/test_attract.py -k parked_loco` (no full suite).
- Changelog entry under `[Unreleased]`, newest first, local time stamp via `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords.

### Task 1: Failing browser test

**Files:** `tests/test_attract.py`

- [ ] Add `test_train_scene_hides_the_parked_loco(server)` after `test_both_planes_fly_the_rhine_scene`. Use `boot(p, server, full_world=True)`, `loaded(page)`, then:

```python
def test_train_scene_hides_the_parked_loco(server):
    with sync_playwright() as p:
        b, page, errors, _ = boot(p, server, full_world=True)
        loaded(page)
        go(page, "train")
        during = page.evaluate("() => window.__mm.attract()")
        go(page, "postauto")
        after_scene = page.evaluate("() => window.__mm.attract()")
        go(page, "train")
        page.click("#cruisebtn")                  # the tour stops mid-scene
        page.wait_for_timeout(500)
        after_stop = page.evaluate("() => window.__mm.attract()")
        b.close()
    assert during["locoShown"] is False, "the parked loco is out of the train shot"
    assert after_scene["locoShown"] is True, "and back once another scene plays"
    assert after_stop["locoShown"] is True, "and back when the tour stops mid-scene"
    assert errors == []
```

- [ ] It fails first because `locoShown` is undefined (do not run it as a dry run in enrich; the implementer runs it before and after).

### Task 2: Hide and restore in game.js

**Files:** `game.js`

- [ ] Add `parkedLoco: null` to the `ATTRACT` object literal (`game.js:10276`).
- [ ] In `hideAttractVehicles()` (`game.js:10417`), first line:

```js
  if (ATTRACT.parkedLoco) { ATTRACT.parkedLoco.visible = true; ATTRACT.parkedLoco = null; }   // #2250: the parked loco is back in the world
```

- [ ] In `placeAttractScene(scene)` (`game.js:10433`), right after `hideAttractVehicles();`:

```js
  if (scene.vehicle === 'train' && TRAIN.mesh) { TRAIN.mesh.visible = false; ATTRACT.parkedLoco = TRAIN.mesh; console.info('Attract tour: the parked loco is hidden while the train scene runs.'); }   // #2250: the tour loco drives the same rails
```

- [ ] In `window.__mm.attract` (`game.js:10541`) add `locoShown: TRAIN.mesh ? TRAIN.mesh.visible : null,` to the returned object.
- [ ] Run `node --check game.js` is not applicable (module); run `python -m pytest tests/test_attract.py -k "parked_loco" -x` and confirm green.

### Task 3: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]`, newest first: `` - `<stamp>` In the **Intro**, the **train** no longer drives through the parked loco: it is out of the shot while the scene runs. ``
