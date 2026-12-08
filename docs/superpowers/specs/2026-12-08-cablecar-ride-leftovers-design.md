# Cable car: the ride's leftovers from #581 — design

Issue: #1478 (follow-up to #581, PR #1410). Written headless by `/enrich --quick --headless --accept-low` on 2026-12-08;
nobody reviewed the calls below before dispatch, and they are listed as assumptions in the issue body.

## Intent

The Seilbahn Sisslerfeld ride (end of the *Sisslerfeld tomorrow* tour) works, but five rough edges were left out of
#581 on purpose. This change closes all five so the ride feels finished on a phone and on a keyboard, the scenery
does not show a mast standing in a forest, and the real game loop is covered by a test.

## Goals

1. **Phone:** while the walker is aboard (riding or arrived), the on-foot touch controls are gone: no joystick, no
   jump button, no yellow context button, no ☰ menu. What remains is looking around by dragging on the screen and the
   existing pause button (`#pausebtn`, outside `#touch`). That is the ride set the issue asks for.
2. **<kbd>J</kbd>:** ignored while the cabin travels (`CABLE.ride.phase === 'riding'`). Once the cabin has `arrived`,
   J works again as before (opens the jump dialog), which is a clean way out at the far station.
3. **Mast 1** stands on open ground south of the riparian forest on the Swiss bank, not inside it.
4. **One Playwright test** boards the cabin and lets the real `frame()` body (via the existing stepped-capture hook
   `__mm.tick`) carry it to the top station — no `cableRideSim`.
5. **Eye height:** boarding resets `FOOT.eye` (the eased eye offset) to `null`, like every other teleport
   (`platHopGo`, `__mm.place`, `endFoot`).

## Non-goals

- No change to the ride's speed, route length, cabins, stations or the mast's height.
- No tree-clearing mechanism (forests stay exactly as the world file draws them).
- No change to <kbd>O</kbd> / <kbd>I</kbd> or other dialogs during the ride (only J is named in the issue).
- No new control context in `controls.js`: the keyboard bar already has its own ride set (`CABLE_BAR`).

## Anti-goals

- The walker must never be stranded: Esc → pause → *End tour* keeps working mid-ride, and J works after arrival.
- The touch controls must come back the moment the ride ends (`endFoot`, End tour, mode switch).

## How the parts work today (evidence)

- `game.js:1936` `boardCable()` zeroes speeds and `FOOT.mv/view` but not `FOOT.eye`; `game.js:5187` (`platHopGo`)
  and `game.js:5396` (`endFoot`) do reset it. `FOOT.eye` is the `easeEye` state (`foot.js:70`), whose `off` lags the
  camera behind a vertical step.
- `game.js:4571` the keydown handler: `if (e.code === 'KeyJ' && $('overlay').hidden) { … openJump('jump'); }` has no
  ride guard; a jump teleports and `endFoot()` (`game.js:5395`) ends the ride mid-air. Z, E, F and the hover toggle
  are already guarded with `cableRiding()` (`game.js:5194`, `5319`, `5397`).
- `game.js:4599-4607` `stepTouch(ctx, act)` writes `#touch[data-ctx]` and the E button; its signature string
  `touchSig` decides when to rewrite. `index.html:388-389` hides buttons per `data-ctx` with CSS. While riding,
  `controlContext()` (`game.js:5197`) still returns `'foot'`, so stick, jump (`#tG`) and ☰ (with Z/J rows) show.
- `game.js:1925` `stepCable()` already toggles `body.cableride` (used by `index.html:358` to hide the speedo).
- `cablecar.js:26` mast 1 at `{ x: 1046, z: -395 }`. Data probe of `data/world_hochrhein.json`: forest ring 138
  covers x = 1046 from z = -416 to -374 — the mast stands in its middle. The forest's landward edge runs
  `[967.6, -403.1] → [1015.5, -398.4] → [1107.8, -321.3]`. At `z = -352` the mast is 16.1 m from that edge, 25.5 m
  from the nearest building (id 993158962), 122 m from the nearest road, 399 m from the rail; the rope's lowest
  point over the river becomes 42.9 m (≥ `clear.water` 40), rope length stays 554 m.
- `game.js:9159` `__mm.tick(dt)` runs `frame(dt)` unclamped in stepped mode (`__mm.stepped(true)`); the rAF loop
  clamps dt to 0.05 s (`game.js:9140`), so a 92 s ride would take far too long headless.

## Approaches considered

**Mast 1**

- **A (chosen): move the mast to `z = -352`**, the open ground between the forest edge and the DSM works. One
  number in `cablecar.js` plus the forest edge as data with a unit test, the same pattern `rhine`/`rail` use.
- B: clear the trees around the mast's foot. Forest trees come from the world file's rings, built for every era;
  a future-only clearing would need a new exclusion mechanism in the tree builder. Much bigger, and changes today's
  world look when the tour is off unless made era-aware.
- C: move the mast north of the forest. Impossible: at x = 1046 the forest reaches the south bank (z ≈ -417).

**Touch**

- **A (chosen): a ride variant of `data-ctx`** — `stepTouch` writes `data-ctx="cable"` while `cableAboard()`, and one
  CSS rule hides stick, `#tG`, `#tB`, `#tH`, `#tE` and `#tMenu`. Pause stays on `#pausebtn`, look stays the canvas drag.
- B: a new `cable` context in `controls.js` with a ☰ containing only Pause. Touches the shared table, its tests and
  `conflicts()` for one menu row that duplicates `#pausebtn`.

**J**

- **A (chosen): ignore J while `phase === 'riding'`**, consistent with Z/E/F.
- B: let J queue an exit at the next station. Adds ride state for a key that only a curious player presses.

**Frame test**

- **A (chosen): stepped mode + `__mm.tick(0.5)` in one `page.evaluate` loop** until `phase === 'arrived'`.
- B: real rAF loop with a test-only speed multiplier. Adds a test knob to game state; still slow under swiftshader.

## Design

1. `game.js` `boardCable()`: add `FOOT.eye = null;`. `__mm.foot()` gains `eye: FOOT.eye && { ...FOOT.eye }` so a
   test can read it.
2. `game.js` keydown: the J clause becomes
   `if (e.code === 'KeyJ' && $('overlay').hidden && CABLE.ride.phase !== 'riding') { … }` (the `preventDefault` stays
   inside, so J during the ride is simply dropped).
3. `game.js` `stepTouch`: `const ride = cableAboard();` joins `touchSig`; `$('touch').dataset.ctx = ride ? 'cable' : ctx;`.
   `index.html` next to line 389:
   `#touch[data-ctx=cable] :is(#tStick,#tG,#tB,#tH,#tE,#tMenu,#tMenuList){display:none}   /* #1478: the cabin carries the walker -- look by dragging, pause on #pausebtn */`.
   `stepTouch` must still run every frame during the ride (it is called from `stepKeybar` / the frame body; verify).
4. `cablecar.js`: mast 1 → `{ x: 1046, z: -352, g: <terrainAt measured>, y: 54.0 }`; new data
   `forest: [[967.6, -403.1], [1015.5, -398.4], [1107.8, -321.3]]` (the riparian forest's landward edge, ring 138 of
   the world file) and `clear.forest: 12`. The comment block explains where the numbers come from. `g` is measured in
   the browser with `__mm.terrainAt(1046, -352)` (terrain file loaded), rounded to 0.1, as #581 did.
5. `tests/cablecar.test.mjs`: a test that every mast keeps `clear.forest` from the `forest` polyline and lies on its
   landward (south, larger z) side.
6. `tests/test_cablecar.py`: (a) frame-path ride test, (b) J ignored while riding / works after arrival, (c) eye reset,
   (d) phone ride set via a `has_touch=True` context.
7. `CHANGELOG.md` `[Unreleased]` entry.

## Left to the builder

- Exact assertion thresholds of the frame test (e.g. the walker within 3 m of `top.z`, the tour result shown).
- Whether (b) and (c) share one boot with the frame test to save Playwright time.
