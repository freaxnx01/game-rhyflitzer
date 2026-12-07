# On foot: jump back to the car (#584) — design

## Intent

Someone who walked far from the parked car (#202) should not have to walk all the way back.
One key puts the walker beside the driver's door, facing the car; then Z gets in as usual.
Today Z far from the car only toasts `footTooFar` (`game.js:5305`, `strings.js:280`/`1244`).

## Goals

- On foot, **Q** places the walker beside the parked car from anywhere on the same level.
- The same action is reachable from the **command search** (F1 / Ctrl+P help row) and the phone's **☰ menu**.
- `footTooFar` and the F1 help name the new key; de and en.
- Afterwards Z gets in exactly as before (the walker stands within `WALKER.enterReach`).

## Non-goals

- No "Mein Fahrzeug" entry in the J landmark search. J on foot already runs `resetCar()` → `endFoot()`
  (`game.js:4813`), i.e. J moves car *and* walker; a car target there would mean a second, different
  jump semantics inside one dialog.
- No camera flight or fade. The walker's look already snaps on a big turn (`LOOK_EASE.snap`, `foot.js:66`),
  same as the hard cut of `getOut`/`leaveTrain`.
- No cross-level jump (lift, ring, room below).

## Anti-goals

- Moving the car (that is R / J). Q moves only the walker.
- Getting stuck inside the car's collider or a wall: the spot must pass the same `footFree` test as getting out.

## Approaches

1. **Q = jump to the door (chosen).** A pure helper picks the first free `exitSpots` spot (driver's side first)
   and the heading that faces the car; `game.js` applies it. Fits the AC ("danach steigt Z wie gewohnt ein").
2. **Q = get straight in.** Simpler, but skips the "Z as usual" step the AC asks for and gives no chance to
   look at the car first. Kept only as the fallback when no door spot is free.
3. **Z far away jumps instead of toasting.** No new key, but a mistyped Z would teleport the walker; the issue
   asks for a separate function and for `footTooFar` to name it.

## Design

### Key

`KeyQ` is free on foot: it is in `FOOT_BLOCKED` (`foot.js:115`) only because Q is the loco's switch key
(`train.js:198`) — the car does nothing with it either. `footKeyAction('KeyQ')` returns `'back'` (indoors too).
`controls.js` WALK table gets `menu('backToCar', ['KeyQ'], 'menuBackToCar')`, so the ☰ menu on phones lists it and
`actionFor('foot'|'indoors', 'KeyQ') === 'backToCar'`.

### Pure helper (`foot.js`)

```js
export function backToCarSpot(car, size, isFree, cfg = WALKER)
// -> { x, z, th } of the first free exitSpots(car, size, cfg) spot, th facing the car centre; null if none is free
```

### Game wiring (`game.js`)

`backToCar()` next to `getIn()`:

- return silently while `LIFT_RIDE.busy`, a Ferris ride (`RIDE.s.phase !== 'idle'`) or `cableRiding()` (same guards as `pressZ`);
- if `FOOT.car.level !== LEVELS.id` → toast `footBackOtherLevel`, nothing else;
- `spot = backToCarSpot(FOOT.car, CAR_SIZE, (x, z) => footFree(x, z, FOOT.car.y))`;
  no spot → `getIn()` (direct boarding — it then passes the reach test);
- else: `FOOT.hover = false`, `FOOT.vy = 0`, `FOOT.view = FOOT.eye = FOOT.mv = null` (camera snaps, eye not eased),
  `P.x/z = spot`, `P.y = groundH(spot.x, spot.z, FOOT.car.y + 1)`, `P.th = spot.th`, velocities 0, `FOOT.pitch = 0`,
  toast `footBack`.

`getOut()` stores `level: LEVELS.id` in `car0` (`game.js:5296`). `leaveTrain` re-uses `TRAIN.car`, which already
came from `getOut`, so it carries the level. A missing `level` (old state) counts as same level.

Keydown: in the existing `if (FOOT.on) { const fa = footKeyAction(...) ... }` branch, `if (fa === 'back') backToCar();`.

Test hook `window.__mm.backToCar = () => { backToCar(); return window.__mm.foot(); }` is **not** needed: the
Playwright test presses the real key.

### Strings (`strings.js`, en + de)

| key | en | de |
|---|---|---|
| `footTooFar` | `Walk back to the car to get in · Q takes you there` | `Geh zurück zum Auto, um einzusteigen · Q bringt Dich hin` |
| `footBack` | `Back at the car · Z gets in` | `Zurück beim Auto · Z steigt ein` |
| `footBackOtherLevel` | `The car is on another level` | `Das Auto ist auf einer anderen Ebene` |
| `menuBackToCar` | `Back to the car` | `Zurück zum Auto` |
| `keyFootBack` | `on foot: back to the car, from anywhere` | `zu Fuss: zurück zum Auto, von überall` |

### Help / command search (`index.html`)

New row after the `keyFoot` row (`index.html:620`):
`<kbd data-cmd="KeyQ">Q</kbd><span data-i18n="keyFootBack">on foot: back to the car, from anywhere</span>`.
The command search filters these rows (`helpfilter.js`) and dispatches `KeyQ`, so the Ctrl+P entry comes for free.

### Changelog

One `[Unreleased]` / Added entry, timestamped, `<kbd>Q</kbd>`.

## Tests

- `tests/foot.test.mjs`: `backToCarSpot` driver's side first and facing the car; skips a blocked spot; `null` when all blocked;
  `footKeyAction('KeyQ')` → `'back'` outdoors and indoors; strings test extended with the three new foot keys;
  `footTooFar` mentions Q in both languages.
- `tests/controls.test.mjs`: `actionFor('foot'|'indoors','KeyQ') === 'backToCar'`, it is a ☰ menu entry; train keeps Q as `switchLeft`.
- `tests/test_on_foot.py`: get out, walk 3 s away, Q → within 2.5 m reach, facing the car, toast; then Z → in the car at the car pose.

## Left to the builder

Exact placement of the new code lines; the wording of the toasts may be polished as long as the tests' key facts hold.
