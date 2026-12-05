# Real play time in Umami (#1365) Implementation Plan

**Goal:** a `playing` event `{ minute: n }` once per minute of real play (tab visible, input within 5 min), so Umami's
visit duration shows how long people play.

**Spec:** `docs/superpowers/specs/2026-12-04-umami-play-time-design.md`

**Global constraints:** Use Test-Driven Development for every task: write a failing test first, watch it fail,
implement minimally to pass, verify green. No new packages. Analytics never breaks the game (#538 rules in
`analytics.js`). Tests: `node --test tests/*.test.mjs` (not a bare `node --test tests/`), and only
`tests/test_analytics.py` from the Playwright suite. Run browser tests in the foreground.

---

### Task 1: `createPlayClock` in `analytics.js`

**Files:** `analytics.js`, `tests/analytics.test.mjs`

- [ ] **Write the failing tests** — add `createPlayClock, PLAY_MS, IDLE_MS, MAX_PLAY_MINUTES` to the import list at
  the top of `tests/analytics.test.mjs`, then append:

```js
// #1365: one 'playing' event per minute of play, driven by the caller's clock
const playClock = (opts = {}) => { const sent = []; return { sent, clock: createPlayClock({ send: (n, d) => sent.push([n, d]), ...opts }) }; };
const play = (clock, fromMs, toMs, { visible = true, inputEveryMs = 5000 } = {}) => {
  for (let t = fromMs; t <= toMs; t += 1000) { if (inputEveryMs && (t - fromMs) % inputEveryMs === 0) clock.input(t); clock.tick(t, visible); }
};

test('play clock: one playing event per full minute of play', () => {
  const { sent, clock } = playClock();
  play(clock, 0, 2 * PLAY_MS);
  assert.deepEqual(sent, [['playing', { minute: 1 }], ['playing', { minute: 2 }]]);
});

test('play clock: nothing counts before the first input', () => {
  const { sent, clock } = playClock();
  play(clock, 0, 10 * PLAY_MS, { inputEveryMs: 0 });
  assert.deepEqual(sent, []);
});

test('play clock: a hidden tab adds no time', () => {
  const { sent, clock } = playClock();
  play(clock, 0, 5 * PLAY_MS, { visible: false });
  assert.deepEqual(sent, []);
});

test('play clock: no input for IDLE_MS stops counting, the next input resumes', () => {
  const { sent, clock } = playClock();
  clock.input(0);
  for (let t = 0; t <= IDLE_MS + 5 * PLAY_MS; t += 1000) clock.tick(t, true);
  assert.equal(sent.length, Math.floor(IDLE_MS / PLAY_MS));
  const t0 = IDLE_MS + 5 * PLAY_MS + 1000;
  play(clock, t0, t0 + PLAY_MS);
  assert.equal(sent.length, Math.floor(IDLE_MS / PLAY_MS) + 1);
});

test('play clock: a tick after a long gap adds at most two seconds', () => {
  const { sent, clock } = playClock();
  clock.input(0); clock.tick(0, true);
  clock.input(10 * PLAY_MS); clock.tick(10 * PLAY_MS, true);
  assert.deepEqual(sent, []);
});

test('play clock: capped at MAX_PLAY_MINUTES events', () => {
  const { sent, clock } = playClock({ max: 3 });
  play(clock, 0, 10 * PLAY_MS);
  assert.equal(sent.length, 3);
  assert.equal(MAX_PLAY_MINUTES, 480);
});
```

- [ ] **Run, expect RED:** `node --test tests/analytics.test.mjs` → fails: `analytics.js` does not export
  `createPlayClock`.

- [ ] **Implement** — append to `analytics.js`:

```js
// #1365: Umami measures a visit from its first to its last event, so free driving after the last event was lost. One 'playing'
// event per minute of play fixes that: time counts while the tab is visible and the last input is at most idleMs old. Driven by
// the caller's clock (no timers); a gap is capped at maxTickMs, so a throttled interval or a laptop waking from sleep adds no jump.
export const PLAY_MS = 60000, IDLE_MS = 300000, MAX_TICK_MS = 2000, MAX_PLAY_MINUTES = 480;
export function createPlayClock({ send = track, playMs = PLAY_MS, idleMs = IDLE_MS, maxTickMs = MAX_TICK_MS, max = MAX_PLAY_MINUTES } = {}) {
  let lastTick = null, lastInput = -Infinity, played = 0, minutes = 0;
  const input = (nowMs) => { lastInput = nowMs; };
  function tick(nowMs, visible) {
    const dt = lastTick === null ? 0 : Math.min(Math.max(nowMs - lastTick, 0), maxTickMs);
    lastTick = nowMs;
    if (!visible || nowMs - lastInput > idleMs || minutes >= max) return;
    played += dt;
    if (played >= (minutes + 1) * playMs) { minutes++; send('playing', { minute: minutes }); }
  }
  return { input, tick };
}
```

- [ ] **Run, expect GREEN:** `node --test tests/analytics.test.mjs`, then `node --test tests/*.test.mjs`.
- [ ] **Commit and push:** `feat(analytics): a play clock that counts minutes of real play (#1365)`

### Task 2: wire the clock into the game

**Files:** `index.html`, `tests/test_analytics.py`

- [ ] **Write the failing test** — append to `tests/test_analytics.py`:

```python
def test_a_minute_of_play_sends_one_playing_event(server):
    """#1365: with the tab visible and input every few seconds, one 'playing' event arrives after a minute of play."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        for i in range(16):   # 80 s of mouse moves over the canvas, one every 5 s
            page.mouse.move(400 + (i % 2) * 20, 300)
            page.wait_for_timeout(5000)
            if named(page, "playing"):
                break
        playing = named(page, "playing"); b.close()
    assert not errors
    assert playing and playing[0] == {"minute": 1}
```

- [ ] **Run, expect RED** (foreground, memory-capped):
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest tests/test_analytics.py -k playing -q`
  → fails: no `playing` event.

- [ ] **Implement** in `index.html`:
  - Add `createPlayClock` to the `./analytics.js` import line (`import { track as umamiTrack, … } from
    './analytics.js';   // #538`). Grep first that no other top-level `createPlayClock` exists (an import name
    collision kills the module).
  - In the `const STATS = { … }` line of the #538 block, add `play: createPlayClock()` after `hideout:
    createOnceReporter()`.
  - In the once-a-second `setInterval` right below `umamiTrack('game-ready', …)`, add
    `STATS.play.tick(now, !document.hidden);` after `STATS.hideout.see(LEVELS.id, RINGS);`.
  - Right after that `setInterval` line add:

```js
for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel']) addEventListener(type, () => STATS.play.input(performance.now()), { passive: true, capture: true });   // #1365: input keeps the play clock running
```

- [ ] **Run, expect GREEN:** the test above, then the whole `tests/test_analytics.py` (same `systemd-run` wrapper).
- [ ] **Commit and push:** `feat(analytics): send a playing event per minute of play (#1365)`

### Task 3: privacy text and changelog

**Files:** `strings.js`, `CHANGELOG.md`

- [ ] **Write the failing test** — append to `tests/analytics.test.mjs` (add `import { STRINGS } from '../strings.js';`
  at the top; `strings.js:1881` exports `STRINGS = { en, de }`):

```js
test('privacy text: both languages say that played minutes are counted (#1365)', () => {
  assert.match(STRINGS.en.aboutPrivacy, /how many minutes are played/);
  assert.match(STRINGS.de.aboutPrivacy, /wie viele Minuten gespielt werden/);
});
```

- [ ] **Run, expect RED:** `node --test tests/analytics.test.mjs`.
- [ ] **Implement** in `strings.js`:
  - en `aboutPrivacy`: replace `the names of the Gemeinden of a world built in the editor, and the rounded length of a race.`
    with `the names of the Gemeinden of a world built in the editor, the rounded length of a race and how many minutes are played.`
  - de `aboutPrivacy`: replace `die Namen der Gemeinden einer im Editor erstellten Welt und die gerundete Dauer eines Rennens.`
    with `die Namen der Gemeinden einer im Editor erstellten Welt, die gerundete Dauer eines Rennens und wie viele Minuten gespielt werden.`
- [ ] **CHANGELOG:** under `## [Unreleased]` → `### Changed`, newest first, timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<timestamp>` Die anonyme **Statistik** zählt jetzt auch, wie viele **Minuten** gespielt werden (nur bei sichtbarem Tab und mit Eingaben in den letzten 5 Minuten); der **Datenschutz**-Text unter «Über» sagt es.``
- [ ] **Run, expect GREEN:** `node --test tests/*.test.mjs`.
- [ ] **Commit and push:** `docs(about): the privacy text names the counted play minutes (#1365)`
