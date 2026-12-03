# Junction ridges (#1288) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The drive surface in a junction where tilted road ribbons overlap has no ridges: overlapping surfaces close in height are blended instead of "highest wins".

**Architecture:** `surfH` (index.html:2138) takes the max over every road ribbon covering a point. Measured 2026-12-03 at the Fridolinsbrücke CH junction: the ribbons are draped across the bank with 0.4–2.3 m cross-fall over 9 m, so where the higher one ends (its lateral reach or its polyline end) the ground drops 0.15–0.25 m onto the next one. Fix: a pure `blendSurfaces(hits)` in world.js averages hits that lie within `BLEND_GAP` of the top, each weighted by how far inside its own edge the point is (fading to 0 at the edge). Surfaces metres apart (bridge over road) keep "highest wins".

**Tech Stack:** vanilla JS ES modules, node:test (`tests/*.test.mjs`), pytest + Playwright (`tests/test_*.py`).

**Spec:** issue #1288 plus the decision of 2026-12-03: "Blend close overlaps" (in roadSurfH, surfaces within ~1 m of each other are averaged, each weighted by how far inside its own edge the point is; bridges over roads keep the higher-wins rule).

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- No new packages. Match the dense one-line style of the surrounding code in index.html / world.js.
- Memory-heavy runs (Playwright) under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`, in the foreground.
- Run node tests with `node --test tests/` (all must pass) and only the affected Playwright files, not the full suite.
- Commits reference #1288. CHANGELOG entry in German, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- A single ribbon (no overlap) must return exactly its own height, also right at its edge or end (weights cancel).
- A road under a bridge deck (metres lower) must not pull the deck surface down.
- Two consecutive OSM ways meeting end to end at the same height must stay seamless.
- `surfH(..., hits)` callers (index.html ~6480) still get the per-surface heights in `hits`.
- Stream surfaces (`streamH`, STREAM_GRID) go through the same function; a single stream must be unchanged.

---

### Task 1: `blendSurfaces` pure function

**Files:**
- Modify: `world.js` (append near `parapetBlocksRoad`, ~line 845)
- Test: `tests/world.test.mjs` (extend the `../world.js` import at line 53; add a test after the #1283 one)

**Interfaces:**
- Produces: `export const BLEND_GAP = 1.0`, `export const BLEND_FADE = 1.0`, `export function blendSurfaces(hits)` where `hits` is `[{ h, room }]` (`room` = metres the point lies inside that surface's own edge, ≤ 0 allowed) and the return is a number (`-Infinity` for no hits).

Rule: `top = max h`; each hit weighs `clamp(room / BLEND_FADE, 0, 1) * clamp((BLEND_GAP - (top - h)) / (BLEND_GAP / 2), 0, 1)`; result `Σ w·h / Σ w`, or `top` when `Σ w` is 0.

- [ ] **Step 1: failing test** `blendSurfaces: overlapping junction ribbons blend, a bridge over a road does not (#1288)` asserting:
  - `blendSurfaces([]) === -Infinity`
  - `blendSurfaces([{ h: 15.3, room: 0.01 }]) === 15.3` (single ribbon at its edge keeps its height)
  - `blendSurfaces([{ h: 15.4, room: 2 }, { h: 15.2, room: 2 }])` ≈ 15.3
  - `blendSurfaces([{ h: 15.4, room: 0 }, { h: 15.2, room: 2 }]) === 15.2` (a ribbon at its own edge contributes nothing)
  - `blendSurfaces([{ h: 20, room: 0.1 }, { h: 14, room: 3 }]) === 20` (deck 6 m over a road)
  - continuity: `|blendSurfaces([{h:15.4,room:0.01},{h:15.2,room:2}]) - 15.2| < 0.005`
- [ ] **Step 2:** `node --test tests/world.test.mjs` → FAIL (not exported)
- [ ] **Step 3:** implement in world.js with a two-line `// #1288:` comment
- [ ] **Step 4:** `node --test tests/` → all pass
- [ ] **Step 5:** commit `feat(world): blendSurfaces for overlapping road ribbons (#1288)`

### Task 2: `surfH` uses it; the junction has no ridges

**Files:**
- Modify: `index.html:2138` (`surfH`), the `./world.js` import line
- Test: `tests/test_fridolinsbruecke.py`
- Modify: `CHANGELOG.md` (`[Unreleased]` → Fixed, newest first)

**Interfaces:**
- Consumes: `blendSurfaces`, `BLEND_FADE` from Task 1.
- `surfH(grid, x, z, hits)` keeps its signature; `hits` still receives `{ sf, h }` per hit.

In `surfH`, for each accepted hit compute `room` = the smaller of (a) lateral: `(reach + 0.3) - |side|`, where reach is `sf.hw`, and with `sf.lim` the lim value on that side (`max(lim.l[i], lim.l[i+1])` for side < 0, `lim.r` likewise) capped at `sf.hw`; (b) at the first segment (`i === 0`) `s · segLen`, at the last segment (`i === pts.length - 2`) `(1 - s) · segLen`, else Infinity. Collect `{ h: v, room }` and return `blendSurfaces(...)` instead of the running max.

- [ ] **Step 1: failing test** `test_the_junction_has_no_ridges(page)`: sample `profile(page, ...)` on rows z = 534, 536, 538, 540, 542 for x from -1208 to -1197 every 0.1 m, and on columns x = -1207, -1205, -1203, -1201, -1199 for z from 532 to 544 every 0.1 m. Assert the largest step between neighbouring samples is ≤ 0.06 m and report where. Docstring: 2026-12-03 the rows showed 0.16–0.25 m drops where one tilted ribbon ends over another (e.g. -0.24 at (-1201.6, 536)). If the 0.3 m deck edge of the ramp falls inside the sampled area and is not a surface step, exclude only those samples and say so in a comment.
- [ ] **Step 2:** run `pytest tests/test_fridolinsbruecke.py -k ridges -x` → FAIL with the measured steps
- [ ] **Step 3:** implement in `surfH`
- [ ] **Step 4:** run the whole `tests/test_fridolinsbruecke.py`; then tighten the `0.45` bound in `test_no_dip_where_the_ramp_meets_the_junction` (line 162) to the new measured value plus 0.05 and update its comment. If the new value is not below 0.45, leave the bound and report it.
- [ ] **Step 5:** run the road-height browser tests: `tests/test_road_profiles.py tests/test_road_underpass.py tests/test_underpass.py tests/test_bridge_ends.py tests/test_holzbruecke.py tests/test_a3_bridge_stein.py tests/test_suedspange.py tests/test_tlm_heights.py` → all pass (compare any failure against `main` before blaming the change)
- [ ] **Step 6:** CHANGELOG line, e.g. `` `<timestamp>` Die **Kreuzung** am Schweizer Ende der **Fridolinsbrücke** hat keine **Rippen** mehr: wo sich schräge Strassen überlappen, fährt man jetzt glatt drüber. ``
- [ ] **Step 7:** commit `fix(world): blend overlapping road ribbons so junctions have no ridges (#1288)` and push the branch
