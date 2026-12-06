# Cruise track in the style of melancholic Italian indie-pop (#1428)

Status: self-approved (headless enrich, no human in the loop).

## Why

The maintainer wants one more instrumental on **Rhyflitzer FM Cruise** in the style of ARIETE's "18 anni".
It is an **own track in the style**, not a cover: the Suno prompt describes instruments, tempo and mood only,
never the melody or lyrics of the model (`docs/radio-suno-tracks.md`, intro). A result that is recognisably the
original is discarded and regenerated.

## Prerequisite (manual, not an agent step)

The maintainer generates the track in Suno (Custom, Instrumental on, style prompt and section tags from the issue,
length 120-180 s, `duration_strict: false`) once the Suno download credits are back, picks a variant that has **no
vocals**, and puts the MP3 into the repo at `assets/music/<id>.mp3`. The agent never calls Suno. Without that file the
implementation must stop and say so; it must not add a placeholder.

## Goals

- One new `cruise` entry in `TRACKS` that plays on FM Cruise and FM Mix.
- Licence file, credits, docs and changelog written the way the other Suno tracks are.

## Non-goals

- No generation, no Suno API use, no re-encoding of the delivered file.
- No change to the About credits in `index.html` or `strings.js`: Suno tracks are not listed there, only in `CREDITS.md`.
- The second Todo item in `docs/radio-suno-tracks.md` ("Body" style) is another track and stays untouched.

## Design

- `radio.js` `TRACKS`: append `{ id, title, artist: 'freaxnx01', src: 'assets/music/<id>.mp3', mood: 'cruise', gainDb }`.
  `FM.cruise` and `FM.mix` derive from `mood` and index, so nothing else changes.
- `gainDb` from `ffmpeg -af volumedetect`: the reference level is about -16 dB mean volume.
- `assets/music/<id>.LICENSE.md` modelled on `open-road.LICENSE.md`: Suno song id from the ID3 comment, date, note
  "style prompt only, no melody, lyric or sample of an existing song".
- `tests/radio.test.mjs`: add the id to the all-tracks list and to the cruise list; bump the count word in the test name.
- `radio.js` header comment: bump the count word and append the measured level.
- `CREDITS.md`: one Suno line. `docs/radio-suno-tracks.md`: one table row plus the style prompt block.
- `CHANGELOG.md` `[Unreleased]` / `Added`: one timestamped entry for the player.

## Assumptions

- **A1** [confirmed] Own track, not a cover. Answer: "Eigener Track im Stil": a new Suno instrumental in the style of
  ARIETE (melancholic Italian indie-pop, guitar, soft synths), style prompt only, own melody, like the existing radio
  tracks. Goes on FM Cruise.
- **A2** [confirmed] Manual prerequisite. Answer: generation and download are done by the maintainer once Suno download
  credits are back; the implementation starts from an uploaded MP3. The agent part is wiring the file in.
- **A3** [high] `mood: 'cruise'`, appended at the end of `TRACKS`. `radio.js:18-36` is a flat array, `radio.js:40-44`
  derives each station from `mood` and the index.
- **A4** [med] `id` is the stem of the delivered file, `title` is its ID3 title, `artist` is `freaxnx01`. If the file has no
  usable title, fall back to `bittersweet-cruise` / "Bittersweet Cruise". Rejected: fixing a name now, because Suno titles
  vary (Hurricane Bloom's was "Untitled", `docs/radio-suno-tracks.md` table).
- **A5** [high] No `strings.js` or `index.html` change. A grep for "suno" in both finds nothing; PR#1411 touched them only
  for Pixabay credits.
- **A6** [med] `gainDb`: if the mean volume is -14 to -20 dB, use 0 (Open Road is -18.2 dB at 0, `radio.js:30`); louder than
  -14 dB, use `round(-16 - mean)` (Cool Rider, -10.1 dB, got -6, `radio.js:19`); quieter than -20 dB, use 0 and record it.
  Rejected: positive gain, which risks clipping on a track whose peak is already near -4 dB.
- **A7** [med] The agent cannot listen, so "no vocals" is the maintainer's check at variant selection (the lesson of
  PR#1411). The agent verifies `lyrics-eng=[Instrumental]` and the Suno id in the ID3 tags and stops if either is missing.
- **A8** [med] PR#1411 (open at spec time) edits the same lines: the count word in `radio.js:15`, the track and cruise lists
  in `tests/radio.test.mjs:15-18,176`, `CREDITS.md`, `CHANGELOG.md`. The plan therefore bumps whatever count word it finds
  by one instead of naming a number, and the implementation should start after PR#1411 is merged, or rebase onto it.
- **A9** [high] No new test file. The existing `TRACKS` test already asserts that the MP3 and its `.LICENSE.md` exist
  (`tests/radio.test.mjs:20-23`), which covers the wiring.
- **A10** [med] Changelog entry in English, under `### Added`, time from `TZ=Europe/Zurich date '+%F %H:%M'`, keywords bold.
- **A11** [high] The style prompt and tag block go into the docs verbatim from the issue.

## Consequences

- FM Cruise gains one track; shuffle odds per Cruise track drop slightly, FM Mix gains one.
- The repo grows by the MP3 (Open Road is 3:38 at about 186 kbps, roughly 5 MB).
- Until the MP3 exists the issue is not implementable; dispatch only after the upload.
