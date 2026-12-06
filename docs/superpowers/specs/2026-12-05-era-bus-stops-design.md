# Bus stops leave the 1952 layer (#1242)

## Intent

In the 1952 layer (Ctrl+Y) the Postautos are already off, but every bus stop still stands: pole, shelter, departure board and the yellow zigzag. A tester found them modern (#530 worklog entry 04). In 1952 the stops should be gone, consistent with the Postautos.

## Goals

- Pole, timetable frame, shelter and its collider of every `busStop()` call live in the time layer: hidden and non-solid in 1952.
- The yellow zigzag (`stopZigzag`) of each stop is hidden in 1952.
- No E prompt for the timetable (#801) at a stop in 1952.
- The Breitenacher stop of the hand-traced world (`index.html:3528`) goes with the others.

## Non-goals

- The Hallenbad, smiley radar and Straussenfarm (#1240): separate issue and plan.
- The pause-menu "Timetable" button (works from anywhere, not tied to a stop).
- Any change to Postauto buses or routes (already off in 1952).

## Design

`busStop(layout, name, rows)` adds its group to `ERA.group` instead of `signs`, tags it `userData.busStop = true`, and flags the shelter collider `modern = true` and pushes it to `ERA.solids`, so the existing toggle (`index.html:9302`) sets `off` on it. `busStop` is only called for stops that do not exist in 1952, so no `ERA_COLLECT` flag is needed around the call.

`stopZigzag(route, s, roadW)` adds its mesh to `ERA.group` instead of `decals`.

`stopNear()` returns `null` while `ERA.on`, so neither the E prompt nor the timetable opens at a vanished stop. `POSTAUTO.stops` stays filled (the pause-menu timetable keeps working).

Test hook: `window.__mm.era()` gains `busStopGroups` (children of `ERA.group` tagged `busStop`) and `busStopSolids` (`ERA.solids` entries tagged `busStop`, count of those with `off`).

## Acceptance Criteria

- [ ] Today, `__mm.era().busStopGroups` is greater than 0 and every one is visible (the `ERA.group` is visible).
- [ ] In 1952 (Ctrl+Y) `ERA.group.visible` is false, so no stop pole, shelter, board or zigzag is drawn.
- [ ] In 1952 every shelter collider is `off`; the car drives through the former shelter spot.
- [ ] In 1952 `__mm.timetable().near` is `null` standing at a stop pole, and E opens no timetable.
- [ ] Toggling back (Ctrl+Y) shows the stops, colliders and the E prompt again.
- [ ] The Breitenacher stop is among `busStopGroups`.
- [ ] No page errors; the existing Postauto and bus-stop tests still pass.
- [ ] CHANGELOG.md has a German player entry under `[Unreleased]`.

## Assumptions

- **A1** [high] All stops are modern in 1952 (post-1952 pole, glass shelter, LED/zigzag marking). Rejected: per-stop era flag. evidence index.html:3020, :9797
- **A2** [high] Build `busStop` and `stopZigzag` straight into `ERA.group`, no `ERA_COLLECT` toggling. Rejected: wrapping every call in ERA_COLLECT (stopZigzag and the group use no `push()`, so the flag would do nothing). evidence index.html:3044, :3050
- **A3** [high] The shelter collider is flagged `modern` and pushed to `ERA.solids` by hand, because `addSolid` bypasses `pushOBB`. Rejected: switching to `pushOBB` (it would also add it to `OBB`, changing foot collision). evidence index.html:2387, :3038
- **A4** [medium] `stopNear()` returns null while `ERA.on`; the pause-menu timetable stays, as it is not tied to a stop. Rejected: hiding the pause entry too (separate UX decision). evidence index.html:8952, :8740
- **A5** [medium] The Breitenacher stop counts as modern like the rest; it had no 1952 evidence either. Rejected: keeping it in 1952. evidence index.html:3528
- **A6** [high] Test in `tests/test_era_toggle.py` using `window.__mm.era()`, `__mm.timetable()`. Rejected: new test file. evidence tests/test_era_toggle.py:453

## Consequences

- #1240 (Hallenbad, smiley radar, Straussenfarm) is enriched in parallel; both plans edit `index.html` near `ERA_COLLECT` / `ERA.group` and the `__mm.era()` hook at line 6501. Expect a trivial merge conflict on that one-line hook; land one, rebase the other.
- `ERA.group` gains many small meshes (stop poles); merged-role meshes are unaffected. Negligible draw-call cost, as stops are few.
- Stop textures (`sharedTex`) are still created at load even if the player only ever plays 1952.
- A stop group inside `ERA.group` is not shadow-culled differently from before; no visual change today.
