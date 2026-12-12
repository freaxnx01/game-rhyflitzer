# Zürich timing tests on the slower GPU runners (#1853) -- Implementation Plan

**Goal:** `test_no_pop_in_after_a_teleport` judges a pop against the time that actually passed, and the Badenerstrasse drive keeps
its streaming checks on every runner while its CPU-wall-clock limit (`MAX_BUILD_MS = 25`, unchanged) runs where it is calibrated.

**Architecture:** tests only. `fade_outcome` moves to a browser-free module `tests/zuerich_fades.py` with a frame-relative rule;
the drive test is split into a functional test and a `@local_gpu_checks_only` budget test. No page, workflow or limit changes.

**Global constraints:**
- Never raise a limit: `MAX_BUILD_MS`, `MIN_FADE_SECONDS = 0.4`, `MIN_MEASURED_SHARE = 0.8`, `queued <= 40`, `>= 6` tiles stay.
- Do not touch `poc/webgpu-zuerich/`, `.github/workflows/`, `CHANGELOG.md`.
- Page tests: GPU browser (`PW_CDP_ENDPOINT`), foreground, only the named tests (not the full suite).

### Task 1: Browser-free fade rule with unit tests

**Files:** `tests/zuerich_fades.py`, `tests/test_zuerich_fades.py`

- [ ] **Step 1: Write the failing tests** in `tests/test_zuerich_fades.py`:

```python
"""#1853: the pop-in rule of test_no_pop_in_after_a_teleport, without a browser. Rows are [rAF time ms, detail, buildings, gap ms]."""
import pytest

from zuerich_fades import FADE_MS, fade_outcome

DETAIL = 1


def fade_rows(gap_ms, first_at=0.0):
    """A correct wall-clock fade sampled every `gap_ms`: one frame at 0, then gap/FADE_MS per frame up to 1."""
    rows, t, v = [[first_at, 0.0, 0.0, gap_ms]], first_at, 0.0
    while v < 1:
        t += gap_ms
        v = min(1.0, v + gap_ms / FADE_MS)
        rows.append([t, v, 0.0, gap_ms])
    return rows


def test_fade_outcome_smooth_60fps_fade_is_measured():
    kind, seconds = fade_outcome(fade_rows(16.7), DETAIL)
    assert kind == "measured"
    assert seconds == pytest.approx(0.5, abs=0.05)


def test_fade_outcome_6fps_fade_is_measured_not_popped():
    kind, seconds = fade_outcome(fade_rows(167), DETAIL)
    assert kind == "measured"
    assert seconds >= 0.4


def test_fade_outcome_ci_futro_value_after_160ms_is_measured():
    rows = [[0, 0.0, 0, 160], [160, 0.3086, 0, 160], [320, 0.63, 0, 160], [480, 0.95, 0, 160], [640, 1.0, 0, 160]]
    assert fade_outcome(rows, DETAIL)[0] == "measured"


def test_fade_outcome_full_after_one_fast_frame_is_popped():
    rows = [[0, 0.0, 0, 16], [16, 1.0, 0, 16]]
    assert fade_outcome(rows, DETAIL)[0] == "popped"


def test_fade_outcome_clock_started_before_first_draw_is_popped():
    # #1551: the first visible frame was already 44 % faded in, at a normal frame rate
    rows = [[0, 0.0, 0, 16], [16, 0.44, 0, 16], [32, 0.47, 0, 16], [300, 1.0, 0, 16]]
    assert fade_outcome(rows, DETAIL) == ("popped", (0.44, 16))


def test_fade_outcome_whole_fade_inside_a_stall_is_skipped():
    rows = [[0, 0.0, 0, 16], [600, 1.0, 0, 600]]
    assert fade_outcome(rows, DETAIL) == ("skipped", "stall 600 ms")


def test_fade_outcome_never_full_is_skipped():
    rows = [[0, 0.0, 0, 16], [16, 0.03, 0, 16]]
    assert fade_outcome(rows, DETAIL) == ("skipped", "never full")


def test_fade_outcome_never_shown_is_skipped():
    assert fade_outcome([[0, 0.0, 0, 16]], DETAIL) == ("skipped", "never shown")
```

- [ ] **Step 2:** `python3 -m pytest tests/test_zuerich_fades.py -q` → fails (no module `zuerich_fades`).
- [ ] **Step 3: Implement** `tests/zuerich_fades.py`:

```python
"""#1853: whether a tile layer faded in, from per-frame samples. The page's fade is wall-clock (zuerich-streamer.js:8, :28-32),
so a layer may advance by the frame gap / FADE_MS per frame: on a 6 fps runner the first visible value is ~0.33 and that is a
fade, not a pop. A pop is a jump larger than the time that passed."""

FADE_MS = 500           # the page's FADE_MS (poc/webgpu-zuerich/js/zuerich-streamer.js)
FRAME_SLACK_MS = 100    # in-frame time the rAF gap does not see: a teleport frame ticks the streamer for TELEPORT_BUDGET_MS = 60
                        # (main.js) plus one overshooting build step; measured max 39 ms on the first step at 6x CPU throttle
MIN_FADE_SECONDS = 0.4  # the fade is 0.5 s
MIN_MEASURED_SHARE = 0.8   # of the new tiles, per layer


def fade_outcome(rows, layer):
    """('measured', seconds) the whole fade took, ('popped', (first value, gap ms)) where the layer first shows further in than
    the frame gap allows, ('skipped', why) where the samples cannot tell. rows: [rAF time ms, detail, buildings, gap ms]."""
    k = next((n for n, r in enumerate(rows) if r[layer] > 0), None)
    full = next((r for r in rows if r[layer] >= 1), None)
    if k is None or full is None:
        return "skipped", "never shown" if k is None else "never full"
    first = rows[k]
    value, gap = first[layer], first[3]
    if value * FADE_MS > gap + FRAME_SLACK_MS:
        return "popped", (value, gap)
    if value >= 1:
        return "skipped", f"stall {gap:.0f} ms"
    # the fade is linear in time: the first frame seen already has `value` of it behind it, so the whole fade took this much longer
    return "measured", (full[0] - first[0]) / 1000 / (1 - value)
```

- [ ] **Step 4:** `python3 -m pytest tests/test_zuerich_fades.py -q` → 8 passed.
- [ ] **Step 5:** commit `test(poc): judge a Zürich pop-in against the frame gap (#1853)`.

### Task 2: Use the new rule in the teleport test

**Files:** `tests/test_poc_webgpu_zuerich_shots.py`

- [ ] **Step 1:** Delete `FIRST_FRAME_FADE`, `STALL_MS`, `MIN_FADE_SECONDS`, `MIN_MEASURED_SHARE` and `fade_outcome` from the shots
  file; add `from zuerich_fades import MIN_FADE_SECONDS, MIN_MEASURED_SHARE, fade_outcome`. `FADE_SAMPLER` and
  `test_no_pop_in_after_a_teleport` stay as they are (the asserts read the same names; `popped` values are now `(value, gap)`).
- [ ] **Step 2:** `grep -n "FIRST_FRAME_FADE\|STALL_MS" tests/` → no hits.
- [ ] **Step 3:** commit.

### Task 3: Split the Badenerstrasse drive

**Files:** `tests/test_poc_webgpu_zuerich_shots.py`

- [ ] **Step 1:** Replace `test_drive_badenerstrasse_streams` with a helper and two tests:

```python
def drive_badenerstrasse(page):
    """Badenerstrasse from the east end of its longest chain (Albisriederplatz; streetPath's pieces stop 56 m short of the road to
    Stauffacher) west to Altstetten at 6x: the per-frame samples and the focus tiles of the drive."""
    route = westbound(page.evaluate("(gap) => window.__poc.streetPath('Badenerstrasse', gap)", BADENER_GAP))
    length = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(route, route[1:]))
    assert length >= 2500 and route[-1][0] < -4000, (length, route[-1])
    samples = sampled_drive(page, route, 6)
    tiles = tile_changes(samples)
    print(f"\nDRIVE_BADENER length {length:.0f} m tiles {len(set(tiles))} {tiles} frames {len(samples['ys'])} queued<= {max(samples['queued'])} "
          f"notLoaded {samples['notLoaded']} snaps {samples['snaps']} maxBuildMs {samples['maxBuildMs']}")
    return samples, tiles


def test_drive_badenerstrasse_streams(gpu_browser):
    # the streamer keeps up on every runner: the car always stands on a loaded tile, the queue stays short
    samples, tiles = drive_badenerstrasse(open_gpu_page(gpu_browser))
    assert max(samples["queued"]) <= 40, max(samples["queued"])
    assert samples["notLoaded"] == 0, samples["notLoaded"]
    assert len(set(tiles)) >= 6, tiles
    assert findings(samples) == [], findings(samples)


@local_gpu_checks_only
def test_drive_badenerstrasse_build_budget(gpu_browser):
    # #1853: a wall-clock CPU limit, calibrated on the GPU browser; a slower runner's CPU makes one build step several times longer
    # (gpu-odroid: 92.5 ms with every streaming check green). GC pauses inside steps are #1748.
    samples, _ = drive_badenerstrasse(open_gpu_page(gpu_browser))
    assert samples["maxBuildMs"] <= MAX_BUILD_MS, samples["maxBuildMs"]
```

- [ ] **Step 2:** In the module docstring, after "The fps checks and the WebGPU path are hardware-bound and run only with
  PW_GPU_LOCAL_CHECKS=1", add "as does the Badenerstrasse build budget (#1853)". Nothing else in the docstring changes.
- [ ] **Step 3:** `python3 -m pytest tests/test_poc_webgpu_zuerich_shots.py --collect-only -q | grep badener` → both ids.
- [ ] **Step 4:** commit `test(poc): Badenerstrasse streams on every runner, its build budget on the GPU browser (#1853)`, push.

### Task 4: Verify on the GPU browser

**Files:** none (verification only)

- [ ] **Step 1:** `python3 -m pytest tests/test_zuerich_fades.py -q` → 8 passed.
- [ ] **Step 2:** foreground, generous timeout:
  `PW_GPU_LOCAL_CHECKS=1 python3 -m pytest "tests/test_poc_webgpu_zuerich_shots.py::test_no_pop_in_after_a_teleport" "tests/test_poc_webgpu_zuerich_shots.py::test_drive_badenerstrasse_streams" "tests/test_poc_webgpu_zuerich_shots.py::test_drive_badenerstrasse_build_budget" -q -s`
  → all pass; paste the `FADE detail`/`FADE buildings` and `DRIVE_BADENER` lines into the PR body.
- [ ] **Step 3:** In the PR body, note that the gpu-odroid/gpu-futro shards are the real check: `test_no_pop_in_after_a_teleport`
  and `test_drive_badenerstrasse_streams` should pass there, `test_drive_badenerstrasse_build_budget` shows as skipped
  (hardware-bound).
