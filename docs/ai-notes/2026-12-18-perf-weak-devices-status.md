# Performance on weak devices — session status (2026-12-18)

Epic: **#2200** (all levers, ordered). Trigger: school iPads hung in a loading loop (#2146 → #2160); maintainer's Galaxy Tab A8 SM-X200 (3 GB) loads in **80 s**, no crash. Maintainer wants **every lever used**.

## Working rules (maintainer)

- Dispatch **only by hand**: `bridge-dispatch.timer` and `agent-autopilot.timer` are disabled (memory note `autopilot-timers-off`).
- Pipeline runs: `agent:claude` + `model:sonnet` + `ai-review-human-merge`, post the TDD/turn-budget contract comment first, then `ai-implement`. Watch for `parked` / `needs-human` / `ai:paused` too, and find the PR by "Closes #N" (branch names vary).
- Enrichment with subagents (`/enrich <n> --headless`): Opus for architecture or unknown cause, Sonnet otherwise; tell them to commit drafts early (limits cut runs off).
- Before merging: GPU-browser check/measurement here (`PW_CDP_ENDPOINT=http://192.168.1.120:9223`; time to `start_ready` from `tests/conftest.py`, `tools/load_peak.py`), then ask the maintainer. The runner cannot reach the GPU browser.
- The pipeline's attempt cap is 2 per issue; a run that hits a usage limit still counts if it used ≥ 1 turn. A capped issue needs a successor issue (see #2146 → #2160).

## Done (merged)

| issue | PR | effect |
|---|---|---|
| #2147 meadow/field indexed | PR#2151 | −45 MB GPU |
| #2160 light profile + crash-loop guard + debug line | PR#2161 | iPads/low-RAM start light |
| #2166 MMH2 terrain | PR#2171 | download 4.0 → 1.3 MB |
| #2150 role seal | PR#2176 | highest stage 753 → 548 MB; light peak ~0.72–0.88 GB |
| #2186 hot geometry queries | PR#2189 | load 58 → 44 s full (GPU browser) |
| #2190 bus-stop grid | PR#2197 | ~1.5–2 s |

Latest per-stage measurement: https://github.com/freaxnx01/game-rhyflitzer/issues/2163#issuecomment-7781989510 (before #2190). Maintainer's desktop: 19 s after Ctrl+Shift+R.

## Done 2026-12-18 (afternoon/evening)

| issue | PR | effect |
|---|---|---|
| #2199 debug-panel switch in Settings | PR#2205 | debug line reachable on tablets |
| #2206 refineDraped numeric edge keys | PR#2207 | full −1.3 s (ground 11.7 → 10.1 s) |
| #2203 lighter light profile | PR#2208 | light −1.1 s, mostly fps |
| bake design | PR#2209 | `docs/superpowers/specs/2026-12-18-pipeline-bake-design.md` |
| #2210 bake step 1: extract patches/fields from game.js | PR#2214 | behaviour-neutral |
| #2211 bake step 2a: patch input chain importable in Node | PR#2220 | behaviour-neutral |
| #2215 bake step 2b: baked terrain patches + loader + fallback + drift check | PR#2221 | **terrain 13.5 → 3.3 s, full −10 s, light −8.5 s**; fingerprint re-recorded (terrainH ≤ 0.49 cm; one field point 3.5 cm) |

| #2212 bake step 3: field ground, **light only** | PR#2227 | light ground ~10 → ~6 s (~−4 s, noisy evening); fingerprint unchanged (it runs full) |

Bake files: full 4.45 MB, light 3.05 MB raw (budget 5 MB per profile, maintainer). `terrain` stays ~3.3 s because the cut network (`fitRoads` / `ARMS`) still runs live — maintainer: decide after measuring (now measured).

## Night 2026-12-19: road bake part 2

Spec `docs/superpowers/specs/2026-12-19-road-bake-design.md`. Merged: #2234 (PR#2236, surfTriAt grid candidates), #2239 (PR#2243, road stage in Node), #2240 (PR#2245, baked markings + discs, both profiles). GPU browser now full ~29 s, light ~21.5 s. Transferred bake size full 2.89 MB, light 2.51 MB (GitHub Pages gzips .bin — the 5 MB budget is transferred size).

Regression gate before each bake merge: 14 files (list in the spec). 5 reds are pre-existing (#2242) + one flaky drive test. Filed: #2246 (ribbons on baked terrain up to ~7.5 cm off nobake). PR#2245's first bake was wrong (codec drift up to 1.74 m) — caught by the gate, fixed before merge.

## In flight

- Nothing in the pipeline. Next: tablet measurement (was ~55 s), then part 3 (road ribbons + `ARMS`) or frame rate.
- #2217 Zürich PoC touch controls (webgpu session).

## Tablet facts (2026-12-18)

Galaxy Tab A8: Rhyflitzer ~80 s (before today's merges), Zürich PoC 47 s. GPU browser has no WebGPU (PoC measured with `?webgl=1`: 21 s, 4× throttled 42 s; Rhyflitzer light throttled 139 s). Tablet ≈ 2× GPU browser, not 4×. Details: #2200 comment 7850781746.

Timing tool used: a scratch copy of `__loadStageHook` that records `performance.now()` per stage + `start_ready` (rewrite from #2163 comment 7781989510's description if needed).

## Next levers (epic #2200, not filed yet)

- Bake the cut network (`ARMS`) and markings (5–6 s) — decide now that #2215 is measured.
- Start car / shader loading out of the driveable path (lever 5).
- Transient memory spikes in `roads` and `trees` (lever 6).
- Web Worker, IndexedDB cache of the built world, lazy districts (#2163), upscaling (#2157).

## Parked ideas filed this session

#2124 Swiss village churches, #2135 manual gear on G (+ low-pass note), #2136 controls overview/rebinding, #2139 sayings DE/EN, #2140 aircraft carrier, #2157 upscaling, #2163 load time, #2168 editor binary, bridge#439 dependency-aware dispatch.
