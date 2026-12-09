# Design: refresh the stale start-bar expectations in test_carselect (#993)

## Intent

`tests/test_carselect.py::test_choose_car_opens_the_screen_with_the_hatchback`
is red on `main`. The game is correct; the test's hard-coded button lists went
stale when intended features landed. Make the test green again without changing
the game.

## Cause (reproduced 2026-12-09 on main @ 5730a65)

The issue body shows the *older* failure (`deliverybtn` missing), which
`c5f09d2` (#1017) already fixed. The failure on today's `main` is a new one:

```
At index 6 diff: 'futurebtn' != 'deliverybtn'
```

- **Primary row** (`tests/test_carselect.py:72`): `index.html:776` has
  `#futurebtn` ("Sisslerfeld tomorrow") between `#tutorialbtn` and
  `#deliverybtn`. It was added on purpose by #582 (`1ae5c3e`).
  `tests/test_start_screen.py:10` (`BAR`) already lists it.
- **Secondary row** (`tests/test_carselect.py:73`): it expects
  `slice(0, 2) == ["worldbtn", "stylebtn2"]`, but `index.html:782` puts
  `#ytbtn` (YouTube link, `fc44677`) between them. Line 72 currently stops the
  test first, so this second stale line is hidden.

A local probe with both lines updated passed the whole test (`1 passed in 7.10s`),
so nothing else in the test is stale.

## Goals / non-goals

- Goal: the test passes on `main`; both assertions still check the button order.
- Non-goal: touching `index.html`, `game.js` or any other test.
- Anti-goal: loosening the assertions (e.g. `in` checks), which would hide
  real ordering regressions.

## Approaches

1. **Update the two literals** (chosen). Two-line test edit that matches how
   #1017 fixed the previous drift. Cheapest, no new coupling.
2. Import `BAR` from `test_start_screen.py`. This makes one source of truth, but
   it adds a cross-test-module import that the suite doesn't use anywhere else
   (only `conftest` is imported), and the change would be broader than the bug.
3. Assert only the order relevant to this test (`carbtn` before `mpbtn`).
   Rejected because it weakens the check.

## Design

- Line 72: insert `"futurebtn"` after `"tutorialbtn"`, and extend the trailing
  comment with `#582 Sisslerfeld morgen`.
- Line 73: `slice(0, 3) == ["worldbtn", "ytbtn", "stylebtn2"]`.
- No CHANGELOG entry: this is a test-only change, so nothing changes for
  players.
