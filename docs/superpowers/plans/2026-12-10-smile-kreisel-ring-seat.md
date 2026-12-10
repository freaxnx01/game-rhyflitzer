# Smile-Kreisel Ring Seat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Smile-Kreisel's apron always sits above its ring road, whatever heightmap is loaded. This makes `test_smoke.py::test_smile_kreisel_fits_the_mapped_roundabout` green in the nightly (#1222).

**Architecture:** `smileKreiselAt` (`game.js:1449`) seats the roundabout on `b = terrainH(centre)`. The ring ribbon follows the world file's baked road profiles (#1152), so a heightmap that does not match them buries the apron. A new helper `kreiselBase(x, z, inner)` returns the higher of the terrain under the centre and the highest drawn road surface on a circle inside the ring. `smileKreiselAt` uses it for `b`.

**Tech Stack:** Vanilla JS ES modules (`game.js`), pytest + Playwright (swiftshader), buildless.

**Spec:** `docs/superpowers/specs/2026-12-10-smile-kreisel-ring-seat-design.md`

## Global Constraints

- Do not change `tests/test_smoke.py::test_smile_kreisel_fits_the_mapped_roundabout` or any of its thresholds (0.2 m, 0.05 m, 2.5 m).
- Sample radius `inner + 2.5`, 16 angles. That radius lies on the OSM ring (road from `inner` to `inner + 7`) and on the hand layout's ring (radius 15, `inner` 10.5).
- `b` is computed **after** the hand layout's `registerSurface(ribbon(ring, …))` in `smileKreiselAt`. Otherwise the hand ring is not in `roadSurfH` yet.
- With the bundled terrain, nothing may move: `b` stays `terrainH(centre)` there (13.09 m > ring 12.85 m).
- Run the Playwright tests in the foreground under the memory cap: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest …`.
- Commit and push the branch before the long verification runs.
- CHANGELOG entry under `[Unreleased]` → `### Fixed`, written for the player, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, with 1–3 bold keywords.

## Review Focus

- **A player's own `.mmh` that disagrees with the road profiles** (the start screen's terrain upload): the apron must sit above the ring. Covered by the new test's flat 1.49 m heightmap.
- **The ring tilts across the roundabout** (0.7 m on the flat repro, 12.81 to 13.55 m): the apron must clear the **highest** ring sample, not only the east point. The new test asserts against the maximum of 16 samples.
- **No heightmap at all** (the existing test's 404 setup, the hand layout): unchanged behaviour. The existing test still passes.
- **The car can still drive round the ring** after the Kreisel rises. The new test repeats the existing `pushed < 0.05` check.

---

### Task 1: Seat the Kreisel on its ring road

**Files:**
- Modify: `game.js:1445-1450` (new helper next to `lowestTerrain`, `b` in `smileKreiselAt`)
- Test: `tests/test_smoke.py` (new test directly after `test_smile_kreisel_fits_the_mapped_roundabout`, ~line 280)
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Fixed`, create the subsection if it is missing)

**Interfaces:**
- Produces: `function kreiselBase(x, z, inner)` → `number`, the seat height `b` of a roundabout centred at `(x, z)` with island-apron radius `inner`.

- [ ] **Step 1: Write the failing test**

Add `import struct` to the test's local imports. Find the ring with the same lookup as the existing test (copy its first five lines: `w`, `k`, `ring`, `q`/`cx`/`cz`, `rad`/`inner`).

```python
@pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")
def test_smile_kreisel_sits_on_its_ring_over_a_foreign_heightmap(server):
    """#1222: the nightly ran with a heightmap that did not match the world's baked road profiles. The ring ribbon kept
    the profiles' 12.85 m, the Kreisel sat on the heightmap's 1.5 m, and the apron was buried 11 m under the ring."""
    import json, math, struct
    # ... ring lookup as in test_smile_kreisel_fits_the_mapped_roundabout -> cx, cz, rad, inner
    level = 1.49
    hj = json.dumps({"format": "MMH1", "w": 4, "h": 4, "step": 20000.0, "x0": -30000.0, "z0": -30000.0, "base": 0,
                     "min": level, "max": level, "sources": ["test"]}).encode()
    hj += b" " * ((-(8 + len(hj))) % 4)                               # the float grid must start 4-byte aligned
    mmh = b"MMH1" + struct.pack("<I", len(hj)) + hj + struct.pack("<16f", *([level] * 16))
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=200, body=mmh, content_type="application/octet-stream"))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        apron = page.evaluate(f"() => window.__mm.ground({cx + inner + 0.5}, {cz}, 1e4)")
        ring_h = page.evaluate(f"() => [...Array(16).keys()].map(i => {{ const a = i / 16 * Math.PI * 2; return window.__mm.ground({cx} + Math.cos(a) * {rad}, {cz} + Math.sin(a) * {rad}, 1e4); }})")
        pushed = page.evaluate(...)   # verbatim the existing test's `pushed` expression
        br.close()
    assert max(ring_h) - min(ring_h) < 2, ring_h                    # the ring follows the profiles, not the flat map
    assert apron > max(ring_h) + 0.2, (apron, ring_h)                # the apron clears the ring's highest point
    assert max(pushed) < 0.05, pushed                                # the ring is still drivable all round
```

- [ ] **Step 2: Run it to verify it fails**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest "tests/test_smoke.py::test_smile_kreisel_sits_on_its_ring_over_a_foreign_heightmap" -v`
Expected: FAIL on `apron > max(ring_h) + 0.2` with `apron` ≈ 3.24 and ring samples ≈ 12.8–13.6 (measured during enrichment).

- [ ] **Step 3: Implement `kreiselBase(x, z, inner)` in `game.js` and use it in `smileKreiselAt`**

Put the helper directly after `lowestTerrain` (`game.js:1445`). It returns `Math.max(terrainH(x, z), roadSurfH(...))` over 16 angles at radius `inner + 2.5`. Comment it with `#1222` and why: the baked road profiles (#1152) can lift the ring ribbon metres above a heightmap that does not match them.

In `smileKreiselAt`, remove `b` from the first `const` (`const b = terrainH(x, z), isl_r = …`). Declare `const b = kreiselBase(x, z, inner);` right after the `if (!L) { … registerSurface(…) }` block, before the `skirt`/`apron` line. Nothing else in the function changes.

- [ ] **Step 4: Run the new and the existing Kreisel tests**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest "tests/test_smoke.py::test_smile_kreisel_sits_on_its_ring_over_a_foreign_heightmap" "tests/test_smoke.py::test_smile_kreisel_fits_the_mapped_roundabout" "tests/test_smoke.py::test_hand_traced_fallback" -v`
Expected: 3 passed.

- [ ] **Step 5: Add the CHANGELOG entry and commit**

Entry (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `<timestamp>` The **Smile-Kreisel** in Sisseln no longer sinks under its **ring road** when you load your own **terrain**: the cobble apron stays on top and the island stops the car again.
```

```bash
git add game.js tests/test_smoke.py CHANGELOG.md
git commit -m "fix(world): seat the Smile-Kreisel on its ring road (#1222)"
git push -u origin HEAD
```

- [ ] **Step 6: Run the rest of the Kreisel-related checks**

Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_smoke.py -k "kreisel or osm_layout or wheels_do_not_sink" -v` and then `tests/test_kreisel.py`, `tests/test_speed_display.py` (the speed display stands beside the Kreisel), the same way.
Expected: all pass. A failure that also fails on `main` (check out `origin/main` and run it there) is pre-existing; note it in the PR, don't fix it here.
