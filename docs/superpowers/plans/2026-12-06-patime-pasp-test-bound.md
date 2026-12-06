# Plan: make the patime+pasp start-clock bound load-independent (#1425)

Spec: `docs/superpowers/specs/2026-12-06-patime-pasp-test-bound-design.md`. Test-only change, one file.

**Global constraints:** buildless repo, no new packages. Do not touch `game.js` or `paclock.js`. Run Playwright in
the foreground, one test at a time (it takes about 4 min; the shell may background it, wait for it).

## Task 1: replace the 600 s bound

**Files:** modify `tests/test_postauto_debug.py` (function `test_f3_url_init_combines_patime_and_pasp`, lines ~118-127).

The failing test is the existing one: red on main with
`assert ((((19264.1 - 18120) % 86400) + 86400) % 86400) < 600`
(`python3 -m pytest "tests/test_postauto_debug.py::test_f3_url_init_combines_patime_and_pasp"`).

- [ ] **Step 1: confirm red.** Run the command above; expect the failure at the 600 s assert (excess about 1000 s).

- [ ] **Step 2: edit.** Replace

```python
        clock1 = page.evaluate("() => window.__mm.postauto().clock")
        # no jump: the clock runs on from patime at 10x, so at most 10x the real load/elapsed
        # seconds are on top -- a jump or a wrong base (wall time) is far outside this bound
        assert ((clock1 - set_at) % 86400 + 86400) % 86400 < 600
```

with

```python
        first = page.evaluate("() => ({ clock: window.__mm.postauto().clock, p: performance.now() })")
        # no jump: the clock was created at module eval (t0 <= performance.now()) and runs on from patime at 10x,
        # so at most 10x the page's own elapsed seconds are on top. Load time under SwiftShader is ~100 s, so a
        # fixed 600 s bound only held on a fast runner (#1425). A jump back or a wrong base (wall time) is outside
        run_on = ((first["clock"] - set_at) % 86400 + 86400) % 86400
        assert 0 <= run_on <= 10 * first["p"] / 1000 + 5, (run_on, first["p"])
```

- [ ] **Step 3: check `clock1` is not used later** in the function (`grep -n clock1` inside it; the later samples use
  `s1`/`s2`). If it is used, use `first["clock"]` instead.

- [ ] **Step 4: run green.** Run the same command; expect `1 passed` (about 4 min).

- [ ] **Step 5: run the file's other two tests, one at a time**, to make sure nothing else in the file regressed:
  `test_f3_lists_buses_and_follow_returns_to_car`, `test_f3_sets_clock_and_time_lapse`. (If either is red on main
  for a reason that is not this change, note it in the PR, do not fix it here.)

- [ ] **Step 6: changelog.** None: test-only, no player-visible change.

- [ ] **Step 7: commit** `test(postauto): bound the patime+pasp start clock by the page's own elapsed time (#1425)`,
  PR to main, body `Closes #1425`.

## Acceptance check

The test passes with a load of 100 s or more; with a hand-made mutation that drops the factor (`pasp` ignored) the
10x delta assertion still fails (do not commit the mutation).
