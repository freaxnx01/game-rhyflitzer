# Fridolinsbrücke fork is no twin deck pair — Implementation Plan (#1353)

**Goal:** Turn the ten red tests in `tests/test_fridolinsbruecke.py` green by keeping the hero stone chain out of #1328's unmeasured twin-deck pass.

**Cause (measured 2026-12-04):** first bad commit `c512aa6f` (#1328). `index.html:1835` now feeds every bridge into `deckTwins`, so the two
one-way stone pieces w175815130/w175815131 at the Swiss fork pair as twins; `matchTwinDecks` and `shareTwinEnds` then re-seat the Stein
junction (ground at (-1202.5, 530.88): 14.755 → 13.383; ramp tip (-1196.2, 526.9): 15.320 → 16.243). Excluding non-generic decks makes
all 18 tests green and keeps `tests/test_kaistenberg_decks.py` green (verified).

**Architecture:** one filter on the input of `deckTwins` in `index.html`; a Playwright guard test; a CHANGELOG entry. No change to `world.js`.

**Global constraints:**
- Run Playwright in the foreground, memory-capped: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest <file> -q`. Never the full suite.
- Do not edit the bounds of any existing test.
- Commit and push the branch before the verification runs.

---

### Task 1: Failing guard test

**Files:** Modify `tests/test_fridolinsbruecke.py` (add after `test_chain_and_banks`).

- [ ] **Step 1: Write the failing test**

```python
def test_the_stone_chain_is_no_twin_deck_pair(page):
    """#1353: #1328 paired the two one-way stone pieces at the Swiss fork (w175815130/131) as twin decks; matchTwinDecks and
    shareTwinEnds then re-seated the Stein junction (ground at (-1202.5, 530.9) 14.76 -> 13.38). Only generic road decks pair."""
    pairs = page.evaluate("() => window.__mm.deckTwins()")
    assert not [p for p in pairs if {p["a"], p["b"]} & CHAIN], pairs
```

- [ ] **Step 2: Run it, expect FAIL**

`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest "tests/test_fridolinsbruecke.py::test_the_stone_chain_is_no_twin_deck_pair" -q`

Expected: AssertionError listing the pair `a: 175815130, b: 175815131`.

- [ ] **Step 3: Commit**

`git commit -am "test(world): the Fridolinsbrücke fork is no twin deck pair (#1353)"`

### Task 2: Keep hero chains out of the twin pass

**Files:** Modify `index.html:1832-1835` (the `DECK_TWINS` declaration). `ROAD_DECKS` is declared at `index.html:1641`, earlier in the same module scope, so it is initialised by then.

- [ ] **Step 1: Change the declaration**

Replace

```js
// #1328: it is a twin pair too (only another unmeasured deck pairs with it), clipped at its share of the gap, and matchTwinDecks levels its ends.
const { decks: DECK_TWINS, ground: DECK_BESIDE } = L && !NO_PROFILE ? levelTwins(deckTwins(L.roads)) : { decks: new Map(), ground: new Map() };
```

with

```js
// #1328: it is a twin pair too (only another unmeasured deck pairs with it), clipped at its share of the gap, and matchTwinDecks levels its ends.
// #1353: generic road decks only (ROAD_DECKS): the Fridolinsbrücke forks into two one-way stone pieces (w175815130/131) that keep the
// stone chain's deck line; paired, matchTwinDecks and shareTwinEnds re-seated the Stein junction up to 1.37 m off.
const { decks: DECK_TWINS, ground: DECK_BESIDE } = L && !NO_PROFILE ? levelTwins(deckTwins(L.roads.filter((r) => !r.bridge || r.tlm || ROAD_DECKS.some((b) => b.r === r)))) : { decks: new Map(), ground: new Map() };
```

- [ ] **Step 2: Run the guard test, expect PASS**

Same command as Task 1 Step 2.

- [ ] **Step 3: Commit and push the branch**

`git commit -am "fix(world): keep the Fridolinsbrücke fork out of the twin-deck pass (#1353)"` then push.

### Task 3: CHANGELOG

**Files:** Modify `CHANGELOG.md`, top of `### Fixed` under `## [Unreleased]`.

- [ ] **Step 1: Add the entry** (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `<timestamp>` Die **T-Kreuzung** am Schweizer Ende der **Fridolinsbrücke** ist wieder eben: keine unsichtbare **Wand** mehr, das Auto fährt ohne Sprung von der Brücke auf die Schaffhauserstrasse.
```

- [ ] **Step 2: Commit and push**

`git commit -am "docs(changelog): Fridolinsbrücke junction fix (#1353)"`

### Task 4: Verify

- [ ] **Step 1:** `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_fridolinsbruecke.py -q -rf` → expected 19 passed (18 existing + the guard). The ten formerly red tests must pass:
  `test_deck_profile_has_no_steps` (#1353), `test_jump_spot_lands_on_the_abutment` (#1354), `test_no_wall_across_the_schaffhauserstrasse` (#1355),
  `test_stein_junction_drives_through_without_a_wall[e_to_w|n_to_s|s_to_n|w_to_e]` (#1356–#1359),
  `test_stein_junction_has_no_collider_on_the_carriageway_but_the_bank_edge_keeps_its_parapet` (#1360), `test_the_junction_has_no_ridges` (#1361),
  `test_no_dip_where_the_ramp_meets_the_junction` (no issue).
- [ ] **Step 2:** `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_kaistenberg_decks.py -q` → 1 passed (about 8 min; give it `timeout` 900 s).
- [ ] **Step 3:** If a check fails 3 times, stop and report; do not loosen any bound.

### PR

Title `fix(world): keep the Fridolinsbrücke fork out of the twin-deck pass (#1353)`. Body: `Closes #1353` and one `Closes #<n>` line for each of #1354–#1361.
