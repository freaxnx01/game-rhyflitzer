# On/off settings as sliding switches (#1061): design

## Intent

Six on/off settings show their state as the text of the button that flips
them: `Music: on` on the start screen (`#musicbtn`, `index.html:727`), `on` /
`off` inside the five switch buttons of the Settings dialog (`#setsound`,
`#setmusic`, `#setshuffle`, `#setkeybar`, `#sethints`, `index.html:896-917`)
and `On` / `Off` on the armchair button of the car select (`#cschair`,
`index.html:942`). The player cannot tell whether the text is the current
state or what a click will do. The browser-game overlay rule (`UI Controls`,
reference `toggle-switch.md`, freaxnx01/ai-instructions PR #60) answers this
with a sliding switch: a fixed label names the setting, the knob position and
colour are the state, nothing inside the button says on/off.

## Goals

- One shared switch component (`.sw`) in `index.html`'s CSS, used by all six
  controls; the state lives in `aria-checked` only.
- Mouse, touch, keyboard (<kbd>Space</kbd> / <kbd>Enter</kbd>) and screen
  reader (`role="switch"` + `aria-checked` + a name) all work.
- `#musicbtn` keeps its place and its steel-plate look in the secondary row of
  the start bar; it just stops saying `on` / `off`.
- Unused strings go: `setOn` / `setOff` and `chairOn` / `chairOff` in both
  languages. `menuMusicOn` / `menuMusicOff` **stay**: the radio display toast
  at `index.html:5392` (`radioShow('📻 ' + tr(S.menuOn ? 'menuMusicOn' : 'menuMusicOff'))`)
  still reads them; a toast is a status line, not a button.

## Non-goals

- `#stylebtn2` ("Style: Original"): multi-value, a segmented control is a
  separate issue. `#mpready`, the fullscreen button, the `#ttdirs` /
  `#mpclassbtns` / paint swatches / garage tiles: actions or radio groups
  (`aria-pressed` single-select), not on/off settings.
- The `#radiopanel` power button (⏻, touch only): an icon button with a fixed
  `aria-label`, already compliant with the reference's compact-bar form.
- No `.switch-state` helper text next to the track (the reference marks it
  optional). The on/off knob is readable without colour: the knob moves 20 px
  and its contrast inverts (cream knob on a dark track off, ink knob on a green
  track on).

## Anti-goals

- A second state source: never set text from the state again. `renderSettings`'s
  `sw()` helper and `renderMusicBtn` write `aria-checked` and nothing else.
- Blurring the Settings / car-select switches after a click. Inside those
  dialogs the game keys are swallowed (`settingsKeyAction`, `carselKeyAction`
  return `'ignore'` / `'pass'`), so focus must stay where Tab put it.
- A new file, a framework, or an `<input type="checkbox">` (the native checkbox
  cannot be styled to the game's look and would change every existing test
  selector).

## The look (design decisions)

Palette from `:root` (`index.html:13`): `--ink #14171d`, `--cream #f5efe0`,
`--steel #7d8593`, `--steel-l #b9bfc9`, `--sun #ffc61a`, `--go #7fe0a0`.

**Track** (the `<button class="sw">` itself or, for `#musicbtn`, a `<span
class="sw">` inside the button): 44 × 24 px, `border-radius: 12px`, `border: 2px
solid var(--steel)`, `box-sizing: border-box`, background `#3a404b` when off,
`var(--go)` with border `var(--go)` when on. Green, not sun yellow: the
`.btn:hover` gradient and every "selected" idiom in the game are yellow, so a
yellow track would vanish on a hovered `#musicbtn`; green is the `--go` colour
the HUD already uses for "real / live".

**Knob**: 16 px circle, `position: absolute; top: 2px; left: 2px`, cream when
off, ink when on, `transform: translateX(20px)` when on. `transition: transform
.15s, background .15s` on knob and track; none under
`@media (prefers-reduced-motion: reduce)`.

**Touch target**: the standalone switch button is `min-width: 56px; min-height:
44px`, `display: inline-flex; align-items: center; justify-content: center`,
`background: none; border: 0; padding: 0; cursor: pointer`, with the 44 × 24
track as an inner `<span class="sw-track"><span class="sw-knob"></span></span>`.
So the markup is the same for all six:

```html
<button id="setsound" class="sw" type="button" role="switch" aria-checked="true" aria-labelledby="setsoundlabel"><span class="sw-track" aria-hidden="true"><span class="sw-knob"></span></span></button>
```

`#musicbtn` keeps `class="btn small"` (the secondary row's flex rules at
`index.html:318` key on `.btn`) and adds `role="switch"`, `aria-checked`, a
label span and the same track:

```html
<button id="musicbtn" class="btn small sw-btn" type="button" role="switch" aria-checked="true" style="text-transform:none"><span data-i18n="setMusic">Music</span><span class="sw-track" aria-hidden="true"><span class="sw-knob"></span></span></button>
```

`.sw-btn{gap:10px}` so the label and the track sit apart; the accessible name
is the label span's text (`setMusic`: "Music" / "Musik"), which is also what
the Settings row calls the same switch. On the result screen the button flips
the car radio (#1118); the name stays "Music", as the old text did.

**Focus ring**: `.sw:focus-visible .sw-track{outline:3px solid var(--sun);outline-offset:3px}`
on the standalone switch; `#musicbtn` keeps `.btn:focus-visible`. The old
`#cschair` rules (`index.html:519-521`) go; `#cschair` is a plain `.sw`.

**Labels**: Settings rows already have `.st-label` spans with ids and
`aria-labelledby`. The car select gets `id="cschairlabel"` on the existing
`.cs-label` div in `#cschairrow`, and `#cschair` gets
`aria-labelledby="cschairlabel"`; `aria-pressed` goes.

## Behaviour

- `renderSettings` (`index.html:7284`): `sw = (id, on) => $(id).setAttribute('aria-checked', String(on))`.
- `renderMusicBtn` (`index.html:7205`): sets `aria-checked` (not
  `aria-pressed`), no `textContent`.
- `renderCarSel` (`index.html:7351`): `$('cschair').setAttribute('aria-checked', String(CHOICE.chair === true))`, no `textContent`.
- Click handlers are unchanged (`index.html:7206, 7296-7302, 7360`); a native
  `<button>` toggles on <kbd>Space</kbd> / <kbd>Enter</kbd> by itself.
- **Keyboard trap on the start screen**: after a mouse click `#musicbtn`
  keeps focus, and the next <kbd>Enter</kbd> (a player trying to start) would
  flip the music again (the i18n.js lesson, CLAUDE.md). `#musicbtn`'s click
  handler blurs the button when the click came from a pointer (`e.detail > 0`;
  keyboard activation has `detail === 0`, so Tab users keep their place), as
  the radio panel already does at `index.html:8616`. Only `#musicbtn`: the
  dialog switches must keep focus (anti-goals).
- Language change: `rerenderAll` → `applyStaticStrings` fills the
  `data-i18n` span; `renderMusicBtn` and `renderSettings` stay on the
  `gg-langchange` listener (`index.html:8915`).
- `window.__mm.*` hooks are untouched; tests read `aria-checked` instead of
  text.

## Tests to change

Every test that reads these buttons' text or `aria-pressed`:

- `tests/test_settings.py:55-66` (`text: "off"` → drop `text`), `:110-121`
  (`btn` text and `pressed` on `#musicbtn` → `checked`; `text: "on"` on
  `#setmusic` → drop).
- `tests/test_radio.py:88` (`"Music: off" in inner_text` → `aria-checked == "false"`),
  `:186-193` (`text` / `pressed` → `checked`).
- `tests/test_keybar.py:86-101` (`label` → `aria-checked`).
- `tests/test_carselect.py:386-389, 436-437` (`pressed` / `text` → `checked`).
- `tests/strings.test.mjs:308-311` (`setOn` / `setOff` assertions go; the
  key-parity test at line 8 covers the removal).
- New: one Playwright test for the shared component (`tests/test_switches.py`,
  small, start screen only): every `[role=switch]` has no text node that reads
  on/off/ein/aus, has a non-empty accessible name, flips `aria-checked` on
  <kbd>Space</kbd>, and `#musicbtn` loses focus after a mouse click but keeps
  it after a keyboard toggle; `.sw` buttons measure ≥ 44 px tall.

## What is left to the builder

Exact CSS line placement (next to `.btn.small`, `index.html:182`), the
Settings-row grid at 600 px (`index.html:304`; the 56 px switch fits the
existing `auto` column), and the CHANGELOG wording.
