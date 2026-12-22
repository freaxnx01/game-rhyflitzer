# Intro: the other five loading stills clear of the load box Implementation Plan (#2326)

**Goal:** The subjects of the five other loading stills stay clear of `#loadbox` for their whole 4 s on desktop and phone.

**Design:** `docs/superpowers/specs/2026-12-22-intro-other-stills-clear-of-loadbox-design.md`. **Re-check every line reference with `grep -n` first.**

## Global constraints

- The five new pictures `assets/attract/{heli-holzbruecke,train,postauto-sisseln,ente-1952,cablecar-future}.webp` are ALREADY committed (shot on the GPU browser during enrich). Do not re-take, re-encode or replace them.
- Do not touch `plane-rhine`'s pan, `data/attract-hochrhein.json` or the live tour scenes.
- Do not fix `serve()` in the stills script; the decision is to hand-frame (spec, "The stills script").
- Run only `node --test tests/attractstills.test.mjs` (foreground). No browser suite, no Playwright, no screenshots.
- #2306/#2307 also edit the stills code and are merged; change only the five `ATTRACT_STILLS` entries named below and add the one new test. Rebase on `main` before pushing.
- CHANGELOG entry: German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, under `[Unreleased]` / `### Changed` (create the heading if absent), bold 1-3 keywords.

### Task 1: pan values for the five stills

**Files:** `attractstills.js`, `tests/attractstills.test.mjs`

1. Failing test in `tests/attractstills.test.mjs`, name `ATTRACT_STILLS_OtherFiveStills_PanKeepsTheSubjectInTheLowerThirdAndTheCentralSlice`. For each `src` of `heli-holzbruecke`, `train`, `postauto-sisseln`, `ente-1952`, `cablecar-future` (`assets/attract/<name>.webp`) find the entry and assert:
   - `Math.abs(from.x) <= 1 && Math.abs(to.x) <= 1` (the subject stays in the ~26% a portrait phone shows),
   - `from.y >= 0 && to.y >= from.y && to.y <= 2` (never drifts upward toward the box, which spans y 30% to 55% of a 720 px picture, nor far down),
   - `to.scale > from.scale` (scaling about the centre pushes a lower-third subject down, away from the box),
   - `from.scale >= 1.04 && to.scale <= 1.16`.
   Comment above it: the subjects sit at y 63-82% of the picture; the box covers y 30-55% (desktop) and 11-32% (phone). Run `node --test tests/attractstills.test.mjs`: the new test fails.
2. In `attractstills.js` change only these five entries' `from`/`to`, keeping `src`:
   - `heli-holzbruecke`: `from: { x: -1, y: 0, scale: 1.05 }, to: { x: 1, y: 1, scale: 1.13 }`
   - `train`: `from: { x: 1, y: 0, scale: 1.06 }, to: { x: -1, y: 1, scale: 1.15 }`
   - `postauto-sisseln`: `from: { x: 0, y: 0, scale: 1.05 }, to: { x: 0, y: 1, scale: 1.12 }`
   - `ente-1952`: `from: { x: 1, y: 0, scale: 1.04 }, to: { x: -1, y: 1, scale: 1.10 }`
   - `cablecar-future`: `from: { x: 0, y: 0, scale: 1.05 }, to: { x: 0, y: 1, scale: 1.10 }`
   The existing tests (scale 1 to 1.3, from differs from to, six unique sources, the plane test) must stay green unchanged.
3. Run `node --test tests/attractstills.test.mjs`: all green.

### Task 2: keep a re-run of the stills script from undoing the shots

**Files:** `scripts/attract_stills.py`

1. Read the file first. `HAND_FRAMED = {"plane-rhine"}` already filters hand-framed stills out of a default run (`--all` re-takes them).
2. Extend `HAND_FRAMED` to all six names: `plane-rhine`, `heli-holzbruecke`, `train`, `postauto-sisseln`, `ente-1952`, `cablecar-future`. Update its comment: framed by hand on the GPU browser (#2308, #2326: subject in the lower third, clear of the load box, tour scene with a raised `follow.look`, see the #2326 spec); a re-run would put the covered framing back. Update the `--all` help text and the module docstring sentence ("plane-rhine is skipped...") to say all six are skipped. Do not touch `serve()`, `grab()` or the browser launch.
3. `python3 -m py_compile scripts/attract_stills.py`: no output. Do NOT run the script.

### Task 3: changelog

**Files:** `CHANGELOG.md`

1. Under `## [Unreleased]`, `### Changed` (create the heading if absent), newest first, add (fill in the time):

   ```markdown
   - `<date time>` Beim **Laden** stecken die **Intro-Bilder** (Helikopter, Zug, Ente, Postauto, Seilbahn) nicht mehr hinter dem Ladefenster: Alle Motive sind neu aufgenommen und liegen im unteren Bilddrittel.
     - en: While **loading**, the **Intro pictures** (helicopter, train, Deux Chevaux, Postauto, cable car) are no longer hidden behind the load box: all subjects are re-shot and sit in the lower third.
   ```

2. `grep -n "Intro-Bilder" CHANGELOG.md`: the entry is under `[Unreleased]`.

### Task 4: hand-off

**Files:** none (verification only)

1. `node --test tests/attractstills.test.mjs` once more: all green. `git diff --stat main` lists only `attractstills.js`, `tests/attractstills.test.mjs`, `scripts/attract_stills.py`, `CHANGELOG.md` (assets, spec and plan are already on `main`).
2. In the PR description say: the pictures were taken on the second GPU browser (the main one dropped the page during the world boot) and the pans were checked by emulating the Ken Burns at 0, 50 and 100% on 1280x720 and 390x844 with the box drawn; `scripts/attract_stills.py` is left as is, hand-framing decided.
3. Reviewer check (manual, once): start the game on a cold cache and watch all six stills behind the load box on a desktop and a phone viewport: each subject is visible below the box for the whole 4 s.
