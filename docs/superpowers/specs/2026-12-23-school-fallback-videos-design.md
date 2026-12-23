# Fallback videos for the class visit (#2554): design

Visit: Schule Sisseln Dorf, 4th grade, target 2027-01-12 (#1178). Approved by self-review (`/enrich --quick --headless`).

## Intent

If neither the notebook nor the tablet can show the game that day, the lesson runs on local MP4 files. Every live part has one.
One command renders all six, so the maintainer can render again after a late game change.

**Goals:** six videos, German, 1920x1080 H.264, 20-60 s, rendered on the GPU browser, checked automatically, named in lesson order.
**Non-goals:** the offline copy of the game (fallback stage 2), sound, a player page, uploads, Barrel Blast.
**Anti-goal:** a video file in the repo.

## Who does what

A pipeline runner has no GPU browser and cannot film. The PR delivers the script, the shot list, the camera paths, the tests and a README.
The maintainer renders, watches and copies the files after the merge.

## Approaches

1. **One new script with its own shot list, reusing the capture helpers (chosen).** `campath_video.py` grabs only the canvas and
   runs in English; the info computer, the touch controls and the menu are HTML. The new script adds a full-page grab and timed events.
2. Extend `scene_videos.py` and its YouTube manifest. Rejected: `tests/scenes.test.mjs` pins those four scenes, and they have other
   rules (20-40 s, English texts).
3. Record by hand with the in-game recorder or an iPad screen recording. Rejected: not repeatable, and the issue asks for the GPU browser.

## The six videos

| File | Source | Grab | What happens | Length |
|---|---|---|---|---|
| `1-dorf.mp4` | camera path | canvas | From the Hauptstrasse up the Schulhausstrasse, between Gemeindehaus and chapel, then a rise over the school grounds | 46.6 s |
| `2-dreiecke.mp4` | camera path | canvas | Slow arc round the Fridolinskapelle to the Schulhaus; wireframe on at 8 s, off at 17 s, on at 23 s, off at 32 s | 37.5 s |
| `3-karte-welt.mp4` | camera path | page | An OpenStreetMap map of the school area lies exactly over the game seen from above, fades out from 9 s to 13 s, then the camera tilts down | 31.5 s |
| `4-infotafel.mp4` | camera path | page | West info board: municipal page, SisselnOS opens, "Klasse 4 war hier" is typed and sent, close-up of the board | 29 s |
| `5-fahren.mp4` | touch drive | page | Tablet view with the touch controls; two finger dots drive from the village entrance to the school | 30-60 s |
| `6-menue.mp4` | menu | page | Four-tile menu over the intro, then "Losfahren" and the first seconds of the drive | 28 s |

## Parts

- `marketing/school/videos.json`: the shot list. `marketing/school/paths/*.json`: four `rhyflitzer-campath` v1 files.
- `marketing/school/mapoverlay.js`: draws the map from `data/world_hochrhein.json` through the same camera as the game's first frame.
  It carries "© OpenStreetMap-Mitwirkende". No map tiles are fetched.
- `scripts/school_videos.py`: renders, then checks each file with `ffprobe`.
- `marketing/school/README.md`: German, how to render, check and copy.

## Rules

- One page at a time on the GPU browser (#2458); each video opens and closes its own context.
- The page runs in stepped mode, so a slow render is still smooth. Default 30 fps.
- The date must not change the picture: `season=green&advent=0`. `gfx=full`, also for the tablet view.
- The info board turns its page every 6 s, so the text is sent again at 18 s and 23.5 s to stay up.
- The touch controls dim after 4 s of real time; the capture switches the dimming off.
- A failed video does not stop the others; the exit code is then 1.
- The default folder is `~/Videos/rhyflitzer/schule`; a folder inside the repo is refused.

## Checked during enrichment

The four paths were run through `campath.js` against the measured terrain and the OSM building rings: at least 5.3 m over the
ground on `dorf`, no building closer than 2.5 m below its roof line. Nothing was rendered: how the pictures look is open.

## Open for the maintainer

The issue asks for a drive "für die drei Aufträge", but the three tasks are not written down in the repo or in #1178. Video 5 is one
general drive to the school until they are named. Its route is a list of points in `videos.json`.
