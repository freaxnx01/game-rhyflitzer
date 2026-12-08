# Limited nitro tank (#657) Implementation Plan

**Goal:** Time trial, Blitz, race track get a nitro tank: drains while boosting, refills slowly, bonus per knocked prop, HUD bar. MP host picks tank or unlimited in the lobby (default tank).

**Architecture:** Pure `nitro.js`; `game.js` feeds it N, `dt`, local knocks, gates only `P.nitro`. MP option copies the course option (#1285).

**Spec:** `docs/superpowers/specs/2026-12-07-nitro-tank-design.md`
## Global Constraints

- Game code in `game.js`; `NITRO = { drain: 0.25, refill: 0.04, rearm: 0.2, knockBonus: 0.2 }`.
- Limited modes `['trial','blitz','track']`; MP modes `['tank','endless']`, default `'tank'`, host choice in `localStorage['mm.mpNitro']`.
- Foot nitro (`foot.js`), heli nitro (`heli.js`), `SURP.turbo` do not touch the tank. Only local knocks refill (`onCount`, never `knockRemote`).
- Strings in en and de (real umlauts). Playwright in the foreground, after push.

## Review Focus

- **Holding N, empty tank:** still drives: `stepTank_heldWhileLocked_noBoostAndRefills`.
- **Restart on an empty tank** starts full (Task 3). **Prop reset** no bonus: `knockDelta_countReset_noBonus`.
- **Host without `nitro`:** guest uses `'tank'`: `parseStart_nitro_absent_stillValid`. **Malformed `nitro`:** message dropped (Task 2).

### Task 1: `nitro.js` — the pure tank

**Files:** Create `nitro.js`; Test `tests/nitro.test.mjs`

**Interfaces:** exports `NITRO`, `LIMITED_MODES`, `NITRO_MODES`, `NITRO_STORE` (values in Global Constraints); `nitroModeFrom(v) -> 'tank'|'endless'`; `nitroLimited(mode, mpNitro = null)`; `fullTank() -> { level: 1, locked: false }`; `stepTank(tank, held, dt) -> { tank, boost }` (pure); `addKnockBonus(tank, knocks) -> tank`; `knockDelta(prev, now)` = `max(0, now - prev)`, 0 if `now < prev`.

- [ ] **Step 1: Failing tests**
  - `NITRO_table_values`: all constants.
  - `nitroLimited_singlePlayer_onlyRaceModes`: true for trial, blitz, track; false for cruise, hunt, delivery, tutorial, future, view.
  - `nitroLimited_multiplayer_hostChoiceWinsOverMode`: `('cruise','tank')` true; `('trial','endless')` false.
  - `nitroModeFrom_unknown_defaultsToTank`: `'endless'`, `'tank'` pass; `undefined`, `null`, `'turbo'`, `1` give `'tank'`.
  - `stepTank_held_drainsAndBoosts`: full tank held dt 1: boost true, level 0.75, unlocked.
  - `stepTank_fullTank_lastsFourSeconds`: 600 held steps of 0.01: boosted 3.95 to 4.05 s; locked.
  - `stepTank_heldWhileLocked_noBoostAndRefills`: level 0 locked, held dt 1: boost false, level 0.04, locked.
  - `stepTank_reachesRearm_unlocks`: level 0 locked, released 500 steps of 0.01: unlocked, level >= `NITRO.rearm`.
  - `stepTank_released_refillsAndClampsAtOne`: released dt 1: 0.5 to 0.54; 0.99 to 1.
  - `stepTank_doesNotMutateInput`: input unchanged.
  - `addKnockBonus_addsPerKnock_clampsAndUnlocks`: 1 knock on level 0 locked: 0.2, unlocked; 3 knocks on 0.9: 1.
  - `knockDelta_countReset_noBonus`: `(3,5)` 2; `(5,0)` 0; `(4,4)` 0.
- [ ] **Step 2: Fail:** `node --test tests/nitro.test.mjs`
- [ ] **Step 3: Implement.** `boost = held && !locked && level > 0`; boosting drains `drain·dt` (lock at 0), else refills `refill·dt` (cap 1; unlock at `rearm`); `addKnockBonus` unlocks alike.
- [ ] **Steps 4-5:** pass; commit `feat(nitro): pure tank module for limited nitro (#657)`

### Task 2: `nitro` on the wire

**Files:** Modify `netcodec.js:205-216` (`parseStart`), `:318-326` (`parseLobby`), `netrace.js:68-73` (`lobbyMessage`); Test `tests/netcodec.test.mjs`, `tests/netrace.test.mjs`

**Interfaces:** `lobbyMessage(lobby, you, course = 'turn', nitro = 'tank')` adds `nitro`. Parsed `lobby` and `start` (`cruise`, `race`) carry `nitro` **only when** valid; invalid makes the whole message `null`.

- [ ] **Step 1: Failing tests** (reuse `P`; `L` = `{type:'lobby', you:0, region:'hochrhein', cls:'B', players:[{id:0,name:'A',car:null,paint:null,ready:false}]}`)
  - `parseLobby_nitro_validAbsentAndInvalid`: `nitro:'endless'`/`'tank'` kept; `L` has no `nitro` key; `'turbo'`, `1`, `null` give `null`.
  - `parseStart_nitro_cruiseAndRace`: `{type:'start',mode:'cruise',nitro:'endless'}` and `{type:'start',mode:'race',t0:5000,now:1000,course:2,nitro:'tank'}` parse deepEqual to themselves; cruise `'turbo'` and race `7` give `null`.
  - `parseStart_nitro_absent_stillValid`: `{type:'start',mode:'cruise'}` parses deepEqual to itself.
  - `lobbyMessage_nitro_defaultTankAndPassedThrough` (`netrace.test.mjs`, `createLobby('hochrhein','Host')`): default `'tank'`; 4th arg `'endless'` passes.
- [ ] **Step 2: Fail:** `node --test tests/netcodec.test.mjs tests/netrace.test.mjs`
- [ ] **Step 3: Implement.** `nitroField(m)` in `netcodec.js` (`{}` if undefined, `{ nitro }` if in `NITRO_MODES`, else `null` rejects) for `parseLobby` and both `parseStart` branches; add the `lobbyMessage` param.
- [ ] **Steps 4-5:** `node --test tests/*.test.mjs` passes; commit `feat(net): carry the host's nitro mode in lobby and start (#657)`

### Task 3: Single-player tank, HUD bar, knock bonus

**Files:** Modify `game.js` (imports ~59, knock deps `:2162`, `stepCar` `:6032-6035`, `startRace` `:6231`, `hud()` `:8785`, debug hooks ~`:6011`); `index.html` (`#nitrorow` in `#tl` after `#knockrow` line 562, CSS); `strings.js` (`nitroLabel` en ~411 / de ~1373); Test `tests/test_nitro_tank.py`

**Interfaces** (Task 4 uses): `NET.nitro` (`null` outside a session, else `'tank'|'endless'`); `nitroOn = () => nitroLimited(R.mode, NET.session ? NET.nitro : null)`; `NITRO_S = { tank: fullTank(), knocks: 0 }`; hooks `window.__mm.nitroTank() -> { on, level, locked, shown: !$('nitrorow').hidden }` and `setNitroLevel(l)` (`NITRO_S.tank = { level: l, locked: l <= 0 }`).

- [ ] **Step 1: Failing Playwright tests** (`open_page` from `test_blitz.py`; READY on `__mm.nitroTank`)
  - `test_trial_has_a_tank_that_drains_with_n_and_shows_in_the_hud`: `#startbtn`; `on`, `level == 1`, `shown`; hold `KeyN` until `level < 0.9`; `errors == []`.
  - `test_empty_tank_gives_no_nitro_flag_but_still_drives`: `setNitroLevel(0)`, hold N ~1 s: `__mm.drive().nitro == 0`, `.gas == 1`; level > 0.
  - `test_restart_refills_the_tank`: `setNitroLevel(0.1)`, restart (`grep "pauserestart\|restartRace" tests/*.py`); `level == 1`.
  - `test_cruise_has_no_tank_and_no_bar`: `#cruisebtn`; `on`, `shown` False.
  - `test_knocking_a_prop_tops_up_the_tank`: `setNitroLevel(0.1)`, `__mm.knockHit()` (`game.js:2163`), skip if null; `abs(level - 0.3) < 0.05`.
- [ ] **Step 2: Fail:** `python3 -m pytest tests/test_nitro_tank.py -x -q`
- [ ] **Step 3: Implement.** `stepCar`: `nitro` key still feeds `gas`; in `P.nitro = nitro || (SURP.turbo > 0 && gas) ? 1 : 0` use `nb` from `nitroBoost(held, dt)` (`nitroOn()`: `stepTank` each frame, `nb = boost`; else `nitro`). `startRace`: `NITRO_S.tank = fullTank()`. `onCount(n)`: `d = knockDelta(NITRO_S.knocks, n)`, store `n`, if `d && nitroOn()` `addKnockBonus`. `hud(dt)`: `#nitrorow` shown if `nitroOn()`, `#nitrofill` width = level, `.low` while locked.
- [ ] **Step 4: Markup, strings.** `div.cps#nitrorow[hidden]` (`data-i18n="nitroLabel"`, `.nitrobar > #nitrofill` `var(--sun)`), `.low` dimmed, `[hidden]` hides. `nitroLabel: 'Nitro'` en and de.
- [ ] **Steps 5-6:** node tests, `test_nitro_tank.py`, `test_blitz.py` pass; commit `feat(nitro): limited nitro tank in time trial and Blitz (#657)`

### Task 4: Lobby option — tank or unlimited

**Files:** Modify `index.html` (`#mpnitrorow` after `#mpcoursetext` line 1045; CSS beside `#mpcoursebtns` lines 494-497); `game.js` (`renderLobby` `:7149-7151`, click handler beside `:7772`, `lobbyMessage` calls `:7069`, `:7076`, `start` broadcasts `:7698`, `:7779`, `:7783`, guest `start` `:7097`, `netStartSession` `:7351`, `netEndSession`); `strings.js`; `CHANGELOG.md`; Test `tests/test_multiplayer_lobby_nitro.py`

**Interfaces:** `nitroMode()` = `nitroModeFrom(localStorage[NITRO_STORE])`, `'tank'` if storage throws; `netStartSession(mode = 'cruise', t0 = null, course = null, nitro = 'tank')`.

- [ ] **Step 1: Failing Playwright tests** (`connect` from `test_multiplayer_lobby.py`)
  - `test_host_picks_nitro_mode_and_guest_sees_it`: host `#mpnitrobtns button[aria-pressed=true]` has `data-nitro == "tank"`; guest has 0 buttons and `#mpnitrotext` contains `tank`; host clicks `button[data-nitro=endless]`; guest text contains `unlimited`.
  - `test_shared_cruise_uses_the_host_choice`: both ready, host `#mpgo`: `nitroTank().on` True on both; with `endless` picked first: False on both.
- [ ] **Step 2: Fail:** `python3 -m pytest tests/test_multiplayer_lobby_nitro.py -x -q`
- [ ] **Step 3: Implement.** Like the course row (`#mpnitrorow.mp-class`, `#mpnitrobtns`, `p#mpnitrotext.mp-hint`). `renderLobby`: `nitro = host ? nitroMode() : nitroModeFrom(lobby.nitro)`; host buttons `tank`/`endless` (`data-nitro`, `aria-pressed`, `mpNitroTank`/`mpNitroEndless`), guest `#mpnitrotext = tr('mpNitroIs', nitro)`. Host click stores under `NITRO_STORE`, `renderLobby(); netHostBroadcast();`. `nitroMode()` goes as 4th arg of both `lobbyMessage` calls and as `nitro` in every host `start` and host `netStartSession(...)`; guest passes `msg.nitro`. `netStartSession` sets `NET.nitro` **before** `startRace(...)`; `netEndSession` nulls it. Strings en: `mpNitroLabel` 'Nitro', `mpNitroTank` 'Tank', `mpNitroEndless` 'Unlimited', `mpNitroIs(m)` gives `Nitro: unlimited` for `'endless'`, else `Nitro: tank`; de: 'Nitro', 'Tank', 'Unendlich', `Nitro: unendlich` / `Nitro: Tank`.
- [ ] **Steps 4-5:** node and lobby pytest files pass. `CHANGELOG.md` `[Unreleased]` `### Added` (Zurich time): ``- `YYYY-MM-DD HH:MM` **Nitro** (<kbd>N</kbd>) now comes from a **tank** in time trial and Blitz; in multiplayer the host picks **tank or unlimited**.`` Commit `feat(nitro): host picks tank or unlimited nitro in the lobby (#657)`.
