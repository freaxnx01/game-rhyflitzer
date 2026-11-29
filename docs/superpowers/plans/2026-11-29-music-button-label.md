# Music button label (#1118) Implementation Plan

**Goal:** `#musicbtn` shows the on/off of what it actually switches: the car radio while a run is on (also the result screen and the MP lobby after a race), the menu music otherwise.
**Spec:** `docs/superpowers/specs/2026-11-29-music-button-label-design.md`
**Files:** `settings.js`, `index.html`, `tests/settings.test.mjs`, `tests/test_radio.py`, `CHANGELOG.md`.
Run `node --test tests/settings.test.mjs` and the one new Playwright test. Do not run the full suite.
`musicShownOn` is a new name. `grep -n "musicShownOn" index.html *.js` found nothing on 2026-11-29.

## Task 1 - Failing unit test

In `tests/settings.test.mjs`, add `musicShownOn` to the import from `../settings.js` (line 4), then add:

```js
test('musicShownOn_InRunOrNot_ReadsTheSwitchTheControlsFlip', () => {
  assert.equal(musicShownOn({ inRun: true, on: false, menuOn: true }), false);    // result screen, radio off
  assert.equal(musicShownOn({ inRun: true, on: true, menuOn: false }), true);
  assert.equal(musicShownOn({ inRun: false, on: false, menuOn: true }), true);    // start screen: the menu music
  assert.equal(musicShownOn({ inRun: false, on: true, menuOn: false }), false);
});
```

Run `node --test tests/settings.test.mjs`. It should fail because `musicShownOn` is not exported yet.

## Task 2 - The pure rule

In `settings.js`, right after `musicCaptionKey` (last line), add:

```js
export const musicShownOn = (r) => (r.inRun ? r.on : r.menuOn);   // #1118: the Music switch and #musicbtn both show what RADIO.cmd('power') flips
```

Run `node --test tests/settings.test.mjs`. It should pass.

## Task 3 - Wire it in index.html

1. Line 1143: add `musicShownOn` to the `./settings.js` import.
2. Line 6950: replace `renderMusicBtn` with:

```js
function renderMusicBtn() { const on = musicShownOn(RADIO.state()), b = $('musicbtn'); b.textContent = tr(on ? 'menuMusicOn' : 'menuMusicOff'); b.setAttribute('aria-pressed', String(on)); }   // #735 / #549; #1118: the radio while a run is on (result screen, MP lobby after a race)
```

3. In `renderSettings` (line ~7028), change `musicOn = r.inRun ? r.on : r.menuOn` to `musicOn = musicShownOn(r)`.
4. In `RADIO.cmd` (line 5168), change `apply(); renderSettings();` to `apply(); renderSettings(); renderMusicBtn();`.
5. In `RADIO.tick` (line 5189), inside `if (run !== S.inRun) { ... }`, add `renderMusicBtn();` right after `apply();`.

`renderMusicBtn` is a function declaration, so it is hoisted. `tick` and `cmd` only run after `RADIO` exists, so `RADIO.state()` is safe there.

Check: `grep -n "r.inRun ? r.on : r.menuOn" index.html` prints nothing.

## Task 4 - One Playwright test

In `tests/test_radio.py`, after `test_radio_off_ends_the_menu_song_at_the_run_start`, add:

```python
def test_music_button_on_the_result_screen_switches_the_radio_and_says_so(server):
    """#1118: after a finish the run is still on, so #musicbtn flips the radio; its label must follow."""
    with sync_playwright() as p:
        b, page, errors, music = open_game(p, server)
        start_run(page)
        page.keyboard.press("5")
        page.wait_for_function("() => !window.__mm.radio().on", timeout=T)
        page.evaluate("() => window.__mm.finishNow()")
        page.wait_for_function("() => !document.getElementById('overlay').hidden", timeout=T)
        btn = lambda: page.evaluate("() => ({ text: document.getElementById('musicbtn').textContent, pressed: document.getElementById('musicbtn').getAttribute('aria-pressed') })")
        assert btn() == {"text": "Music: off", "pressed": "false"}
        page.click("#musicbtn")
        page.wait_for_function("() => window.__mm.radio().on && window.__mm.radio().playing.fm", timeout=T)
        assert btn() == {"text": "Music: on", "pressed": "true"}
        page.click("#musicbtn")
        page.wait_for_function("() => !window.__mm.radio().on", timeout=T)
        assert btn() == {"text": "Music: off", "pressed": "false"}
        assert errors == [], errors
        b.close()
```

Run it in the foreground only, with a generous timeout:
`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_radio.py -k "result_screen or radio_off_ends or keys_drive" -x`
(the new test plus two neighbours that prove the plain paths are unchanged).

## Task 5 - Changelog

Under `## [Unreleased]` → `### Fixed`, newest first, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Der **Musik**-Knopf auf dem Startbildschirm zeigt nach einem **Rennen** (auch in der **Mehrspieler**-Lobby) wieder richtig an, ob das **Autoradio** läuft, und schaltet es sichtbar ein und aus.
```

Commit: `fix(audio): the music button shows the radio it switches after a run (#1118)`.
