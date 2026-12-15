# Tour station hints stay as long as their text needs (#2109)

## Intent

In „Sisslerfeld morgen" a station's text (`#tuthint`) shows for a fixed 10 s (`FUTURE_TOUR.hintS`, `future.js:5`). The
Südspange and Bachem texts (107 / 113 characters EN) fit; the Sisseln bridge text (236 EN / 240 DE) does not, so it
vanishes before it can be read. The time should follow the text length.

## Today

- `future.js:5`: `FUTURE_TOUR = { cpRadius: 8, hintS: 10 }`.
- `game.js:7158` (`arriveAtStation`): `TOUR_RUN.hintIn = FUTURE_TOUR.hintS`; `game.js:7146` counts it down in sim time;
  `tourLegHint` (`future.js:44`) shows the station's hint while `hintIn > 0`, then `tourDriveTo`.
- Lengths today (characters, EN / DE): Südspange 107 / 110, Bachem 113 / 113, Sisseln 236 / 240, cable car 71 / 73
  (the cable-car hint is not timed: `stepTourRide` keeps it until boarding).

## Goals

- The time a hint shows is computed from its text: `seconds = clamp(hintPadS + length / hintCps, hintMinS, hintMaxS)`
  with `hintCps = 15`, `hintPadS = 2`, `hintMinS = 8`, `hintMaxS = 30`.
- Resulting times: Südspange 9.1 s (EN) / 9.3 s (DE), Bachem 9.5 s, Sisseln 17.7 s (EN) / 18.0 s (DE).
- The length is taken from the text actually shown (current language, keys already substituted), measured once on arrival.

## Non-goals

- No change to which text shows or to the drive-to line; no fade; no skip key.
- No change to the cable-car hint (untimed) or to the end-of-tour pause (`TUT.endS`), see Consequences.

## Approaches

1. **Pure `tourHintSeconds(text)` in `future.js`, constants in `FUTURE_TOUR` (chosen).** Testable with `node --test`;
   `arriveAtStation` calls it with the text it renders. `hintS` is removed so no second source of truth remains.
2. A per-station `hintS` field in `TOUR_DEFS`. Rejected: a hand-set number per text drifts when a string is edited, and
   the DE text is a different length from the EN one.
3. Hold the hint until the next station. Rejected: that was #1751's complaint.

## Design

- `future.js`: `FUTURE_TOUR = { cpRadius: 8, hintCps: 15, hintPadS: 2, hintMinS: 8, hintMaxS: 30 }`;
  `export function tourHintSeconds(text)`: `Math.min(hintMaxS, Math.max(hintMinS, hintPadS + [...text].length / hintCps))`.
  Empty text gives `hintMinS`. `tourLegHint` is unchanged.
- `game.js` `arriveAtStation`: `const text = stationHint(st); TOUR_RUN.hintIn = tourHintSeconds(text); renderTourHint(text);`.
- `window.__mm.tour()` gains a read-only `hintIn` so the browser test can assert the time.
- Language switched while a hint shows: the countdown is not recomputed (the text length may differ by a few
  characters; irrelevant).

## Assumptions

- **A1** [high] Reading rule 15 characters per second plus 2 s, min 8 s, max 30 s. Rejected: 20 cps (too fast to read while driving; the hint sits over the road view); a flat 20 s (wastes the short texts, and #1751 wanted them to go). Evidence: lengths above from `strings.js:274-277`, `1412-1415`; 236 characters at 15 cps = 15.7 s + 2 s.
- **A2** [med] The 8 s minimum is above the old 10 s for nothing: texts of 107-113 characters get 9.1-9.5 s, i.e. about the same as today. Rejected: raising them to 12 s; the issue complains about the long text only. Evidence: `future.js:5`.
- **A3** [high] Measure the rendered string, not the key: the cable-car template substitutes key names, and DE and EN differ. Rejected: counting the template. Evidence: `game.js:7132-7133` (`stationHint`).
- **A4** [med] The countdown stays in sim time and is fixed at arrival. Rejected: re-measuring on a language switch (no visible gain). Evidence: `game.js:7146`.
- **A5** [high] A new text added later needs no number: the rule covers it. Rejected: a per-text override.

## Consequences

- The Sisseln text now covers 17.7 s of driving (≈ 300 m at 60 km/h) before `tourDriveTo` returns; the on-screen arrow still points to the next station meanwhile.
- #2112 puts the longest text on the last station; there the end pause must be at least this time (handled in #2112).
- `tests/future.test.mjs:49,52` read `FUTURE_TOUR.hintS` and are rewritten.

## Acceptance criteria

- [ ] `tourHintSeconds` is 8 for an empty/short text, 30 for a 1000-character text, ≈ 17.7 for the 236-character EN Sisseln text.
- [ ] Arriving at the Sisseln station shows its text with `__mm.tour().hintIn` between 17 and 18.5 s; the Südspange text between 8.5 and 10 s.
- [ ] After the countdown the line is `Follow the yellow arrow to station N of 4` as before.
- [ ] `FUTURE_TOUR.hintS` no longer exists (grep).
- [ ] No console errors in the future-mode Playwright tests.
