# Loading-stills test on the Windows GPU runners (#2346) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-20-windows-stills-design.md`. Test-only change. No game code and no CHANGELOG entry.

**Cause in one line:** the stills do run on Windows (the webp stills and the attract tracks are fetched, so the profile is
not `light`), but the test-layout build ends in under 2 s there, before Playwright's `wait_for_selector` poll gets a
slot on the blocked main thread. The state is gone after `endLoading()`, so the poll can never match.

**Process rules for the implementer**
- Commit and push the branch and open the draft PR BEFORE any Playwright run.
- Run Playwright in the foreground, only `tests/test_attract.py::test_stills_show_while_hochrhein_loads` (and the one
  neighbour named below). Not the full suite.
- Do not raise any timeout. Do not touch `game.js` or `attractstills.js`.

### Task 1: Record the first stills frame in the page

**Files:** `tests/test_attract.py`

- [ ] In `boot()` (test_attract.py:11-25), add a keyword `init_script=None`. If it is set, call
  `page.add_init_script(init_script)` after `ctx.new_page()` and before `page.goto`. Update the docstring in one sentence.
- [ ] Add a module constant `STILLS_PROBE` (JS string). It sets `window.__stillsSeen = { first: null }`. Then it starts a
  `MutationObserver` on `document` with `{ subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }`.
  On each callback while `first` is null, it looks up `#attractstills.on img.shown`. On a match it stores
  `{ t: performance.now(), loading: overlay has class 'loading', src: img.getAttribute('src'), w, h }`, with `w` and
  `h` from `getBoundingClientRect()`. The callback must guard for `#overlay` being null.
- [ ] Rewrite `test_stills_show_while_hochrhein_loads` (test_attract.py:44-57):
  - `boot(p, server, init_script=STILLS_PROBE)`, then `loaded(page)`.
  - `shown = page.evaluate("() => window.__stillsSeen && window.__stillsSeen.first")`.
  - If `shown` is falsy, collect a diagnostic before closing: `page.evaluate("() => ({ gfx: window.__mm.gfx(), dm: navigator.deviceMemory ?? null })")`
    plus the console lines that contain `stills` or `GFX` (use the `logs` list `boot` returns, today `_`).
  - Keep `page.wait_for_function("() => !document.querySelector('#attractstills').classList.contains('on')", timeout=20000)`.
  - Assert: `shown`, message `f"the stills never showed during the load: {diag}"`. Then keep the three existing
    assertions on `shown["loading"]`, `src` and `w > 600 and h > 300`, and `errors == []`.
- [ ] Commit `test(attract): record the loading stills in the page instead of polling for them (#2346)`, push, and open
  the draft PR now. Title: `test(ci): record the loading stills so the Windows runners see them`. Body: `Closes #2346`.

### Task 2: Verify on the GPU browser

**Files:** `tests/test_attract.py`

- [ ] With the env from direnv (`PW_CDP_ENDPOINT` set), in the foreground:
  `python3 -m pytest tests/test_attract.py -k "test_stills_show_while_hochrhein_loads or test_no_stills_for_other_worlds" -q`.
  Both pass.
- [ ] Prove the test would catch a real regression. Temporarily change `stillsShown` in `attractstills.js` to return
  `false`. Run the stills test: it must fail with the diagnostic message (the profile shows `full`, and there is no
  "Showing the game stills" line). Revert with `git checkout attractstills.js` and run it again: green. Do not commit
  this change.
- [ ] Push. In the PR body under Testing, write both results and say that Windows is verified by the PR's Tests run.

### Task 3: Windows run

**Files:** `.github/workflows/tests.yml` (read only)

- [ ] The PR's Tests run spreads shards over Linux and Windows. Check that the shard holding
  `tests/test_attract.py` ran on a `gpu-desktop-*` runner and passed. If it landed on Linux, start a run on the
  Windows pool, only this test (inputs `pool` and `tests`, tests.yml:18-26):
  `gh workflow run tests.yml -R freaxnx01/game-rhyflitzer --ref <branch> -f pool=windows -f tests=tests/test_attract.py::test_stills_show_while_hochrhein_loads`.
- [ ] If the test still fails on Windows, read its assertion message in `failed-0/pytest.log`:
  - `profile: 'light'`: check `reason`. For `crash`, the `GFX_STORE.loading` marker leaked from an earlier test, so
    clear it in `boot` with `ctx.add_init_script` before the first script runs. Check `tests/hermetic_api.py` for an
    existing storage reset. For `device`, `navigator.deviceMemory < 4` in headless Chrome, so pass `?gfx=full`
    in this test's `boot` query and note it in the test.
  - profile `full` but `window.__stillsSeen` is undefined: the init script did not run on that page. Add it with
    `ctx.add_init_script` instead of `page.add_init_script`. Do not raise timeouts.
- [ ] Put the run URL in the PR body. Mark the PR ready only when the Windows run is green.
