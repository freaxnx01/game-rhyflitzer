# Advent gift chips: show when a gift is active and how long it lasts (#1727)

## Problem

Opening an Advent door (#1422) starts a timed gift at once and shows one big toast ("Turbo for 1:30!",
`game.js:1427`). Afterwards nothing shows that a gift is still running or how much time is left. Playtest
2026-12-10: "die Dinge aus dem Adventskalender war mir nicht klar, wann es angewendet wird und wie lange es anhält".

## Design

1. **HUD chip per active gift.** A small chip in the mission plate `#tl` (top left), one per running timed gift
   (`turbo`, `nitro`, `grip`, `moon`, `sparkle`): icon, name, countdown `m:ss` (for example `🚀 Turbo 1:12`).
   The chip disappears when its timer reaches 0. Several gifts (day 24 finale: four at once) give several chips.
2. **The door message says it works right away.** `adventGiftLine` is followed by a short sentence: en "Works right away.",
   de "Wirkt ab sofort." (same toast, one string).
3. **Pure rules in `advent.js`:** `activeGifts(timers)` returns `[{ kind, secs }]` for every timer above 0 in the fixed
   order of `ZERO_GIFT` (the same order on every frame, so chips never swap places) and `giftClock(secs)` formats
   `m:ss` from the rounded-up seconds (90 -> `1:30`, 0.2 -> `0:01`).
4. **Glue in `game.js`:** `renderGiftChips()` fills `#giftchips` from `activeGifts(NET.session ? ZERO_GIFT : GIFT)`,
   called each frame from `stepAdvent` before the session early return. It rewrites the DOM only when the chip
   signature (kinds + displayed `m:ss`) changed, so a frame without a change touches nothing. Icons come from the
   existing `ADVENT_ICONS`.
5. **Strings (de/en):** `giftNameTurbo|Nitro|Grip|Moon|Sparkle` and `giftNow` in `strings.js`. A `gg-langchange`
   listener re-renders the chips.
6. **Placement.** `#giftchips` is the last child of `#tl` (after `#pips`). `#tl` is a flex column that grows with its
   content, and `#tr`, `#tc`, `#navi`, `#pausebtn` and `#rec` sit in other columns (`#tr` right, `#tc` centred), so
   nothing overlaps by construction. Chips are a wrapping flex row, 13 px text. `#tl` already carries the phone width
   limit (`max-width: calc(100vw - 32px - 8px - 140px)`, `index.html:184`) and the hide rules (`body.hud-off`, overlays),
   so the chips inherit them. They hide with `hidden` while empty, so no empty gap.
7. **Out of scope:** the Surprise-box timers (`SURP`) get no chip, the gift effects and durations are unchanged,
   multiplayer sessions keep ignoring gifts (chips hidden there).

## Assumptions

- **A1** [confirmed] The display is a chip with remaining time. Answer to "Wie soll ein aktives Adventsgeschenk angezeigt
  werden?": "Chip mit Restzeit": a small chip in the HUD per active gift: icon, name and countdown (e.g. 🚀 Turbo 1:12),
  disappears at 0. When a door is opened the message additionally says it works right away ("wirkt ab sofort").
- **A2** [high] Pure helpers go to `advent.js` and are tested with node; the DOM glue stays in `game.js` next to the
  gift timers. Rejected: a new module. `advent.js:1-3` already states "pure rules only" and `game.js:1366-1445` holds
  the glue.
- **A3** [med] The chips live inside the `#tl` plate, not as a new fixed element. Rejected: a separate fixed box under
  `#tl`, because `#tl` has no fixed height (`index.html:23`, rows show and hide) and a box under it could overlap.
  Cost: `#tl` grows by one chip row while a gift runs; on a phone in landscape (`index.html:416`, plate kept above the
  middle band) the extra row is about 22 px, checked in the plan's test at 640x360.
- **A4** [med] The countdown rounds up (`ceil`), so a chip never shows `0:00` while still active, and the last second
  reads `0:01`. Rejected: floor.
- **A5** [med] Chip names are short (Turbo, Nitro, Winterreifen, Mondschwerkraft, Glitzerspur), not the toast sentence.
  The German names reuse the wording of `giftGrip`/`giftMoon`/`giftSparkle` (`strings.js:1225-1227`).
- **A6** [high] The "works right away" sentence is appended to the existing toast string, not shown as a second toast;
  `toastBig` shows one text (`game.js:6466`) and `#toast` wraps (`index.html:61`).
- **A7** [high] A repair-only part of a door has no chip: it is instant (`advent.js:22`, `secs: 0`) and has no timer; the toast already says "wie neu".
- **A8** [med] The chips are not clickable and not announced by a screen reader on every tick (the container has no
  `aria-live`); the toast stays the announcement. Rejected: `aria-live` on a ticking countdown.

## Consequences

- `#tl` is slightly taller while a gift runs, so a plate that was short grows on phones.
- Several gifts (finale) show up to four chips, wrapping onto two rows on a narrow plate.
- The toast is longer by one short sentence; on a narrow phone it wraps to two lines.
- `__mm.advent().timers` is unchanged, so existing tests keep passing.

## Acceptance criteria

- After opening a due door, `#giftchips` shows one chip per running timed gift with icon, name and `m:ss`.
- The countdown falls with the timer and the chip is removed when the timer is 0.
- The door toast ends with "Works right away." (en) / "Wirkt ab sofort." (de).
- No chip overlaps `#tr`, `#tc`, `#navi`, `#pausebtn` at 1280x720, 390x844 and 640x360; the plate stays inside the viewport.
- In a multiplayer session and with the tree off no chip shows.
- de and en strings exist; switching language re-renders the chips.
