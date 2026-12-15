# First-frame measurements (#238)

`scripts/first_frame.py` boots the game like a player and reads `window.__mm.boot()` (this branch)
or, against `main`, the per-stage console lines plus an in-page probe that watches
`__mm.renderInfo().calls` — zero until the loop's first `renderer.render` finishes — so
`firstFrameMs` on main is *endLoading → first frame done*. The plan's `__mm.frameMs(1)` idea does
not work from the test side: the module's last task ends with `requestAnimationFrame(loop)`, so
the first frame has always rendered by the time a poll resolves, and an in-page timer loses the
race to that same frame about as often as it wins it.

All numbers: headless Chromium (Chrome Headless Shell 160), **SwiftShader**, viewport 480×270,
local `http.server`, 3 runs per set, 4-core CI box, **box load ≈ 2–3** (`uptime` with each set —
the issue's 30 s+ symptoms were seen at load 6–15; that pressure is not reproducible here, so the
absolute first-frame numbers below are the *floor* of what the issue reports). The first run of a
set carries the cold browser (first WebGL context of the process); the median is over 3 runs.
A real-GPU number still needs a human via `PW_CDP_ENDPOINT` (`scripts/first_frame.py` honours it).

## Medians

### Real terrain (`data/terrain_hochrhein.mmh` served)

| | `main` (28 116 ms load) | this branch (28 780 ms load) |
|---|---|---|
| endLoading | 28 404 ms | — (the `gpu` stage is inside the load) |
| first frame after the load | **519 ms** (runs: 1 458 / 519 / 471) | **136 ms** |
| shader pre-compile | (sync, inside paint) | 363 ms (`compileAsync`, both looks) |
| warm-up render (new `gpu` stage) | — | 422 ms (stage incl. line: 475 ms) |
| programs after warm-up → after first frame | — | **137 → 137, no new program** |
| player-perceived wait (load + first frame) | 28 923 ms | 28 916 ms — unchanged |

### Blocked terrain (`.mmh` 404ed, like `tests/test_jump.py`'s helper)

| | `main` (16 608 ms load) | this branch (17 147 ms load) |
|---|---|---|
| endLoading | 16 948 ms | — |
| first frame after the load | **547 ms** (runs: 913 / 547 / 427) | **131 ms** |
| warm-up render | — | 287 ms (stage: 298 ms) |
| programs after warm-up → after first frame | — | **66 → 67: +1, in every run** |
| player-perceived wait | 17 495 ms | 17 278 ms |

## What the numbers say

- **The freeze moved, it did not shrink** — as designed: the ~0.4–1.5 s the first frame cost on
  `main` (cold: 1.5 s) is now the warm-up render behind the loading line, and the first real
  frame is 130–140 ms. The player-perceived total is unchanged on SwiftShader (within noise),
  which meets the anti-goal (< ~1 s added); `compileAsync` behaves like the sync `compile` it
  replaces on SwiftShader — the parallel-linking win only exists on real desktop GPUs
  (`KHR_parallel_shader_compile`), still to be measured by a human.
- **The blocked-terrain path is *faster* here, not slower** (17 s vs 29 s): the fallback world is
  smaller (terrain 2.1 s vs 8.2 s, ground 4.5 s vs 8.2 s). The issue's "unresponsive for minutes
  under load" did not reproduce at box load ≈ 2–3; at that pressure `main`'s blocked first frame
  (547 ms) is indistinguishable from the real one (519 ms). If the symptom needs load 6–15,
  re-measure with the script before chasing a cause — the follow-up issue should start from that
  measurement, not from this one.
- **The blocked path pays one new program on the first frame** (66 → 67, deterministic across all
  runs; the real path pays none). An in-page probe recorded the timeline: programs jump 0 → 64 at
  the pre-compile, 66 after the warm-up, +1 exactly at the first frame, then +4 more within the
  next second (the late async models — landmarks, bus — which land *after* `programsFirst` is
  snapshotted and do not break the test). Hypothesis: a material the warm-up render does not show
  but the first frame does — `frame()` runs ~40 step functions that toggle visibility before the
  render, and the fallback world's material set is smaller, so a program that the real world
  shares with an already-visible material has no twin there. Naming it needs a program-name hook
  (e.g. dumping `renderer.info.programs` names in `__mm.boot`); left as a follow-up, since only
  the test helpers boot this path and `tests/test_boot.py` (real terrain) holds the invariant.

## Weighs

`LOAD_WEIGHTS.gpu` re-weighed from these numbers: 8 (the plan's first guess) → **3** — the stage
measures 475 ms warm / ~1.7 s cold of a ~29 s load, in line with `bridges` (438 ms, weight 3) and
below `cars` (293 ms but weight 5, kept as is — the weights are eyeballed for bar feel, not
proportional). `paint` stays 3: its share did not move (2 520 ms vs 2 389 ms on main — the async
pre-compile costs the same as the sync one on SwiftShader). Bar total: 93 → 96.
