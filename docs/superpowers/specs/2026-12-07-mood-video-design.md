# Mood video from many in-game shots (#766) — design

## Intent

Marketing: one **mood video** (Stimmungsvideo) for YouTube, cut together from many short in-game shots — the combine
harvester on a field, the Holzbrücke Bad Säckingen, the view down into the valley near Gipf-Oberfrick, and a few more
signature places. It goes into the playlist „Rhyflitzer – Map Madness“; the upload runs through the maintainer's skill
`youtube-upload-de-en`, and music is added in the YouTube Studio editor (Audio Library), because the renders are silent.

The repo already renders a #900 camera path frame by frame into a smooth 60 fps H.264 file
(`scripts/campath_video.py`, #875: stepped mode, `__mm.tick(dt, { grab: 'png' })`, no HUD, no sound, GPU browser via
`PW_CDP_ENDPOINT`). What is missing: the shots themselves, a way to set the scene per shot (a parked harvester, a fixed
summer look), and the cut that joins the shots into one film.

There is no `rec.py` in the repo; the issue's "Videos aus rec.py" is read as "the repo's frame-by-frame renderer".

## Goals

- A committed **montage manifest** `marketing/youtube/mood/montage.json`: ordered shots, crossfade length, the fixed
  look (season), and de/en title and description.
- Seven committed shot paths (`rhyflitzer-campath` v1) under `marketing/youtube/mood/shots/`, each 4–8 s long.
- `scripts/mood_video.py`: renders every shot (or `--only <id>`) into a temp dir with the same stepped capture as #875,
  then joins them in manifest order with ffmpeg `xfade` crossfades into one MP4 **outside the repo**.
- `marketing/youtube/mood/README.md` (German): render, preview, music, upload via `youtube-upload-de-en`, playlist, and
  the de/en texts with the game link and the credits block.
- Tests: the manifest and shot paths are valid and stay near their place (node); the script's pure helpers (pytest);
  one capped foreground browser check that each shot's waypoints are above the ground and the harvester shot shows a
  loaded harvester.

## Non-goals

- Uploading, playlists, thumbnails, picking the music (maintainer steps: credentials and publishing).
- Sound in the file, burned-in titles or text overlays, intro/outro cards.
- A driving harvester (it stands parked with its reel turning; `harvester.js:13` `spin`).
- Time-of-day control (the game's default daylight is used).

## Anti-goals

- Rendered video committed to the repo.
- A second recording system: the per-shot capture reuses `campath_video.py`'s helpers (`frame_count`, `ffmpeg_cmd`,
  `png_bytes`, `parse_size`) and `shots.py`'s server and waits.
- Any change to game behaviour or to `scripts/campath_video.py`, and no file that #536 (`marketing/youtube/README.md`,
  `scripts/scene_videos.py`) or #758 (`marketing/youtube/postauto-suedspange.*`, `scripts/postauto_video.py`,
  `charter.js`) plans to create.

## Approaches

1. **Shot manifest + per-shot stepped render + ffmpeg `xfade` join (chosen).** Reproducible, smooth on the slow GPU
   browser, re-renderable after every look change, the cut is code.
2. Render each shot with `campath_video.py` and cut by hand in an editor. No code, but not reproducible, and
   `campath_video.py` always hides the car (`start_page` presses V), so the harvester shot is impossible.
3. Extend `campath_video.py` with scene options. Touches a file #758 builds on; rejected to keep the lanes apart.

## Design

### Files

```
marketing/youtube/mood/montage.json           manifest
marketing/youtube/mood/shots/<id>.json         one rhyflitzer-campath v1 per shot (7 files)
marketing/youtube/mood/README.md               runbook (German) + de/en texts
moodvideo.js                                   pure: validates the manifest (node and the browser test import it)
scripts/mood_video.py                          renderer + join
tests/moodvideo.test.mjs                       node: manifest + every shot path
tests/test_mood_video.py                       pytest: pure helpers of the script
tests/test_mood_shots.py                       browser: ground clearance, harvester loaded (capped, foreground)
```

### Manifest

```json
{
  "format": "rhyflitzer-montage", "version": 1, "region": "hochrhein",
  "season": "green", "crossfade": 0.8,
  "title": { "de": "…", "en": "…" }, "description": { "de": "…", "en": "…" },
  "shots": [
    { "id": "harvester", "path": "shots/harvester.json", "near": { "x": …, "z": … }, "radius": 120,
      "vehicle": "harvester", "place": { "x": …, "z": …, "th": … } },
    { "id": "holzbruecke", "path": "shots/holzbruecke.json", "near": "holzbruecke", "radius": 250 }
  ]
}
```

- `near` is a key of `data/world_hochrhein.json` → `anchors.landmarks`, or `{ x, z }`. Every waypoint lies within
  `radius` m of it (horizontal), so a shot cannot drift somewhere else when its waypoints are edited.
- `vehicle` (optional) is a vehicle table id; the shot then opens with `?vehicle=<id>` (`vehicle.js:3`), places the
  car with `__mm.place(x, z, th)` (`game.js:5692`) and keeps it **visible**. Shots without `vehicle` hide the car
  (V, as #875 does).
- `season` pins the look for every shot: the page opens with `?season=green&advent=0`. Without it a render in December
  would show winter, maybe snow (`trees.js:34`, `snow.js:17`) and the Advent tree (`game.js:1327`).
- `crossfade` 0.3–2 s; each shot must be longer than two crossfades.

### Shots (builder picks exact waypoints; total 40–60 s after the fades)

| id | shows | near |
|---|---|---|
| harvester | slow orbit at ~4 m around the parked Rhy Harvester on a cereal field near Sisseln, reel turning | `{x,z}` of the chosen field |
| holzbruecke | along the Holzbrücke Stein–Säckingen at ~6 m over the Rhine, the roof and both banks in view | `holzbruecke` |
| gipf-oberfrick | high on the slope above Gipf-Oberfrick, slow pan north down the Fricktal | `{x:1764.6,z:5094.5}` (`world.js:1232`) |
| muenster | rise over the Rhine towards the Fridolinsmünster Säckingen | `muenster` |
| dsm | low past the Sisseln field towards the DSM chimney | `dsmChimney` |
| landi | slow climb along the Landi-Turm | `landiTurm` |
| plattform | onto the deck of the Plattform Sisslerfeld, ending on the open view (closing shot) | `plattform` |

The order in the manifest is the cut order: harvester first (the issue's first example), plattform last. Waypoint
heights are measured with `__mm.ground(x, z, y)` while authoring; every waypoint is at least 2 m above the ground.
If the Gipf-Oberfrick terrain lies outside the measured terrain, the builder moves the shot to the nearest high point
inside it that still looks over the Fricktal, and says so in the PR.

### `moodvideo.js` (pure)

`parseMontage(input) → { montage } | { error }` with named errors (`json`, `format`, `version`, `shots`, `shot`,
`crossfade`, `season`), and `resolveNear(near, landmarks) → { x, z } | null`. It only checks the manifest's own shape;
the shot paths are checked with `campath.js`'s `parseCamPath` / `buildTrack`.

### `scripts/mood_video.py`

- `--manifest` (default `marketing/youtube/mood/montage.json`), `--out` (default
  `~/Videos/rhyflitzer/rhyflitzer-mood-<YYYYMMDD>.mp4`), `--only <id>` (repeatable; joins only those), `--size`,
  `--fps`, `--crf`, `--no-terrain`, `--keep-shots <dir>` (keep the per-shot files there instead of a temp dir).
- Refuses an `--out` or `--keep-shots` inside the repo (exit 2).
- One browser for the whole run; per shot: open the page with the shot's query, wait (shots.py READY/LOADED), place
  the vehicle and wait for `__mm.gltfVehicle(id).state === 'ready'` if the shot has one, else hide the car, load the
  path, stepped capture exactly like `campath_video.capture`.
- Join: one ffmpeg call with a chained `xfade=transition=fade` filter graph; offset of fade *i* =
  sum of the first *i* durations − *i* × crossfade. One shot → plain copy. Output H.264 yuv420p, `+faststart`.
- Pure helpers, unit-tested: `query_for(shot, region, season)`, `xfade_offsets(durations, fade)`,
  `xfade_filter(n, offsets, fade)`, `join_cmd(files, offsets, fade, out, crf)`, `inside_repo(path)`,
  `select_shots(shots, only)`, `default_out(now)`.
- Stops at the first failing shot with its exit code; no output file on failure.

## Constraints

- Buildless; no npm dependencies; Python uses only what `campath_video.py` already uses (Playwright, ffmpeg).
- No CHANGELOG entry: players see no change (same call as #536 and #758).
- Browser test runs in the foreground with a generous timeout, under the repo's existing pytest/Playwright setup.

## Left to the builder

- Exact field for the harvester, the waypoints, speed/ease per shot, and the de/en texts.
- Whether a shot looks bad in a low-res preview; then adjust or drop it (keep at least the three named in the issue).
