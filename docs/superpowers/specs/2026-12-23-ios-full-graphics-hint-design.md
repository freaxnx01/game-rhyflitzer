# iOS hint: try the full graphics profile (#2435)

Enriched unattended (`/enrich --quick --headless`): the choices below are the agent's, not the maintainer's.

## Problem

Every iOS device starts on the light graphics profile (`gfxprofile.js:24`, #2161), because Safari does not say how much
memory it has and school iPads crashed on full. A recent iPhone may well run full. The switch is in Settings, but hardly
anyone finds it.

## Goal

On iOS, a player whose profile was picked automatically sees one discovery hint that full can be tried. A tap on it opens
Settings at the graphics row. It never returns once the player has chosen a profile or dismissed the hint.

Non-goals: picking full automatically from screen size or model, a hint for low-memory Android devices, a new kind of
dialog, a change to the crash-loop guard.

## How it works today

- `pickProfile` returns `reason: 'device'` for iOS **and** for `deviceMemory < 4`, so the reason alone does not mean iOS.
- `hints.js` picks one hint at a time. In Cruise the first timed hint comes after 90 s, then one every 150 s at most.
- A hint without keys counts as seen after one 20 s showing (`hintStoreAfter`); one with keys shows up to three times.
- A tap on the card presses a key or clicks a button (`hintTap`, `tapHint`). Neither can open Settings during a run.
- `showAbout()` is the pattern for opening a dialog in a run: pause first, then open it with `from: 'pause'`.
- `GFX.reason` keeps the value from page load, also after the player has changed the setting.

## Approaches

1. **A new hint kind `device` in the existing catalogue (chosen).** It uses the card, the store, the pace and the off switch
   that exist. It needs one rule for when it may show and one new tap action.
2. A plain `time` hint. Less code, but it has to stand somewhere in the timed list. At the end it waits behind hints that
   repeat up to three times each, so few players would ever see it.
3. A line on the start screen, like the "add to home screen" one (#1080). It is visible at once, but adds a third notice
   there, and the player has not yet seen how the game runs.

## Design

- **When:** iOS, `reason === 'device'` and no stored choice. A pure function `offerFull` in `gfxprofile.js` decides. The
  stored choice is read live, not from page load.
- **Order:** after 90 s of Cruise, before the other timed hints. The normal 150 s pace, the modes and the hint switch apply.
- **How often:** once. Tap, × and the 20 s timeout all mark it as seen.
- **Tap:** pauses the run, opens Settings and scrolls the graphics row into view. Back leads to the pause menu. The select
  is not focused, because that may open the iOS picker.
- **Choosing elsewhere:** if the player opens Settings from the pause menu while the card waits, and picks a profile there,
  the card is ended and does not come back.
- **Text:** `✨` with
  - de: «Dein Gerät schafft vielleicht auch die volle Grafik – probier es in den Einstellungen»
  - en: "Your device may manage full graphics too – try it in Settings"

## Consequences

- On iOS every other timed hint moves back by one slot, about 2.5 minutes.
- More iOS players will try full, so some tabs will be killed. The guard catches a kill while loading. A kill later in the
  drive is not caught: the next load starts on full again until the player switches back.
- "Reset seen hints" brings the hint back if no profile was chosen.

## Verification

Node tests for `offerFull` and the picking rules. Browser tests with an iPhone user agent and touch for the card, the tap,
the way back and the choice made elsewhere. A real iPhone is not needed for merging.
