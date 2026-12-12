# Zürich tiles: follow-ups from the final review (#1765)

Status: approved (quick/headless enrichment, 2026-12-12)

## Intent

The final review of #1551 (PR #1759) left three concrete, code-level follow-ups in the Zürich tile
streaming (M4, M5, M6) plus a long list of quality minors and two measurement items. None blocks
play. This issue closes the three code items; it does not try to clear the whole list.

## Goals

1. **M4 — retry a failed tile fetch while in range.** One network blip must not leave a tile coarse
   until the player drives 1800 m away.
2. **M5 — no leaked `ensureLoaded` waiters.** A superseded teleport, or one whose ring holds a failed
   tile, must not leave its waiter in `waiters` forever.
3. **M6 — `loadStart` stops at the start ring.** The loading screen builds the start ring and no
   more, and its counter `n / m` never goes past `m`.

## Non-goals

- **M7** (29–30 s main-thread block after `ready` on SwiftShader) and the parked measurement items
  (WebGPU fps at Limmatquai, the 12 ms budget-cap trace, the 52 ms step): they need a GPU browser
  with a performance trace, which the pipeline does not have.
- **Teleport GC pauses:** #1748, separately enriched.
- **The quality-minors list (Tasks 1–28).** Each is small and unrelated; they stay listed in the
  issue body for a later sweep.
- Retrying failed **builds** (a throwing build generator). A build failure is almost always
  deterministic (bad tile data); retrying it would spend the frame budget for nothing.

## Anti-goals

- An endless retry loop on a dead network (the README's promise "the page does not retry in a
  loop" must still hold — it becomes "retries a few times, then stays coarse").
- Changing `tilesSettled` in `main.js`: a failed tile still counts as settled, so a teleport never
  waits on a retry.

## Approaches

| Item | Considered | Chosen |
|---|---|---|
| M4 | (a) streamer keeps `failedAt` + `tries` on the detail layer and moves it back to `wait` after a delay; (b) `fetchTile` retries internally with backoff | **(a)** — the issue names it; the streamer already owns the layer life cycle and the fetch slot accounting, and a hidden retry inside `fetchTile` would hold a fetch slot for 30 s |
| M5 | (a) optional `AbortSignal` argument to `ensureLoaded`; (b) return a `{promise, cancel}` pair; (c) cap the waiter list | **(a)** — keeps the return type (the one existing test and `main.js` keep working), and `AbortController` is the platform's cancel idiom |
| M6 | (a) `prioritize(needDetail)` during start + finite tick slices that stop as soon as the ring is built; (b) only clamp the counter | **(a)** — (b) hides the symptom but the screen still builds the full 1500 m ring |

## Design

### M4 — fetch retry (`zuerich-streamer.js`)

- New exported constants: `RETRY_AFTER_MS = 10000`, `RETRY_LIMIT = 3`.
- In the fetch rejection handler: when the layer is still the planned one, set
  `layer.state = 'failed'`, `layer.failedAt = now()`, `layer.tries = (layer.tries ?? 0) + 1`.
  Build failures (`runStep`) do **not** set `failedAt`, so they are never retried.
- New `retryFailed(t)` runs at the start of `tick`: every detail layer with `state === 'failed'`,
  a `failedAt`, `tries <= RETRY_LIMIT` (i.e. at most `RETRY_LIMIT` retries after the first failure)
  and `t - failedAt >= RETRY_AFTER_MS` goes back to `state = 'wait'` (`failedAt` cleared, `tries`
  kept). If any layer moved, call `pumpFetches()`.
- Log before each retry: `console.info('Zürich streamer: retrying tile <id> (retry <n> of 3).')`;
  the existing failure warning stays and, on the last failure, says the tile stays coarse.
- A failed layer that leaves the plan is dropped (`forget`) as today, so a tile that comes back in
  range later starts with a fresh `tries` count.
- `isIdle()` is unchanged: a `failed` layer is not pending, so `whenIdle()` still resolves while a
  retry is scheduled (the teleport and the tests rely on that).

### M5 — cancellable waiter (`zuerich-tiled-world.js`, `main.js`)

- `ensureLoaded(x, z, r, signal)`: when `signal` is given and aborts, the waiter is removed from
  `waiters`; its promise then stays pending (nobody awaits it any more). An already-aborted signal
  returns a pending promise and registers nothing.
- New accessor `waiterCount()` for tests (the module's other accessors, `loadedIds()`, are of the
  same kind).
- `main.js` teleport: each job owns an `AbortController`; the job's `abort()` runs when the job is
  superseded (where `teleporting?.resolve(null)` is today) and when `stepTeleport` finishes the job.

### M6 — start ring only (`main.js`, `zuerich-start.js`)

- New pure helper in `zuerich-start.js`:
  `startRingProgress(needDetail, needBuildings, hasDetail, hasBuildings) -> { built, total, done }`
  counts only the ids in the two need lists (`built <= total` always).
- `loadStart`: `streamer.prioritize(needDetail)` before the loop, `streamer.prioritize(null)` on
  every exit. Instead of one `tick(Infinity)` per frame, repeat `tick(START_TICK_MS = 50)` until
  `START_SLICE_MS = 250` have passed or the ring is `done`, then `breathe()`. Checking `done`
  between 50 ms ticks is what stops the start at the ring: at most one tick (≤ 50 ms plus one
  step) of work past it. The loop's exit condition is unchanged (`done`, or nothing queued and
  nothing building). The status line uses `built / total`.
- Finite ticks count into `maxBuildMs`; `loadStart` calls `streamer.resetMaxBuildMs()` on exit so
  the start's 50 ms ticks do not show up as a frame-budget breach (the GPU tests reset after their
  warm-up anyway, `tests/test_poc_webgpu_zuerich_shots.py:79`).
- Tiles beyond `START_RADIUS` keep streaming after the first frame through the normal per-frame
  budget, as everywhere else.

### Docs

`poc/webgpu-zuerich/README.md` "Build budget" paragraph: replace "A tile that fails to load stays
coarse (the page does not retry in a loop …)" with the retry rule (three retries 10 s apart, then
it stays coarse until it leaves the unload distance). CHANGELOG `[Unreleased]` gets one player-facing
entry.

## Left to the builder

- Exact wording of log lines and the CHANGELOG entry.
- Whether `START_SLICE_MS` lives in `main.js` or next to `START_RADIUS` (same file is fine).

## Ordering

#1748's plan (Task 2) edits `zuerich-streamer.js`, `main.js` and `tests/poc-zuerich-streamer.test.mjs`
too. Dispatch this issue after #1748 has merged, or rebase onto it; the edits touch different
functions (fetch handler / `tick` / `loadStart` / teleport job vs. #1748's per-tick arrays and
`busy()`), so the conflict is mechanical.
