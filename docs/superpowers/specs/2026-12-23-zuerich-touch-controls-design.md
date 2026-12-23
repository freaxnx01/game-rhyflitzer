# Zürich PoC: touch controls (#2217) — design

## Intent

On the maintainer's Galaxy Tab A8 the Zürich PoC loads, but nobody can steer it, so nobody can judge how smoothly it
drives. Touch driving (gas, brake, steer) in the manner of the Hochrhein game fixes that on tablets and phones.

## Goals

- With a coarse primary pointer: joystick bottom left (steer), ▲ gas and ▼ brake/reverse bottom right, ↺ above ▲ (the `R` reset).
- Steering is analog. Stick and button work at the same time (two thumbs).
- The controls cover neither the minimap, the speed panel, the credit line nor the fps line, on a tablet and on a phone.
- With a mouse and keyboard nothing changes, neither look nor behaviour.

## Non-goals

A ☰ menu, handbrake, nitro, camera button, touch flight (`F` has no touch way in), idle fading, performance work, and
any edit to the Hochrhein game's files.

## Approaches

1. **PoC module on the game's `touch.js` (chosen).** `bindStick` is imported from the root `touch.js`; a small
   `js/zuerich-touch.js` owns the state and the two hold buttons; `driveInput` adds the touch state to the keys, the way
   `heliInput(keys, touch)` does since #1091. Analog steering, no root file edited.
2. **Synthetic key events from the buttons.** Smallest diff, but steering would be all or nothing and a lost `pointerup`
   leaves a key held.
3. **Move the game's markup, CSS and `holdButton` into a shared module.** Less duplication, but it refactors `game.js`
   and releases Hochrhein for a PoC feature.

## Layout (coarse pointer only)

```text
+--------------------------------------------------------------+
| Zürich · Altstadt                 [⛶][Street View][Golden…]  |
| … 60 fps · v0.x                                              |
| +--------+                                                   |
| | minimap|                                                   |
| +--------+                                                   |
|                                                              |
|  .----.                                               (↺)    |
| (  o   )              42 km/h                    (▼)  (▲)    |
|  '----'              Verfolgung                              |
|        © OpenStreetMap contributors · ©swisstopo · …         |
+--------------------------------------------------------------+
```

- Controls stand 48 px (plus safe area) above the bottom edge, so the credit line stays readable, and 16 px (plus safe
  area) from the sides. Stick 104 px, ▲ and ▼ 64 px, ↺ 44 px, as in the game.
- The minimap moves from bottom left to top left under the title. Its size is fixed at 200 px in JS (`MINI_CSS`), so on
  screens at most 500 px high there is no room beside the stick and it is hidden.
- The speed panel moves to the bottom centre. The keyboard hint bar is hidden.
- The debug and patrol panels get a maximum height and scroll, so `?debug=1` never covers ▲, ▼ or ↺.
- The controls lie above the HUD (z 10) and below the map overlay (z 20), dialogs and loading screen.

## Behaviour

- State `{ x, y, g, b }`. Gas = key or ▲, brake = key or ▼, steer = keys plus stick x, clamped to [-1, 1]. Missing
  touch fields count as 0. Stick y does nothing in the car, as in the game.
- The engine sound hears ▲ like the gas key.
- While flying the touch state does not reach the parked car or the sound. While the patrol drives, touch is ignored, as the keys are.
- Release, `pointercancel` and a lost pointer capture end a hold. Window blur, opening the jump dialog and `__poc.reset()` clear the state.
- ↺ does exactly what `R` does.
- The controls' accessible names exist in German and English and follow the language toggle.
- `__poc.touch()` returns a copy of the state for the tests.

## Testing

Node tests for `driveInput` with touch, for the touch module's state and for the strings. One browser test file on a
touch context. The pipeline has no GPU browser, so the PR's `Tests` workflow is the evidence for the browser tests.
