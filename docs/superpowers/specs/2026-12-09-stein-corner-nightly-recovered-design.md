# Stein south corner nightly failure: recovered on main (#1073)

## Problem

`tests/test_underpass.py::test_stein_south_corner_has_no_wall_stub` failed on `main` in nightly run
[44285162957](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/44285162957) (2026-11-18, `081327a`):
the southbound-lane drive lost speed from 29.0 to 0.5 m/s between z 1188.4 and 1190.2, i.e. it hit
something at the north end of the old Stein cut.

## Evidence (gathered 2026-12-09)

| Run | Date | Commit | Stein test | Note |
|---|---|---|---|---|
| [44285162957](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/44285162957) | 2026-11-18 | `081327a` | FAILED | lane speed drop at z ~1189 (this issue) |
| [44506630854](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/44506630854) | 2026-11-19 | `f7cfac5` | PASSED | no world-geometry or physics change in `081327a..f7cfac5` |
| [45604969503](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/45604969503) | 2026-11-25 | `dccf61c` | FAILED | a **different** assertion: `near(slopes, (-887.91, 1177.73))` after #1203 moved the cut to swissTLM3D heights |
| [45808347978](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/45808347978) | 2026-11-26 | `a3ece6f` | PASSED | #1225 (`8bb4c41`) dropped the slope/`STEIN_KEEP` asserts: the real cut no longer reaches the corner |
| [47639497630](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/47639497630) | 2026-12-06 | `fea35a4` | PASSED | |
| [47813923487](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/47813923487) | 2026-12-07 | `cb3bb18` | PASSED | |
| [47933977090](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/47933977090) | 2026-12-08 | PR #1506 | PASSED | #1506 is the last change to the underpass cut code since the 12-07 nightly |

No commit after `d8dfa37` (#1506) touches the cut, walls or drive physics.

- The 11-18 failure ran on the pre-#1203 heights. That cut geometry is gone, so the failure can't
  be reproduced on `main` and bisecting it would test code that no longer exists.
- The 11-25 failure was the test lagging behind #1203, and #1225 fixed it.
- A local run on this box (2026-12-09, `3e4af21`) could not get as far as the test body: `#startbtn`
  was "outside of the viewport" at the 480×270 test viewport after 240 s. It is a local-environment
  problem (every test in the file uses the same `run()`, and they pass in CI), so it is out of scope here.

## Goal

#1073 is closed with evidence that the Stein test passes on current `main` in CI. The nightly bot
already treats the issue as green: its last state comment is `<!-- nightly-state: green -->`.

## Non-goals

- Changes to `game.js`, `index.html`, the pipeline, or the world data.
- Tightening or loosening the test's thresholds. `speed_drops`, the z 1215/1222/1182 bounds and the
  `STEIN_CORNER`/`KAPF_KEEP` asserts stay as they are.
- The local `#startbtn` viewport problem.

## Approaches

1. **Verify on CI and close (chosen).** Run the test three times on a branch, with no code change, and record the
   result on the issue. If it is still green, close #1073 as fixed by #1203/#1225.
2. **Bisect the 11-18 lane drop.** Rejected: it needs the pre-#1203 world. The fix would land on geometry
   that `main` no longer builds.
3. **Close now without a fresh run.** Rejected: one more CI run is cheap, and it makes the closing comment
   current rather than leaning on the 12-07 nightly.

## Design

- The implementer runs the single test (repeated 3×) on CI via the PR's browser job, or locally where Playwright
  can click `#startbtn`. All three runs must PASS.
- The PR is test-free and code-free. If the pipeline needs a diff to open a PR, the only change is an
  appended line in this spec's "Evidence" table with the new run. Nothing else is edited.
- If any run FAILS, stop: capture the assertion message and the printed `lane`/`tester` tracks, comment
  them on #1073, and do not close it. That is a new regression to debug, not this issue.

## Acceptance

- The Stein test PASSES 3/3 on current `main` code.
- #1073 gets a comment with the run link(s) and is closed as fixed by #1203 / #1225.
- No file outside `docs/superpowers/specs/2026-12-09-stein-corner-nightly-recovered-design.md` changes.
