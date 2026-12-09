# Re-baseline six untouched crossings (#1296)

## Problem

`tests/test_tlm_heights.py::test_untouched_crossings_unchanged` (`:130`) compares the 21 non-TLM crossings with their `before` values in `tests/fixtures/tlm_hochrhein_crossings.json`, within 0.01 m on deck, road and clearance. On main 91ccd5ef (2026-12-09), 6 entries fail. Two intended commits changed them, and neither updated the fixture. Their PR CI ran only the affected test files, so this test never ran on those PRs. The game is right.

| Crossing | Fixture (deck / road / clearance / depth) | Now | Moved by |
|---|---|---|---|
| Kaistenbergstrasse (4304, 4478) | 69.59 / 63.296 / 5.095 / 2.466 | 68.995 / 63.354 / 4.441 / 2.418 | c512aa6f (#1328) |
| Kaistenbergstrasse (4297, 4487) | 69.53 / 63.436 / 4.894 | 69.055 / 63.424 / 4.431 / 1.627 | c512aa6f (#1328) |
| unnamed (-873, 1091) | 21.701 / 15.78 / 4.721 | 22.131 / 15.925 / 5.006 / 5.561 | c512aa6f (#1328) |
| unnamed (-875, 1103) | 21.63 / 15.591 / 4.839 | 22.135 / 15.703 / 5.232 / 5.382 | c512aa6f (#1328) |
| Fabrikstraße (4352, -1190) | 46.104 / 38.118 / 6.785 | 46.105 / 39.738 / 5.167 / 2.485 | c05b4f3b (#1257) |
| Murgtalstraße (4523, -1182) | 53.601 / 44.951 / 7.45 | 53.601 / 44.964 / 7.436 / 0 | c05b4f3b (#1257) |

- **#1328** seats each one-way twin pair of the A3 decks on one shared line (`matchTwinDecks`/`shareTwinEnds`, `game.js:633`, `game.js:861-872`). `__mm.deckTwins()` confirms both pairs. This is the same mechanism as the earlier #1231 re-baseline.
- **#1257** replaced the no-data fill on the German side with LGL DGM1. Only the road height moved; Fabrikstraße's clearance is 5.17 m, which is plausible.
- **Not involved:** #1579 and #388 (identical numbers from d9455340 to main), and #1649 / c6caf6bb (identical to its parent).

## Decision

Re-baseline exactly these 6 `before` blocks with the "Now" values, and extend the test's comment to name #1328 and #1257. Leave the tolerance at 0.01 m and every other entry untouched (Fabrikstraße (4440, -1183) and Murgtalstraße (4507, -1182) still pass).

## Approaches

1. **Re-baseline the six entries.** *Chosen.*
2. Raise the tolerance. Rejected: a 1.6 m tolerance would make the regression detector meaningless.
