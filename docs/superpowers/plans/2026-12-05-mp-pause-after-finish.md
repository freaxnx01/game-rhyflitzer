# #1262 pause menu after the own finish in a multiplayer race - plan

Goal: Esc/P open the pause menu after the own finish while the net race is not over. Spec: `docs/superpowers/specs/2026-12-05-mp-pause-after-finish-design.md`. Buildless game: node unit test first, one Playwright file, no full suite.

Files: `pause.js`, `tests/pause.test.mjs`, `index.html` (line ~8736 `inRun`, line ~7986 `netApplyBoard`), `tests/test_multiplayer_pause_after_finish.py` (new), `CHANGELOG.md`. Verify line numbers with grep before editing (`const inRun`, `function netApplyBoard`).

## Task 1 - failing node test, then the pure rule

1. In `tests/pause.test.mjs` append:

```js
test('canPause_FinishedInRunningNetRace_True', () => {
  assert.equal(canPause(true, 'finished', { over: false }), true);
});

test('canPause_FinishedInOverNetRace_False', () => {
  assert.equal(canPause(true, 'finished', { over: true }), false);
});

test('canPause_FinishedWithoutNetRace_False', () => {
  assert.equal(canPause(true, 'finished', null), false);
  assert.equal(canPause(true, 'finished'), false);
});

test('canPause_FinishedInNetRaceBehindAnOverlay_False', () => {
  assert.equal(canPause(false, 'finished', { over: false }), false);
});

test('canPause_ReadyInNetRace_StillFalse', () => {
  assert.equal(canPause(true, 'ready', { over: false }), false);
});
```

2. Run `node --test tests/pause.test.mjs`; verify: the first test fails, the others pass.
3. In `pause.js` replace `canPause` (lines 31-34, comment included) with:

```js
// a pause only makes sense during a run: start / result screen hidden, race armed or running, or a delivery shift (#107);
// #1262: and the own finish in a multiplayer race that is not over yet (the car keeps driving, the single-player result screen never opens)
export function canPause(overlayHidden, raceState, netRace = null) {
  if (!overlayHidden) return false;
  if (raceState === 'finished') return !!netRace && !netRace.over;
  return raceState === 'armed' || raceState === 'racing' || raceState === 'delivery';
}
```

4. Run `node --test tests/*.test.mjs`; verify: all pass. Commit `fix(multiplayer): pause rule allows the own finish in a running net race (#1262)`.

## Task 2 - wire it in index.html

1. `const inRun = () => canPause($('overlay').hidden, R.state);` becomes `const inRun = () => canPause($('overlay').hidden, R.state, NET.race);`.
2. `function netApplyBoard(rows, over) { NET.race.board = rows; NET.race.over = over; renderNetBoard(); if (over) showNetResult(rows); }` becomes `... renderNetBoard(); if (over) { closePause(); showNetResult(rows); } }` (`closePause` is a hoisted function declaration and a no-op when no pause is open).
3. Run `node --test tests/*.test.mjs`; verify: pass. Commit `fix(multiplayer): Esc opens the pause menu after your own finish (#1262)`.

## Task 3 - one Playwright file (foreground, memory-capped)

Create `tests/test_multiplayer_pause_after_finish.py`, modelled on `tests/test_multiplayer_race_finish.py` and `tests/test_multiplayer_leave_confirm.py` (imports: `pair_fixture`, `T`, `start_race`, `guest_pass`, `host_drive_all`).

- `test_esc_after_own_finish_opens_the_pause_menu`: `start_race(host, guest)`; `host_drive_all(host)`; wait for `window.__mm.netRace().state === 'finished'` (guest still racing, so `over` is false); `host.keyboard.press("Escape")`; assert `window.__mm.pause().on` is true, `#pause` visible, `#pauserestart` not visible; press Escape again; assert `pause().on` false.
- `test_race_over_closes_the_pause_menu`: same up to the open menu, then the guest drives all checkpoints and the finish (the loop in `finish_race` of `test_multiplayer_leave_confirm.py`: `guest_pass` per checkpoint, then place on the finish); wait for `window.__mm.netRace().result` on the host; assert `pause().on` false and `#pause` hidden.
- Both: `assert errors == []`.

Run in the FOREGROUND only: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_multiplayer_pause_after_finish.py -x`. Two world pages can exceed 2 GB: if it is killed (137), run only the first test, or on the GPU Playwright server (`PW_CDP_ENDPOINT`); do not raise the cap. Do not run `tests/test_pause.py` or the whole suite; the single-player rule is covered by the node tests.

Commit `test(multiplayer): pause after the own finish (#1262)`.

## Task 4 - changelog

Under `## [Unreleased]` -> `### Fixed`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, keys in `<kbd>`:

```markdown
- `<timestamp>` Im **Mehrspieler** öffnet <kbd>Esc</kbd> nach Deinem **Zieleinlauf** wieder das **Pausenmenü**, auch solange die anderen noch fahren; Einstellungen und Musik sind erreichbar. Neu starten gibt es im Mehrspieler-Rennen weiterhin nicht.
```

Commit `docs(changelog): pause after your own finish (#1262)`. Open the PR with `Closes #1262`.
