# Fridolinsbrücke Stein junction without invisible walls (#1283) Implementation Plan

**Goal:** The T-junction at the Swiss (Stein) end of the Fridolinsbrücke can be driven across in every direction. The abutment parapets that stand buried on the Schaffhauserstrasse carriageway (no drop to guard) go away.
**Spec:** `docs/superpowers/specs/2026-12-01-fridolin-junction-parapets-design.md`
**Files:** `index.html` (one function, `heroStone`), `tests/test_fridolinsbruecke.py`, `CHANGELOG.md`.

Global rules:
- Run only `tests/test_fridolinsbruecke.py`, in the foreground, never in the background: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_fridolinsbruecke.py -x -q` (timeout 900 s). Never the full browser suite.
- `index.html` is one big module. The only new name is the local `minDrop` inside `heroStone`. Before adding it, re-grep `grep -n "minDrop" index.html`: it found nothing on 2026-12-01 (be38769e). Rename it if anything turns up.
- Cause, measured headless on be38769e: `heroStone` (`index.html:3182`) pushes a 2 m parapet OBB (`index.html:3189`, `bridge: true`, `y0 = hs - 1.5`) on both sides of every stone-chain piece, the #78 abutments included. `onOther` only drops segments over other chain pieces. Nine of them stand on Schaffhauserstrasse in the junction, over a drop of 0.64 m at most: 6 from (-1208.0, 539.7) to (-1199.6, 535.0), 3 from (-1208.5, 539.9) to (-1206.5, 542.4). At 12 m/s a coasting car stops dead on them (damage 0.018-0.099).

### Task 1 - Failing test

Append to `tests/test_fridolinsbruecke.py` (it already has the `page` fixture on the OSM world; `math` is imported):

```python
# #1283: the Stein T-junction, OSM centre lines (Schaffhauserstrasse 632437673) and two runs across its middle.
# On be38769e all four stopped dead on buried abutment parapets (damage 0.018-0.099).
JUNCTION_RUNS = {
    "n_to_s": ((-1209.7, 546.3), (-1196.2, 526.9)),
    "s_to_n": ((-1196.2, 526.9), (-1209.7, 546.3)),
    "w_to_e": ((-1214.0, 540.0), (-1196.0, 536.0)),
    "e_to_w": ((-1196.0, 536.0), (-1216.0, 540.0)),
}


@pytest.mark.parametrize("run", JUNCTION_RUNS, ids=list(JUNCTION_RUNS))
def test_stein_junction_drives_through_without_a_wall(page, run):
    (ax, az), (bx, bz) = JUNCTION_RUNS[run]
    th, length, v = math.atan2(bz - az, bx - ax), math.hypot(bx - ax, bz - az), 12
    js = (f"() => [...Array({round((length / v) * 20)}).keys()].map(k => {{ window.__mm.setDamage(0); "
          f"const r = window.__mm.sim({ax}, {az}, {th}, {v}, (k + 1) / 20, []); const c = window.__mm.car(); "
          f"return {{ ...r, air: r.y - c.ground, dmg: window.__mm.damage().dmg }}; }})")
    trace = page.evaluate(js)
    worst = max(trace, key=lambda r: r["dmg"])
    assert worst["dmg"] == 0, worst                                          # be38769e: 0.018-0.099, car stopped
    assert min(r["speed"] for r in trace) >= v / 2, min(trace, key=lambda r: r["speed"])
    assert max(r["air"] for r in trace) <= 0.3, max(trace, key=lambda r: r["air"])
    end = trace[-1]
    assert math.hypot(end["x"] - ax, end["z"] - az) >= 0.8 * length, end


def test_stein_junction_has_no_collider_on_the_carriageway_but_the_bank_edge_keeps_its_parapet(page):
    line = resample([(-1209.7, 546.3), (-1203.9, 538.9), (-1196.2, 526.9)], 0.5)
    pushes = page.evaluate(f"() => {json.dumps(line)}.map(([x, z]) => {{ const p = window.__mm.pushAt(x, z, window.__mm.ground(x, z, 1e4)); return [x, z, Math.hypot(p.dx, p.dz)]; }})")
    assert max(p[2] for p in pushes) < 0.01, max(pushes, key=lambda p: p[2])
    edge = page.evaluate("() => window.__mm.pushAt(-1218.133, 531.292, 14.95)")  # a bank-edge wall over a >4 m drop
    assert math.hypot(edge["dx"], edge["dz"]) > 0.01, edge
```

Run it (command above). Expect the four `test_stein_junction_drives_through_without_a_wall` cases and the carriageway test to fail, and the rest of the file to pass. If the bank-edge assertion fails before the fix, stop and report: the coordinates have moved.

### Task 2 - Parapets only where they guard a drop

In `index.html`, `heroStone` (`grep -n "function heroStone" index.html`, line 3182 on be38769e):

1. First line of the body. Replace

```js
    const main = pcs.filter(p => !p.approach);
```

with

```js
    const main = pcs.filter(p => !p.approach), minDrop = 1.0;   // #1283: an abutment parapet stands only over at least this much drop
```

2. In the side-segment loop (`grep -n "if (onOther(mx, mz)) continue;" index.html`, one hit, line 3188), replace

```js
if (onOther(mx, mz)) continue;
```

with

```js
if (onOther(mx, mz) || (p.approach && terrainH(mx, mz) > hs(mx, mz) - minDrop)) continue;   /* #1283: buried in the Stein junction it was an invisible wall on the road */
```

The one `continue` drops the segment's stone strip, its OBB and (approach only) its skirt together. Do not drop only the OBB: that leaves a floating ribbon. Main chain pieces (`!p.approach`) are untouched.

Run the test file again: all green, the new tests included. Check for page errors: the fixture page loads `index.html`, and a module error would time out every test at 240 s.

### Task 3 - Changelog

In `CHANGELOG.md`, under `## [Unreleased]`, add at the top of the fixes (or create `### Fixed`). Use the timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` In der **T-Kreuzung** am Steiner Ende der **Fridolinsbrücke** steht keine unsichtbare Mauer mehr: Du fährst einfach durch.
```

(The changelog is written in German, like the existing entries.)

Commit: `fix(world): no invisible parapet in the Stein Fridolinsbrücke junction (#1283)`.

## Out of scope (measured, left alone)

- A 0.264 m physics-vs-drawn road step at (-1202.57, 536.83) on Schaffhauserstrasse.
- A 0.24 m sag at the end of the `175815139` abutment (deck-offset fade).

Both are below the 0.3 m bound, and the car stays grounded (0.029 m max at 20 m/s) once the walls are gone.
