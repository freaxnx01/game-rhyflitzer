# Hochrhein anomaly reporting: key X, patrol, roadGap (#2633)

Part C of #2631. Parent spec: [`2026-12-24-anomaly-service-multigame-design.md`](2026-12-24-anomaly-service-multigame-design.md).

## Intent

The Hochrhein patrol and the maintainer's key <kbd>X</kbd> feed the anomaly service, so defects in the main game run through
the same loop as in the Zürich PoC. The first new check finds the class of defect of #2620: a carriageway floating over
the ground.

**Goals:** patrol findings and manual reports reach the service with screenshot, position and a repro link; `roadGap` uses the
debug ground grid's own measurement; an unattended run on the GPU browser.
**Non-goals:** service changes, more check kinds, Part B (container, DNS, skill), clickable patrol rows (#2504).
**Anti-goals:** a normal visitor ever posting anything; a second copy of the gap measurement; a player losing the photo key.

## Preconditions

- PR#2634 (Part A) is merged: this design uses `anomalyreporter.js`, `patrol_shots.py --report-service` and the envelope.
  They were read on the branch `feat/anomaly-service-multigame-2631`, not on `main`; names may still move in review.
- The freeze until the school visit (target 2027-01-12, #1178) is over.

## Findings in the code

- **X is taken.** In Hochrhein <kbd>X</kbd> saves a photo: `game.js:5324`, `pause.js:83`, `controls.js:43` and `:59`,
  `hints.js:37`, `index.html:893`; `train.js:236` blocks it in the train. Every letter is bound.
- **No `?at=`.** Only the Zürich PoC parses it. The game knows `?patrol=1&pcx=&pcz=&pr=` (`patrolroute.js`).
- **`createFindings.add` keeps the first finding per kind and id** and also holds the restored ones (`patrolchecks.js`), so it
  can neither keep a cell's largest gap over several scans nor tell the service that an old defect was seen again.
- **#2504** (open, enriched) specifies the same measurement as kind `edge`, plus clickable rows.
- `startPatrol({cx, cz})` plans round the centre but does not move the car there.

## Design

### roadGap
Pure functions in `patrolchecks.js` over `groundgap.js` `edgeGaps`. One entry per `PATROL_CELL` square in the run's area, visited
once through the existing `createScanner`; the visit measures the **whole cell** (`edgeGaps(centre, 12 m, 0.5 m, GGRID_H)`,
samples outside the cell dropped) and gives one finding with the largest positive gap when it exceeds `GAP_OK`.
`gapSeverity(value)` is `'error'` above `GAP_WARN`, else `'warning'`; it is derived, not stored. Reach is 36 m, about 7 cells
at the start and 3 per 24 m driven, each about 2,400 samples. Only on the surface.
Negative gaps (ground over the road) are not `roadGap`: "floating carriageway" is the request, `road` covers the other side.

### Reporting
- A pure `anomalypose.js` (repo root) holds what both games need: `serviceUrl` with its host allowlist (moved out of
  `zuerich-anomaly.js`, which re-exports it), `atFromSearch`, `atLink`, `manualId`, `reportPose`.
- `game.js` creates the reporter only when `?reportservice=` or the stored `anomaly-service` names an allowed service.
  Token from `localStorage['anomaly-token']`. No default service, no prompt.
- Every finding the checks give goes through `addFinding`. It queues each `kind:id` once per run, **also when the list
  already had it**, so the service counts it as seen and can flip `fixed` to `regressed`. The queue is sent in the task that
  rendered the frame.
- `roadGap` **errors** are posted; **warnings** stay in the panel, the stored list and the copied report.

### Key X
X keeps taking the photo. When a service is configured, the same frame is also posted as `kind: 'manual'`,
`id: anomalie-hochrhein-<YYYYMMDD-HHMMSS>`. The downloaded photo is the offline fallback. The Testhub's captures
(`photoSink`) are not reported.

### Repro link
`?at=x,z,th` places the car there on the first free drive and makes it the reset spot, plus `debug=1` in the generated link.

### Runner
`patrol_shots.py` gets `--game hochrhein` through a small per-game table (page URL, ready and state script, start script, token
key, modes). Same report fallback, same summary. It refuses a software renderer as before.

## Approaches considered

| Question | Chosen | Rejected |
|---|---|---|
| Scan shape | whole cell, once | #2504's moving 12 m square: the first partial scan would fix a cell's value |
| Key | X does both | Shift+X (Shift is "down" on foot), a new key (none free), replacing the photo |
| Runner | table in the existing script | a second script, which the parent spec rules out |

## Test case #2620

Road edge at x 1682-1716, z about -439; the car stood at (1722.2, -442.1). Before PR#2628: gap up to 4.19 m. After:
`tests/test_schulhaus_ground.py` holds every edge within 30 m of (1700, -440) at 0.3 m or less.
So the check must give an **error** before and **no error** after. A yellow warning may remain after the fix.

CI only has the fixed world. "Before" is a node test with the heights measured in the #2620 spec (road 19.59 m, ground
15.71 m), "after" a browser test; a real run on `3c6f2ad1^` is a manual check on the GPU browser.

## Not measured

How many yellow and red cells a 600 m patrol finds today. A probe was attempted during enrichment, but the host had no Playwright.
The browser test of Task 2 prints the counts; the PR states them.
