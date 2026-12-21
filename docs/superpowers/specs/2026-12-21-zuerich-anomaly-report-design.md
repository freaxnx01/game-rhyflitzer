# Zürich anomaly report key and evidence-to-issue flow — Design (#2419)

## Goal

While developing, the maintainer presses one key in the Zürich PoC and gets a screenshot plus a JSON fact sheet as downloads. A session command turns the files (plus optional video) into a GitHub issue or a comment on an existing one, with the evidence attached.

Two parts, separated on purpose:

- **Game part** (`poc/webgpu-zuerich/`): key, files, repro link. Implemented through the pipeline.
- **Tooling part** (outside the game): drop folder, processing, evidence release. Done in-session, because it edits `~/.claude`.

## Findings in the repo

- **Free key:** the PoC binds `W A S D N B Space` and arrows and Ctrl (drive), `T R F M P H V Tab`, `1-4` (spots), `F3` and `Ctrl+D` (debug). `grep` over all `js/*.js` and `index.html` finds nothing on `X`; the game uses `X` for its photo, so the key means the same in both. Hint bar is German only (`index.html:82-86`); the PoC has no i18n.
- **No pose from the URL today.** The query knows `?debug=1`, `?webgl=1`, `?patrol=1&cx&cz&r&warp` (`zuerich-patrol-route.js:29`), no pose. `window.__poc.setPose` (`main.js:340`) and the debug window's Street View button only go outward. The repro link needs a small parser: `?at=<x>,<z>,<th>&time=<id>&wet=1`.
- **Facts available:** LV95 and WGS84 from `debugPosition(origin, x, z)` (`../../../debug.js:22`), compass bearing from `bearingDeg` (`zuerich-map-math.js`), `look.time`, `look.wet`, `look.facade` (`main.js:194`), `car.cameraLabel`, tile id and build date from `data/meta.json` (`id`, `pipelineVersion`, `built`), the backend from `renderer.backend`.
- **Screenshots:** the renderer has no `preserveDrawingBuffer`, so the canvas is only readable in the task that drew it. The game solves it with a flag read right after `render()` (`game.js:8880`). The PoC does the same.
- **No PoC version:** the root `version.js` (`window.GAME_VERSION`) is the display mirror; the PoC loads it as a classic script.
- **Recorder:** videos come from the game's recorder (`record.js`, key left of `1`); the PoC does not load it. Out of scope here; videos are dropped by hand.

## Game part

**Key `X` ("Anomalie melden").** On press, a flag is raised; the render loop reads it right after `renderPipeline.render()` and:

1. snapshots the canvas to a PNG (`canvas.toBlob` in the same task),
2. builds the JSON,
3. downloads both as `anomalie-zuerich-<YYYYMMDD-HHMMSS>.png` / `.json` (local time, same stem),
4. shows the toast `Anomalie gespeichert: <stem>` through the existing `showSpotLabel`.

The PNG is the canvas only (no HUD). The key ignores Ctrl/Meta/Alt and key repeat, like the other look keys.

**JSON fields:**

```json
{
  "kind": "zuerich-anomaly", "schema": 1, "savedAt": "2026-12-21T19:30:05+01:00",
  "position": { "x": 120.4, "z": -88.1, "y": 401.2, "E": 2683495, "N": 1247463, "lat": 47.37, "lon": 8.54 },
  "heading": { "th": 1.57, "bearingDeg": 90 },
  "camera": { "label": "Verfolgung", "position": [0, 0, 0], "direction": [0, 0, -1] },
  "look": { "time": "golden", "wet": false, "facade": "derived" },
  "tile": { "id": "0690504ff306", "pipelineVersion": "1", "built": "2026-12-07T10:18:24+00:00" },
  "build": { "gameVersion": "0.2.0", "poc": "webgpu-zuerich", "backend": "webgpu", "userAgent": "..." },
  "repro": "https://github.freaxnx01.ch/game-rhyflitzer/poc/webgpu-zuerich/?at=120.4,-88.1,1.57&time=golden"
}
```

**Repro link.** `?at=<x>,<z>,<th>` (game frame, `th` in the game's convention), optional `time=<preset>` and `wet=1`. `poseFromSearch` is pure and validates (finite numbers, known time preset); at start, `main.js` applies it with `car.setPose` and the look, after `applyLook` exists. Unknown or broken values are ignored. `at` does not collide with the patrol's `cx/cz`.

## Tooling part (in-session)

**Drop folder:** `/mnt/v/_ToNAS/rhyflitzer-feedback/` (`\\TRUENAS\video\_ToNAS\rhyflitzer-feedback`), reachable from Windows/WSL (browser downloads) and agent-dev. Processed sets move to `done/`. The maintainer points the browser's download folder there (or moves the files by hand). Nothing on the NAS is touched during enrichment.

**Extension of the `processing-test-feedback` skill** (no second skill): a section "Anomaly drop folder (game-rhyflitzer)" that:

1. lists the drop folder (`find -maxdepth 1`), pairs `<stem>.png` + `<stem>.json`, plus a `<stem>.txt` note and any video (`mp4/webm/mkv`) whose name or mtime is within 5 minutes of the stem,
2. looks at every image/video first (the skill's attachment rules),
3. dedups against open issues labelled `game:zuerich` (title/body text and, for position, the `<!-- anomaly E=… N=… -->` marker earlier runs leave in the body: within 50 m counts as the same place),
4. shows the triage table and waits for approval (the skill's existing gate),
5. on approval uploads the evidence with `gh release upload evidence <files> --clobber` (creates the pre-release once if missing: `gh release create evidence --prerelease --latest=false`),
6. comments on the matching issue or creates a new one (`needs-enrichment`, `game:zuerich`, Conventional Commits title) with images inline (`![](https://github.com/<repo>/releases/download/evidence/<file>)`), videos as links, the JSON facts as a short table, the repro link and the `## Source` section,
7. moves the processed files to `done/` and records the entry in the worklog.

## Assumptions

- **A1** [high] The key is `X`. Rejected: `K`, `G`. `grep` finds no binding in `poc/webgpu-zuerich/js/*.js` or `index.html`; the game's photo key is `X`.
- **A2** [high] Repro link is a new `?at=` parser. Rejected: reusing `?cx&cz` (patrol centre, no heading) or `__poc.setPose` (not URL-reachable). Evidence: `zuerich-patrol-route.js:29-38`, `main.js:340`.
- **A3** [med] The PNG is the canvas only, no HUD. Rejected: DOM screenshot (needs a library, forbidden by the stack). The game's `photoDataUrl` is canvas-only too.
- **A4** [med] The PoC version in the JSON is `GAME_VERSION` from `../../version.js` plus the tile `id`/`built`; the PoC has no version of its own. Rejected: adding one (a second version source is forbidden).
- **A5** [med] Drop folder `/mnt/v/_ToNAS/rhyflitzer-feedback/` with `done/`. Rejected: `~/nas-freax` (private documents). Maintainer to confirm.
- **A6** [med] Two downloads from one key press; Chrome asks once to allow multiple downloads. Rejected: one ZIP (needs a library or hand-rolled zip).
- **A7** [med] The optional note prompt is out of scope; a `<stem>.txt` next to the files is picked up by the tooling instead.
- **A8** [med] The tooling extension lives in `~/.claude/skills/processing-test-feedback/SKILL.md`; the pipeline cannot edit it, so those steps are in-session.
- **A9** [med] If the PNG snapshot of the WebGPU canvas comes out blank, the fallback is to render once more inside the same task before `toBlob`. The page test checks that the PNG is not a single colour.

## Consequences

- Every key press writes two files to the browser's download folder; there is no throttling, a double press makes two sets.
- Evidence on the public `evidence` pre-release is public; screenshots show only the game.
- `?at=` links are also useful for patrol and review shots.

## Out of scope

Free-text note prompt, video capture inside the PoC, auto-processing on a timer, Forgejo.
