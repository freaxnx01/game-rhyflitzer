# Plane hides the car gauges Implementation Plan (#2278)

**Goal:** while `PLANE.on` (Super Cub or Venom) the gear and trip plates are hidden; back in a car they show again.
**Architecture:** one body class `planeflight`, set per frame in `stepPlanePlate()`, one CSS rule. Spec:
`docs/superpowers/specs/2026-12-19-plane-hides-car-gauges-design.md`. Buildless static game: no new files except tests.
Note: #2133 (Venom flight HUD) lands after this issue.

## Global Constraints

- Hide only `#gearplate` and `#tripplate`. Keep `#dmgplate`, `#speedo`, `#altplate`, `#planeplate`.
- Do not touch heli, train or on-foot behaviour. Do not add new HUD values (that is #2133).
- No new package, no inline `onclick`. Run Playwright tests in the foreground, never in the background.

### Task 1: Failing tests

**Files:** `tests/test_plane.py`, `tests/test_venom_flight.py`

- [ ] Step 1: Write the failing test. In `tests/test_plane.py` add, after the stand test (`test_e_on_the_stand_gets_out_into_the_parked_car`):

```python
SHOWN = """(id) => { const e = document.getElementById(id); if (!e) return false;
  const cs = getComputedStyle(e), b = e.getBoundingClientRect();
  return !e.hidden && cs.display !== 'none' && b.width > 0 && b.height > 0; }"""


@needs_world
def test_the_car_gauges_hide_in_the_cub_and_come_back_in_the_car(server):
    """#2278: Gear and Trip are car readouts; Damage and Altitude stay."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.evaluate(FRAMES)
        in_car = {k: page.evaluate(SHOWN, k) for k in ("gearplate", "tripplate", "dmgplate")}
        board(page)
        page.wait_for_function("() => document.body.classList.contains('planeflight')")
        flying = {k: page.evaluate(SHOWN, k) for k in ("gearplate", "tripplate", "dmgplate")}
        plane_sim(page, 1, ["Space"])
        page.keyboard.press("KeyR")                   # back to the stand, stopped (as the stand test)
        page.keyboard.press("KeyE")
        page.wait_for_function("() => !document.body.classList.contains('planeflight')")
        page.evaluate(FRAMES)
        back = {k: page.evaluate(SHOWN, k) for k in ("gearplate", "tripplate", "dmgplate")}
        b.close()
    assert in_car == {"gearplate": True, "tripplate": True, "dmgplate": True}, in_car
    assert flying == {"gearplate": False, "tripplate": False, "dmgplate": True}, flying
    assert back == in_car, back
```

  In `tests/test_venom_flight.py` add a test beside `test_e_by_the_venom_flies_the_jet_with_afterburner_and_back_out`
  that boards the Venom exactly as that test does (copy its boarding lines, `board_at(page, *VENOM_AT)`), waits for
  `body.planeflight`, and asserts `#gearplate` and `#tripplate` are not shown (same `SHOWN` helper, copied inline) and
  `#dmgplate` is.
- [ ] Step 2: Run the two new tests (foreground, `-k car_gauges` / the new Venom test name); expected: FAIL (no
  `planeflight` class yet, timeout in `wait_for_function`).

### Task 2: Hide the plates

**Files:** `game.js`, `index.html`

- [ ] Step 1: In `game.js`, `stepPlanePlate()` (about line 9071), add as its first statement:
  `document.body.classList.toggle('planeflight', PLANE.on);   // #2278: no gear or trip plate while a plane is flown (index.html)`.
  The function's later lines stay as they are.
- [ ] Step 2: In `index.html`, directly under the `body.cableride :is(#bl,#speedplate){display:none}` rule (about line
  450), add:
  `body.planeflight :is(#gearplate,#tripplate){display:none}   /* #2278: Gear and Trip are car readouts; Damage, speed and altitude stay */`
- [ ] Step 3: Run the new tests from Task 1 (foreground); expected: PASS.
- [ ] Step 4: Run `tests/test_plane.py` and `tests/test_hud_fade.py` once each (foreground) for a regression check;
  expected: PASS.

### Task 3: Changelog

**Files:** `CHANGELOG.md`

- [ ] Step 1: Under `## [Unreleased]` / `### Fixed`, newest first (top), add one entry; get the time with
  `TZ=Europe/Zurich date '+%F %H:%M'`, German first, indented `- en:` line, 1 to 3 bold keywords:

```markdown
- `<YYYY-MM-DD HH:MM>` Im **Flugzeug** (Super Cub und Venom) blendet das Cockpit-HUD die Auto-Anzeigen **Gang** und **Trip** aus; im Auto sind sie wieder da.
  - en: In the **plane** (Super Cub and Venom) the HUD hides the car readouts **Gear** and **Trip**; they are back in the car.
```

### Task 4: Hand-off

**Files:** none (verification only)

- [ ] Step 1: Confirm `git diff --stat` shows only `game.js`, `index.html`, `CHANGELOG.md` and the two test files; open the PR
  `fix(hud): hide the car gauges (gear etc.) while flying`, body `Closes #2278`.
