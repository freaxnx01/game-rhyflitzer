# Road-cut arm tails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A road cut's ramp no longer ends in a crest where it surfaces on a side slope or in a hollow (#1881).

**Architecture:** Give every road cut (cut under a `ROAD_DECKS` deck) and its arms the existing #1196 tail
(`armTail` + `roadwayGround`, `world.js:362-384`), today computed only for TLM decks. The profile cap and
`CUT_FIT_ROADS` stay tied to TLM decks, so non-TLM tails are plain uncapped ramps and TLM sites do not change.

**Tech Stack:** vanilla JS (`game.js`, `world.js`), pytest + Playwright (SwiftShader) for browser tests.

**Spec:** `docs/superpowers/specs/2026-12-13-road-cut-arm-tails-design.md`

## Global Constraints

- Rail cuts unchanged: the tail condition for a rail cut stays `!!b.tlm`.
- TLM road-cut sites unchanged: `a.cap` and `CUT_FIT_ROADS` only for arms of cuts whose deck has `tlm`.
- `tests/test_road_underpass.py`, `tests/test_kaistenberg_decks.py`, `tests/test_deck_end_discs.py` stay unedited and green.
- Bound: along w319322076 the drawn road rises at most **0.15 m per 1 m** over s 25-75 and s 100-140.
- Browser tests run in the foreground (never `run_in_background`); commit and push before long verification.

## Review Focus

- The north arm of the same way (deck w25976788, tail 15 on main measurement): covered by the s 100-140 window in Task 1.
- A tail must not appear on a rail cut: Task 3's fingerprint diff must lie at the road-cut sites only.
- A tail must not change TLM sites: Task 3 checks the fingerprint diff keys lie near the six non-TLM sites only.
- Kept-cut set / floors: guarded by the unedited `tests/test_road_underpass.py` (`EXPECTED = 15`, `SEATS`), run in Task 2.
- Tail ends next to a junction: `armTail` already stops `hw + margin` short of junctions; no new test.

---

### Task 1: Failing test for the Fricktalstraße crest

**Files:** `tests/test_road_cut_tails.py`

**Interfaces:**
- Consumes: `tests/test_road_underpass.py` helpers `run(server, script)`, `needs_world`, `WORLD`; the `server` fixture
  (`tests/conftest.py:144`); `window.__mm.ground(x, z, y)`, `window.__mm.roadArms()`.
- Produces: `test_fricktal_arm_no_crest`, `test_fricktal_arm_has_tail`.

- [ ] **Step 1: Write the failing tests**

```python
"""#1881: a road cut's ramp runs on (the #1196 tail) until it clears the carriageway, so it leaves no crest."""
import json, math
from test_road_underpass import run, needs_world, WORLD

WAY = 319322076   # Fricktalstraße between decks w25976777 (south) and w25976788 (north)
WINDOWS = [(25.0, 75.0), (100.0, 140.0)]
MAX_RISE = 0.15   # m per 1 m

def way_pts():
    return next(r["pts"] for r in json.loads(WORLD.read_text(encoding="utf-8"))["roads"] if r["id"] == WAY)

def point_at(pts, s):  # point at arc length s along pts
    ...

@needs_world
def test_fricktal_arm_no_crest(server):
    pts = way_pts()
    samples = [(s, *point_at(pts, s)) for a, b in WINDOWS for s in [a + k for k in range(int(b - a) + 1)]]
    hs = run(server, lambda page: page.evaluate(
        "(ps) => ps.map(([s, x, z]) => window.__mm.ground(x, z, 40))", samples))
    rises = [(samples[i][0], hs[i + 1] - hs[i]) for i in range(len(samples) - 1) if samples[i + 1][0] - samples[i][0] == 1]
    bad = [(s, round(d, 3)) for s, d in rises if abs(d) > MAX_RISE]
    assert not bad, bad

@needs_world
def test_fricktal_arm_has_tail(server):
    arms = run(server, lambda page: page.evaluate("() => window.__mm.roadArms()"))
    south = [a for a in arms if a["road"] == WAY and a["span"][0] < 1]
    assert south and south[0]["span"][1] > 39 + 10, south   # main: span [0, 39]; tail ~22 m
```

(`point_at` walks the polyline segments; same logic as `along` in `tests/test_road_underpass.py`.)

- [ ] **Step 2: Run, expect FAIL**

Run: `python -m pytest tests/test_road_cut_tails.py -q`
Expected: both FAIL on main — crest rises ~0.24 m/m around s 35-42 and s 110-116; south span ends at 39.

- [ ] **Step 3: Commit**

```bash
git add tests/test_road_cut_tails.py
git commit -m "test(world): road-cut arm crest on Fricktalstraße w319322076 (#1881)"
```

### Task 2: Tail for every road cut, cap and fit only for TLM decks

**Files:** `game.js`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `armTail`, `roadwayGround`, `cutNetwork(cut, roads, junctions, ground, u, tail)` from `world.js` (unchanged).
- Produces: non-TLM road-cut arms with `tail` set; nothing new exported.

- [ ] **Step 1: In `makeCut` (`game.js:868`)** compute `const tail = !!b.tlm || ROAD_DECKS.includes(b);` and use it
  in place of `b.tlm` for the cut's own tail (`game.js:879`) and as `cutNetwork`'s last argument (`game.js:880`). Update
  the `#1196` comments to say "a TLM or road cut".

- [ ] **Step 2: In `buildCuts` (`game.js:983`)** set `a.cap` and add to `CUT_FIT_ROADS` only when `d.tlm` (the cut's
  deck is TLM). Comment: a non-TLM road cut's tail is an uncapped ramp (#1881); the cap/fit refit the whole road to its
  profile, which the TLM sites (#1260/#1265) need and the others do not.

- [ ] **Step 3: Run the new tests, expect PASS**

Run: `python -m pytest tests/test_road_cut_tails.py -q`
Expected: 2 passed. If still red after 3 attempts, stop and report the measured profile.

- [ ] **Step 4: Run the guard suites, expect PASS unedited**

Run: `python -m pytest tests/test_road_underpass.py tests/test_kaistenberg_decks.py tests/test_deck_end_discs.py -q` and `node --test tests/`
Expected: all pass, no test file edited.

- [ ] **Step 5: CHANGELOG under `[Unreleased]` → `### Fixed`** (timestamp `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `YYYY-MM-DD HH:MM` Wo eine **Unterführung** an einem Hang oder in einer Senke wieder auftaucht, steigt die Strasse jetzt gleichmässig an, statt an der Rampe einen **Buckel** zu machen (Fricktalstrasse bei Bad Säckingen).
  - en: Where a **road underpass** surfaces on a slope or in a hollow, the road now climbs evenly instead of making a **hump** at the top of the ramp (Fricktalstraße near Bad Säckingen).
```

- [ ] **Step 6: Commit and push**

```bash
git add game.js CHANGELOG.md
git commit -m "fix(world): road-cut ramps run on until they clear the carriageway (#1881)"
git push
```

### Task 3: Re-record the world fingerprint

**Files:** `tests/world_fingerprint/`

- [ ] **Step 1: Record twice** per the docstring of `tests/test_world_fingerprint.py`:
  `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q`, then `RECORD_WORLD_FINGERPRINT=2 …`.
- [ ] **Step 2: Check the diff** (`git diff --stat tests/world_fingerprint/` and the changed probe keys): every changed
  probe point lies within 80 m of one of the six sites in the spec's Blast radius (Kaistenbergstrasse ~(4300, 4480),
  Jurastraße (-2883, -238), Fricktalstraße (-2312, -90) and (-2256, 76), Basler Straße (-3531, -1956), Fabrikstraße
  (4352, -1190), w31970308 (-877, 1120)). A changed key elsewhere means the change leaked: stop and report.
- [ ] **Step 3: Run** `python -m pytest tests/test_world_fingerprint.py -q` → PASS.
- [ ] **Step 4: Commit and push**

```bash
git add tests/world_fingerprint/
git commit -m "test(world): re-record the fingerprint for road-cut tails (#1881)"
git push
```
