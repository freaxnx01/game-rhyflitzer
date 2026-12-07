# Settings dialog, the rest: split volume, graphics, language, controls (#546)

## Intent

The settings dialog (#842) exists, reachable from the start screen and the pause menu, with Audio, Display
and Race sections. #546 adds what is still missing so a player can tune the game in one place:

- **Split volume**: engine and effects get their own level instead of one shared "Sound" slider.
- **Graphics**: the look (Style, today only on <kbd>T</kbd> and two buttons) and a **quality** level for weak
  devices (resolution, shadows, view distance, trees).
- **Language**: today only the footer toggle (`gg-lang`).
- **Controls**: show the key layout, and a mouse sensitivity for walking.

## Goals

- Every setting persists in `localStorage` and survives a reload.
- High quality is exactly today's rendering; nobody's game looks different until they pick a lower level.
- Rules stay pure and node-tested (`settings.js`), the dialog wiring stays in `game.js`, like #842.

## Non-goals

- Key rebinding. The Controls section is read-only.
- New entries in the command search (Ctrl+P). The command search is unchanged.
- Persisting the Style (it is not persisted today; this issue does not change that).
- A frame-rate counter, auto-detection of weak devices, or a mirror on/off switch.

## Anti-goals

- High quality rendering anything differently from today.
- A Sound switch that no longer mutes everything <kbd>M</kbd> mutes today.
- A second source of truth for the key layout: the Controls list reads `controls.js`, it never restates keys.

## Design

### Audio: Engine and Effects (replaces the one Sound slider)

The Sound row keeps its **switch** (M still flips it, `mm.sound` unchanged) and loses its slider. Two new
rows follow it: **Engine** and **Effects**, each a 0-10 slider with the same square law as today
(`soundGain`).

Audio graph (game.js `SFX`): `ac.master` stays the effects-side bus that the Sound switch gates (gain
1 or 0, so the #842 tests that tap it still hold). Under it, two new gains:

- `ac.engineBus` (gain `(engine/10)^2`): the player's engine (`buildEngine` in `engine()`), the heli
  rotor (`buildRotor`), and the Postauto bus engine voices (`bv`).
- `ac.fxBus` (gain `(fx/10)^2`): everything else that today connects to `a.master`: beeps, bursts,
  crash, knock, plan, hiss, tyre, step, hum, horn, siren and remote siren voices, chuff.

Storage: `mm.engineVol`, `mm.fxVol`. When a key is missing, it is seeded from the old `mm.soundVol`
(default 10), so a player who turned the sound down keeps that level on both.

`SFX.sound()` returns `{ on, engine, fx }`. `setSoundVol` is replaced by `setEngineVol(v)` and
`setFxVol(v)`. Moving the Effects slider plays the existing blip; moving Engine plays nothing (the engine
runs whenever a car exists, and a blip on the effects bus would not tell the player anything).

### Graphics: Style and Quality

New **Graphics** section between Display and Race:

- **Style** select: Original / Smooth, calls `applyStyle` (same as <kbd>T</kbd>); `renderSettings` shows
  the current style, so T and the dialog agree.
- **Quality** select: High / Medium / Low, stored in `mm.gfx`, default `high`.

Quality is a cap on top of the style, not a third style:

| | High | Medium | Low |
|---|---|---|---|
| Pixel ratio cap | the style's own | 1 | 0.75 |
| Sun shadows (Smooth only) | on, 2048 map | on, 1024 map | off |
| View distance (`camera.far`) | 4200 | 2500 | 1500 |
| Trees | the style's | the style's | off |
| Exp fog minimum density | — | — | 0.0016 |

On Low, Smooth's exponential fog density is raised to at least 0.0016 so the 1500 m far plane cut is
hidden in the fog (at 1500 m: e^-(2.4²) ≈ 0.3 %). Original's linear fog already ends at 1400 m, below every
far plane. Medium's 2500 m sits beyond the visible fog of both styles.

Implementation: a pure `qualityLook(style, tier)` in `settings.js` returns the effective
`{ pixel, shadows, shadowMap, far, trees, minDensity }`. In `game.js`, `effectiveStyle(k)` merges it into
`STYLES[k]` (with `fog` wrapped to apply `minDensity` to a `FogExp2`), and every render path that reads
`STYLES[styleKey]` for these fields (`applyStyle`, `treesVisible`, cave blend, `setBelowLook`,
`setUnderwater`, `dayLook`) reads `effectiveStyle(styleKey)` instead. `applyStyle` also sets
`camera.far` and the shadow map size (disposing the old shadow map). Changing quality re-runs
`applyStyle(styleKey)`.

### Language

**Language** row in the Display section: a select with English / Deutsch that calls
`window.ggSetLang(lang)`. The existing `gg-langchange` listener already re-renders the dialog. The footer
toggle stays.

### Controls

New **Controls** section after Graphics:

- **Keys**: a read-only list, two groups (Car, On foot), built from `controls.js` `barEntries('car')` and
  `barEntries('foot')` with `capsRow` from `keycaps.js` and the entries' `label` strings. Caption: "All
  commands: F1 or Ctrl+P during a run". Hidden on touch devices, like the key bar.
- **Mouse** (walking, pointer lock): slider 1-10, default 5, stored in `mm.mouseSens`. Factor =
  `WALKER.mouse × n / 5` (5 = today's 0.0025). `footMouse` passes `{ ...WALKER, mouse }` to `footLook`.
  Hidden on touch devices.

### Relation to the command search (Ctrl+P)

The dialog is where lasting preferences live; the command search is where actions run. They do not mirror
each other. The Controls caption points to F1/Ctrl+P for the full list. While the dialog is open,
`settingsKeyAction` keeps ignoring game keys, Ctrl+P included (unchanged).

### Strings

New keys in `strings.js`, `en` and `de`: `setEngine`, `setEngineCap`, `setFx`, `setFxCap`, `setGraphics`,
`setStyle`, `setQuality`, `setQualityCap`, `setQualityHigh`, `setQualityMedium`, `setQualityLow`,
`setLanguage`, `setControls`, `setKeysCar`, `setKeysFoot`, `setKeysCap`, `setMouse`, `setMouseCap`.
`setSoundCap` changes to "everything on M" / "alles, was M stummschaltet"; `setSub` to
"Sound, graphics, language and controls".

## Approaches considered

1. **Chosen: quality as a cap over the existing styles.** Small, keeps High identical to today, and the
   Style switch the issue points to (`STYLES`/`applyStyle`) becomes a row in the same section.
2. *Style as the only graphics switch* (Original = "low", Smooth = "high"). Rejected: the styles are a look,
   not a cost scale; Original at DPR 1.5 still renders full-res trees and full view distance, so a weak
   device gets no real help.
3. *A third "Lite" style.* Rejected: every `STYLES` field and material factory would have to be duplicated,
   and Lite × Smooth looks would be impossible.

For audio: replacing the slider by two (chosen) vs keeping a master slider plus two sub-sliders. Rejected
the three-slider version: the issue asks for split levels "instead of" the one shared slider.

## Testing

- `tests/settings.test.mjs`: storage seeding/migration, `qualityLook` per tier and style, mouse factor.
- `tests/test_settings.py` (Playwright): Engine/Effects sliders persist and drive their buses, quality
  change sets `camera.far`/pixel ratio and survives reload, language select switches the dialog's title,
  the Controls list shows the car keys. Existing #842 assertions on `sound` change from `{on, vol}` to
  `{on, engine, fx}` (intended behaviour change).

## Left to the builder

- Exact layout/CSS of the key list inside `.st-row` (reuse `#keybar kbd` styling).
- Debug hook additions (`__mm.settings()` gains `gfx`, `lang`, `mouse`; `__mm.gfx()` returns
  `{ tier, far, pixel, shadows }`).
