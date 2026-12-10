# Two flaky tests: settle before measuring or clicking (#1745)

## Finding (bisect, 2026-12-10)

Neither test has a first bad commit. The same commit passes and fails on re-run, from 2026-11-25 to today.

- **`tests/test_wreck.py::test_wreck_and_respawn_leave_gpu_memory_flat`**
  - The probe on `313ce5c4` read `renderer.info.memory.geometries` (`__mm.gpu()`, `game.js:6542`) after a wreck. It went 277 → 273 or 280 → 274 over about 3–6 frames, then stayed at 274.
  - The test (`:181-190`) reads `before` and `after` after only 2 frames each (`wait_frames`), so it catches a transient value: 255, 273 or 280.
  - The game does not leak. The test reads too early.
- **`tests/test_smoke.py::test_nitro_and_jump_menu`**
  - `#startbtn` is `disabled` in markup (`index.html:804`). `renderModeButtons` (`game.js:6981`) enables it only once the start car's glTF has loaded.
  - The test (`:192-193`) waits for `#worldstatus` and then calls `page.click` with Playwright's default 30 s timeout. On a loaded GPU host the car model takes longer than that.
  - The error is "waiting for element to be visible, enabled and stable", with no intercepting element.

## Decision

Both fixes go in the tests: they wait for the state they then measure or use. No assertion is weakened. `after == before` stays exact, and the click stays a real click.

1. **Wreck test.** Read `before` and `after` only after the GPU counters have been identical for 20 consecutive frames. Use one helper, `settled_gpu(page, frames=20, timeout=120000)`, local to `tests/test_wreck.py`.
2. **Smoke test.** Before `page.click("#startbtn")`, call `page.wait_for_function("() => !document.querySelector('#startbtn').disabled", timeout=180000)`, which is the same budget as the world-ready wait above it.

## Rejected

- **Loosen to `after <= before + k`:** this hides real leaks and breaks the TDD rule.
- **Raise the click timeout only:** this hides why the click waits. An explicit enabled-wait states the precondition.

## Non-goals

No game code change. Tracing what uploads at frames 3–6 is not part of this work.
