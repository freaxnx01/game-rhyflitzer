# Fahnenklau Implementation Plan

**Goal:** Multiplayer mode Fahnenklau: one car carries a flag, bumping the carrier steals it, first to hold it 60 s wins.

**Architecture:** Pure `netflag.js` rules; `netcodec.js` gains the `'flag'` start mode and host-only `flag` message; `game.js` wires it like the race (#837): host detects contacts, owns state, broadcasts; all devices render it.

**Spec:** `docs/superpowers/specs/2026-12-08-fahnenklau-design.md`

## Global Constraints

- `FLAG = { win: 60000, guard: 2500, countdown: 4000 }` (ms) exported from `netflag.js`. `CODE_VERSION` becomes `8`.
- A guest sends nothing flag-related; the host receiving `flag` does `NET.bad++` and ignores it.
- Game code in `game.js`; strings in `strings.js` (`en`, `de`); peer names via `textContent`.
- CHANGELOG `[Unreleased]` → `### Added`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`.
- Playwright foreground; push first.

## Review Focus

- Holder leaves → least-time player gets it; one opponent left → over.
- Steal in the guard or far above/below refused.
- Forged `flag` (ms > 60000, duplicate ids, foreign holder) refused.

---

### Task 1: Pure rules `netflag.js`

**Files:** Create `netflag.js`; Test `tests/netflag.test.mjs`

**Interfaces:** Consumes `carContact`, `BUMP_DY` (`netbump.js`). Pure, new objects (spread). `createFlag` → `{ holder, guardUntil: now+FLAG.guard, last: now, times:{id:ms}, names:{id:name}, over:false, winner:null }`; `tickFlag` adds `now-last` to the holder, clamps at `FLAG.win`; `stealFlag` → `{ok, flag}`, ticks first; `dropFlagPlayer`: holder gone → least time (tie lower id), fresh guard; <2 left → `over`, `winner` most time (tie lower id); `flagTaker(holderShape, [{id,shape,dy}])` → id|null, skips `|dy| > BUMP_DY`, deepest `carContact(...).pen`; `flagRows` → `[{id,name,ms,holder}]`, ms desc, tie lower id; `flagMessage` guard = `round(max(0,guardUntil-now))`.

- [ ] **Step 1: Failing tests.** `L` = Anna 0, Ben 1, Cleo 2; `F(h,t=0)=createFlag(L,h,t)`; `sh(x)=carShape(x,0,0,{shape:'circle',r:1.3},1)`.
  - `FLAG_values`: equals the constraint
  - `createFlag_guardFromStart`: `F(1,1000)`: holder 1, guardUntil 3500, times `{0:0,1:0,2:0}`; steal →0 at 2000 not ok
  - `tickFlag_addsToHolderOnly`: `tickFlag(F(1),1500).times` = `{0:0,1:1500,2:0}`
  - `tickFlag_reachesWin_overWithWinner`: `tickFlag(F(2),61000)`: times[2] 60000, over, winner 2
  - `stealFlag_afterGuard_movesFlagAndRestartsGuard`: `stealFlag(F(0),1,3000)`: ok, holder 1, times[0] 3000, guardUntil 5500
  - `stealFlag_duringGuard_refused`: after that steal, steal back at 4000 not ok, at 5500 ok
  - `stealFlag_toHolderOrStranger_refused`: `F(0)` at 9000 to 0, to 3: not ok
  - `stealFlag_whenOver_refused`: `tickFlag(F(0),60000)`, steal →1 at 60001 not ok
  - `dropFlagPlayer_holderLeaves_passesToLeastTime`: `F(1)`, steal →2 at 4000, →0 at 9000, drop 0 at 10000: holder 1, `times[0]` undefined, guardUntil 12500
  - `dropFlagPlayer_oneLeft_over`: lobby 0,1; `F(0)`; drop 1 at 5000: over, winner 0
  - `flagTaker_overlap_returnsDeepest`: `sh(0)` vs `{id:1,shape:sh(2.4),dy:0}`,`{id:2,shape:sh(1.5),dy:0}` → 2; `_apart_null`: `sh(5)` → null; `_farAboveOrBelow_null`: `sh(1)`, `dy:3` → null
  - `flagRows_sortedByTimeThenId`: `F(2)` ticked 4000, steal →0 at 4000: `[id,ms,holder]` = `[2,4000,false],[0,0,true],[1,0,false]`
  - `flagTarget_chaserPointsAtHolder_holderAtNearest`: pos 0:(0,0), 1:(10,0), 2:(3,0); `(1,0,p)` = `{id:0,x:0,z:0}`; `(0,0,p)` = `{id:2,x:3,z:0}`; empty Map → null
  - `pickFirstHolder_usesRng`: `(L,()=>0)` → 0; `()=>0.99` → 2
  - `flagLocksSwitch_runningOnly`: null false; `{view:null}` true; `{view:{over:true}}` false
  - `flagMessage_shape`: `flagMessage(F(1),1000)` = `{type:'flag',holder:1,guard:1500,over:false,rows:` Anna 0, Ben 1, Cleo 2 each `{id,name,ms:0}` `}`
- [ ] **Step 2: Run, expect FAIL:** `node --test tests/netflag.test.mjs`
- [ ] **Step 3: Implement** `netflag.js`.
- [ ] **Step 4: Run, expect PASS:** `node --test tests/netflag.test.mjs`
- [ ] **Step 5: Commit:** `feat(multiplayer): Fahnenklau rules module (#1164)`

### Task 2: Wire format

**Files:** Modify `netcodec.js` (`CODE_VERSION`, `START_MODES`, `parseStart`, `VALIDATORS`); Test `tests/netcodec.test.mjs` (rename `codeVersion_is7` → `codeVersion_is8`)

- [ ] **Step 1: Failing tests** (via `parseMessage(JSON.stringify(m), CTX)`). `FM = {type:'flag',holder:1,guard:1200,over:false,rows:[{id:0,name:'Anna',ms:3000},{id:1,name:'Ben',ms:0}]}`.
  - `codeVersion_is8`: `CODE_VERSION` 8
  - `parseMessage_flagStart_valid`: `{type:'start',mode:'flag',t0:5000,now:1000,holder:2}` returned unchanged
  - `parseMessage_flagStart_badHolder_null`: holder 4, -1, 1.5, undefined → null
  - `parseMessage_flag_valid`: `FM` returned equal
  - null from `FM` variants: `parseMessage_flag_msOverWin_null` (a row ms 60001), `_duplicateIds_null` (rows `[r0, r0]`), `_holderNotInRows_null` (holder 3), `_guardOutOfRange_null` (guard -1, 2501, NaN), `_overNotBoolean_null` (over 1)
  - `parseMessage_flag_extraFieldsDropped`: extra `evil` and per-row `x` → equals `FM`
- [ ] **Step 2: Run, expect FAIL:** `node --test tests/netcodec.test.mjs`
- [ ] **Step 3: Implement.** `CODE_VERSION = 8`; `START_MODES = ['cruise','race','flag']`. `parseStart`: `'flag'` needs finite `t0`, `now`, integer `holder` 0..`MAX_PLAYERS-1`. New `parseFlag` (`VALIDATORS.flag`): `holder` int 0..3, `guard` finite 0..`FLAG.guard`, `over` boolean, `rows` 1..`MAX_PLAYERS` of `{id` int 0..3, `name` via `cleanName`, `ms` finite 0..`FLAG.win}`, unique ids, holder among ids; fresh object, only those fields.
- [ ] **Step 4: Run, expect PASS:** `node --test tests/netcodec.test.mjs`
- [ ] **Step 5: Commit:** `feat(multiplayer): flag message on the wire (#1164)`

### Task 3: Game wiring

**Files:** `index.html:1063` (button after `#mprace`); `game.js` (symbols named in the steps, by function name); `strings.js`; `CHANGELOG.md`; Test `tests/test_multiplayer_flag.py`

**Interfaces:** `NET.flag = { t0, go, shown, state, view, sentAt }` (`state` host-only); `NET.lastMode` ∈ `'race'|'flag'`; `netStartSession(mode, t0, course, holder)`; `__mm.netFlag()` → `{ go, holder, guard, over, rows, flagOn, result }` (`flagOn` = car id with the roof flag or null; `result` = `#mpresult` row texts or null); host-only `__mm.netFlagFinish()` runs `tickFlag(state, state.last + FLAG.win)` and broadcasts.

- [ ] **Step 1: Failing two-page test** `test_flag_mode_steal_guard_and_result(pair)` (helpers as in `tests/test_multiplayer_bump.py`):
  1. connect, ready, host clicks `#mpflag`; both `netFlag().go`; guest sees the host's `holder` and `flagOn === holder`
  2. host waits 2600 ms; both `stepped(true)`; guest `place`s at host `x+1.0`, same z, heading `-rot[1]`; host waits for `netContacts()` to hold id 1; 5 × `tick(1/60)` both
  3. both: holder is the other player; 20 more ticks in contact: unchanged, `guard > 0`
  4. both `stepped(false)`; guest `rows.length == 2`; host `netFlagFinish()`; both `result !== null`; host `#mprematch` visible, guest's not; `net(p)["bad"] == 0`; no errors
- [ ] **Step 2: Run, expect FAIL**: `pytest tests/test_multiplayer_flag.py`
- [ ] **Step 3: Lobby + start.** Button `#mpflag` (`data-i18n="mpFlag"`; `renderLobby`, lobby handlers like `#mprace`). Click: `pickFirstHolder(NET.lobby, Math.random)`, `t0 = now + FLAG.countdown`, broadcast `{type:'start',mode:'flag',t0,now,holder}`, `NET.lastMode='flag'`, `netStartSession('flag', t0, null, holder)`; guest `start` (`netGuestMessage`) likewise; host `state = createFlag(...)`, guests a lobby-built `view`; `netRematch` follows `lastMode`.
- [ ] **Step 4: Host step.** `stepNetFlag(dt)` beside `stepNetRace`: `tickFlag`; past `guardUntil` build `others` (own car if a guest holds, `NETCARS` poses via `sampleRemote(entry.track, hostNow())`, `dy = pose.y - holderY`), none while own car is `FOOT.on`/`FLY.on`; `flagTaker` → `stealFlag`; broadcast `flagMessage` on steal/over, else every 250 ms. `netHostDrop`: `dropFlagPlayer` + broadcast; `netHostMessage`: `flag` → `NET.bad++`.
- [ ] **Step 5: `netApplyFlag(msg)`:** store `view`; holder changed → toast (`flagYouHave`/`flagHas`/`flagYouLost`), `SFX.checkpoint()`, roof flag (`THREE.Group` at `entry.roof`, blinks ~6 Hz while `view.guard > 0`), `renderFlagBoard()`; `over` → `closePause()` + result.
- [ ] **Step 6: HUD.** `renderFlagBoard()` (beside `renderNetBoard`) fills `#netboard`/`#netpos` (` 🚩` on holder; `nb-right` = `tr('flagHeld', s)`; `#netpos` = `flagYouHave`/`tr('flagChase', name)`). `stepRace` cruise: `R.target = NET.flag?.go ? { ...flagTarget(NET.you, holder, positions), flag:true, n:name } : null`; `hud` `cpname`: `flagTarget`/`flagChaserTarget`. `raceBlocksSwitch` also `flagLocksSwitch(NET.flag)`; `netEndSession` clears `NET.flag`; `showNetResult` from `flagRows`.
- [ ] **Step 7: Strings** en / de: `mpFlag` "Steal the flag" / "Fahnenklau"; `flagYouHave` "You have the flag!" / "Du hast die Fahne!"; `flagHas` "{name} has the flag" / "{name} hat die Fahne"; `flagYouLost` "{name} stole your flag!" / "{name} hat Dir die Fahne geklaut!"; `flagChase` "Chase {name}" / "Jag {name}"; `flagTarget` "Flag: {name}" / "Fahne: {name}"; `flagChaserTarget` "Nearest chaser: {name}" / "Nächster Jäger: {name}"; `flagResultTitle` "Steal the flag — result" / "Fahnenklau — Ergebnis"; `flagHeld` "{s} / 60 s" (both).
- [ ] **Step 8: Hooks + CHANGELOG** (`__mm.netFlag`, `__mm.netFlagFinish`): `` `<timestamp>` New multiplayer mode **Fahnenklau**: bump the car with the **flag** to steal it, first to hold it 60 s wins. ``
- [ ] **Step 9:** `node --test tests/*.test.mjs`; commit `feat(multiplayer): Fahnenklau mode (#1164)`; `git push -u origin HEAD`.
- [ ] **Step 10:** `pytest tests/test_multiplayer_flag.py tests/test_multiplayer_bump.py tests/test_multiplayer_race_*.py`
