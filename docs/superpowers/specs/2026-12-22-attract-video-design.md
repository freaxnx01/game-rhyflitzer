# Intro scenes as one YouTube film and one vertical Reel per scene (#2460)

## Goal

`scripts/attract_video.py` renders the attract tour ("Intro") into silent marketing video, outside the repo:

1. **One film** of every scene in tour order, 1920x1080, 60 fps, with the tour's dips to black between the scenes.
2. **One Reel per scene**, rendered natively at 1080x1920, 60 fps (not cropped from the film).

The script works for **any scene list**: it asks the running game for the tour order, so scenes appended later
(#2399, #2429, #2440 and everything after) are rendered without a script change. The script can be built before those scenes land;
the real render waits for them.

## Assumptions

- **A1** [confirmed] Approach: "Issue + enrichen": enrich now, dispatch via the pipeline; render when the new scenes (#2399, #2429, #2440) are in.
- **A2** [confirmed] Reel format: "Hochformat neu rendern": reels are rendered natively in 1080x1920, not cropped from 16:9.
- **A3** [high] No second recording system: the capture loop is `campath_video.py`'s (`__mm.stepped`, `__mm.tick(dt, {grab:'png'})`,
  PNG pipe into ffmpeg; `scripts/campath_video.py:42-56,160-182`), the output-dir rule is `scene_videos.py`'s (`inside_repo`, default
  `~/Videos/rhyflitzer`, `scripts/scene_videos.py:28,47`), the tour is forced like `attract_stills.py` does (`__mm.attractGo`,
  `scripts/attract_stills.py:58-72`). `attract_video.py` imports these, it does not copy them.
- **A4** [high] The tour needs the menu: `attractWanted()` requires `#overlay` not `hidden` (`game.js:11185-11189`). "Hide the menu" is therefore
  CSS (`#overlay{visibility:hidden}`), never the `hidden` attribute. The canvas grab never contains the DOM anyway (`game.js:11867-11873`).
- **A5** [high] The dips to black are a DOM overlay (`#attractdip`, CSS opacity, `index.html:284-285`), so they are **not** in a canvas grab.
  The film adds them in ffmpeg: a 0.6 s fade-in at each scene start, a 0.6 s fade-out at its end (`ATTRACT_TIMING.fadeOut`, `attract.js:31`)
  and 0.5 s of black between scenes (`ATTRACT_TIMING.minDip`). The values are mirrored in the script and a test pins them to `attract.js`.
- **A6** [high] The scene list and order come from the game, not from a copy: a new read-only hook `__mm.attractOrder()` returns
  `ATTRACT.state.order` (`attractOrder`, `attract.js:42-44`), i.e. modern scenes, then future, then 1952 -- the order the tour plays.
- **A7** [high] Scene length is driven by the tour state, not by `seconds`: after `attractGo` the script ticks 1/60 s until `phase === 'play'`,
  grabs while the phase is `play` or `out`, and stops at the first `dip`. Shots, hooks and any future scene field keep working
  (`attractStep`, `attract.js:96-123`).
- **A8** [high] The menu band shifts the camera centre (`applyAttractBand`, `game.js:11512-11522`) to sit between logo and button bar. A video has
  no menu, so a new capture mode (`__mm.attractCapture({ band: false, ... })`) clears the view offset and keeps it clear.
- **A9** [med] Portrait framing: the camera's `fov` is the **vertical** one (62, `game.js:3417`), so a 9:16 canvas at 62 would show only 40 % of the
  film's width and the coupe, heli or Venom would leave the frame. Capture mode therefore sets a larger vertical `fov` (default 80, about 51 deg
  horizontal) and an optional per-scene `fov` and `shiftX` (fraction of the width, via `setViewOffset`) from `marketing/youtube/attract-reels.json`.
  The default 80 is provisional: implementation Task 5 fixes the real values per scene from rendered frames. No code path depends on the number.
- **A10** [med] The film has **no title or end card**: the music and the title go in at upload (`marketing/youtube/README.md`, youtube-upload-de-en),
  the tour already fades from and to black, and a card would need a font and a design the issue does not ask for. Easy to add later in the editor.
- **A11** [med] Layer warm-up: 1952 and future scenes switch the world layer in `placeAttractScene` (`game.js:11389-11409`) and first draw it in the
  0.5 s dip. For every scene whose layer is not `modern` the script first plays the scene once as a **discarded warm-up** (default 2 s, `--warmup`),
  then `attractGo`s it again for the real capture. Future scenes (a new layer or a heavy model) are covered by the same rule, because it keys on
  "not modern", not on a list. Task 4 checks frame 0 of each non-modern scene against frame 60 for pop-in.
- **A12** [med] The Reels get **no fades**: they start on the scene's first pose and end on its last frame, so they loop cleanly and open on content.
- **A13** [med] One page, two formats: the script boots the world **once**, renders the film, switches `set_viewport_size` to 1080x1920 and renders
  the reels. The GPU browser runs out of memory with more than one full-world page (#2458); two contexts would double it. A run is strictly sequential.
- **A14** [med] Intermediate clips are H.264 crf 12 (`veryfast`) in `<out-dir>/parts/`; only the film is re-encoded once at crf 18 `slow`
  (final). Reels are encoded once, directly at crf 18. Rejected: lossless intermediates (PNG of 8 000 frames is tens of GB).
- **A15** [med] Output: `~/Videos/rhyflitzer/attract/rhyflitzer-intro-film-<YYYYMMDD>.mp4` and `rhyflitzer-intro-<id>-reel-<YYYYMMDD>.mp4`. The script
  refuses an `--out-dir` inside the repo, as `scene_videos.py` does (#536).
- **A16** [high] No CHANGELOG entry: entries are written for the person playing the game (browser-game overlay) and a render script is not player-facing.
- **A17** [high] The 9:16 framing check is part of the implementation, not of this enrichment (maintainer, task text): Task 5 renders still frames
  of every scene in 1080x1920 and fixes `attract-reels.json`.

## Design

### Game hooks (`game.js`, additions only)

- `__mm.attractOrder()` -> `[{ id, layer, seconds }]` in play order, `[]` when the tour is off.
- `__mm.attractCapture(opts | null)`: `opts = { band: false, fov?, shiftX? }`. While set, `applyAttractBand` clears the view offset (or applies `shiftX`) instead
  of fitting the menu band, and `camera.fov` is `opts.fov`. `null` restores 62 and the band. Real-time play is unchanged when it is never called.

### Script `scripts/attract_video.py`

```text
python scripts/attract_video.py                          # film + all reels
python scripts/attract_video.py --format film            # film only
python scripts/attract_video.py --only train --only duck-1952 --format reels
python scripts/attract_video.py --film-size 640x360 --reel-size 360x640 --fps 10   # preview
```

Flow: connect (`PW_CDP_ENDPOINT` via `gpu_browser`), serve the repo, open the game, wait for the world and `__mm.attract().on`, wait until the loading still
is gone (`__mm.stills().state`), hide `#overlay`, `__mm.stepped(true)`, `attractCapture`. Per scene: warm-up pass if needed, `attractGo`, tick to `play`, capture
frames into ffmpeg, clip to `parts/`. The film is assembled with one ffmpeg `filter_complex` (fade in/out per part, a black gap between parts).
Page errors and `__mm.attract().failed` / `skipped` entries abort the run non-zero: a skipped scene must not silently vanish from the film.
Pure helpers (argument parsing, output names, `film_filter`, manifest loading, timing constants) are unit-tested without a browser.

### Run instructions (goes into `marketing/youtube/README.md`)

- **One full-world page per GPU browser** (#2458: the main browser was OOM-killed when several agents loaded the world in parallel). Check
  `gpu-resources`, let nobody else use the browser during a render, never start two renders. Dry runs and framing probes use `PW_CDP_ENDPOINT_FUTRO`.
- Rough cost: one frame about 0.5 s on the main GPU browser; today's 14 scenes are 114 s = 6 840 frames per format, about 2 h for film plus reels.
  `--only` and `--format` split it.
- ffmpeg under `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0` on agent-dev.

## Consequences

- The tour list is the film's table of contents: a scene added to `ATTRACT_SCENES` shows up in the next render automatically, at the default reel `fov` until
  `attract-reels.json` has an entry for it (the script prints a warning naming the scene).
- A film is `sum(scene seconds) + (n-1) * 0.5 s` long: 14 scenes about 2 min.
- Intermediate clips need disk space (a few MB per scene second at crf 12, 1080p); `--keep-parts` is off by default and the parts directory is removed after a successful film.
