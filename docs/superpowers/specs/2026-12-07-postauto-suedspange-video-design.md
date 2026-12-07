# YouTube video: the Postauto from Sisseln along the Südspange to the Plattform (#758) — design

## Intent

Marketing: a YouTube video for the playlist "Rhyflitzer – Map Madness" in which a **Postauto** drives from **Sisseln**
along the **Südspange** to the **Plattform Sisslerfeld**, the camera riding behind it. The upload itself goes through
the maintainer's `youtube-upload-de-en` skill; this issue builds what produces the video file and the texts for it.

## What the repo says (measured)

- Line 133 stops at Sisseln (Syngenta, DSM), but **does not drive the Südspange**. On route 11533941
  (Stein-Säckingen → Frick) it only crosses the Südspange's K295 junction at (1528, 409) over ~20 m (s ≈ 4925–4947)
  and goes on north to Industriezone Rütti. Its closest approach to the Plattform anchor (304.8, 427.1) is **548 m**,
  between Syngenta and DSM. No other line comes closer (143: 548 m, 134: 826 m).
- The Südspange is road `-42001` (1528.2, 409.2) → (513.8, 498.3) plus `-42003` → (353.4, 420.3), its western end at
  the Geuerenstrasse junction, **49 m** from the Plattform (`data/world_hochrhein.json`).
- So the issue comment's open question is answered: the real line does not pass the Plattform. The video needs a
  **special run** (Sonderfahrt), which the comment already names as the fallback.
- The fleet clock is already sim-time in stepped mode (`postautoClock()` uses `simNow()`, `game.js:4840`;
  `__mm.stepped` converts a wall clock, `game.js:9060`), so a frame-by-frame render (#875) sees buses move smoothly.
- F3 follow mode (#707) is a chase camera behind a bus key (`POSTAUTO.follow`, `game.js:6103`; `startFollow`,
  `game.js:8708`).
- Buses come from `POSTAUTO.trips` × `POSTAUTO.routes` via `syncFleet` (`postauto.js:346`); `fleetRuns` is memoised
  on the `trips` array **by reference** (`postauto.js:195`), so adding a trip means assigning a new array.
- `busRoute(br, roads, graph)` (`postauto.js:76`) builds a full route (lanes, joints, signals, stops, drive line) from
  any polyline that lies on roads.

## Goals

- A committed charter file `marketing/youtube/postauto-suedspange.json`: the special run's polyline (DSM stop →
  K295 junction along line 133's real path → the whole Südspange west to its end), its two stops, the display text,
  lead and hold seconds.
- `charter.js`: pure parse/validate of the charter and the trip it becomes at a given fleet time (node-tested).
- A test-only hook `__mm.charter` in `game.js`: `start(text)` adds the special run to the running fleet,
  `follow()` puts the F3 chase cam on it, `state()` reports where it is.
- `scripts/postauto_video.py`: renders the run frame by frame (stepped, like #875) into a silent 1080p60 H.264 MP4
  **outside the repo**, from the bus's departure until a few seconds after it stops at the Plattform.
- `marketing/youtube/postauto-suedspange.md`: German runbook (render, preview, music, upload via
  `youtube-upload-de-en` into "Rhyflitzer – Map Madness") and the de/en title and description.

## Non-goals

- Uploading, thumbnails, music in the file — maintainer steps (credentials and publishing).
- A permanent new bus line, a timetable change, or anything visible in normal play.
- A stop pole at the Plattform end.
- A cinematic camera (orbits, cuts); the existing chase cam is the camera.

## Anti-goals

- Any change to normal game behaviour (the hook is inert unless called).
- Raw video committed to the repo.
- A second recording pipeline next to #875 — the new script reuses `campath_video.py`'s helpers.

## Approaches

1. **Charter run via a test hook + stepped render with the follow cam (chosen).** Shows exactly what the issue asks
   (a Postauto on the Südspange to the Plattform), reproducible, smooth 60 fps on the slow GPU browser, no change to
   normal play.
2. **Real line 133 + a separate camera flight along the Südspange.** Honest to the timetable, but the Postauto is
   only on screen for the first ~900 m and never on the Südspange — not the video the issue describes.
3. **In-game § recorder or Screenpresso while following a real bus.** Real-time capture stutters on weak hardware,
   nothing to re-run, and the real bus never reaches the Plattform anyway.

## Design

### Charter file

```json
{
  "format": "rhyflitzer-charter", "version": 1, "region": "hochrhein",
  "route": { "id": "charter-suedspange", "line": "133",
             "pts": [[935.8, -141.0], "…", [353.4, 420.3]],
             "stops": [ { "uic": "8572418", "name": "DSM", "s": 0, "x": 935.8, "z": -136.0, "rot": 0 },
                        { "uic": "charter-plattform", "name": "Plattform Sisslerfeld", "s": <len>, "x": 353.4, "z": 420.3, "rot": 0 } ] },
  "trip": { "line": "133", "to": "Plattform Sisslerfeld" },
  "lead": 3, "hold": 6
}
```

The polyline is generated once from `data/world_hochrhein.json` (route 11533941's points with 3990 ≤ s ≤ 4936, then
the Südspange roads' points, near-duplicates < 0.5 m dropped): 54 points, ~2361 m. `stops[1].s` is the polyline
length.

### `charter.js` (pure)

- `parseCharter(json)` → `{ ok: true, charter }` or `{ ok: false, error }`: format/version, region string, ≥ 2 points
  of finite numbers, exactly two stops with `s` ascending inside `[0, len]`, `lead`/`hold` ≥ 0, non-empty trip texts.
- `polylineLength(pts)`.
- `charterTrip(charter, now, cfg = PA)` → an MMT1-shaped trip `{ line, route, to, fromOutside: false, toOutside:
  false, calls: [[uic0, dep, dep], [uic1, arr, arr]] }` with `dep = now + lead` and `arr = dep + ceil(len /
  CHARTER_SPEED)` (`CHARTER_SPEED = 8` m/s, a generous bound so the window never closes before the bus arrives;
  the bus itself drives kinematically).

### `__mm.charter` (game.js, test-only)

- `start(text)`: parse; refuse when the timetable is not ready, in 1952 (`ERA.on`, no buses), or below ground. Build
  the route with `busRoute(br, ROADS, autoGraph())`, `POSTAUTO.routes.set(id, route)`,
  `POSTAUTO.trips = [...POSTAUTO.trips, trip]` (a new array — `fleetRuns` memo), `POSTAUTO.forceSync = true`.
  Returns `{ ok, key, len, hold }`. A second `start` replaces the previous charter trip.
- `follow()`: `startFollow(key)`; returns whether follow mode is on.
- `state()`: `{ key, present, phase, k, s, len, arrived, model: gltfState('bus'), follow }`; `arrived` is true once
  the bus stands at the last call (`k === 1 && phase === 'stand'`) or `s ≥ len - 1`.

### `scripts/postauto_video.py`

- Args: `--charter` (default `marketing/youtube/postauto-suedspange.json`), `--out` (default
  `~/Videos/rhyflitzer/rhyflitzer-postauto-suedspange-<YYYYMMDD>.mp4`), `--fps 60`, `--crf 18`,
  `--size 1920x1080`, `--no-terrain`, `--patime 10:00`, `--max-secs 600`. Refuses an `--out` inside the repo.
- Flow: open `index.html?region=<charter region>&patime=<HH:MM>`, start cruise and wait like `campath_video.start_page`,
  hide the car (V), `__mm.stepped(true)`, wait for `__mm.postauto().ready`, `__mm.charter.start(text)`, tick without
  grabbing until the bus is present and the bus model is `ready`, `follow()`, then tick+grab at `1/fps` into ffmpeg
  until `arrived`, then `hold × fps` more frames. More than `max-secs` of video without arriving → exit 1, no file.
- Reuses `campath_video`'s `parse_size`, `ffmpeg_cmd`, `png_bytes`, `fail`, and `shots`/`gpu_browser`/`hermetic_api`
  exactly as `campath_video.run` does.

### Runbook (`marketing/youtube/postauto-suedspange.md`, German)

Render command and a quick preview (`--size 640x360 --fps 10`), adding music in YouTube Studio (YouTube Audio Library
or a track whose licence allows it; the game's own tracks are in `CREDITS.md`), upload with the `youtube-upload-de-en`
skill into "Rhyflitzer – Map Madness", title and description in de and en (mentioning that it is a **Sonderfahrt** —
line 133 does not really serve the Südspange), the game link https://github.freaxnx01.ch/game-rhyflitzer/ and the
credits block from `CREDITS.md`.

## Constraints

- Buildless: no npm dependencies; Python uses only what `campath_video.py` already needs.
- No CHANGELOG entry (nothing changes for players).
- Browser tests run in the foreground under a memory cap, one test file at a time.
- The new files avoid `marketing/youtube/README.md` and `scripts/scene_videos.py`, which #536 (open) will create.

## Left to the builder

- The exact de/en wording of title and description.
- Whether the fleet time 10:00 shows a pleasant amount of other traffic; any daytime value is fine.
