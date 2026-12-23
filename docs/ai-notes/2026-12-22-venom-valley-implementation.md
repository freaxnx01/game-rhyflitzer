# venom-valley implementation notes (#2399, 2026-12-22)

The Intro scene `venom-valley` (Venom low pass along the Eikerstrasse, cut to the cockpit HUD) landed on
`feature/2399-venom-valley-cockpit` (PR #2471), task by task with a RED test first:

- `attract.js`: the scene appended after `harvester-field`; `SCENE_IDS` and the aircraft count (3 → 4) follow.
- `flighthud.js`: `tourFlightValues(sample, t, h)` — central differences on the shot's track give speed/vs/hdg/g.
- `data/attract-hochrhein.json`: the scouted entry as-is, spliced in textually (a full `json.dump(indent=1)`
  re-format would have touched the hand-aligned `venom-action` points, so the plan's dump recipe was replaced
  by a textual splice that keeps the diff additions-only plus the one note line).
- `game.js` / `index.html`: `setTourCockpit` (ghosted menu, drawn cabin, `CAM_NEAR.cockpit`, level `camera.up`
  off), the eye camera in `aimAttractCamera`, `clearAttractBand` during the shot, `jetHudState` → `tourHudState`
  (fixed THR 100, ignores hud-off), `hideAttractVehicles` clears everything for a tour stopped mid-shot.

## One test number corrected against the issue text

The issue sketched the level-turn test as "62 m/s, R 300 m: g 1.5 ±0.05", but the formula it names —
sqrt(1 + centripetal²), the `loadFactor` maths — reads 1.645 there (centripetal 62²/300 = 12.8 m/s²,
12.8/9.81 = 1.31, sqrt(1 + 1.31²) = 1.65). The test keeps the issue's radius and asserts the formula's
honest number, `1.65 ± 0.05`; noted in the PR body.

## A merge conflict silently stops the PR's Tests runs

Timeline (UTC): the pull_request `Tests` runs tracked every push until `ca731a6` (13:27, green). The Task-5 push
`c42c2e6` (13:30, the browser test + changelog) created **no** workflow run — neither `Tests` nor `Game label`,
and the in-progress run was not cancelled either. Root cause: meanwhile other PRs had landed on `main`, the PR
turned `CONFLICTING` (only `CHANGELOG.md` — both sides add to `[Unreleased]`), and **GitHub creates no
`pull_request` runs for a conflicted PR** (no `refs/pull/N/merge` to run against). A `workflow_dispatch` is out
of reach for the pipeline App token (HTTP 403), and closing/reopening changes nothing while the conflict stands.
Remedy that worked: rebase onto `main`, resolve the changelog (newest-first by timestamp), force-push — the runs
came back. Worth remembering: "pushed and no Tests run appeared" means "check `mergeable` first", not "GitHub
ate the event".

The evidence: `node --test tests/*.test.mjs` green on the rebased branch too (4824 tests, 0 fail); the
`ca731a6` GPU run was green for the game-code changes it carried; the new browser test
(`test_venom_valley_cuts_to_the_cockpit_with_the_hud`) first had its GPU run on the rebased head.
