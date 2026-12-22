# Feedback 2026-12-22 — mobile (iPhone), build v0.77.1

status: done

| # | Note (normalized) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | Settings: "‹ Zurück" wraps onto two lines (and is cut off at the right edge) on a phone | `assets/2026-12-22-mobile-iphone/entry-01-back-wraps.jpg` | ui / settings | Improvement (bug) | Immediate | `.ws-head` (index.html:336) is a flex row with no nowrap; the same header is used by Settings, Worlds and About. Fix: `.ws-head` gets `flex-wrap:wrap`, its button `white-space:nowrap;margin-left:auto` so the button drops below the title instead of being cut. | done (this PR) |
| 02 | Pause menu (II) should close when tapping the game area next to it | | ui / pause | Improvement | Issue | `#pause` is a full-screen backdrop (index.html:571); a tap on it does nothing today. User-visible behaviour change. | done (#2428) |
| 03 | Helicopter: no touch controls shown (as the car has) | | touch | New feature | No action | #1091 open; PR#2020 implements it but sits at `ai:review-blocked` — needs a look to unstick. | done (no action; PR#2020 parked for later) |
| 04 | iPhone shows "gfx: light (device) · RAM unknown" — is light picked automatically when RAM is unknown? | `assets/2026-12-22-mobile-iphone/entry-04-iphone-debug.jpg` | gfx profile | Question | No action (answer) | `gfxprofile.js:24`: light because the device is iOS, not because RAM is unknown. Unknown RAM elsewhere (Safari/Firefox on desktop) → full. | done (answered) |

## Raw notes

```text
Mobile
<img …678fb85d…/>                                   [#01]
* screenshot: < zurück wird umgebrochen              [#01]
* das II menü soll sich schliessen wenn man daneben auf spielfläche tippt   [#02]
* wenn helikopter: steuerung (wie beim auto) wird gar nicht angezeigt       [#03]
* mein arbeitskollege hat es auf seinem iPhone geladen: <img …3ea58f48…/>   [#04]
   * wird light autom. gewählt wenn RAM nicht ermittelt werden kann?        [#04]
```
