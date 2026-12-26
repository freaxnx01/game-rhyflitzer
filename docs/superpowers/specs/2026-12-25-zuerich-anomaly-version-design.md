# Zürich anomaly reports carry the real build version (#2660)

## Problem

All 45 records the nightly patrol sent on 2026-12-25 carry `version: "0.0.0"`. A finding cannot be tied to a build, and a
`regressed` record cannot say which version brought the bug back.

## Cause

`poc/webgpu-zuerich/version.js` is committed as the placeholder `window.GAME_VERSION = "0.0.0"`. Its header says the
release workflow (`.github/workflows/release.yml` -> agent-workflow `game-release.yml`) writes the real version from the
latest `zuerich-v*` tag **at deploy time, into the Pages artifact only**; the repo copy is never bumped.
`poc/webgpu-zuerich/tools/patrol_shots.py` (`serve()`, `QuietHandler`) serves the **checkout** (`ROOT`) over http, so the
page loads the placeholder. Both senders read it from there:

- the page's reporter: `main.js:705` `createReporter({ version: window.GAME_VERSION ?? '' })` (the shared
  `anomalyreporter.js` only forwards what it is given, it is correct);
- the runner fallback: `patrol_shots.py:436` `page.evaluate("() => window.GAME_VERSION ?? ''")`.

Pages visitors (the X key on the deployed site) already get the real version. Hochrhein is not affected: its root
`version.js` holds a real number.

## Design

The patrol runner answers `GET /poc/webgpu-zuerich/version.js` itself with the version of the latest `zuerich-v*` tag,
instead of the file in the checkout. The page, the page's reporter and the runner fallback then all see one real value, and
no workflow or page file changes (the pipeline App token cannot push workflow files).

- `latest_zuerich_version(run=subprocess.run)`: `git tag --list 'zuerich-v*'`, take the highest by version order, strip the
  prefix. Tags missing locally (a shallow CI checkout): one `git fetch --tags --quiet origin`, then list again. Returns
  `None` when there is still none or git fails; the checkout's file is then served unchanged (no crash, no invented number).
- `version_js(version)`: the text `window.GAME_VERSION = "<version>";\n`; the value is validated against
  `^\d+\.\d+\.\d+$` so a tag name never injects script.
- `QuietHandler` gets the resolved version via `serve()` and overrides only that one path.

## Not in scope

- A version suffix for untagged commits (release tags every push to main; the latest tag is the build).
- Other dev servers (`python -m http.server`): a localhost X-key report keeps `0.0.0`, which is honest for an unreleased checkout.
- Stale root `version.js` of Hochrhein.

## Assumptions

- **A1** [high] Fix in the patrol runner, not in `anomalyreporter.js`/`main.js`. Rejected: change the reporter to look up the
  version. `anomalyreporter.js:49,74` only forwards `version`; the page value is the placeholder.
- **A2** [high] Source is the git tag, not a hand-bumped `version.js`. Rejected: commit the number. `version.js:1-2` says
  never bump by hand; the release workflow owns it.
- **A3** [med] Serve an override instead of rewriting the checkout file. Rejected: write `version.js` on disk (dirties the
  tree, the CI cleanup/leak-scan steps and local runs would see a diff).

## Acceptance criteria

- [ ] A patrol run reports `version` equal to the latest `zuerich-v*` tag (without prefix) in the page's envelopes and in the runner fallback's.
- [ ] No tag found: the checkout's `version.js` is served unchanged and the run still works.
- [ ] A tag that is not `X.Y.Z` is never put into the served script.
- [ ] pytest `tests/test_patrol_shots_report.py` passes; `node --test tests/anomalyreporter.test.mjs tests/poc-zuerich-anomaly.test.mjs` unchanged and green.
