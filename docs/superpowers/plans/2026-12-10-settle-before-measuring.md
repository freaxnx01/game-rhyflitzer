# Settle Before Measuring Implementation Plan (#1745)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make two timing-flaky browser tests deterministic by waiting for the state they measure or use, without weakening any assertion.

**Architecture:** This is a test-only change. The wreck test reads GPU counters once they are stable for 20 frames. The smoke test waits until `#startbtn` is enabled before clicking it.

**Tech Stack:** pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-settle-before-measuring-design.md`

## Global Constraints

- Change only `tests/test_wreck.py` and `tests/test_smoke.py`. No game code. No CHANGELOG entry, because players see no change.
- `assert after == before` stays exact. The click stays `page.click("#startbtn")`.
- Run Playwright in the foreground, against `PW_CDP_ENDPOINT` when it is set. Commit and push before verifying.

## Review Focus

- **The counters never settle**, for example while particles keep spawning. The helper must time out with a message naming the last values, not hang.
- **Do not wait for stability before the first wreck** in a way that changes what the test exercises. Keep the existing order: wreck, then settle, then `before`, then two wrecks, then settle, then `after`.

---

### Task 1: Settle both tests

**Files:**
- Modify: `tests/test_wreck.py`: add a helper next to the module's other helpers; use it at `:185` and `:189`.
- Modify: `tests/test_smoke.py`: one wait before `:193`.

- [ ] **Step 1: Add the wreck-test helper**

```python
SETTLE = """([n]) => new Promise((done) => {
  let last = null, same = 0;
  const tick = () => {
    const g = window.__mm.gpu(), key = JSON.stringify(g);
    same = key === last ? same + 1 : 0; last = key;
    if (same >= n) done(g); else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})"""


def settled_gpu(page, frames=20, timeout=120000):
    """#1745: renderer.info.memory moves for ~3-6 frames after a wreck (uploads); read it once it held still for `frames` frames."""
    page.set_default_timeout(timeout)
    return page.evaluate(SETTLE, [frames])
```

In `test_wreck_and_respawn_leave_gpu_memory_flat`, replace each `wait_frames(page)` followed by `page.evaluate("() => window.__mm.gpu()")` with `settled_gpu(page)`: one call for `before` and one for `after`. Keep the existing comment, and add `#1745: settled, not after 2 frames`.

- [ ] **Step 2: Add the smoke-test wait.** Directly before `page.click("#startbtn")` in `test_nitro_and_jump_menu`:

```python
        page.wait_for_function("() => !document.querySelector('#startbtn').disabled", timeout=180000)   # #1745: enabled once the start car's glTF loaded
```

- [ ] **Step 3: Verify.** Each test must pass 3 runs in a row:

  `for i in 1 2 3; do python3 -m pytest -q -p no:cacheprovider tests/test_wreck.py::test_wreck_and_respawn_leave_gpu_memory_flat tests/test_smoke.py::test_nitro_and_jump_menu; done`

  Expected: 2 passed, three times. Then run all of `tests/test_wreck.py` once and expect it to be green.

- [ ] **Step 4: Commit + push**

```bash
git add tests/test_wreck.py tests/test_smoke.py
git commit -m "test: settle GPU counters and wait for the start button before using them (#1745)"
git push
```
