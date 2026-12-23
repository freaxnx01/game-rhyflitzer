# Render the Intro film faster (#2579) -- design

## Intent

`scripts/attract_video.py` needs about an hour for the 3:01 min film (about 10,850 frames, 0.3-0.5 s each) and about as
long again for the reels. Goal: the film in well under 30 min, i.e. under about 0.166 s per frame **including** warm-ups
and the final assembly, with the same frame-stepped, smooth 60 fps result.

## What happens per frame today

`capture_scene` runs strictly one step after the other:

1. `__mm.tick(dt, { grab: 'png' })` simulates, renders and calls `toDataURL('image/png')` (`game.js`, `window.__mm.tick`).
2. The base64 PNG (2-4 MB before base64) travels over CDP to the machine running the script.
3. Python decodes it and writes it into ffmpeg's stdin; ffmpeg decodes the PNG and encodes H.264.

After all scenes, `assemble_film` encodes every frame a second time at `-preset slow`. The issue does not list that step.

**Not measured.** Enrichment ran on a host without a GPU browser, Playwright or ffmpeg, so the share of each step is still
unknown. The change therefore ships the measurement together with the one fix that shrinks two steps at once.

## Goals

- Grab JPEG instead of PNG by default in `attract_video.py`, for film and reels; `--grab png` keeps today's path.
- Print where the time goes, per scene and for the whole run: placement, render, grab, transfer, ffmpeg, assembly.
- Same colours and black level as the PNG path, for plain scenes and for the black-and-white 1952 scene.

## Non-goals

- No change to `game.js`, to the frame stepping, the CRF values, the presets or the default 60 fps.
- No change to what `campath_video.py` and `scene_videos.py` produce: they stay on PNG.
- No infrastructure change to the GPU browser host.

## Approaches

| Approach | For | Against |
|---|---|---|
| **JPEG grab + timings (chosen)** | cuts the in-page encode and the transfer, small change, no new infrastructure | gain unknown until the first run |
| ffmpeg next to the browser | no frame crosses the network | needs software and access on the GPU host, outside this repo; JPEG already removes most of the volume |
| Scenes in parallel on two GPU browsers | up to about half the time | takes both shared browsers, so every other session waits (#2458); needs separate processes, because a second connect in one process joins the browser it already holds (`tests/gpu_browser.py`, `_pass_targets`); the second GPU is slower |
| Encoding in the page (WebCodecs) | only H.264 crosses the network | `VideoEncoder` needs a secure context, the page is served over plain HTTP on the LAN |

If the timings show that render time dominates, JPEG cannot reach the goal and the parallel variant is the next step, in its
own issue.

## Design

- **Quality:** JPEG at 0.95, the value the game's own `tick` hook uses.
- **Input side:** `campath_video.ffmpeg_cmd` gets `grab="png"` as a default argument. For `jpeg` the input codec is `mjpeg`.
  `campath_video.image_bytes(data_url, grab)` decodes either type; `png_bytes` stays as it is for its callers.
- **Colour range:** Chrome's JPEGs are full-range YUV, the PNG path delivers RGB that ffmpeg converts to limited range.
  The JPEG path converts explicitly (`scale=in_range=full:out_range=limited`), also in front of the mono filter. Without it
  the film could come out with lifted or crushed blacks.
- **Timings:** the page function calls `tick(dt)` without a grab, reads one pixel back to wait for the GPU, then calls
  `toDataURL`, all in one task, because the canvas has no `preserveDrawingBuffer`. It returns the milliseconds for render and
  grab. Python derives transfer as round trip minus those two, and times the ffmpeg write itself.
- **Output:** one line per scene and one for the run, e.g.
  `train: 600 frames, 0.150 s/frame | place 4.0 s | render 60.0 s | grab 12.0 s | transfer 9.0 s | ffmpeg 5.0 s`.
  The film's assembly time is printed separately.

## Verification

The pipeline has no GPU browser, so it proves the pure parts (argv, decoding, timing arithmetic with a fake page) in
pytest. Speed and colours are a maintainer check on the GPU browser after the merge; commands are in the plan.
