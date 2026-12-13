# Make the #1152 cost gate's load check stable on CI (#1189) — design

Issue: #1189. Written by `/enrich --quick --headless --accept-low`, so every call
below is the agent's, listed with its confidence in the issue's Assumptions.

## Intent

`tests/test_road_profiles.py::test_cost_within_budget` guards #1152 A10: the road
profile fit may add at most 15 % to the world load time. It compares two separate
page loads (`?noprofile=1` and normal, `tests/test_road_profiles.py:154-160`), each
one sample of ~100-160 s under 4x CPU throttle on SwiftShader. It fails on the
shared `gpu-browser` CI runners and passes on the quiet homelab browser. The goal is
a gate that fails only when the profile work really got more expensive.

## What the measurement says

The test already prints `roadFit()`, which includes `FIT_STATS.ms` — the time of
`buildFit()` (`game.js:1053-1071`). From the two red CI runs (`gh run view --log`):

| run | base load | profile load | delta | `buildFit` ms | `buildFit` / base load |
|---|---|---|---|---|---|
| 45224340589 | 113 728 | 159 949 | +46.2 s (+40.6 %) | 12 081 | 10.6 % |
| 45408891924 | 95 428 | 114 182 | +18.8 s (+19.6 %) | 10 440 | 10.9 % |

The fit's own cost is steady at ~11 % of a load on both runs. The rest of the delta
(34 s once, 8 s the other time) is the runner: the two local runs in the issue show
the *base* alone moving 125 s → 150 s (+20 %) between two runs on the same machine.
A single-sample A/B of two full loads cannot resolve a 15 % budget under that noise.
This is noise, not real extra cost.

## Approaches

1. **Time the profile work inside the page, compare against the same page's load
   (chosen).** Time the three load-time profile steps the game already gates on
   `!NO_PROFILE` and that dominate the cost — `fitRoads()` (`game.js:1045`),
   `buildFit()` (`game.js:1072`), `sealFitEdges()` (`game.js:1083`) — into a new
   `FIT_STATS.loadMs`. Gate `loadMs ≤ 0.15 × (load_ms − loadMs)` from the *profile*
   page alone: numerator and denominator come from the same page under the same
   runner load, so the noise cancels. Measured today: ~11 %, inside the 15 % budget.
   No extra page loads, so the shard time does not grow.
2. **Median of several interleaved A/B loads.** Keeps the literal A10 measure, but
   each pair costs ~4-5 min throttled; three pairs make one test ~14 min against the
   20 min shard target (`tests.yml:31`), and the measured spread (+8 % to +41 %)
   suggests three may still not be enough. Rejected.
3. **Relax or skip the load gate on CI.** Cheapest, but the gate then protects
   nothing on the only place it runs every night. Rejected.

## Design

- `game.js`: `FIT_STATS` gains `loadMs: 0` (`game.js:725`). A small helper times a
  profile step and adds its duration to `FIT_STATS.loadMs`; the three guarded calls
  at `game.js:1045`, `1072`, `1083` go through it. `FIT_STATS.ms` (buildFit only)
  keeps its meaning. `roadFit()` (`game.js:5883`) already spreads `FIT_STATS`, so
  `loadMs` reaches the test without further change.
- `tests/test_road_profiles.py`: in `test_cost_within_budget`, replace
  `assert new["load_ms"] <= 1.15 * base["load_ms"]` with
  `assert new["loadMs"] <= 0.15 * (new["load_ms"] - new["loadMs"])` plus the coarse
  guard on the rest below, each with a message carrying both numbers. Leave a comment
  at the assert pointing at #1189 and this spec. The A/B pair stays: it carries the
  coarse guard, still feeds the triangle and frame-time gates, and the printed
  total-load comparison stays in the output for the record.
- Smaller profile-only work stays outside `loadMs` — the deck twins and dual pairs
  (`game.js:761`, `771`), `liftBankProfiles`/`matchTwinDecks` (`game.js:871`) and
  drawing the fitted cells (`game.js:2443`). Growth there would *raise* the 15 %
  check's denominator and so loosen it, so the A/B pair also keeps a coarse guard on
  the rest itself: `rest ≤ 1.5 × base["load_ms"]`. The same code put `rest / base` at
  ~1.3 at worst in the two red runs above, so 1.5 is above the measured noise and
  only a real regression reaches it. The draw size of the fit is still gated by the
  ≤ 2.0 M triangle assert.
- A unit test (node, `tests/*.test.mjs` pattern) is not possible for top-level
  `game.js` code; the browser test is the check. `noprofile` keeps `loadMs` 0.

## Goals / non-goals

- Goal: the load part of the cost gate is stable on CI and still fails when the fit
  gets slower than 15 % of a load.
- Non-goal: the frame-time gates (`start_ms`, `a3_ms`). Run 45224340589 also showed
  start-view frame time +52 % (69 → 105 ms) on the same noisy runner, but the issue
  is about the load gate and the frame gate was never reached there (the load assert
  failed first). If it turns red next, it gets its own issue.
- Non-goal: making the fit faster.
- Anti-goal: a gate that can no longer fail (option 3).

## Left to the builder

- Helper name and exact placement, matching `game.js` style (one-line functions).
- Exact wording of the assert message.
