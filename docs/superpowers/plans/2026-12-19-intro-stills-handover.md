# Intro: calm handover from the last still into the live tour (#2307) - Implementation Plan

**Goal:** the last loading still holds until the first tour scene plays, then crossfades once (~1 s); no black, no bare world.
**Spec:** `docs/superpowers/specs/2026-12-19-intro-stills-handover-design.md`
**Architecture:** a pure decision helper `stillsHandover` in `attractstills.js`; a `holding` state for the stills in `game.js` (freeze at `endLoading`, fade from `syncAttract`); the tour's first scene skips the #2249 dip while holding.

## Global constraints

- Buildless game: no new files outside `tests/`, no package changes. Edit `game.js` surgically; match its style.
- Lands after #2306 (same stills code). Rebase on `main` once it is merged; do not re-implement its overtaking fix.
- TDD: failing test first, never edit a test to make it pass. Node tests: `node --test tests/<file>`.
- Browser tests: only `tests/test_attract.py` (the new tests plus `test_stills_show_while_hochrhein_loads`, `test_back_to_menu_restarts_tour`) and `tests/test_start_screen.py -k loading_intro`, foreground, GPU browser via `PW_CDP_ENDPOINT`. Never the full suite.
- Do not touch `drawAttractScene`, `hideAttractVehicles`, `attract.js`, `data/attract-hochrhein.json` (#2251, #2253).

### Task 1: pure helper `stillsHandover` (test first)

**Files:** `attractstills.js`, `tests/attractstills.test.mjs`

- [ ] Add to `tests/attractstills.test.mjs` (import `stillsHandover, STILL_HANDOVER`):

```js
test('stillsHandover_SceneNotPlayingYet_Hold', () => {
  assert.equal(stillsHandover({ heldMs: 500, playFrames: 0, abandoned: false }), 'hold');
});
test('stillsHandover_SceneRenderedFourSettledFrames_Fade', () => {
  assert.equal(stillsHandover({ heldMs: 3000, playFrames: STILL_HANDOVER.frames, abandoned: false }), 'fade');
  assert.equal(stillsHandover({ heldMs: 3000, playFrames: STILL_HANDOVER.frames - 1, abandoned: false }), 'hold');
});
test('stillsHandover_TourNeverComes_FadesAfterTheMaxHold', () => {
  assert.equal(stillsHandover({ heldMs: STILL_HANDOVER.maxHoldMs, playFrames: 0, abandoned: false }), 'fade');
  assert.equal(stillsHandover({ heldMs: STILL_HANDOVER.maxHoldMs - 1, playFrames: 0, abandoned: false }), 'hold');
});
test('stillsHandover_Abandoned_FadesAtOnce', () => {
  assert.equal(stillsHandover({ heldMs: 0, playFrames: 0, abandoned: true }), 'fade');
});
```

- [ ] Run `node --test tests/attractstills.test.mjs`: the four new tests fail (no export).
- [ ] In `attractstills.js` add after `stillsShown`:

```js
// #2307: how the last still leaves. It holds until the tour's first scene has been playing for `frames` rendered
// frames (a count, not seconds: frames are 100-250 ms while the scene settles), then fades once. `maxHoldMs` is the
// way out when the tour never comes; `abandoned` is the player leaving the menu or a broken/held/failed tour.
export const STILL_HANDOVER = { frames: 4, maxHoldMs: 8000 };
export function stillsHandover({ heldMs, playFrames, abandoned }) {
  if (abandoned || playFrames >= STILL_HANDOVER.frames || heldMs >= STILL_HANDOVER.maxHoldMs) return 'fade';
  return 'hold';
}
```

- [ ] Run the file: all pass. Commit `feat(intro): stillsHandover decision for the last still (#2307)`.

### Task 2: browser test of the handover (fails first)

**Files:** `tests/test_attract.py`

- [ ] Give `boot()` an optional `init=None`; when set, call `page.add_init_script(init)` before `page.goto`.
- [ ] Add a module constant `FRAMES` (init script): a `requestAnimationFrame` loop pushing to `window.__rec` one row per frame: `{ box: #attractstills has class on, still: max computed opacity of its two imgs, dip: computed opacity of #attractdip, phase: window.__mm?.attract?.().phase ?? null, loading: #overlay has class loading }`.
- [ ] Add `test_last_still_holds_then_crossfades_into_the_tour(server)`: `boot(..., init=FRAMES)`, `loaded(page)`, `page.wait_for_function("() => !document.querySelector('#attractstills').classList.contains('on')", timeout=60000)`, read `__rec`. Take the rows from the first with `loading` false up to the first with `box` false. Assert: (a) no row has `dip > 0.01` (no black over the still); (b) the first row with `still < 0.99` has `phase == 'play'` (the fade starts only when the scene plays); (c) the first row with `box` false has `phase` starting `play` (the box never leaves before the tour plays); (d) at least one row has `still >= 0.99` after `loading` is false (the still was held full). Test the pre-fix claim: all of (a), (b), (c) fail on current `main` (cut at ~1 s, dip rises).
- [ ] Add `test_still_leaves_at_once_when_the_player_starts_a_run(server)`: after `loaded`, click `#cruisebtn`, wait for the box to lose `on` within 5000 ms (abandon path, not the 8 s limit).
- [ ] Run only these two: the first fails, the second passes or fails by timeout today. Commit `test(intro): the last still holds and crossfades into the tour (#2307)`.

### Task 3: hold and fade in `game.js`

**Files:** `game.js`

- [ ] Extend the import at line 121 with `stillsHandover`. Change `const STILLS = { timer: null, t0: 0, shown: -1 };` to add `state: 'off', heldAt: 0, playFrames: 0`.
- [ ] `startAttractStills()`: set `STILLS.state = 'running'` after `box.classList.add('on')`.
- [ ] Add `holdAttractStills()`; `endLoading()` calls it instead of `stopAttractStills()` (keep the comment, now saying the tour takes over and `syncAttract` releases the stills):

```js
function holdAttractStills() {   // #2307
  if (STILLS.state !== 'running') return;
  clearInterval(STILLS.timer); STILLS.timer = null;   // the slideshow stops on the picture on screen
  STILLS.state = 'holding'; STILLS.heldAt = performance.now(); STILLS.playFrames = 0;
  console.info('The world is built: the last game still holds until the tour plays.');
}
```

- [ ] Rewrite `stopAttractStills()` as the one fade: return unless `STILLS.state === 'holding'`; set `'fading'`; log `'The tour plays: the game still crossfades out.'`; remove `.shown` from both layers; `finish` (idempotent) removes `on` from the box, `removeAttribute('src')` on both imgs, sets `STILLS.state = 'off'`; arm `finish` on `transitionend` of the layer that was shown (`{ once: true }`) and `setTimeout(finish, 1500)` as the fallback. No 1000 ms removal timer any more.
- [ ] Add `syncStillsHandover()` and call it first thing in `syncAttract()` (runs in the frozen loop too):

```js
function syncStillsHandover() {   // #2307
  if (STILLS.state !== 'holding') return;
  if (ATTRACT.on && ATTRACT.scene && ATTRACT.state?.phase === 'play') STILLS.playFrames++;
  const abandoned = ATTRACT.broken || ATTRACT.hold || $('overlay').hidden || !$('result').hidden;
  if (stillsHandover({ heldMs: performance.now() - STILLS.heldAt, playFrames: STILLS.playFrames, abandoned }) === 'fade') stopAttractStills();
}
```

- [ ] No dip while holding: in `startAttract()` change `setAttractDip(true)` to `if (STILLS.state !== 'holding') setAttractDip(true)`, and in `stepAttractScene()` change `setAttractDip(state.phase !== 'play')` to `setAttractDip(state.phase !== 'play' && STILLS.state !== 'holding')`.
- [ ] In the tracks `.catch` (`game.js` ~10466) add `ATTRACT.broken = true;` so a missing tracks file releases the still at once instead of after 8 s.
- [ ] Run Task 2's two tests plus `test_stills_show_while_hochrhein_loads` and `test_back_to_menu_restarts_tour`: all pass. Commit `fix(intro): hold the last still and crossfade it into the tour (#2307)`.

### Task 4: the button bar during the hold

**Files:** `index.html`

- [ ] Change the rule at `index.html:271` to `#overlay.loading:has(#attractstills.on) .bar{visibility:hidden}`; update the comment above it: the bar is hidden only while loading, the menu is usable while the last still holds (#2307).
- [ ] Run `tests/test_start_screen.py -k loading_intro` (the #2288 test, bar hidden while loading) plus `node --test tests/attract.test.mjs`: pass. Commit `fix(intro): the menu bar shows while the last still holds (#2307)`.

### Task 5: changelog and look

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Fixed`, newest first, a German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: in the **Intro** bleibt das **letzte Ladebild** stehen, bis die **erste Szene** läuft, und blendet dann einmal in sie über, ohne Schwarz.
- [ ] On the GPU browser (full world, 1280x720) re-run the per-frame log of the spec's reproduction (still opacity, dip, phase) and compare: no row with dip above 0.01 while the box is on; the box leaves 1 s after the first row with still below 0.99. Put the three numbers in the PR description. Fix only what this issue's behaviour needs; report anything else as a discovery.
- [ ] Commit `docs(changelog): calm handover from the loading stills to the Intro (#2307)`; open the PR with `Closes #2307`.

## Spec

`docs/superpowers/specs/2026-12-19-intro-stills-handover-design.md`
