# Münchwilen knot — Implementation Plan (#1141)

**Goal:** The Hauptstrasse bridge over the Laufenburg line (OSM w49207822) stays level at its swissTLM3D height
(29.37 / 29.31 m), and its bank roads ramp up to it. Today the deck ends are pinned to bank roads that dive into the rail
valley, which leaves a 3.6 m hump over 6 m.

**Architecture:** One filter change in `liftBankProfiles` (`game.js:841-849`). Today it lifts only the decks in
`DECK_TWINS`. After the change it lifts every generic TLM road deck. Everything else is reused from #1272:
`rampProfileEnd`, `RAMPED`, `LIFTED_DECKS`, and the `b.lift` branch in `fillTlmDecks`.

**Spec:** `docs/superpowers/specs/2026-12-08-muenchwilen-knot-design.md`

## Global constraints

- Buildless game. Don't add a package, bundler or `package.json` change.
- TDD: write the failing test first. Never edit an existing test to make it green.
- Run every Playwright check in the **foreground**, with a generous timeout. Commit and push the branch **before** running the slow tests.
- On the shared agent box, run browser tests under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 …`.

## File structure

- Create `tests/test_muenchwilen_knot.py`: the regression test for the knot (one page load, module-scoped fixture).
- Modify `game.js:836-849`: the comment and the filter in `liftBankProfiles`.
- Modify `CHANGELOG.md`: add an `[Unreleased]` entry.

---

## Task 1: Failing test for the knot

**Files:** create `tests/test_muenchwilen_knot.py`

- [ ] **Step 1: Write the failing test**

```python
"""#1141: the Hauptstrasse Stein/Münchwilen knot. The rail decks over the road (fixed by #1151) and the road's own bridge
over the Laufenburg line (w49207822), which keeps its swissTLM3D height while its bank roads ramp up to it."""
import math
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[1]
WORLD = ROOT / "data" / "world_hochrhein.json"
MMH = ROOT / "data" / "terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
needs_world = pytest.mark.skipif(not (WORLD.exists() and MMH.exists()), reason="run pipeline/osm.py build and terrain.py first")

BRIDGE = 49207822                      # Hauptstrasse over the Laufenburg line
TLM_ENDS = (29.37, 29.31)              # swissTLM3D deck height at the west / east end
WEST_BANK = [(-288.0, 1045.0), (-304.0, 1041.0), (-322.0, 1037.0), (-338.0, 1036.0)]   # w36801043, from the deck end outwards
EAST_BANK = [(-262.0, 1056.0), (-240.0, 1067.0), (-178.0, 1120.0)]                     # w49207823, then w653943243
RAIL_DECKS = (-212.0, 1090.0)          # the two rail decks over the Hauptstrasse
UNDER = (-281.1, 1048.5)               # the Laufenburg line under w49207822
MAX_GRADE, STEP, REACH = 0.08, 2.0, 24.0


def walk(pts, step, reach):
    """Points every `step` m along the polyline `pts`, from its first point up to `reach` m."""
    out, s = [], 0.0
    while s <= reach + 1e-6:
        left = s
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            seg = math.hypot(x1 - x0, z1 - z0)
            if left <= seg:
                out.append((x0 + (x1 - x0) * left / seg, z0 + (z1 - z0) * left / seg))
                break
            left -= seg
        s += step
    return out


@pytest.fixture(scope="module")
def knot(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS); page = b.new_page(viewport={"width": 480, "height": 270})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{server}/index.html")
        page.wait_for_selector("#mmhstatus.real", timeout=240000)
        page.wait_for_function("() => window.__mm && window.__mm.crossings && window.__mm.place", timeout=240000)
        page.click("#startbtn", timeout=180000)
        deck = page.evaluate(f"() => window.__mm.tlmDecks().find(d => d.id === {BRIDGE})")
        banks = {}
        for name, pts in (("west", WEST_BANK), ("east", EAST_BANK)):
            banks[name] = [page.evaluate(f"() => window.__mm.ground({x}, {z}, 1e4)") for x, z in walk(pts, STEP, REACH)]
        out = {
            "deck": deck, "banks": banks,
            "rail_decks": page.evaluate(f"() => window.__mm.crossings().filter(c => Math.hypot(c.x - ({RAIL_DECKS[0]}), c.z - {RAIL_DECKS[1]}) < 15)"),
            "over_rail": page.evaluate(f"() => window.__mm.ground({UNDER[0]}, {UNDER[1]}, 1e4)"),
            "rail": page.evaluate(f"() => window.__mm.rayHits({UNDER[0]}, {UNDER[1]}).rail"),
        }
        b.close()
    assert errors == [], errors
    return out


@needs_world
def test_bridge_over_the_laufenburg_line_keeps_its_tlm_height(knot):
    d = knot["deck"]
    assert d is not None, "w49207822 is no TLM deck"
    assert abs(d["h0"] - TLM_ENDS[0]) <= 0.1 and abs(d["h1"] - TLM_ENDS[1]) <= 0.1, (d["h0"], d["h1"])


@needs_world
def test_bank_roads_ramp_to_the_deck(knot):
    d = knot["deck"]
    for name, end in (("west", d["h0"]), ("east", d["h1"])):
        ys = knot["banks"][name]
        assert abs(ys[0] - end) <= 0.1, (name, ys[0], end)
        grades = [abs(b - a) / STEP for a, b in zip(ys, ys[1:])]
        print(name, [round(y, 2) for y in ys], "max grade", round(max(grades), 3))
        assert max(grades) <= MAX_GRADE, (name, [round(y, 2) for y in ys])


@needs_world
def test_rail_decks_over_the_hauptstrasse_keep_headroom(knot):
    xs = knot["rail_decks"]
    assert len(xs) == 2, xs
    for c in xs:
        road = c["deck"] - 1.2 - c["clearance"]
        assert c["clearance"] >= 4.45, c
        assert c["tlmRoad"] is not None and abs(road - c["tlmRoad"]) <= 0.5, (road, c["tlmRoad"])


@needs_world
def test_laufenburg_line_clears_the_bridge(knot):
    assert knot["rail"] is not None, "no rail under w49207822"
    assert knot["over_rail"] - knot["rail"] >= 4.0, (knot["over_rail"], knot["rail"])
```

- [ ] **Step 2: Run it and confirm the right failure**

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_muenchwilen_knot.py -x -s -q
```

Expected on main: `test_bridge_over_the_laufenburg_line_keeps_its_tlm_height` fails with `(24.77…, 27.14…)`, and
`test_bank_roads_ramp_to_the_deck` fails on the west bank. The headroom and clearance tests pass. Those two are guards, not part of the fix.

- [ ] **Step 3: Commit**

```bash
git add tests/test_muenchwilen_knot.py
git commit -m "test(world): pin the Münchwilen knot heights (#1141)"
```

## Task 2: Lift the bank roads of every TLM road deck

**Files:** modify `game.js:836-849`

**Interfaces:** `liftBankProfiles()` is unchanged in signature. Only the deck filter changes.

- [ ] **Step 1: Widen the filter.** In `liftBankProfiles`, change

```js
  for (const b of OSM_BRIDGES) { if (b.kind !== 'generic' || !b.tlmSamples || b.approach || !DECK_TWINS.has(b.r)) continue;
```

to

```js
  for (const b of OSM_BRIDGES) { if (b.kind !== 'generic' || !b.tlmSamples || b.approach) continue;
```

Then extend the comment block above `const DECK_LIFT` with one line:

```js
// #1141: not only paired decks. A single carriageway over a valley (the Hauptstrasse over the Laufenburg line at Münchwilen: TLM 29.37 m,
// bank profiles diving to 24.7 m into the rail cutting) had its ends bent down 2-4.6 m the same way.
```

- [ ] **Step 2: Run the new test.** Use the Task 1 Step 2 command. All four tests should pass. Note the printed max grades for the PR.

- [ ] **Step 3: Commit and push the branch before the long suite**

```bash
git commit -am "fix(world): keep single TLM road decks at their measured height (#1141)"
git push -u origin HEAD
```

- [ ] **Step 4: Run the neighbouring suites** (foreground, generous timeout):

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest -q \
  tests/test_muenchwilen_knot.py tests/test_tlm_heights.py tests/test_underpass.py \
  tests/test_a3_bridge_stein.py tests/test_kaistenberg_decks.py tests/test_fridolinsbruecke.py
```

All must pass with no test edited. If one fails, the widened lift changed some other deck. Then do this:

1. List which decks were newly lifted, from `__mm.tlmDecks()` where `h0`/`h1` equals the first or last TLM sample.
2. Report them in the PR.
3. Stop. Do not loosen the existing test.

- [ ] **Step 5: Screenshots for the PR.** Use `__mm.place(x, z, th)` with `th = atan2(tz - z, tx - x)`, wait about 4 s, then call `__mm.photoUrl()`.

Take two:

- From (-258, 1058) facing (-212, 1090).
- From (-325, 1038) facing (-262, 1056).

Attach both to the PR description.

## Task 3: Changelog

**Files:** modify `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]`, add this entry to the `### Fixed` subsection (create it if it is missing), newest first. Get the timestamp with `TZ=Europe/Zurich date '+%F %H:%M'`.

```markdown
- `<timestamp>` The **Hauptstrasse bridge** over the railway at Münchwilen is level again, with no more hump where it meets the road.
```

- [ ] **Step 2: Commit and push**

```bash
git commit -am "docs(changelog): Münchwilen bridge hump (#1141)"
git push
```

Open the PR with the title `fix(world): Münchwilen knot — level Hauptstrasse bridge over the Laufenburg line` and the body
line `Closes #1141`.
