# Rail Embankment Floors the Fit Implementation Plan (#1649)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The road fit no longer lowers the TLM rail embankment. The Ankengasse deck end sits on the ground again (railGap < 0.3) and the 2.65 m dent beside it is gone.

**Architecture:** One helper in `game.js` returns the embankment ground from `patchGround`'s fine-centre math. `fillCell`'s fit branch uses it as a floor.

**Tech Stack:** vanilla JS (`game.js`), pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-rail-embankment-floors-the-fit-design.md`

## Global Constraints

- Change only `game.js`, `tests/test_tlm_heights.py` and `CHANGELOG.md`.
- Never raise ground on a carriageway, a cut floor or a pad: keep the outer `Math.max(Math.min(…, floor, pad), carriage)` shape.
- CHANGELOG under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.
- Run Playwright in the foreground. Commit and push before verifying.

## Review Focus

- **Roads crossing the embankment** (a level crossing, a road beside the rail): `embankFill` is `-Infinity` there, so the fit applies unchanged. Check that `test_side_roads_descend_with_the_cut` and `test_road_deck_ends_have_no_step` stay green.
- **Load cost:** `railEmbankH` runs only in the `if (d)` branch and returns early when `FINE_BANKS` is empty.

---

### Task 1: Floor the fit at the rail embankment

**Files:**
- Modify: `game.js` (new `railEmbankH` next to `patchGround`, `game.js:804`; `fillCell` fit branch at `game.js:1035`)
- Test: `tests/test_tlm_heights.py` (append one test)
- Modify: `CHANGELOG.md`

**Interfaces:**
- Consumes: `fineAt(x, z) → { w, best }`, `gradedH`, `meshH`, `embankFill(x, z, ground)` (game.js); the `world` fixture and `__mm.probe(x, z).terrain`.
- Produces: `function railEmbankH(x, z): number` (`-Infinity` where there is no embankment).

- [ ] **Step 1: Write the failing test** (append to `tests/test_tlm_heights.py`; match the module's existing fixtures and helpers for opening a page; if the module only has the `world` fixture, add the probe value to it the same way the other `world` keys are collected)

```python
@needs_world
def test_road_fit_leaves_the_ankengasse_rail_embankment_alone(world):
    """#1649: road 136754542's fit (ramped since #1275) cut 2.65 m into the embankment south of the deck end."""
    ground = world["probe"][(-3412.1, 734.0)]      # __mm.probe(-3412.1, 734).terrain
    assert ground > 25.5, ground                   # before #1275: 25.82; broken: 23.14
```

- [ ] **Step 2: Run the RED tests**

Run: `python3 -m pytest -q tests/test_tlm_heights.py -k "rail_deck_ends or ankengasse_rail_embankment"`
Expected: both FAIL (railGap 0.38; ground ≈ 23.14).

- [ ] **Step 3: Implement**
  - Add `railEmbankH(x, z)` after `patchGround`. It returns `-Infinity` when `!FINE_BANKS.length`, when `fineAt(x, z).w` is 0, or when `embankFill(x, z, f) <= f`. Otherwise it returns `f + w * (embankFill(x, z, f) - f)`, with `f = gradedH(x, z) + w * (best.ground(x, z) - meshH(x, z))`, the same `f` as in `patchGround`. Comment: `// #1649: the TLM rail embankment patchGround raised -- the road fit never digs below it`.
  - In `fillCell`'s `if (d)` branch, replace `Math.min(g + d, floor, pad)` with `Math.min(Math.max(g + d, railEmbankH(x, z)), floor, pad)`.

- [ ] **Step 4: Run the tests to GREEN**

Run: `python3 -m pytest -q tests/test_tlm_heights.py tests/test_underpass.py`
Expected: `test_rail_deck_ends_meet_the_ground`, the new test and `test_every_underpass_has_headroom` pass. `test_untouched_crossings_unchanged` may stay red: that is #1296, a separate fixture re-baseline. Say so in the PR if it is still red.

- [ ] **Step 5: CHANGELOG + commit + push**

```markdown
- `<timestamp>` At the **Ankengasse** the railway embankment is whole again: a nearby road no longer cuts a **2.6 m dent** into it, and the **rail bridge** sits on the ground.
```

```bash
git add game.js tests/test_tlm_heights.py CHANGELOG.md
git commit -m "fix(world): the road fit never digs into the TLM rail embankment (#1649)"
git push
```
