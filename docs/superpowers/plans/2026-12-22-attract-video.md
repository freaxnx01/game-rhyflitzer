# Intro film and Reels: implementation plan (#2460)

Spec: `docs/superpowers/specs/2026-12-22-attract-video-design.md`. Reuse `scripts/campath_video.py` (#875), `scripts/scene_videos.py` (#536) and
`scripts/attract_stills.py`; never build a second capture loop. Raw videos never go into the repo. No other issue's plan is a dependency; the
final render waits for #2399, #2429, #2440 to be on `main`.

**Global constraints.** Browser only on the GPU browser (`PW_CDP_ENDPOINT`, probing on `PW_CDP_ENDPOINT_FUTRO`), never SwiftShader, never print the
endpoint. **One full-world page per browser (#2458)**: one page, sequential, no parallel runs. Foreground only, never `run_in_background`. Commit and
push the branch before the first browser run. Temp files in your own `mktemp -d`, removed at the end. Run ffmpeg-heavy steps under
`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.

### Task 1: Pure helpers with tests

**Files:** `scripts/attract_video.py`, `tests/test_attract_video.py`

- [ ] Write `tests/test_attract_video.py` first (pattern: `tests/test_campath_video.py`). Cases: `parse_args` defaults (fps 60, crf 18, film 1920x1080, reel 1080x1920, format both);
  `--format` rejects other values; `--only` repeatable; `inside_repo` out-dir refused; `out_names(scene_id, day)` gives `rhyflitzer-intro-film-YYYYMMDD.mp4` and
  `rhyflitzer-intro-<id>-reel-YYYYMMDD.mp4`; `film_filter(n, durations, fade, dip)` has a `fade=t=in` and `fade=t=out:st=<d-0.6>` per part, a black `color` gap of 0.5 s between parts, n parts give n-1 gaps,
  n=1 gives none; `load_reel_manifest` returns the per-scene `fov`/`shiftX` with the default for a scene without an entry and lists those scenes for the warning; `FADE`/`DIP` equal
  `ATTRACT_TIMING.fadeOut`/`minDip` parsed from `attract.js` by regex (keeps the mirror honest).
- [ ] Run `python -m pytest tests/test_attract_video.py -q`: fails. Implement the helpers (import `campath_video` for `parse_size`, `ffmpeg_cmd`, `png_bytes`, `fail`, `MIN_FPS`; `scene_videos` for `inside_repo`, `DEFAULT_OUT_DIR`). Green.
- [ ] Commit `feat(video): attract_video pure helpers (#2460)`.

### Task 2: Game hooks `attractOrder` and `attractCapture`

**Files:** `game.js`, `tests/test_attract_video_browser.py`

- [ ] Write the browser test first (one page, endpoint via `tests/gpu_browser.py` like `tests/test_attract.py`, small viewport 640x360): `__mm.attractOrder()` is the `attractOrder(ATTRACT_SCENES)` ids with layers in the order modern, future, 1952;
  `__mm.attractCapture({ band: false, fov: 80 })` gives `camera.fov` 80 and no view offset after a tick; `attractCapture(null)` gives fov 62 and the band back; real-time play is untouched when it is never called.
- [ ] In `game.js` next to `window.__mm.attractGo` (about line 11561) add `window.__mm.attractOrder` and `window.__mm.attractCapture`; keep the options in `ATTRACT.capture` (add to the `ATTRACT` object, line 11163).
  `applyAttractBand` (line 11512): when `ATTRACT.capture` is set, apply `shiftX` (or clear) via `camera.setViewOffset` / `clearViewOffset`, set `camera.fov` and `updateProjectionMatrix`, return. `stopAttract` clears the capture state.
- [ ] Run only this test file on `PW_CDP_ENDPOINT_FUTRO`, foreground. Commit `feat(video): attract capture hooks (#2460)`.

### Task 3: Render pipeline and reel manifest

**Files:** `scripts/attract_video.py`, `marketing/youtube/attract-reels.json`

- [ ] `run(args)`: one `sync_playwright` page as in `campath_video.run` (`shots.serve`, `gpu_browser.resolve_endpoint`, `hermetic_api.route_gallery`). Boot as `attract_stills.py` does: wait `shots.READY`, then `__mm.attract().on`,
  then `__mm.stills().state` neither holding nor fading. Inject `<style>#overlay{visibility:hidden}</style>` (NOT the `hidden` attribute: `attractWanted` would stop the tour), then `__mm.stepped(true)` and `__mm.attractCapture(...)`.
- [ ] `render_scene(page, scene, args)`: warm-up pass when `scene.layer != 'modern'` (`attractGo`, tick to play, then `--warmup` seconds of discarded ticks), then `attractGo`, tick 1/fps until `phase == 'play'` (max 300 ticks, else fail naming the scene),
  grab `tick(1/fps, {grab:'png'})` while the phase is `play` or `out`, stop at the first `dip`. Pipe into ffmpeg built from `campath_video.ffmpeg_cmd` (crf 12, veryfast for film parts, crf 18, slow for reels); progress line every 30 frames as `campath_video.capture` does.
- [ ] Per format: film at `--film-size`, then `page.set_viewport_size` to `--reel-size` plus two ticks, per scene `attractCapture({band:false, fov, shiftX})` from the manifest. After the film parts exist run the `film_filter` ffmpeg once (crf 18, slow, faststart); remove `parts/` on success.
- [ ] Exit non-zero on a page error, when `__mm.attract().failed`/`skipped` holds a scene of the run, on an `--only` id the game does not know (list the known ids), and on a violated ffmpeg or `--out-dir` rule. `main()` as in `scene_videos.py`.
- [ ] Create `marketing/youtube/attract-reels.json` as `{ "default": { "fov": 80, "shiftX": 0 }, "scenes": {} }` and wire `load_reel_manifest` to it (`--reels-manifest` overrides). The script prints one warning line per tour scene missing from `scenes`.
- [ ] Commit `feat(video): attract_video render pipeline and reel manifest (#2460)`.

### Task 4: Preview run and warm-up check (Futro)

**Files:** none (verification only)

- [ ] On `PW_CDP_ENDPOINT_FUTRO`, foreground, one run only: `python scripts/attract_video.py --film-size 640x360 --reel-size 360x640 --fps 10 --only train --only duck-1952 --only cablecar-future --out-dir <mktemp -d>`. ffprobe: film length is the scene seconds plus 2 x 0.5, reels are 7 s, sizes right, 10 fps.
- [ ] Warm-up: extract frame 0 and frame 20 of the 1952 and future reels (`ffmpeg -vf select`) and look at both. Pop-in (missing layer, untextured ground) at frame 0 means: raise the `--warmup` default and say so in the README. Run `--warmup 0` once on the same scene as a control.

### Task 5: Portrait framing per scene

**Files:** `marketing/youtube/attract-reels.json`

- [ ] On the Futro browser, ONE page: for each scene in `ATTRACT_SCENES` grab three frames at 1080x1920 (scene t = 15 %, 50 %, 85 %) with the default `fov`; build one contact sheet per scene (ffmpeg `tile`) in the temp dir and look at them with Read.
  Judge: subject fully in frame, not lost in empty sky or ground, no camera inside a roof.
- [ ] Per scene set `fov` (60 to 100) and, where the subject sits off-centre, `shiftX`. Re-grab only the changed scenes. For scenes with `shots` (coupe-drift, the landmark orbits) check each shot. Record the final values in the manifest.
- [ ] Commit `feat(video): per-scene reel framing (#2460)`.

### Task 6: Docs

**Files:** `marketing/youtube/README.md`

- [ ] Add a German section "Intro-Film und Reels (#2460)": command lines (film, reels, `--only`, preview), output names and the `--out-dir` rule, the music note (silent, added at upload, Content-ID-safe picks, existing "Musik" section), and the run rules: **one full-world page per GPU browser (#2458)**,
  nobody else on the browser, probes on `PW_CDP_ENDPOINT_FUTRO`, rough cost 0.5 s per frame (today 6 840 frames per format), memory cap for ffmpeg. How new scenes join (automatically; framing entry in `attract-reels.json`).
- [ ] Commit `docs(video): intro film and reels (#2460)`.

### Task 7: Hand-off

**Files:** none (verification only)

- [ ] Run `python -m pytest tests/test_attract_video.py tests/test_campath_video.py tests/test_scene_videos.py -q` and `node --test tests/attract.test.mjs`. The PR states: the real render (1920x1080 film, 1080x1920 reels) is a maintainer step after #2399, #2429, #2440 are merged;
  the diff holds no `.mp4`.
