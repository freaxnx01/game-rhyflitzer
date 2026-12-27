# False Crash Keeps Light Graphics: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A crash is stored apart from the player's graphics choice, ends after a clean run, and is not reported for a reload during the load or a discarded tab.

**Architecture:** The crash rules move into the pure module `gfxprofile.js` as a guard object with an injected store. `game.js` creates the guard before the world build and tells it when the load is done and when the page leaves. Settings reads one pure function for what the select shows.

**Tech Stack:** Vanilla ES modules, `node --test`, pytest with Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-gfx-false-crash-light-design.md`

## Global Constraints

- New key `mm.gfxCrash` (`GFX_STORE.crash`), values `light`, `retry`, `held`, or missing.
- Only `$('setgfx').onchange` writes `mm.gfx`.
- `pickProfile`, `spareTier`, `spareSettings` and `PROFILES` do not change.
- A `?gfx=light` or `?gfx=full` load never changes `mm.gfxCrash`.
- No migration of an existing `mm.gfx = light`.
- Do not run Playwright tests in the pipeline (see `AGENT-NOTES.md`, "No SwiftShader"). Write them; the PR's `Tests` workflow runs them. The node tests are the local gate.
- No new dependency. Do not bump `version.js`.

## Review Focus

- Blocked storage (every read returns null, every write is lost): the game starts on the normal profile (Task 1).
- Two tabs: another tab's token is neither a crash here nor cleared from here (Task 1).
- A choice made in Settings during a crash-forced run is not overwritten when the page leaves (Task 1).
- `pagehide` twice (back/forward cache): the state moves one step, not two (Task 1).
- A stored `full` plus a crash: the player can pick full again (Task 3).

---

### Task 1: The crash guard

**Files:** `gfxprofile.js`, `tests/gfxprofile.test.mjs`

**Interfaces:**
- Produces, all exported from `gfxprofile.js`:
  - `GFX_STORE.crash === 'mm.gfxCrash'`
  - `openGuard({ store, token, query, discarded }) -> { crashed: boolean, forced: boolean, loaded(): void, left(): void }`. `store` is `{ get(key) -> string | null, set(key, value), remove(key) }` and never throws. `token` is a string or `null`.
  - `withSpare(pick, { spare, query }) -> { profile, reason }`
  - `shownProfile({ choice, crash, spare, running }) -> 'light' | 'full'`. The first three are the raw stored strings or `null`.

- [ ] **Step 1: Write the failing tests**

In `tests/gfxprofile.test.mjs` extend the import with `openGuard, withSpare, shownProfile`. Add `crash: 'mm.gfxCrash'` to the expected object in `GFX_STORE_keys` (the spec adds a key). Append:

```js
// #2748: a crash is stored apart from the player's choice and ends after a clean run
const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); }, remove: (k) => { m.delete(k); } };
};
const open = (store, over = {}) => openGuard({ store, token: 'A', query: '', discarded: false, ...over });
const picked = (store, guard, over = {}) => pickProfile({ ...DESK, stored: store.get('mm.gfx'), loadingLeft: guard.forced, ...over });
const cleanRun = (store, over) => { const g = open(store, over); g.loaded(); g.left(); return g; };
const crashedRun = (store, over) => { const g = open(store, over); g.loaded(); return g; };   // killed: left() never runs

test('openGuard_crashWhilePlaying_lightCrashAndChoiceUntouched', () => {
  const s = memory(); crashedRun(s);
  const g = open(s);
  assert.equal(g.crashed, true);
  assert.deepEqual(picked(s, g), { profile: 'light', reason: 'crash' });
  assert.equal(s.get('mm.gfx'), null);
  assert.equal(s.get('mm.gfxCrash'), 'light');
});
test('openGuard_killedDuringTheLoad_isACrash', () => {
  const s = memory(); open(s);
  assert.equal(open(s).crashed, true);
});
test('openGuard_cleanRunAfterACrash_nextLoadIsTheDefault', () => {
  const s = memory(); crashedRun(s); cleanRun(s);
  assert.equal(s.get('mm.gfxCrash'), 'retry');
  const g = open(s);
  assert.equal(g.crashed, false);
  assert.deepEqual(picked(s, g), { profile: 'full', reason: 'default' });
});
test('openGuard_cleanRunAfterACrash_thePlayersOwnFullIsBack', () => {
  const s = memory({ 'mm.gfx': 'full' }); crashedRun(s);
  assert.equal(picked(s, cleanRun(s)).reason, 'crash');
  assert.deepEqual(picked(s, open(s)), { profile: 'full', reason: 'choice' });
});
test('openGuard_secondCrashOnTheRetry_staysLight', () => {
  const s = memory(); crashedRun(s); cleanRun(s); crashedRun(s);
  for (let i = 0; i < 3; i++) assert.deepEqual(picked(s, cleanRun(s)), { profile: 'light', reason: 'crash' });
  assert.equal(s.get('mm.gfxCrash'), 'held');
  assert.equal(s.get('mm.gfx'), null);
});
test('openGuard_crashOnTheForcedLightRun_isHeld', () => {
  const s = memory(); crashedRun(s); crashedRun(s); open(s);
  assert.equal(s.get('mm.gfxCrash'), 'held');
});
test('openGuard_cleanRetry_forgetsTheCrash', () => {
  const s = memory(); crashedRun(s); cleanRun(s); cleanRun(s);
  assert.equal(s.get('mm.gfxCrash'), null);
});
test('openGuard_reloadDuringTheLoad_isNoCrashAndKeepsTheState', () => {
  const s = memory(); open(s).left();
  assert.equal(open(s).crashed, false);
  const t = memory(); crashedRun(t); open(t).left();
  const g = open(t);
  assert.equal(g.crashed, false);
  assert.equal(g.forced, true);
  assert.equal(t.get('mm.gfxCrash'), 'light');
});
test('openGuard_discardedTab_isNoCrash', () => {
  const s = memory(); crashedRun(s);
  assert.equal(open(s, { discarded: true }).crashed, false);
  assert.equal(s.get('mm.gfxCrash'), null);
  const t = memory(); open(t);                                      // discarded while it was still loading
  assert.equal(open(t, { discarded: true }).crashed, false);
});
test('openGuard_discardedForcedLightRun_countsAsClean', () => {
  const s = memory(); crashedRun(s); crashedRun(s);                // the second run is the forced light one, state 'light'
  assert.equal(open(s, { discarded: true }).forced, false);
  assert.equal(s.get('mm.gfxCrash'), 'retry');
});
test('openGuard_leftTwice_movesOneStep', () => {
  const s = memory(); crashedRun(s);
  const g = cleanRun(s); g.left();
  assert.equal(s.get('mm.gfxCrash'), 'retry');
});
test('openGuard_choiceDuringTheRun_isNotOverwrittenOnLeaving', () => {
  const s = memory(); crashedRun(s);
  const g = open(s); g.loaded();
  s.set('mm.gfx', 'full'); s.remove('mm.gfxCrash');                 // what the Settings select does
  g.left();
  assert.equal(s.get('mm.gfxCrash'), null);
  assert.deepEqual(picked(s, open(s)), { profile: 'full', reason: 'choice' });
});
test('openGuard_fixedQuery_leavesTheStateAlone', () => {
  for (const state of ['light', 'retry', 'held']) {
    const s = memory({ 'mm.gfxCrash': state, 'mm.gfxPlaying': 'A' });
    cleanRun(s, { query: '?gfx=full' });
    assert.equal(s.get('mm.gfxCrash'), state);
  }
});
test('openGuard_otherTabsToken_isNoCrashAndIsNotCleared', () => {
  const s = memory({ 'mm.worldLoading': 'B' });
  const g = open(s);
  assert.equal(g.crashed, false);
  s.set('mm.worldLoading', 'B'); g.loaded();
  assert.equal(s.get('mm.worldLoading'), 'B');
  s.set('mm.gfxPlaying', 'B'); g.left();
  assert.equal(s.get('mm.gfxPlaying'), 'B');
});
test('openGuard_noTokenOrNoStorage_isNoCrash', () => {
  const s = memory(); cleanRun(s, { token: null });
  assert.equal(s.m.size, 0);
  const blocked = { get: () => null, set() {}, remove() {} };
  crashedRun(blocked);
  assert.deepEqual(picked(blocked, open(blocked)), { profile: 'full', reason: 'default' });
});
test('openGuard_junkState_isIgnored', () => assert.equal(open(memory({ 'mm.gfxCrash': '1' })).forced, false));

test('withSpare_forcesLightAndSaysWhy', () => {
  const full = { profile: 'full', reason: 'default' }, device = { profile: 'light', reason: 'device' };
  assert.deepEqual(withSpare(full, { spare: false, query: '' }), full);
  assert.deepEqual(withSpare(device, { spare: true, query: '' }), device);
  assert.deepEqual(withSpare(full, { spare: true, query: '' }), { profile: 'light', reason: 'crash' });
  assert.deepEqual(withSpare(full, { spare: true, query: '?spare=1' }), { profile: 'light', reason: 'query' });
});
test('shownProfile_forcedLightHidesTheChoice', () => {
  const shown = (over) => shownProfile({ choice: null, crash: null, spare: null, running: 'full', ...over });
  assert.equal(shown({}), 'full');
  assert.equal(shown({ choice: 'light' }), 'light');
  assert.equal(shown({ choice: 'ultra' }), 'full');
  assert.equal(shown({ choice: 'full', crash: 'light', running: 'light' }), 'light');
  assert.equal(shown({ choice: 'full', crash: 'held', running: 'light' }), 'light');
  assert.equal(shown({ choice: 'full', spare: '1', running: 'light' }), 'light');
  assert.equal(shown({ choice: 'full', crash: 'retry', running: 'light' }), 'full');
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/gfxprofile.test.mjs`
Expected: FAIL, `gfxprofile.js` does not export `openGuard`.

- [ ] **Step 3: Implement in `gfxprofile.js`**

- `GFX_STORE` gets `crash: 'mm.gfxCrash'`. Extend the comment above it and the file header by one clause each.
- `openGuard`, in this order:
  1. Read whether the loading and the playing token are this tab's. `crashed` = one of them is, and not `discarded`.
  2. Work out the state from the table in the spec. An unknown stored value counts as missing. `discarded` with this tab's playing token counts as a clean run before this load. With a fixed `?gfx=` query the stored state stays as it is.
  3. Store the state (a missing state removes the key), remove the playing token, and set the loading token unless `token` is null.
- `forced` is true for the states `light` and `held`.
- `loaded()` removes the loading token if it is this tab's and sets the playing token unless `token` is null.
- `left()` removes this tab's own tokens. After `loaded()`, without a fixed query, and only if the stored state still equals the one from step 2, it stores the state after a clean run.
- Keep the clean-run and the crash step as two small functions, not exported, so that the table reads off the code.
- `withSpare` returns `pick` unchanged unless `spare` is true and `pick.profile` is `full`. Then it returns light with reason `crash`, or `query` when the query has `spare=1`.

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/*.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(gfx): keep a crash apart from the graphics choice (#2748)"`

---

### Task 2: The game uses the guard

**Files:** `game.js`, `tests/gfxprofile.test.mjs`, `tests/test_gfx_profile.py`

**Interfaces:**
- Consumes: `openGuard`, `withSpare` from Task 1.
- Produces: `GFX.guard` (the object `openGuard` returned). `GFX.armed` stays; `GFX.tabToken` goes away once unused.

- [ ] **Step 1: Write the failing tests**

Append to `tests/gfxprofile.test.mjs` (put the import with the others):

```js
import { readFileSync } from 'node:fs';
test('game_onlySettingsWritesTheChoice', () => {
  const writes = readFileSync(new URL('../game.js', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('setItem(GFX_STORE.choice'));
  assert.equal(writes.length, 1);
  assert.ok(writes[0].startsWith("$('setgfx').onchange"));
});
```

In `tests/test_gfx_profile.py` add the helper below, replace `test_flag_left_loads_light_with_hint` with the version here (the spec replaces the sticky choice it checked), and add the reload test:

```python
# a kill leaves the tab's token behind; the game's own pagehide clears it, so this later listener puts it back
KILL = """() => { const t = sessionStorage.getItem('mm.gfxTab');
  addEventListener('pagehide', () => localStorage.setItem('mm.worldLoading', t)); }"""
STATE = """() => ({ gfx: window.__mm.gfx(), stored: localStorage.getItem('mm.gfx'), crash: localStorage.getItem('mm.gfxCrash'),
  toast: document.getElementById('toast').textContent })"""


def reload_ready(page):
    page.reload()
    page.wait_for_function(READY, timeout=T)
    page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)


def test_flag_left_loads_light_once_with_hint(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
        page.evaluate(KILL)
        reload_ready(page)
        crashed = page.evaluate(STATE)
        reload_ready(page)                          # the light run was clean: the default again
        after = page.evaluate(STATE)
        b.close()
    assert crashed["gfx"]["reason"] == "crash" and crashed["gfx"]["profile"] == "light", crashed
    assert crashed["stored"] is None and crashed["crash"] == "light", crashed      # #2748: never the player's key
    assert "did not finish" in crashed["toast"], crashed
    assert after["gfx"]["reason"] == "default" and after["gfx"]["profile"] == "full", after
    assert after["stored"] is None and after["crash"] == "retry", after
    assert "did not finish" not in after["toast"], after
    assert errors == []


def test_reload_during_the_load_is_no_crash(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 1280, "height": 720}, locale="en-US").new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/data/terrain_*.mmh", lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        held = []                                   # the build awaits this texture, so the load cannot finish
        page.route("**/textures/asphalt_sisseln.jpg", lambda r: held.append(r))
        page.goto(f"{server}/index.html", wait_until="commit")
        page.wait_for_function("""() => localStorage.getItem('mm.worldLoading') !== null
          && localStorage.getItem('mm.worldLoading') === sessionStorage.getItem('mm.gfxTab')""", timeout=T)
        page.unroute("**/textures/asphalt_sisseln.jpg")
        page.reload()
        page.wait_for_function(READY, timeout=T)
        state = page.evaluate(STATE)
        b.close()
    assert state["gfx"]["profile"] == "full" and state["gfx"]["reason"] == "default", state
    assert state["stored"] is None and state["crash"] is None, state
    assert errors == []
```

- [ ] **Step 2: Run the node test and see it fail**

Run: `node --test tests/gfxprofile.test.mjs`
Expected: FAIL in `game_onlySettingsWritesTheChoice`, 2 writes instead of 1.

- [ ] **Step 3: Implement in `game.js`**

In the `GFX` block (`game.js:297-317`):
- Build `store` from `localStorage`, with try/catch around each of `get`, `set`, `remove`. `ls` becomes `store.get`.
- Create the guard with `query: location.search` and `discarded: !!document.wasDiscarded`, before `pickProfile`. Pass `loadingLeft: guard.forced` to `pickProfile` and `crashed: guard.crashed` to `spareTier`.
- Directly after creating the guard: `addEventListener('pagehide', guard.left)`. `left` must not depend on `this`.
- Remove the `#A10` write, the `crashed` line and the direct writes of the loading and playing tokens. Keep the `mm.gfxSpare` write.
- `prof = withSpare(pick, { spare, query: location.search })`. Read `mm.gfxRan` for `spareTier` first, then write `prof.profile` to it.
- Return `guard` in place of `tabToken`.

In `maybeClearGfxFlag` (`game.js:8445`): after `GFX.armed = false` call `GFX.guard.loaded()`. Remove the token code and the `pagehide` listener below it. Keep the comments that still hold; move the one about a second tab to `openGuard`.

At `game.js:12991` the toast condition becomes `GFX.guard.crashed && GFX.reason === 'crash'`.

`tests/earlyfetch.test.mjs` looks for the text `const GFX = (() => {`; keep it.

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/*.test.mjs` and `python3 -m py_compile tests/test_gfx_profile.py`
Expected: PASS. Do not run the browser tests here; the PR's `Tests` workflow does. `tests/test_gfx_spare.py` must stay green there unchanged.

- [ ] **Step 5: Commit**

`git commit -m "fix(gfx): a reload during the load is no crash, light ends after a clean run (#2748)"`

---

### Task 3: Settings says why, and full can be picked again

**Files:** `game.js`, `strings.js`, `CHANGELOG.md`, `tests/test_gfx_profile.py`

**Interfaces:**
- Consumes: `shownProfile` and `GFX_STORE.crash` from Task 1; `KILL` and `reload_ready` from Task 2.
- Produces: string key `setGfxCapCrash` in `en` and `de`.

- [ ] **Step 1: Write the browser test**

Append to `tests/test_gfx_profile.py`:

```python
def test_full_can_be_picked_again_after_a_crash(server):
    """#2748: with a stored 'full' the select used to show full while light ran, so picking full changed nothing."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.wait_for_function("() => window.__mm.gfx().loading === null", timeout=10000)
        page.evaluate("() => localStorage.setItem('mm.gfx', 'full')")
        page.evaluate(KILL)
        reload_ready(page)
        page.click("#settingsbtn")
        row = "() => ({ value: document.getElementById('setgfx').value, cap: document.getElementById('setgfxcap').textContent, reloadHidden: document.getElementById('setgfxreload').hidden, crash: localStorage.getItem('mm.gfxCrash') })"
        before = page.evaluate(row)
        page.select_option("#setgfx", "full")
        after = page.evaluate(row)
        page.click("#setgfxreload")
        page.wait_for_function(READY, timeout=T)
        reloaded = page.evaluate("() => window.__mm.gfx()")
        b.close()
    assert before["value"] == "light" and before["reloadHidden"] is True and before["crash"] == "light", before
    assert "stopped unexpectedly" in before["cap"], before
    assert after["value"] == "full" and after["reloadHidden"] is False and after["crash"] is None, after
    assert "stopped unexpectedly" not in after["cap"], after
    assert reloaded["profile"] == "full" and reloaded["reason"] == "choice", reloaded
    assert errors == []
```

- [ ] **Step 2: Implement**

- `strings.js`, next to `setGfxCap` in both languages:
  - en: `'light, because the game stopped unexpectedly · a new choice applies after a reload'`
  - de: `'leicht, weil das Spiel unerwartet abgebrochen ist · eine neue Wahl gilt nach dem Neuladen'`
- `game.js`: replace `gfxChoice()` with `gfxShown()`. It returns `shownProfile` for the stored choice, crash state and spare flag, with `running: GFX.profile`, and reads the storage safely. Use it at both places that had `gfxChoice() ?? GFX.profile`: `renderSettings` and `window.__mm.settings`.
- `renderSettings`: the caption is `setGfxCapCrash` while `GFX.reason === 'crash'` and `gfxShown() === 'light'`, else `setGfxCap`.
- `$('setgfx').onchange`: also remove `GFX_STORE.crash`, next to the spare removal.
- Rewrite the comment above the old `gfxChoice`: it says the row shows the choice over a crash's forced light, which is no longer true.

- [ ] **Step 3: Changelog**

Add at the top of the first `### Fixed` list under `## [Unreleased]`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Die **Grafik** bleibt nicht mehr für immer auf «leicht», nur weil Du die Seite beim Laden neu geladen hast oder das Chromebook den Tab schlafen gelegt hat. Nach einem echten Absturz läuft das Spiel einmal leicht und versucht es dann wieder normal. Steht Deine Grafik noch auf «leicht»? Stell sie in den **Einstellungen** einmal auf «voll».
  - en: The **graphics** no longer stay on light for good just because you reloaded the page while it was loading or the Chromebook put the tab to sleep. After a real crash the game runs on light once and then tries the normal graphics again. Still on light? Set it to full once in **Settings**.
```

- [ ] **Step 4: Run the node tests**

Run: `node --test tests/*.test.mjs` and `python3 -m py_compile tests/test_gfx_profile.py`
Expected: PASS.

- [ ] **Step 5: Commit**

`git commit -m "fix(ui): Settings shows a crash's light graphics and lets you pick full (#2748)"`

The PR body says that the browser tests were written but not run locally, and that the PR's `Tests` run is their evidence.
