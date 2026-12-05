# Real play time in Umami (#1365)

## Why

Umami reports an average visit duration of about 1.5 minutes (30 days to 2026-12-04: 812 visits, 20 h 33 min in total).
Umami measures a visit from its first to its last event. The game sends only a few events: the pageview, `game-ready`,
`mode-start`/`mode-end`, `jump`, `lang`, and vehicle/activity changes (`index.html` #538 block, `analytics.js`). So
free driving after the last event is lost, and a visit with a single event counts as a bounce lasting 0 s (59 of 120
visits in the last 7 days). The game already counts play time locally (`hints.js` `PLAY_TIME_KEY`), but never sends it.

**Goal:** Umami's own visit duration shows how long people really play, to within about a minute.

## Decisions (confirmed by the maintainer, 2026-12-04)

- **Method: a heartbeat**, not an event on leaving the page. A `pagehide`/`visibilitychange` event is often lost on
  phones, and it would leave Umami's visit duration wrong. A heartbeat fixes that duration directly.
- **Rate: once per minute of play.**
- **"Playing" means:** the tab is visible **and** a key, mouse or touch input came within the last **5 minutes**. A
  forgotten open tab does not count for hours.

## Design

- **Event:** `playing`, data `{ minute: n }`. `n` is the count of played minutes in this page load (1, 2, 3, …). It
  carries nothing else: no mode, no position, no ids. The highest `minute` per visit is that visit's play length, so
  the event-data view also gives a length distribution.
- **Clock:** a pure `createPlayClock` in `analytics.js`, driven by the caller's clock with no timers of its own, like
  `createChangeReporter`:
  - `input(nowMs)` records the time of the last input.
  - `tick(nowMs, visible)` adds the time since the previous tick when the tab is visible and the last input is no
    older than `IDLE_MS` (300 000). A gap is capped at `MAX_TICK_MS` (2 000), so a throttled interval or a laptop
    waking from sleep never adds a jump.
  - Every full `PLAY_MS` (60 000) of counted time sends one `playing` event.
  - At most `MAX_PLAY_MINUTES` (480, i.e. 8 h) events per page load.
  - No input yet means nothing counts: time on the loading screen before the first touch is not play.
- **Wiring in `index.html`** (the #538 Umami block): `STATS.play = createPlayClock()`. The existing once-a-second
  `setInterval` calls `STATS.play.tick(now, !document.hidden)`. Passive `keydown`, `pointerdown`, `pointermove` and
  `wheel` listeners on `window` call `STATS.play.input(performance.now())`. The game has no gamepad input.
- **Privacy text** (`strings.js` `aboutPrivacy`, en and de): add that the game counts how many minutes are played.
- **Load on the server:** about 60 events per hour of play. At today's traffic that is a few thousand events a month,
  which is nothing for the self-hosted Umami.

## Rules kept from #538

- Coarse values only, through the existing `track` (queue until `g.js`, silent no-op when Umami is blocked).
- Analytics never breaks the game: a blocked Umami still plays normally.

## Non-goals

- No change to the local `PLAY_TIME_KEY` play-time counter used by the hints.
- No event on leaving the page and no total-time event.
- No idle detection beyond input (e.g. a car standing still with input still counts).

## Acceptance criteria

- With input every few seconds and the tab visible, one `playing` event `{ minute: 1 }` arrives after 60 s of play,
  `{ minute: 2 }` after 120 s, and so on.
- A hidden tab adds no time. After 5 minutes without input no time is added; the next input resumes counting.
- A tick after a long gap adds at most 2 s.
- At most 480 `playing` events per page load.
- No event before the first input.
- The en and de privacy texts mention the counted play minutes.
- A blocked Umami still never breaks the game (existing `test_a_blocked_umami_never_breaks_the_game`).
