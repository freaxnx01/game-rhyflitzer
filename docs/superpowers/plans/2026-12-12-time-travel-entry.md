# Time travel entry and 1952 = Sisseln only (#1969), phase 1

**Goal:** One menu item, Time travel (1952 / Future); 1952 hides all buildings and landmarks outside Sisseln.
**Spec:** `docs/superpowers/specs/2026-12-12-time-travel-entry-design.md` (lists phase 2).

**Rules:** node tests for pure logic; one targeted Playwright file (`tests/test_era_toggle.py`) via the GPU browser
(`PW_CDP_ENDPOINT=http://192.168.1.120:9223`), foreground. Grep each new top-level name in `game.js` first (a collision kills the module).

### Task 1: Sisseln ring

**Files:** `world.js`, `tests/world.test.mjs`

- [ ] Failing test:

```js
test('villageRing: chains the named lines into a closed ring; outsideRing tests against it', () => {
  const b = [{ names: ['A', 'S'], pts: [[0, 0], [10, 0]] }, { names: ['S', 'B'], pts: [[10, 10], [10, 0]] },
    { names: ['S', 'C'], pts: [[10, 10], [0, 10], [0, 0]] }, { names: ['A', 'B'], pts: [[50, 50], [60, 60]] }];
  const r = villageRing(b, 'S');
  assert.ok(r && r.length >= 4);
  assert.equal(outsideRing(r, 5, 5), false);
  assert.equal(outsideRing(r, 20, 5), true);
  assert.equal(outsideRing(null, 20, 5), false);
  assert.equal(villageRing(b.slice(0, 2), 'S'), null);   // does not close
  assert.equal(villageRing(b, 'X'), null);
});
```

- [ ] Implement next to `nationalBorder` (reuse `joinPiece`, `inRing`): chain the lines whose `names` include `name`;
  return the chain only if its ends lie within `tol`. `outsideRing = (ring, x, z) => !!ring && !inRing(ring, x, z)`.
- [ ] Commit `feat(era): the Sisseln ring from the Gemeinde lines (#1969)`.

### Task 2: Mark buildings outside the village

**Files:** `timelayer.js`, `tests/timelayer.test.mjs`

- [ ] Failing test:

```js
test('hideOutsideVillage: flags buildings whose rect centre is outside, counts them', () => {
  const bs = [{ rect: [1, 1] }, { rect: [9, 9], modern: true }, { rect: [50, 0] }];
  assert.equal(hideOutsideVillage(bs, (x) => x > 20), 1);
  assert.equal(bs[0].modern, undefined);
  assert.equal(bs[2].modern, true);
  assert.equal(ERA_VILLAGE, 'Sisseln');
});
```

- [ ] Implement `export const ERA_VILLAGE = 'Sisseln'` and `hideOutsideVillage(buildings, outside)` (counts new flags only).
- [ ] Commit `feat(era): flag buildings outside the village (#1969)`.

### Task 3: Menu helpers

**Files:** `startscreen.js`, `tests/startscreen.test.mjs`

- [ ] Failing test:

```js
test('modeTextKey: era explains the 1952 trip; timeTravelShown follows the layers', () => {
  assert.equal(modeTextKey('era', { intro: 'x' }), 'eraIntro');
  assert.deepEqual(timeTravelShown(true, true), { group: true, era: true, future: true });
  assert.deepEqual(timeTravelShown(false, true), { group: true, era: false, future: true });
  assert.deepEqual(timeTravelShown(false, false), { group: false, era: false, future: false });
});
```

- [ ] Add `if (mode === 'era') return 'eraIntro';` and `timeTravelShown(eraOk, futureOk)`; `MODES` unchanged.
- [ ] Commit `feat(menu): time travel helpers (#1969)`.

### Task 4: 1952 hides everything outside Sisseln

**Files:** `game.js`

- [ ] Import `villageRing`, `outsideRing`, `hideOutsideVillage` and `ERA_VILLAGE`. Before the building stage:
  `const ERA_AREA = L && eraAvailable(WORLD) ? villageRing(L.boundaries, ERA_VILLAGE) : null`,
  `const eraOut = (x, z) => outsideRing(ERA_AREA, x, z)`, `const ERA_OUT_ROLES = new Set()`, `let ERA_OUT = false`.
- [ ] Right after `clearExempt` (`game.js:2916`):
  `window.__mm.counts.eraOutside = L ? hideOutsideVillage(L.buildings, eraOut) : 0`.
- [ ] In the building loop (`game.js:2921`), set `ERA_OUT = !!b.modern && eraOut(b.rect[0], b.rect[1])` beside
  `ERA_COLLECT`. In `push()`, `if (ERA_OUT) ERA_OUT_ROLES.add(role)`. Reset after the loop.
- [ ] `function eraBuild(x, z, build) { ERA_COLLECT = ERA_OUT = eraOut(x, z); build(); ERA_COLLECT = ERA_OUT = false; }`.
  Wrap the `landiTurm`, `foodTruck`, `muenster`, both stations and `plattform` calls (`game.js:2931-2939`) and the
  `CH_LM` rect `pushOBB` (`game.js:2920`). Leave bridges and already-`modern` landmarks alone.
- [ ] CH_LM model (`game.js:3005`): `const at = lm.rect ?? L.buildings.find(b => b.id === lm.osm)?.rect;`, then
  `(at && eraOut(at[0], at[1]) ? ERA.group : scene).add(gltf.scene)`.
- [ ] Hooks: `__mm.era()` adds `outside: counts.eraOutside || 0, village: !!ERA_AREA`;
  `__mm.eraOutRoles = () => [...ERA_OUT_ROLES]`; `__mm.solidAt(x, z)` → `{ any, on }` over the OBBs where
  `solidHolds` (any = one covers the point, on = one of them is not `off`).
- [ ] Commit `feat(era): 1952 shows only Sisseln (#1969)`.

### Task 5: Time travel menu

**Files:** `index.html`, `strings.js`, `game.js`

- [ ] `index.html:816`: replace `#futurebtn` with `<div id="timegroup" role="group" aria-labelledby="timelbl">`
  holding `<span id="timelbl" data-i18n="timeTravel">`, `<button id="erabtn" class="btn" disabled data-i18n="era1952">`
  and the old `#futurebtn` (`data-i18n="futureShort"`). CSS: small label over the two buttons; phone grid
  (`index.html:381`) `#timegroup{grid-column:1/-1}`.
- [ ] `strings.js`, EN and DE: `timeTravel` 'Time travel' / 'Zeitreise', `era1952` '1952' / '1952',
  `futureShort` 'Future' / 'Zukunft'. `eraIntro` EN: 'Free driving through Sisseln as it was in 1952. Ctrl+Y or
  Esc → Main menu brings you back to today.' DE: 'Freie Fahrt durch Sisseln wie 1952. Ctrl+Y oder Esc → Menü bringt
  Dich zurück in die Gegenwart.'
- [ ] `game.js`: `MODE_BTN` gains `erabtn: 'era'`; `renderOverlay` labels `futurebtn`/`erabtn` with `futureShort`/
  `era1952`. `timeTravelShown(eraAvailable(WORLD), FUTURE_ON)` hides `timegroup`/`erabtn`/`futurebtn` (replaces `game.js:7079`).
  `function startEra1952() { startRace('cruise'); if (!ERA.on) toggleEra(); }`, and
  `$('erabtn').onclick = () => { SFX.start(); startEra1952(); }`. In `modeText`, route `era` through `modeTextKey`.
- [ ] `resetMode()` (`game.js:9202`): first statement `if (ERA.on) toggleEra();`.
- [ ] Commit `feat(menu): one time travel item for 1952 and the future (#1969)`.

### Task 6: Browser tests

**Files:** `tests/test_era_toggle.py`, `tests/test_start_screen.py`

- [ ] `test_start_screen.py`: `BAR` drops `futurebtn` (it is in the group now). The Tab order expects
  `…, "tutorialbtn", "erabtn", "futurebtn", "deliverybtn", …`. Raise the Tab loop to 10.
- [ ] `test_era_toggle.py`, two tests:

```python
@needs_world
def test_menu_1952_starts_in_sisseln_and_menu_returns_today(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=240000)
        page.wait_for_function("() => !document.querySelector('#erabtn').disabled", timeout=180000)
        page.click("#erabtn")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        on = page.evaluate(ERA); mode = page.evaluate("() => document.body.classList.contains('cruise')")
        page.keyboard.press("Escape"); page.click("#pausemenu")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        b.close()
    assert on["on"] and on["village"] and on["outside"] > 4000 and mode, on

@needs_world
def test_1952_hides_buildings_and_landmarks_outside_sisseln(server):
    spots = {"landi": (1832.7, 627.7), "muenster": (-1331.0, -172.7), "kapelle": (1744.18, -424.69)}
    with sync_playwright() as p:
        b, page = open_game(p, server)
        today = {k: page.evaluate(f"() => window.__mm.solidAt({x}, {z})") for k, (x, z) in spots.items()}
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = {k: page.evaluate(f"() => window.__mm.solidAt({x}, {z})") for k, (x, z) in spots.items()}
        b.close()
    assert all(v["any"] and v["on"] for v in today.values()), today
    assert not past["landi"]["on"] and not past["muenster"]["on"] and past["kapelle"]["on"], past
    assert page.errors == []
```

- [ ] Run, foreground:
  `PW_CDP_ENDPOINT=… python -m pytest tests/test_era_toggle.py -q -k "menu_1952 or outside_sisseln"` and
  `… tests/test_start_screen.py -q -k bar_order`. No other Playwright file.
- [ ] Commit `test(era): time travel menu and Sisseln-only 1952 (#1969)`.

### Task 7: Re-record the world fingerprint

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`

- [ ] Keep the old baselines (`cp -r tests/world_fingerprint "$(mktemp -d)/old"`). Record twice, foreground: `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q -k hochrhein`,
  then the same with `=2`.
- [ ] Allowed set: `geo/` + `window.__mm.roleDigestKeys(window.__mm.eraOutRoles())`, plus keys whose path holds a
  CH_LM model id outside Sisseln. Every differing `geo/` key must be in it. `point/`/`row/` identical in `hochrhein`
  and `hochrhein-future`. `git diff --stat` shows only the three files. Anything else is a bug: stop.
- [ ] `python -m pytest tests/test_world_fingerprint.py -q` green. Commit
  `test(world): re-record the fingerprint for Sisseln-only 1952 (#1969)`, listing the changed keys per variant.

### Task 8: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` → `### Added`, newest first (`TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `<time>` Im Hauptmenü startet **Zeitreise** jetzt beide Reisen: **1952** (freie Fahrt in Sisseln) und **Zukunft**. In 1952 stehen nur noch die Häuser von **Sisseln**; <kbd>Ctrl</kbd>+<kbd>Y</kbd> wechselt weiterhin.
  - en: **Time travel** in the main menu now starts both trips: **1952** (free driving in Sisseln) and the **Future**. In 1952 only **Sisseln**'s houses stand; <kbd>Ctrl</kbd>+<kbd>Y</kbd> still switches.
```

- [ ] Commit `docs(changelog): time travel menu (#1969)`.
