# YouTube videos of game scenes (#536) — design

## Intent

Marketing for Rhyflitzer is starting (a possible mention in the Neue Fricktaler Zeitung). The maintainer wants short
YouTube videos of signature scenes — Holzbrücke, Dampflok, Hideout, Plattform Sisslerfeld — published as the Rhyflitzer
playlist in the shared games channel (decided in freaxnx01/freaxnx01.github.io#35, which also fixes the per-video rules:
credits in the description, "made for kids" set deliberately, no monetisation for Rhyflitzer, music only with a matching
licence, MP4 H.264 1080p, 60 fps where possible).

The repo already renders a camera path frame by frame into a smooth 60 fps H.264 video: `campath.js` (#900, the path
format) and `scripts/campath_video.py` (#875, the renderer; silent, HUD-free, GPU browser via `PW_CDP_ENDPOINT`).
What is missing is the **content**: the scene paths themselves, a way to render the whole set reproducibly, and the
written runbook plus de/en texts for the upload.

## Goals

- Four committed scene camera paths (`rhyflitzer-campath` v1), one per scene, each 20–40 s long.
- A scene manifest with id, path file, landmark it shows, and de/en title and description per scene.
- `scripts/scene_videos.py`: renders all scenes (or `--only <id>`) through `campath_video.py` into a directory
  **outside the repo**.
- `marketing/youtube/README.md`: the maintainer runbook — render, add music, upload rules from github.io#35, the
  description template with the credits block.
- Tests: the paths parse, are in `hochrhein`, last 20–40 s and stay near their landmark (node); every waypoint is
  above the ground (browser); the script's pure helpers (pytest).

## Non-goals

- Uploading, creating the channel or playlists, thumbnails — maintainer steps (credentials and publishing).
- Music or sound in the rendered file (added at upload, see the runbook).
- Burned-in subtitles: the scenes have no speech; titles/descriptions carry de and en instead.
- Vertical Shorts, intros/outros, editing several scenes into one film.
- Controlling the steam loco's timetable so it is guaranteed in frame.

## Anti-goals

- Raw videos committed to the repo (the issue says explicitly: not in the repo).
- A second recording system next to #875/#900.
- Any change to game behaviour.

## Approaches

1. **Committed scene paths + batch renderer on top of #875 (chosen).** Reproducible, re-renderable after every look
   change, smooth 60 fps on the slow GPU browser, no game changes.
2. In-game recording (#749, the § key) or Screenpresso by hand. Real-time, so frame drops on weak hardware and nothing
   to re-run; stays available to the maintainer, but not what this issue builds.
3. Playwright `record_video`. Real-time capture of a 2 fps renderer gives a stuttering video; rejected.

## Design

### Files

```
marketing/youtube/scenes.json                 manifest (list of scenes)
marketing/youtube/scenes/holzbruecke.json     rhyflitzer-campath v1
marketing/youtube/scenes/dampflok.json
marketing/youtube/scenes/hideout.json
marketing/youtube/scenes/plattform.json
marketing/youtube/README.md                   runbook + description template
scripts/scene_videos.py                       batch renderer
tests/scenes.test.mjs                         node: format, duration, distance to landmark
tests/test_scene_videos.py                    pytest: pure helpers of the batch script
tests/test_scene_paths.py                     browser: every waypoint above the ground
```

### Manifest

```json
{ "region": "hochrhein", "scenes": [
  { "id": "holzbruecke", "path": "scenes/holzbruecke.json", "near": "holzbruecke", "radius": 250,
    "title": { "de": "…", "en": "…" }, "description": { "de": "…", "en": "…" } } ] }
```

`near` is a key of `data/world_hochrhein.json` → `anchors.landmarks`, or `{ "x": …, "z": … }` (the hideout mouth
`[-703.7, 1423.6]`, `hideout.js:8`, is not a landmark). Every waypoint lies within `radius` metres of it (horizontal).

### Scenes (builder picks the exact waypoints)

| id | shows | near |
|---|---|---|
| holzbruecke | drive-height camera (~1.8 m over the deck) along the Holzbrücke Stein–Säckingen, then rising to see both banks | `holzbruecke` |
| dampflok | slow move along the track at Bahnhof Sisseln; the steam loco may or may not pass | `stationSisseln` |
| hideout | approach over the field to the tunnel mouth and the first metres into the tunnel | `{x:-703.7,z:1423.6}` |
| plattform | rise past the stair onto the deck of the Plattform Sisslerfeld and turn to the DSM chimney | `plattform` |

Waypoint heights are measured with `__mm.ground(x, z, y)` (`game.js:5607`) while authoring; each point is at least
1 m above the ground below it. Speed and ease use the path's `speed`/`ease` fields; duration (from `buildTrack`) is
20–40 s.

### `scripts/scene_videos.py`

- `--manifest` (default `marketing/youtube/scenes.json`), `--out-dir` (default `~/Videos/rhyflitzer`), `--only <id>`
  (repeatable), and passes `--size`, `--fps`, `--crf`, `--no-terrain` through to `campath_video.main`.
- Refuses an `--out-dir` inside the repo (exit 2, message).
- Output name per scene: `rhyflitzer-<id>-<YYYYMMDD>.mp4`.
- Renders the scenes one after another by calling `campath_video.main([...])`; stops at the first failure with its
  exit code.
- Pure helpers (`load_manifest`, `select_scenes`, `inside_repo`, `out_name`, `render_args`) unit-tested.

### Runbook (`marketing/youtube/README.md`)

German (the maintainer's language for this repo's marketing), with: prerequisites (ffmpeg, GPU browser), render
commands, a quick preview (`--size 640x360 --fps 10`), adding music in YouTube Studio (YouTube Audio Library or a
track whose licence allows it — the game's own Suno and Pixabay tracks are listed in `CREDITS.md`; the choice is the
maintainer's), the upload checklist from github.io#35, and a description template: scene text de + en, link to
https://github.freaxnx01.ch/game-rhyflitzer/, and the credits block copied from `CREDITS.md`.

## Constraints

- Buildless stack: no npm dependencies; Python script uses only what `campath_video.py` already needs.
- Changelog entry under `[Unreleased]` is not needed for players (no game change); a `docs:`/`feat(marketing):`
  commit is enough. The builder adds a CHANGELOG line only if the repo's convention requires one for tooling.
- Browser test runs in the existing pytest/Playwright setup (`tests/conftest.py`).

## Left to the builder

- Exact waypoints, speed and ease per scene, and the de/en texts.
- Whether the dampflok path catches the loco; if a low-res preview shows it does not, keep the scene as a station
  scene and say so in the PR.
