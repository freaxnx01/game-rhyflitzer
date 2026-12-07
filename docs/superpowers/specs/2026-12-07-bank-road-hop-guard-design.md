# Bank road west of the Sägeweg bridge: tighten the stale hop guard (#922)

## Intent

`tests/test_bridge_ends.py::test_the_bank_road_west_of_the_bridge_is_no_worse_than_before[22]` went red on 2026-11-12
(hop 1.263 m against a 1.1 m limit). It has been green on every nightly since 2026-11-25 (run 45604969503 onward, eight
scheduled runs in a row up to 2026-12-07). The cause of the red is gone, but the test still guards the old world: its docstring
describes a 0.15 m ribbon bump and says a car "still hops about a metre", and its 1.1 m limit is now about 7 times the real hop.
A regression back to a metre-high hop would pass unnoticed.

## Measured on main (2026-12-07, f9aa2bb, headless swiftshader)

| | 22 m/s | 32 m/s |
|---|---:|---:|
| max hop on the bank road (start car, as the test drives it) | **0.107 m** at x = 1819.85 | **0.150 m** at x = 1842.97 |

Ground under the docstring's sample points (x = 1819.00 / 1820.46 / 1821.43 / 1822.89, z on the Sägeweg):
26.393 / 26.296 / 26.230 / 26.013, a smooth fall toward the deck. On 2026-10-16 it was 25.397 / 25.481 / 25.551 / 25.502,
with the bump. The bank ground changed with dccf61c (#1196/#1197, bridges and underpasses at swissTLM3D height, merged
2026-11-25, the head of the first green run).

The 2026-11-15 hypotheses (the hatchback start car from #830; the field cut at streams from #869) are moot: the bump the car
hopped on no longer exists.

## Goal

Keep the test as a real regression guard for the bank road: tighten the limit to the reality and rewrite the docstring and the
trailing comment with the 2026-12-07 numbers and the reason they changed.

## Non-goals

- No game code change. The world is right; only the test is stale.
- Do not pin a car (`pin_the_compact`): the test measures what a player drives, and the probe showed pinning is not a fix.
- Do not touch the other tests in the file.

## Approaches

1. **Tighten to 0.3 m and refresh the docs (chosen).** 0.3 m is the limit the sibling deck test
   (`test_drive_over_the_saegeweg_bridge_without_a_jump`) already uses for the same road, and it leaves 2x margin over the
   worst measured hop (0.150 m) for renderer and CI noise.
2. **Keep 1.1 m, only refresh the docstring.** Cheapest, but the guard stays blind to anything below a metre, which is exactly
   the hop the test was written to stop.
3. **Close the issue with no change.** The nightly is green, but the stale docstring then misleads the next reader of the test,
   and the guard stays loose.

## Design

In `tests/test_bridge_ends.py`, `test_the_bank_road_west_of_the_bridge_is_no_worse_than_before`:

- assert `max(air) <= 0.3` instead of `<= 1.1`;
- trailing comment: `# main 2026-12-07: 0.107 m (22 m/s), 0.150 m (32 m/s); 1.263 m before dccf61c (#922)`;
- docstring: the bank road has no bump any more since the swissTLM3D deck heights (dccf61c, #1196); ground at
  x = 1819.00 / 1820.46 / 1821.43 / 1822.89 is 26.393 / 26.296 / 26.230 / 26.013 (2026-12-07), falling smoothly to the deck;
  the test keeps the hop on it under 0.3 m, the deck test's limit.

The test name stays, so the nightly-test issue marker still matches.

## Left to the builder

Nothing. Verification is running the two parametrised cases in the foreground.
