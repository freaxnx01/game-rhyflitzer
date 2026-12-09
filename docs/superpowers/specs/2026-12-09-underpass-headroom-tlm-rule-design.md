# Underpass headroom: TLM crossings use the TLM minimum (#996)

## Problem

`tests/test_underpass.py::test_every_underpass_has_headroom` requires `clearance >= 4.45` m for every crossing (`tests/test_underpass.py:86`). That rule predates swissTLM3D. Since #1151/#1196/#1201, the game deliberately seats TLM decks at their measured height with a floor of `TLM_CLEAR_MIN = 3.0` m (`world.js:261`, `tlmFloorTarget` at `world.js:298`). `tests/test_tlm_heights.py:72` already checks against 3.0 m.

On main `dc41bf5a` (2026-12-09, GPU browser), 12 of 38 crossings fail. Nine of them are TLM crossings whose game clearance matches `tests/fixtures/tlm_hochrhein_crossings.json` to within 0.11 m. Their measured clearances run from 3.28 m (unnamed road, 2861/3243) to 4.44 m (Schützenweg, 3525/4091). The game is right and the test is stale for these.

The other three failures are real and are handled elsewhere:

- **Königsweg (4609, 5561) / (4609, 5565):** clearance 2.94 / 2.56 m, still `capped` as a dead end. This is #388; its plan is unimplemented.
- **Ankengasse (-3379, 736):** `railGap` 0.38 m against the 0.3 m limit. This is a regression from c6caf6bb (#1275, the patch fit lowers the ground under the rail deck's west end). It has a separate issue.

## Decision (user, 2026-12-09: split into three)

In `test_every_underpass_has_headroom`, a crossing whose deck is TLM (`c["tlm"]` from `__mm.crossings()`, `game.js:5993`) needs `clearance >= 3.0`, the same `TLM_CLEAR_MIN`. All other crossings keep `4.45`. The `depth`, `railGap`, `capped` and `unsettled` checks stay unchanged.

## Approaches

1. **A TLM-aware threshold in the test.** *Chosen.* It mirrors the game's own rule and `test_tlm_heights.py`.
2. Exempt TLM crossings entirely. Rejected: a TLM crossing below 3.0 m would no longer be caught.
3. Lower the threshold to 3.0 for every crossing. Rejected: non-TLM underpasses keep the full 4.45 m rule (#120).

## Consequences

After this change, the test is still red until #388 (Königsweg) and the Ankengasse issue land. Its failure list then contains only those three crossings. This is expected and keeps both bugs visible.
