# Advent gift chips Implementation Plan (#1727)

**Goal:** show a chip (icon, name, `m:ss` countdown) in the HUD for every running Advent gift, and say in the door toast that the gift works right away.

**Architecture:** pure helpers `activeGifts` and `giftClock` in `advent.js` (node-tested); DOM glue `renderGiftChips` in `game.js` fills a new `#giftchips` row at the end of the `#tl` plate; strings in `strings.js` (en, de); CSS in `index.html`. Spec: `docs/superpowers/specs/2026-12-10-advent-gift-chips-design.md`.

**Global constraints:** vanilla JS, no new dependency, no `package.json` change. `const`/`let` only. de UI uses capitalised Du (no Du appears here). Run only the affected tests: `node --test tests/advent.test.mjs` and the one Playwright file `tests/test_advent.py`, in the foreground, never `run_in_background`. Commit and push before the browser test. CHANGELOG entry hand-written with `TZ=Europe/Zurich date '+%F %H:%M'`.

### Task 1: Pure helpers `activeGifts` and `giftClock`

**Files:** `advent.js`, `tests/advent.test.mjs`

- [ ] **Step 1: failing tests.** In `tests/advent.test.mjs` add `activeGifts, giftClock` to the import from `../advent.js`, then append:

```js
test('activeGifts_NoTimerRunning_IsEmpty', () => {
  assert.deepEqual(activeGifts({ ...ZERO_GIFT }), []);
});

test('activeGifts_SeveralTimers_KeepsTheFixedKindOrder', () => {
  const out = activeGifts({ turbo: 0, nitro: 12.5, grip: 0, moon: 3, sparkle: 0.1 });
  assert.deepEqual(out.map(g => g.kind), ['nitro', 'moon', 'sparkle']);
  assert.equal(out[0].secs, 12.5);
});

test('giftClock_Seconds_RoundsUpAsMinutesAndSeconds', () => {
  assert.equal(giftClock(90), '1:30');
  assert.equal(giftClock(72.4), '1:13');
  assert.equal(giftClock(60), '1:00');
  assert.equal(giftClock(9.01), '0:10');
  assert.equal(giftClock(0.2), '0:01');
  assert.equal(giftClock(300), '5:00');
});
```

- [ ] **Step 2:** run `node --test tests/advent.test.mjs`; the three new tests fail (`activeGifts is not a function`).

- [ ] **Step 3: implement.** In `advent.js`, directly after `tickGifts`:

```js
// the gifts to show as chips: every running timer, in ZERO_GIFT's order so a chip never changes place
export function activeGifts(timers) {
  return TIMED_KINDS.filter(kind => timers[kind] > 0).map(kind => ({ kind, secs: timers[kind] }));
}

// m:ss of the seconds left, rounded up so a running gift never reads 0:00
export function giftClock(secs) {
  const whole = Math.max(0, Math.ceil(secs));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
```

- [ ] **Step 4:** run `node --test tests/advent.test.mjs`; all pass.

- [ ] **Step 5:** commit `feat(advent): pure helpers for the gift chips (#1727)`.

### Task 2: Strings (en, de)

**Files:** `strings.js`

- [ ] **Step 1:** in the `en` block after `giftFinale` (`strings.js:~179`) add:

```js
  giftNameTurbo: 'Turbo',
  giftNameNitro: 'Nitro',
  giftNameGrip: 'Winter tyres',
  giftNameMoon: 'Moon gravity',
  giftNameSparkle: 'Glitter trail',
  giftNow: 'Works right away.',
```

- [ ] **Step 2:** in the `de` block after `giftFinale` (`strings.js:~1229`) add:

```js
  giftNameTurbo: 'Turbo',
  giftNameNitro: 'Nitro',
  giftNameGrip: 'Winterreifen',
  giftNameMoon: 'Mondschwerkraft',
  giftNameSparkle: 'Glitzerspur',
  giftNow: 'Wirkt ab sofort.',
```

- [ ] **Step 3:** run the repo's strings parity test if one exists (`ls tests | grep -i string`; run only that file with `node --test`). Expected: pass, both languages have the same keys.

### Task 3: Chip row markup and CSS

**Files:** `index.html`

- [ ] **Step 1:** in the `#tl` block, after `<div id="pips">...</div>` (`index.html:~617`), add:

```html
    <div id="giftchips" hidden></div>   <!-- #1727: one chip per running Advent gift, filled by renderGiftChips -->
```

- [ ] **Step 2:** after the `#tl .cps` rule (`index.html:25`) add:

```css
#giftchips{display:flex;flex-wrap:wrap;gap:4px 6px}#giftchips[hidden]{display:none}   /* #1727: a wrapping row inside the plate, so it can never overlap another HUD part */
#giftchips .chip{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border:2px solid var(--steel-l);border-radius:12px;background:rgba(20,23,29,.82);color:var(--cream);font-size:13px;font-weight:800;line-height:1.3;white-space:nowrap}
#giftchips .chip b{font-weight:800;color:var(--sun);min-width:2.6em;text-align:right}
```

- [ ] **Step 3:** in the existing `@media (pointer:coarse) and (max-height:500px)` block (`index.html:~416`, next to the `#tl{padding-top:3px...}` rule) add `#giftchips .chip{font-size:11px;padding:0 6px}`.

### Task 4: Glue in `game.js`

**Files:** `game.js`

- [ ] **Step 1:** add `activeGifts, giftClock` to the import from `./advent.js` (`game.js:14`).

- [ ] **Step 2:** after `adventGiftLine` (`game.js:~1399`) add:

```js
const GIFT_NAMES = { turbo: 'giftNameTurbo', nitro: 'giftNameNitro', grip: 'giftNameGrip', moon: 'giftNameMoon', sparkle: 'giftNameSparkle' };
let giftChipKey = '';
// #1727: one chip per running gift (icon, name, m:ss); the DOM is touched only when the shown text changed
function renderGiftChips() {
  const list = activeGifts(NET.session ? ZERO_GIFT : GIFT);
  const key = list.map(({ kind, secs }) => `${kind}:${giftClock(secs)}`).join('|') + window.GG_LANG;
  if (key === giftChipKey) return;
  giftChipKey = key;
  const box = $('giftchips');
  box.hidden = list.length === 0;
  box.replaceChildren(...list.map(({ kind, secs }) => {
    const chip = document.createElement('span'), time = document.createElement('b');
    chip.className = 'chip'; chip.dataset.kind = kind; time.textContent = giftClock(secs);
    chip.append(`${ADVENT_ICONS[kind]} ${tr(GIFT_NAMES[kind])}`, time);
    return chip;
  }));
}
```

The key includes `window.GG_LANG`, so a language switch rebuilds the chips.

- [ ] **Step 3:** in `adventGiftLine` return `... + ' ' + tr('giftNow')`: restructure so both branches append it (day 24 and the normal branch).

- [ ] **Step 4:** in `stepAdvent`, call `renderGiftChips();` directly after `if (!ADVENT_ON) return;` and before the `NET.session` early return, so a session hides the chips.

- [ ] **Step 5:** the existing `gg-langchange` listener at the end of the advent block: add `giftChipKey = ''; renderGiftChips();`.

- [ ] **Step 6:** run `node --test tests/advent.test.mjs`; still green. Commit `feat(advent): show running gifts as HUD chips with a countdown (#1727)`.

### Task 5: Browser test

**Files:** `tests/test_advent.py`

- [ ] **Step 1:** append a test (add `import re` at the top) after `test_tree_calendar_opens_due_doors_only`, reusing `open_game`, `ADVENT`, `needs_world`:

```python
@needs_world
def test_gift_chip_shows_and_does_not_overlap_the_hud(server):   # #1727
    with sync_playwright() as p:
        b, page = open_game(p, server, "?advent=1")
        assert page.evaluate("() => document.querySelector('#giftchips').hidden") is True
        got = page.evaluate("() => window.__mm.adventOpen(1)")   # day 1 = turbo, 90 s
        page.wait_for_function("() => document.querySelectorAll('#giftchips .chip').length === 1", timeout=60000)
        chip = page.inner_text("#giftchips .chip")
        toast = page.inner_text("#toast")
        boxes = {}
        for size in ({"width": 1280, "height": 720}, {"width": 390, "height": 844}, {"width": 640, "height": 360}):
            page.set_viewport_size(size)
            boxes[size["width"]] = page.evaluate("""() => {
              const r = (s) => { const e = document.querySelector(s); if (!e || e.offsetParent === null) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
              return { chips: r('#giftchips'), others: ['#tr', '#tc', '#navi', '#pausebtn'].map(r), vw: innerWidth, vh: innerHeight };
            }""")
        b.close()
    assert got == "turbo"
    assert "Turbo" in chip and re.search(r"\d:\d\d", chip), chip
    assert "Works right away" in toast, toast
    for v in boxes.values():
        c = v["chips"]
        assert c and c[0] >= 0 and c[2] <= v["vw"] and c[3] <= v["vh"], v
        for o in v["others"]:
            if o:
                assert c[2] <= o[0] or o[2] <= c[0] or c[3] <= o[1] or o[3] <= c[1], (c, o)
    assert page.errors == []
```

- [ ] **Step 2:** commit and push the branch first (rule: push before browser verification), then run only this file in the foreground with a long timeout: `python3 -m pytest tests/test_advent.py -k gift_chip -x` (use the GPU browser via `PW_CDP_ENDPOINT` as the repo's page tests do, SwiftShader only as fallback).

### Task 6: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** get the time with `TZ=Europe/Zurich date '+%F %H:%M'` and add under `[Unreleased]` / `### Added`, newest first:

```markdown
- `<date time>` A running **Advent gift** now shows as a small **chip** at the top left with its **countdown** (for example 🚀 Turbo 1:12) and the door message says it **works right away**.
```

- [ ] **Step 2:** commit `docs(changelog): Advent gift chips (#1727)`; push.

### Task 7: Hand-off

**Files:** none (verification only)

- [ ] **Step 1:** confirm `git status` is clean, the branch is pushed, and the PR body says `Closes #1727`. No further tests.
