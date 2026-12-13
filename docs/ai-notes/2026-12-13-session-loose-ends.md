# Session loose ends (2026-12-13)

State after the session that landed #1326, #1327, #1328, #1365 and #1353. No phase is mid-implementation; this file lists what is left to check or decide.

## Done

- #1326 (PR#1345), #1327 (PR#1346), #1328 (PR#1347): merged.
- #1365 real play time in Umami: enriched (spec `docs/superpowers/specs/2026-12-04-umami-play-time-design.md`), implemented by the pipeline in PR#1383, CHANGELOG section fixed by hand (fb777795), squash-merged as e2e82fb8.
- #1353–#1361 Fridolinsbrücke reds: one cause, c512aa6f (#1328) paired the fork pieces w175815130/131 as twin decks. Spec `docs/superpowers/specs/2026-12-04-fridolin-fork-no-twin-design.md`. Fixed in PR#1387 (4451978c), all nine issues closed, no new Fridolinsbrücke nightly issue since.

## Open

1. **Umami check:** confirm `playing` events `{ minute: n }` arrive since PR#1383 (stats.freaxnx01.ch, website 289cbbf9-50f3-4a31-bb96-c2ca33678588; API login needs the sandbox disabled, password from Passbolt, never printed).
2. **#1295** `test_tlm_heights.py::test_rail_deck_ends_meet_the_ground` still red on main (#1296 is closed).
3. **#1332** Fridolinsbrücke ramp 0.5 m over the tilted junction road: open, needs enrichment. Earlier probes were in the old session scratchpad (`probe1288.py`, `task3-tilt-attempt.patch`, `tlm_probe.py`); they are temp files and may be gone.
4. **Security review** of an earlier commit did not finish (HTTP 429); log in `~/.claude/security/log.txt`. Re-run it if wanted.
5. **Pipeline PR checks** stall at `action_required` because no `PIPELINE_APP_ID` is set: approve with `gh api -X POST repos/freaxnx01/game-rhyflitzer/actions/runs/<id>/approve`, or set it up per agent-workflow `docs/PIPELINE-APP-SETUP.md`.

## Next step

Pick from the open list. For new work on an issue: `/enrich <n>`, then `/gh:implement <n>` (pipeline, `size:S` + `model:glm` for small issues), ask before merging.
