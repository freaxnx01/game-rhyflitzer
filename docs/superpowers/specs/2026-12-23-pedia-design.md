# In-game encyclopedia for the complex parts (#2448)

## Intent

The game explains its keys (F1, `#help`) and gives each mode one intro sentence, but nothing explains what the player
**sees and feels** in the more complex parts: what `R` means in the Venom's green HUD, why a pull does not loop, why the
plane drops its nose. The issue asks for a browsable reference in the spirit of Civilization's Civilopedia.

## Goals

- A full-screen dialog `#pedia` («Lexikon» / «Encyclopedia»): a list of entries on the left, the chosen entry on the right.
- Entries, in this order:
  - **Flying:** The Venom's green HUD · Take-off and landing · Loops and rolls · Stall · Cockpit gauges · Nitro and afterburner
  - **Modes:** one per mode this world offers, with the mode's existing intro text
- The HUD entry shows the **real HUD** with numbered marks 1–8 and a legend: speed tape, altitude tape, R, heading tape,
  flight-path symbol, G, VS, THR.
- Opened from the pause menu (button after Settings) and from the command search (F1 / Ctrl+P, one row), also on the
  start screen. Opened in the Venom it starts at the HUD entry, in the Super Cub at Take-off and landing.
- Every number comes from the code's constants, for the Super Cub and the Venom.
- DE and EN; a language switch while it is open re-renders it.
- Usable at 360×640 touch: no sideways scroll, every entry reachable.

## Non-goals

- No start-screen button and no «?» label: #825 owns the «?» there and explains the modes and the viewpoint scoring.
- No search field, no links between entries, no pictures except the HUD figure.
- No change to flight behaviour, HUD drawing, intro texts or key bindings.
- No entries for cars, trains, multiplayer or places. Adding one later is a row in `pedia.js` plus its strings.

## Anti-goals

- Copied numbers that drift from `plane.js`, `jet.js`, `nitro.js`, `cubshape.js`, `jetcockpit.js`.
- A HUD screenshot that goes stale.
- Texts describing a real aircraft instead of this game's behaviour.

## Approaches

1. **Own dialog framed like Settings, content as data in a pure module** (chosen). Same open / close / key pattern as
   Settings (`game.js:8056-8059`), testable with node, readable in the pause menu where the question comes up.
2. Extend #825's `#modehelp`. Rejected: it is not built yet, is limited to the start screen, and this would block on it.
3. A web page like `/faq`. Rejected: the issue asks for in-game help, and a page cannot open at the HUD entry in flight.
4. A tab in About. Rejected: About is about the project and its credits.

## Design

**`pedia.js`** (pure) holds the entries, the resolved numbers, the figure's marks and the start-entry rule.
`pediaEntries({ offered, regionStrings, num })` returns the visible entries with string keys and ready-formatted arguments.

**Numbers.** Speeds are m/s in the code, shown in km/h rounded **up** to the next 5, which matches the existing toasts
(65 for the Cub, 140 for the Venom, `strings.js:359,365`).

**HUD figure.** A canvas drawn by the game's own `drawJetHud` with fixed sample values at a logical 480×480, scaled by
CSS. Only the band 23–68 % of the height is shown, because `hudLayout` keeps all parts in 27–64 %. The marks are HTML
badges placed from `hudLayout` fractions, so they follow a layout change.

**Dialog.** Opening from a run pauses first, as About does (`showAbout`). Closing returns to the pause menu button or the
start screen. While it is open no game key reaches the game. It joins the lists that treat dialogs together: hidden HUD,
hint block, multiplayer close-all, `#game-nav` (so the language toggle stays reachable on a wide screen).

**Phone.** Up to 600 px wide the list sits above the entry in two columns and the whole body scrolls; choosing an entry
scrolls it into view. The pause menu gets a ninth button, so on screens up to 700 px high its buttons become 44 px high
with 6 px gaps; title and Resume stay on screen.

## Facts the texts rely on

| Fact | Source |
|---|---|
| HUD only in the Venom's cockpit view, off while looking back or around | `game.js:7260`, `jetHudState` |
| The flight-path symbol is drawn at a fixed place in the centre | `jethud.js` `flightPath` |
| THR is the throttle, 0–100, the afterburner does not raise it | `jetHudState`, `planenitro.js` |
| Loop: pull held 1.5 s at full climb above `vLoop`; release or bank ends it | `plane.js` `nextPull`, `stepAir` |
| Roll: bank held at full bank above `vRoll`; pitch ends it | `plane.js` `nextHold`, `breaksRoll` |
| Stall below `vStall`: nose drops, plane sinks, recovers with speed | `plane.js` `stepAir` |
| Landing on the strip or along a road; crash when too steep, banked or nose down | `plane.js` `touchdown`, `onRoad` |
| Venom's third dial is thrust in %, the Cub's is rpm | `jetcockpit.js` `JET_GAUGE` |

## Left to the builder

CSS details within the Settings look, as long as the layout rules above hold.
