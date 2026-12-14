# Sisseln wave: status 2026-12-14

Operator session (worktree `.worktrees/sisseln`). This note is the state for a cold resume.
It covers tester feedback triage, the future-tour pipeline wave, and the Sisseln wave before the
request to Gemeinde Sisseln (#748).

## Done (merged on main)

| Issue | PR | What |
|---|---|---|
| #1750 | PR#2016 | Future tour starts at the Smile-Kreisel |
| #1751 | PR#2021 (+ PR#2022 typo) | Station text shows 10 s, then the "drive to" line |
| #1752 | PR#2025 | Fourth tour station: Rhine bridge Sisseln (before the cable car) |
| #1958 | PR#2028 | The opening ribbon tears |
| #1962 | PR#2046 | Farm facade tile: whole windows |
| #1730 | PR#2052 | Cable car: rope ends at the valley, cabin turnaround |
| #750 | PR#2062 | LCD info boards at the Sisseln entrance and exit |
| #1961 | PR#2047 | 1952: Winkelackerstrasse block hidden, no floating height labels |
| #1970 | PR#2067 | GWR build year in the debug height label |
| #1754 | PR#2054 | Rhine crossings solid from the side and below; operator fixed a comment that swallowed `toggleEra()` code |
| #1968 | PR#2063 | The Ente (2CV look-alike); 1952 switches to it. Also repaired main's red `test_carselect.py` (counts and swatches since #2049) |
| #2070 | PR#2075 | The start screen no longer jumps on hover |
| #1740 | PR#2076 | No-car sign at crossing Stein |

## Open, and what each needs

- **#2071** attract mode (live camera tour behind the start screen). Decided: live, not video. Needs
  `/enrich` with design questions: what to show while loading, how the tour is built, mobile fallback,
  `prefers-reduced-motion`.
- **#1957** The Rhine disappears from the gondola: `needs-human`, a user decision.
- **#1954** Green deciduous trees in winter (Hochrhein world): needs the tester's location. Lead: round
  full crowns behind the Flössergasse houses.
- **#748** Request to Gemeinde Sisseln: write the draft in the week of 2027-01-11 (mid-January, after
  the Christmas holidays 21.12. to 4.1., before the sports holidays from 8.2.). Ask the Sissler Post for
  its Redaktionsschluss now. Also #1310 (Sissler Post article) and #1178 (class visit).
- Not filed, only noted: debug height labels overlap each other. The three Münchwilen helicopter
  screenshots were never explained.

## Lessons from the wave (for the next dispatch)

- **Fingerprint gate:** every PR that changes geometry fails `tests/test_world_fingerprint.py`.
  - Re-record on the branch with `RECORD_WORLD_FINGERPRINT=1`, then `=2`.
  - Verify that only `geo/` keys changed and that `hand` and `ehrendingen` are unchanged.
  - After each geometry merge, the next PR needs main merged in again and a new recording. Merge
    such PRs one at a time.
- **Stale CI after bot pushes:** pushes by the pipeline bot to a PR that conflicts with main start
  no CI. Fix: merge main into the branch (no force-push), push with the PAT.
- **Branches with merge commits:** squash-merge them (`gh pr merge --squash`). `--auto` avoids the race
  with other sessions merging.
- **Turn caps:** Opus runs hit the 80/120 turn caps on L-sized plans. Check the PR before
  re-dispatching; often only the last task is missing.
- **Review limits:**
  - The review fails on diffs above 320 KB (fingerprint JSON).
  - A self-fix can leave the `ai:review-blocked` label stale.

## Merge authority

The user's "merge on green + approve" OK covered the night and this wave only, and it is used up.
Ask again for the next wave.
