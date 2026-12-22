# Intro: first loading still clear of the load box Implementation Plan (#2308)

**Goal:** The first loading still keeps the Super Cub clear of `#loadbox` for its whole 4 s on desktop and phone.

**Design:** `docs/superpowers/specs/2026-12-19-intro-first-still-clear-of-loadbox-design.md`. **Re-check every line reference with `grep -n` first.**

## Global constraints

- The new picture `assets/attract/plane-rhine.webp` is ALREADY committed (taken on the GPU browser during enrich). Do not re-take, re-encode or replace it.
- Do not touch the other five stills; their findings are in the spec only.
- Do not touch `data/attract-hochrhein.json` or the live tour scenes.
- Run only `node --test tests/attractstills.test.mjs` (foreground). No browser suite, no Playwright, no screenshots.
- #2306 and #2307 also edit the stills code. Change only the `plane-rhine` entry of `ATTRACT_STILLS` and the one new test; rebase on `main` before pushing.
- CHANGELOG entry: German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, under `[Unreleased]` / `### Changed` (create the heading if absent), bold 1-3 keywords.

### Task 1: pan values for the plane still

**Files:** `attractstills.js`, `tests/attractstills.test.mjs`

1. Failing test in `tests/attractstills.test.mjs`, name `ATTRACT_STILLS_PlaneRhine_PanKeepsThePlaneInTheLowerThirdAndTheCentralSlice`. Find the entry with `src` `assets/attract/plane-rhine.webp` and assert:
   - `from.x === 0 && to.x === 0` (the plane stays in the central ~26% a portrait phone shows),
   - `to.y >= from.y` (the pan never drifts upward, toward the load box, which spans y 30% to 55% of a 720 px picture),
   - `to.scale > from.scale` (scaling about the centre pushes a lower-third subject down, away from the box),
   - `from.scale >= 1.04 && to.scale <= 1.16`.
   Add a comment above it: the plane is at x 42-59%, y 73-82% of the picture; the load box covers y 30-55% (desktop) and 11-32% (phone). Run `node --test tests/attractstills.test.mjs`: the new test fails.
2. In `attractstills.js` change only the `plane-rhine.webp` entry to `from: { x: 0, y: 0, scale: 1.06 }, to: { x: 0, y: 1, scale: 1.14 }`. The existing test `ATTRACT_STILLS_SixPicturesOfTheSpec_WebpSourcesAndAKenBurnsMove` (scale 1 to 1.3, from differs from to, six unique sources) must stay green unchanged.
3. Run `node --test tests/attractstills.test.mjs`: all green.

### Task 2: keep a re-run of the stills script from undoing the shot

**Files:** `scripts/attract_stills.py`

1. Read the file first. `SHOTS` lists six `(name, scene, seconds)` tuples; `main()` grabs every one and converts every PNG to webp, so a re-run overwrites `plane-rhine.webp` with a centred plane again.
2. Add a constant `HAND_FRAMED = {"plane-rhine"}` with a comment: framed by hand on the GPU browser (#2308: plane in the lower third, clear of the load box), the tour scene cannot frame it off-centre. Add the flag `--all` (`help`: "also re-take the hand-framed stills, which puts the centred plane back"). Without it, `main()` filters `SHOTS` (grabbing and converting) down to the names not in `HAND_FRAMED`; the final size total still sums all `*.webp` in `OUT`. Keep the change to these lines; do not touch `serve()` or the browser launch.
3. Add one sentence to the module docstring: `plane-rhine` is skipped unless `--all` is given, see the constant.
4. `python3 -m py_compile scripts/attract_stills.py`: no output. Do NOT run the script (it needs the GPU browser and re-takes pictures).

### Task 3: changelog

**Files:** `CHANGELOG.md`

1. Under `## [Unreleased]`, `### Changed` (create the heading if absent), newest first, add (fill in the time from `TZ=Europe/Zurich date '+%F %H:%M'`):

   ```markdown
   - `<date time>` Beim **Laden** ist das erste **Intro-Bild** neu: Das **Flugzeug** fliegt vor der Holzbrücke und der Altstadt von Bad Säckingen und steckt nicht mehr hinter dem Ladefenster.
     - en: While **loading**, the first **Intro picture** is new: the **plane** flies past the Holzbrücke and the old town of Bad Säckingen and is no longer hidden behind the load box.
   ```

2. `grep -n "Intro-Bild" CHANGELOG.md`: the entry is under `[Unreleased]`.

### Task 4: hand-off

**Files:** none (verification only)

1. `node --test tests/attractstills.test.mjs` once more: all green. `git diff --stat main` lists only `attractstills.js`, `tests/attractstills.test.mjs`, `scripts/attract_stills.py`, `CHANGELOG.md` (the asset, spec and plan are already on `main`).
2. In the PR description say: the picture was taken on the GPU browser during enrich and checked in the real DOM at 1280x720 and 390x844 (Ken Burns at 0, 50 and 100%); the other five stills are listed as findings in the spec (the Heli one is covered on desktop) and are not part of this PR; `scripts/attract_stills.py` binds `127.0.0.1` and so cannot reach a remote GPU browser (separate issue, not fixed here).
3. Reviewer check (manual, once): start the game on a cold cache and watch the first still behind the load box on a desktop and a phone viewport: the plane is visible below the box for the whole 4 s.
