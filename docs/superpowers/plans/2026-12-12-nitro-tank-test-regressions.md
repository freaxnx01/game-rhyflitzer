# Nitro tank regressions (#1734) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the phone time-trial HUD overlap-free again with the #657 nitro tank shown, and let the three nitro physics tests measure the drive model instead of the tank.

**Architecture:** On touch screens the `#nitrorow` in the mission plate `#tl` becomes a 4 px strip absolutely positioned along the plate's inside bottom edge, so it adds no layout height. The truck, underwater and tanker nitro tests start the run with `#cruisebtn`, where the tank does not apply (`nitro.js` `LIMITED_MODES = ['trial', 'blitz', 'track']`).

**Tech Stack:** Vanilla HTML/CSS/JS (no build), pytest + Playwright browser tests on the GPU browser.

**Spec:** `docs/superpowers/specs/2026-12-12-nitro-tank-test-regressions-design.md`

## Global Constraints

- Do not change the tank rules (`nitro.js`, `nitroOn`, `stepTank`) or turn the tank off in the time trial.
- Do not widen any test tolerance and do not change `--tlbottom`, `#tc`'s top or `#tMenu`'s placement.
- Desktop (`pointer:fine`) keeps today's `#nitrorow` row with its "Nitro" label unchanged.
- `#nitrorow`'s `hidden` attribute and `.low` class stay the API `showNitroRow()` (`game.js:2184-2190`) and `__mm.nitroTank().shown` use.
- Browser tests are slow: run them in the foreground with a generous timeout, never in the background.
- Game code lives in `game.js`, markup and CSS in `index.html` (AGENT-NOTES "Game code lives in game.js").

## Review Focus

- Short landscape phone (640x360, 844x390): `#tl` must end at y ≤ 110 so `#tMenu` (top `--tlbottom` 102 + 8) stays clear — covered by the new strip test at 844x390 and the existing `[640-360]`/`[844-390]` cases.
- Cruise mode on a phone: `#nitrorow` stays hidden (no tank) — the strip must not show through `display` overrides; covered by an assertion in the new test.
- Locked (empty) tank: the strip dims via `.low` (opacity .45) like the desktop row — keep the `.low` rule applying to the strip (no new test; the rule is selector-independent).
- Tanker swap flake: `test_truck_speed.py[tanker]` can measure the compact (`s20` ≈ 154.5). That is a known separate flake (spec, follow-ups), not a failure of Task 2; re-run once before investigating.
- Language switch: the hidden label must not matter for the strip; `nitroLabel` stays in the markup for desktop.

---

### Task 1: Slim nitro strip in the phone mission plate

**Files:** `index.html`, `tests/test_phone_hud.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `open_phone(p, server, width, height)`, `start(page, button)`, `overlaps(page)`, `T` from `tests/test_phone_hud.py`; `window.__mm.nitroTank()` → `{on, level, locked, shown}`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the failing test** in `tests/test_phone_hud.py`, after `test_time_trial_phone_hud_long_names_still_clear`:

```python
NITRO_STRIP = """() => { const r = document.getElementById('nitrorow').getBoundingClientRect(), t = document.getElementById('tl').getBoundingClientRect(),
  pips = document.getElementById('pips').getBoundingClientRect();
  return { row: [r.left, r.top, r.right, r.bottom], tl: [t.left, t.top, t.right, t.bottom], pipsBottom: pips.bottom,
           display: getComputedStyle(document.getElementById('nitrorow')).display }; }"""


@pytest.mark.parametrize("width,height", [(390, 844), (844, 390)])
def test_phone_nitro_strip_sits_inside_the_mission_plate_and_adds_no_height(server, width, height):
    """#1734: #657's tank row made #tl 28 px taller on a phone (over the arrow / the menu button). On a touch screen the
    tank is a slim strip along the plate's bottom edge: shown in the time trial, inside #tl, no taller than 6 px, and
    the plate ends where the pips end (plus padding and border), as before #657."""
    with sync_playwright() as p:
        b, page = open_phone(p, server, width, height)
        start(page, "#startbtn")
        tank = page.evaluate("() => window.__mm.nitroTank()")
        g = page.evaluate(NITRO_STRIP)
        b.close()
    assert tank["on"] is True and tank["shown"] is True, tank
    row, tl = g["row"], g["tl"]
    assert g["display"] != "none", g
    assert row[3] - row[1] <= 6, g
    assert tl[0] <= row[0] and row[2] <= tl[2] and tl[1] <= row[1] and row[3] <= tl[3], g
    assert tl[3] - g["pipsBottom"] <= 14, g   # bottom padding 6 (3 on a short screen) + border 4: no extra row


def test_cruise_phone_hides_the_nitro_strip(server):
    """#1734: cruise has no tank, so the strip is not shown there either."""
    with sync_playwright() as p:
        b, page = open_phone(p, server)
        start(page, "#cruisebtn")
        display = page.evaluate("() => getComputedStyle(document.getElementById('nitrorow')).display")
        b.close()
    assert display == "none"
```

- [ ] **Step 2: Run them to verify the strip test fails**

Run: `python3 -m pytest -q tests/test_phone_hud.py -k "nitro_strip or hides_the_nitro" -p no:cacheprovider`
Expected: `test_phone_nitro_strip_sits_inside_the_mission_plate_and_adds_no_height` FAILS on the height assertion (row is 22 px); the cruise test passes.

- [ ] **Step 3: Implement the strip in `index.html`**

Add next to the existing `#nitrorow` rules (`index.html:32-34`) a `@media (pointer:coarse)` block:
- `#tl #nitrorow:not([hidden])` → `position:absolute; left:0; right:0; bottom:0; height:4px; margin:0; font-size:0; line-height:0` (out of `#tl`'s flex flow; `#tl` is `position:fixed`, `index.html:18`).
- `#tl #nitrorow > span:first-child` (the "Nitro" label) → `display:none`.
- `#tl #nitrorow .nitrobar` → `display:block; width:100%; height:4px; margin:0; border:0; box-sizing:border-box`.
Keep the `[hidden]` state winning (the `:not([hidden])` selector does that) and leave `.low` untouched.

- [ ] **Step 4: Run the phone HUD file**

Run: `python3 -m pytest -q tests/test_phone_hud.py tests/test_nitro_tank.py -p no:cacheprovider`
Expected: all pass, including `test_phone_controls_sit_in_the_corners_and_nothing_overlaps[390-844|360-640|844-390|640-360]`, `test_time_trial_phone_hud_nothing_overlaps` and `test_time_trial_phone_hud_long_names_still_clear`.

- [ ] **Step 5: Changelog** — under `## [Unreleased]`, in a `### Fixed` section (create it if missing, newest entry first), timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` On a **phone**, the **nitro tank** in the time trial is a slim strip along the mission plate, so the plate no longer covers the **checkpoint arrow** or the menu button.
```

- [ ] **Step 6: Commit**

```bash
git add index.html tests/test_phone_hud.py CHANGELOG.md
git commit -m "fix(ui): slim nitro strip keeps the phone HUD clear (#1734)"
```

### Task 2: Nitro physics tests start in cruise

**Files:** `tests/test_truck_speed.py`, `tests/test_underwater.py`, `tests/test_tanker.py`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: nothing.

These tests are already red (the failing state). The change is the run's start button, not any assertion.

- [ ] **Step 1: Confirm the red state**

Run: `python3 -m pytest -q tests/test_truck_speed.py "tests/test_underwater.py::test_nitro_works_on_the_bed_and_shows_its_flames" "tests/test_tanker.py::test_nitro_flames_sit_at_the_trailers_tail_and_swing_with_it" -p no:cacheprovider`
Expected: truck `[mixer]`/`[tanker]` fail on `95 <= n40` (≈86), underwater fails on `boost > plain * 1.15` (6.05 vs 6.02); the tanker flames test fails on `f["visible"]` (on the GPU browser it may also pass — record which).

- [ ] **Step 2: Switch the start button**

- `tests/test_truck_speed.py` `measure()`: `page.click("#startbtn", timeout=180000)` → `page.click("#cruisebtn", timeout=180000)`.
- `tests/test_underwater.py::test_nitro_works_on_the_bed_and_shows_its_flames`: `page.click("#startbtn")` → `page.click("#cruisebtn")`.
- `tests/test_tanker.py::test_nitro_flames_sit_at_the_trailers_tail_and_swing_with_it`: `page.click("#startbtn", timeout=180000)` → `page.click("#cruisebtn", timeout=180000)`.

Put this comment on each changed line (one line, same wording): `# #1734: cruise has no #657 nitro tank (4 s of boost), so the held N measures the drive model`.
Do not touch other tests in these files that click `#startbtn`.

- [ ] **Step 3: Run them to verify they pass**

Run: same command as Step 1.
Expected: all pass. Measured on 2026-12-12 with `#cruisebtn`: mixer `{'s5': 38.3, 's40': 79.5, 's20': 73.6, 'n40': 99.98}`; underwater boost 10.72 vs plain 6.02, flames `[True, True]`; `test_compact_top_speed_is_unchanged` keeps `s20` 154.48. If `[tanker]` reports the compact's numbers (`s5` 132.9, `s20` 154.5) that is the known tanker-swap flake from the spec: re-run once; do not change `pick`.

- [ ] **Step 4: Commit**

```bash
git add tests/test_truck_speed.py tests/test_underwater.py tests/test_tanker.py
git commit -m "test(nitro): measure nitro physics in cruise, outside the #657 tank (#1734)"
```

### Task 3: Full check of the touched files

**Files:** none (verification only)

- [ ] **Step 1: Run the node unit tests and the touched browser files**

Run: `node --test tests/*.test.mjs` then `python3 -m pytest -q tests/test_phone_hud.py tests/test_nitro_tank.py tests/test_truck_speed.py tests/test_underwater.py tests/test_tanker.py -p no:cacheprovider`
Expected: node tests all pass; the pytest files pass except failures already listed on main in the spec's routing table (none of them are in these files) or the tanker-swap flake.

- [ ] **Step 2: Desktop check** — `tests/test_phone_hud.py::test_desktop_keeps_the_dial_and_has_no_touch_controls` passes (part of Step 1), and a 1280x720 fine-pointer time trial still shows `#nitrorow` as a labelled row (`test_nitro_tank.py` covers `shown`).
