# Deterministic nitro check in `test_nitro_and_jump_menu` (#1705) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_smoke.py::test_nitro_and_jump_menu` measures gas vs nitro from a fixed state, so it no longer fails at random in CI.

**Architecture:** Test-only change. Pose read, tank resets and both `__mm.sim` runs happen in **one** `page.evaluate` (synchronous JS, so no live frame runs between the runs). The tank is set full via the existing `__mm.setNitroLevel(1)` before each run, the Postauto clock is pinned to a bus-free time with `?patime=02:30`, and preconditions are asserted so a future failure explains itself.

**Tech Stack:** pytest + Playwright (SwiftShader), buildless browser game.

**Spec:** `docs/superpowers/specs/2026-12-10-nitro-test-deterministic-design.md`

## Global Constraints

- Do not touch `game.js`, `nitro.js` or any other game file — the hooks used already exist (`window.__mm.sim`, `setNitroLevel`, `nitroTank`, `damage`, `car`, `heading`).
- Do not loosen `nitro > gas * 1.3` and do not add retries.
- Leave the jump-menu half of the test (from `page.keyboard.press("KeyJ")` on) unchanged.
- Run Playwright tests in the foreground; commit and push the branch before the slow verification.
- No CHANGELOG entry: the change is test-only, nothing changes in the game.

## Review Focus

- A second `sim` on the same page inherits the drained tank (measured: 0.36 → nitro 40.7 instead of 59.7) — the per-run `setNitroLevel(1)` covers it.
- Live frames between two evaluates move the car on at the gas run's end speed (wreck/tip/damage are not reset by `sim`) — the single evaluate covers it; the `damage().wrecked` precondition reports it if it ever recurs.
- Wall-clock-dependent Postauto buses as colliders — `?patime=02:30` (no trip runs 00:37–04:59).

---

### Task 1: Pin the nitro measurement in `test_nitro_and_jump_menu`
**Files:** `tests/test_smoke.py`

**Interfaces:**
- Consumes (existing, `game.js`): `window.__mm.sim(x, z, th, v, secs, hold=['KeyW']) -> { x, z, y, th, speed, bridge }` (`game.js:10134`); `window.__mm.setNitroLevel(level)` (`game.js:6581`); `window.__mm.nitroTank() -> { on, level, locked, shown }` (`game.js:6580`); `window.__mm.damage() -> { dmg, wrecked, ... }` (`game.js:6501`).
- Produces: nothing new.

- [ ] **Step 1: Baseline run of the current test**

Run: `python -m pytest "tests/test_smoke.py::test_nitro_and_jump_menu" -v`
Expected: PASS (the flake is not reproducible locally; this only proves the environment works).

- [ ] **Step 2: Edit `tests/test_smoke.py` lines 186-204**

- Docstring: replace "N = nitro (unlimited, faster than gas alone)" with "N = nitro (from a full tank, faster than gas alone; #657 limits it)" and keep the rest.
- `page.goto(f"{server}/index.html?patime=02:30")` — comment `# #1705: no Postauto runs 00:37-04:59, so no bus collider depends on the CI clock`.
- Replace lines 195-197 (pose read + two `sim` evaluates) with one evaluate returning `m`:

```python
        m = page.evaluate("""() => { const mm = window.__mm, c = mm.car(), th = mm.heading();
            mm.setNitroLevel(1); const gas = mm.sim(c.x, c.z, th, 0, 4).speed;
            mm.setNitroLevel(1); const tank = mm.nitroTank(), dmg = mm.damage();
            const nitro = mm.sim(c.x, c.z, th, 0, 4, ['KeyW', 'KeyN']);
            return { gas, nitro: nitro.speed, end: [nitro.x, nitro.z], tank, wrecked: dmg.wrecked, dmg: dmg.dmg }; }""")   # #1705: one synchronous call, so no live frame runs between the two runs
```

- Replace `assert nitro > gas * 1.3, (gas, nitro)` with:

```python
    assert m["tank"]["level"] == 1 and not m["tank"]["locked"], m   # #1705: the nitro run starts on a full tank
    assert not m["wrecked"], m
    assert m["nitro"] > m["gas"] * 1.3, m
```

- [ ] **Step 3: Run the test three times in a row**

Run: `for i in 1 2 3; do python -m pytest "tests/test_smoke.py::test_nitro_and_jump_menu" -q || break; done`
Expected: 3 × `1 passed`. Reference values (hand layout, measured 2026-12-10): gas ≈ 34.2, nitro ≈ 59.7.

- [ ] **Step 4: Run the whole smoke file**

Run: `python -m pytest tests/test_smoke.py -q`
Expected: no new failures compared with `main`.

- [ ] **Step 5: Commit**

```bash
git add tests/test_smoke.py
git commit -m "test(smoke): measure nitro vs gas from a fixed state in one call (#1705)"
```
