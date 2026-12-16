# Plane / Venom / Future-tour session: status at 2026-12-16

Orchestration session (issues → enrich → pipeline → review → merge). Nothing is in flight: no PR open from this
session, no subagent running. Merges need the user's OK each time (the auto-mode classifier blocks unattended
`gh pr merge`); the user approved batches explicitly.

## Merged (2026-12-11 … 2026-12-16)

Plane / Venom: #1866 cockpit, #1867/#1948 nitro, #1868 roads, #1889 prop sound, #1945 J beam, #1947 Ctrl+H, #1942 lettering,
#1943 fields, #1966 J list, #1946 fly the Venom, #2015 Venom follow-ups (jet dial 0–1200, afterburner glow, camera,
PR#2027), #1994 gear retracts in flight (PR#2048; the display Venom stays on its mount, user decision), #1955
flight-sim keys (PR#2115: ↓/S nose up, ↑/W nose down, Space throttle up, Alt throttle down, A/D bank), #1939 loops and
rolls (PR#2143: held pull above vLoop loops; held bank at full bank >0.6 s above vRoll rolls).

Future mode „Sisslerfeld morgen“ (all merged, the story is complete): #1969 one Zeitreise entry, #2109 station text time
scales with length (PR#2117), #2111 fields cleared under the bridge approaches (PR#2121), #1957/#2110 cabin glass and the
Rhine (PR#2119), #2112 tour order Südspange → Bachem → cable car → Murger Weg car → bridge → Sisseln (PR#2144).
Main-test fixes: PR#2122 (box count since #1754, NEW-label storage check).

## Open issues created this session (none enriched yet)

| # | What | Decisions already taken |
|---|---|---|
| 2134 | rudder | Q / E |
| 2135 + 2141 | gear / flaps / brakes / airbrake, setting Einfach/Realistisch | Einfach = automatic gear and flaps (as #1994), Realistisch = G gear, F flaps (3 steps), V Venom airbrake; Ctrl wheel brake in both |
| 2137 | eject from the Venom | Shift+E |
| 2132 | Venom cockpit (phase 2 of #1946) | – |
| 2133 | plane HUD: height above ground, g-force, hide car gauges | – |
| 2130 | Ente model looks unfinished from the front | – |
| 2131 | top speed vs stated (Rhy Wedge 290 km/h) | measure all vehicles |
| 2140 | aircraft carrier on the Rhine, hook + catapult launch for the jet | roadmap, not planned |
| 794 | gallery loads slowly | pre-rendered photos, enriched, commented |

## Order for the plane issues

All of #2134, #2135/#2141, #2137 change `planeInput` / `PLANE_BLOCKED` (plane.js:179): dispatch one after another
(rudder first, then flight mode + gear/flaps, then eject). #2130, #2131, #2132, #2133 touch other files and can run in parallel.

## Lessons from this session

- Pipeline PRs often come back `ai:partial` or `request_changes`; the pipeline self-fixes up to twice (new commit,
  then "Review held: verdict not bound to the PR head" and the PR stays draft). Check the self-fix diff, then merge on green.
  If the plan's later tasks are missing (`plan task(s) N have no file in the PR`), finish them with a Sonnet subagent.
- `gh pr ready` is needed by hand when the pipeline's promote step is skipped.
- New browser tests that probe many points must batch (`__mm.topAtMany`); one-by-one raycasts took 42+ min in CI.
- A new Playwright file needs an entry in `tests/shard_durations.json` (`seconds_per_test`).
- World fingerprint re-record only after proving every differing key belongs to the intended change.
- `git fsck --no-reflogs --unreachable` recovers deleted local branches; never delete branches with a `docs/*` glob.
- Screenshots / page tests on the GPU browser: `PW_CDP_ENDPOINT=http://192.168.1.120:9223`.

## Next step

Ask the user which plane issue to enrich first (recommended: #2134 rudder, then #2135+#2141), and start #2130–#2133
in parallel via Sonnet/Opus subagents (Fable for the cockpit visuals #2132) and the pipeline.
