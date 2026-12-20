# Flyer feedback (Super Cub + Venom) — 2026-12-20

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | Climbing starts a loop too early; a loop should need more than a short pull | | area:vehicles (plane) | Improvement (bug) | Issue | #2373 — fixed in-session: the pull has to sit 1.5 s at pitchMax (`loopHoldS`) | done |
| 02 | Turning left/right during a loop doesn't stop it; the loop runs to the end stubbornly | | area:vehicles (plane) | Improvement | Issue | #2374 — fixed in-session: a loop runs only while pulled; release or A/D leaves it, on its back via a half roll | done |
| 03 | Venom: place it on the runway end matching the wind | | area:vehicles (plane) | Improvement | Issue | #2376 — fixed in-session: the Venom boards JET_INSET in from the into-wind end | done |
| 04 | Autopilot for the planes: waypoints, altitude, even landing | | area:vehicles (plane) | New feature | Issue (roadmap) | #2375 (roadmap) | done |
| 05 | Is the runway drawn on the map yet? Still hard to find | | area:vehicles (map) | New feature | No action | #2267 — enriched and dispatched to the pipeline on request (always shown, no 07/25 labels) | done |

## Raw notes

beide flieger:

* ich will steigen aber looping wird zu früh eingeleitet. looping soll nicht so schnell aktiviert werden [#01]
* wenn looping ausgeführt wird und ich nach links/rechts abdrehe, wird looping stur zu ende geführt. dies muss besser gelöst werden [#02]
* venom: den flieger passend zum wind auf startbahn platzieren [#03]
* wäre ein autopilot mit wegpunkten/höhe und sogar landung denkbar? [#04]
* ist die landebahn nun auf map eingezeichnet? es ist immer noch schwierig, die piste einfach so zu finden [#05]
