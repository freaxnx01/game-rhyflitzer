# Wreck GPU-flat test settle race Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `tests/test_wreck.py::test_wreck_and_respawn_leave_gpu_memory_flat` deterministic by reading both GPU counts only after the scene has settled.

**Architecture:** Test-only change. Reuse `wait_settled` from `tests/test_vehicles.py:179` (equal GPU counts over two 5-frame samples and a camera offset that moved < 0.01), as `tests/test_shadow.py:9` already does. No game code changes: a reproduction showed the wreck/respawn cycle does not leak; the +1 is a world mesh uploaded late while the camera eases back in after the respawn.

**Tech Stack:** pytest + Playwright (sync API), headless Chromium.

**Spec:** [`docs/superpowers/specs/2026-12-09-wreck-gpu-flat-settle-design.md`](../specs/2026-12-09-wreck-gpu-flat-settle-design.md)

## Global Constraints

- Do not touch `game.js`, `wreck.js`, `index.html` or any other game file.
- Keep the assertion exactly `assert after == before, (before, after)` -- no `<=`, no tolerance, no `xfail`/`skip`.
- No CHANGELOG entry (nothing changes in the game for the player).
- Playwright runs go in the **foreground** (stack rule); commit and push before running them.

## Review Focus

- A real leak of one geometry per wreck must still fail: it settles at a higher count, so `after == before` stays red. Covered by keeping the equality assert.
- `wait_settled` raises after 40 rounds if the scene never settles; that is a clear failure message, not a hang -- leave it.
- `test_wreck.py`'s own `wait_frames` (n=5) stays as it is for the other tests in the file; only this test switches to `wait_settled`.

---

### Task 1: Settle before measuring in the wreck GPU test

**Files:**
- Modify: `tests/test_wreck.py:1-10` (imports), `tests/test_wreck.py:181-191` (the test)

**Interfaces:**
- Consumes: `wait_settled(page, rounds=40, eps=0.01)` from `tests/test_vehicles.py` (imported as `from test_vehicles import wait_settled`; `tests/` is on the import path, see `tests/test_shadow.py:9`). It calls `test_vehicles.wait_frames` internally and reads `window.__mm.gpu()` and `window.__mm.cam().d`.
- Produces: nothing new.

- [ ] **Step 1: Edit the test**

Add `from test_vehicles import wait_settled` next to the existing imports. In `test_wreck_and_respawn_leave_gpu_memory_flat`, the body becomes:

```python
        b, page, _ = open_hand(p, server)
        page.evaluate("() => { window.__mm.setDamage(1); window.__mm.wreckSim(3.2); }")
        wait_settled(page)     # #1074: the respawn eases the camera back in and world meshes keep uploading for ~10 frames; the first puff uploads the sprite quad and the smoke texture once -- measure after all of that, like test_rebuilds_free_gpu_memory
        before = page.evaluate("() => window.__mm.gpu()")
        for _ in range(2):
            page.evaluate("() => { window.__mm.setDamage(1); window.__mm.wreckSim(3.2); }")
        wait_settled(page)
        after = page.evaluate("() => window.__mm.gpu()")
        b.close()
    assert after == before, (before, after)
```

- [ ] **Step 2: Commit and push the branch** (before the slow run, per the stack rule)

```bash
git add tests/test_wreck.py
git commit -m "test(wreck): measure GPU counts after the scene settles (#1074)"
git push -u origin HEAD
```

- [ ] **Step 3: Run the test three times in the foreground**

Run: `python -m pytest "tests/test_wreck.py::test_wreck_and_respawn_leave_gpu_memory_flat" --count=3 -v` if `pytest-repeat` is installed, otherwise the plain command three times in a row (generous `timeout`, never in the background).
Expected: 3 × PASSED.

- [ ] **Step 4: Run the whole file**

Run: `python -m pytest tests/test_wreck.py -v`
Expected: all PASSED (the other tests are unchanged).
