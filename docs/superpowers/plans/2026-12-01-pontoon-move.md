# Pontoon bridge move (#1278) Implementation Plan

**Goal:** U at a Rhine bank while a pontoon bridge stands elsewhere takes the old bridge down and lays a new one here (one bridge always). Multiplayer: the host decides.
**Spec:** `docs/superpowers/specs/2026-12-01-pontoon-move-design.md`
**Files:** `pontoon.js`, `netsync.js`, `index.html`, `strings.js`, `tests/pontoon.test.mjs`, `tests/netsync.test.mjs`, `tests/test_multiplayer_pontoon.py`, `CHANGELOG.md`.
Run `node --test tests/pontoon.test.mjs tests/netsync.test.mjs` and the one new Playwright test, in the foreground, under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Do not run the full suite.
Before naming anything new in `index.html`: `grep -n "function <name>\|const <name>" index.html`. `pontoonHostOp`, `pontoonMove`, `pontoonMoved`, `movePontoon` found nothing on 2026-12-01.

## Task 1 - Failing unit tests

In `tests/pontoon.test.mjs`, find the existing `pontoonPrompt` test (`grep -n pontoonPrompt tests/pontoon.test.mjs`) and add:

```js
test('pontoonPrompt_DeckElsewhereAtBank_ReadsMove', () => {
  const deck = {};
  assert.equal(pontoonPrompt(deck, true, false), 'move');    // a bridge stands, car at another bank
  assert.equal(pontoonPrompt(deck, true, true), 'remove');   // near the deck: take it down, as before
  assert.equal(pontoonPrompt(deck, false, false), null);     // not at a bank: nothing to offer
  assert.equal(pontoonPrompt(null, true, false), 'build');
});
```

In `tests/netsync.test.mjs`, add `pontoonHostOp` to the import from `../netsync.js` (line 4), then:

```js
test('pontoonHostOp_LayWhileDeckStands_IsAMove', () => {
  assert.equal(pontoonHostOp(false, 'lay'), 'lay');
  assert.equal(pontoonHostOp(true, 'lay'), 'move');
  assert.equal(pontoonHostOp(true, 'take'), 'take');
  assert.equal(pontoonHostOp(false, 'take'), null);
  assert.equal(pontoonHostOp(true, 'sync'), null);
  assert.equal(pontoonHostOp(false, undefined), null);
});
```

Run both files. Both new tests must fail (old prompt returns `null`; `pontoonHostOp` not exported).

## Task 2 - The pure rules

In `pontoon.js`, replace the last two lines of the prompt block (comment and `pontoonPrompt`) with:

```js
// the HUD line: 'remove' near a deck, 'move' at another bank while a deck stands (#1278), 'build' at a bank with none, else nothing
export function pontoonPrompt(deck, atBank, near) { if (deck) return near ? 'remove' : atBank ? 'move' : null; return atBank ? 'build' : null; }
```

In `netsync.js`, right after `pontoonAllowed`, add:

```js
// #1278: what the host does with a guest's pontoon message: a lay while a deck stands moves it (one bridge always); a take needs a deck; a sync is never an input
export function pontoonHostOp(hasDeck, op) {
  if (op === 'lay') return hasDeck ? 'move' : 'lay';
  if (op === 'take') return hasDeck ? 'take' : null;
  return null;
}
```

Run both test files again: all green.

## Task 3 - Strings (de and en)

In `strings.js`, English block after `pontoonRemoving` (line ~631):

```js
  pontoonMove: 'U · move the pontoon bridge here',
  pontoonMoved: (where) => where ? `Bridge at ${where} taken down` : 'Pontoon bridge taken down',
```

German block after `pontoonRemoving` (line ~1554):

```js
  pontoonMove: 'U · Pontonbrücke hierher verlegen',
  pontoonMoved: (where) => where ? `Brücke bei ${where} abgebaut` : 'Pontonbrücke abgebaut',
```

Change `keyPontoon` in both blocks: en `'pontoon bridge: build · move · remove (at the Rhine bank)'`, de `'Pontonbrücke: bauen · verlegen · abbauen (am Rheinufer)'`. Check how other tests assert string parity (`grep -ln "strings" tests/*.mjs`) and run those.

## Task 4 - Local U and the HUD (`index.html`)

1. HUD (`hud()`, line ~9107, the `pp` line): map the three values:
   `$('prompt').textContent = pp ? tr({ build: 'pontoonBuild', remove: 'pontoonRemove', move: 'pontoonMove' }[pp]) : '';`
2. Add a helper next to `stepPontoonWorld` (line ~6149), after the `grep` for the name:

```js
// #1278: replace the standing deck by a fresh line at this bank; the toast names where the old one stood (its near end's road)
function movePontoon(line) {
  const old = PONTOON.deck, where = roadNameAt(gridQuery(ROAD_GRID, old.a[0], old.a[1], 1), old.a[0], old.a[1]);
  PONTOON.deck = line; buildPontoonMeshes(line);   // buildPontoonMeshes frees the old group
  toast(tr('pontoonMoved', where), TOAST_S.event);
}
```

3. In `pressPontoon()` (line 6148): in the `if (PONTOON.deck)` branch, replace `if (!nearDeck(PONTOON.deck, P.x, P.z)) return;` so the branch only handles the near case, and let the not-near case fall to the lay path:

   - `const standing = PONTOON.deck && nearDeck(PONTOON.deck, P.x, P.z);` then `if (standing) { ...existing take/toggle code... } else { ...existing lay code... }`.
   - In the lay code, `crossingLine` already toasts errors and returns. After a good line: guest sends `lay` as before (also while a deck stands); host does `if (PONTOON.deck) movePontoon(line); else { PONTOON.deck = line; buildPontoonMeshes(line); toast(tr('pontoonBuilding'), TOAST_S.event); }`.
   - Not at any bank, deck standing: `crossingLine` returns `noBank` and the existing toast "Hier ist kein Rheinufer" shows, replacing today's silence. Keep that.
   - Keep the final `if (NET.session && NET.link) netBroadcastPontoon();` for the host.

4. Host handler (line ~7568): replace the two op branches with a switch on `pontoonHostOp(!!PONTOON.deck, msg.op)`:
   - `'lay'`: as today. `'move'`: `movePontoon(deckFromWire(msg.d))`. `'take'`: as today. `null`: `return`.
   - Keep the `pontoonAllowed` gate and `NET.bad++` line as they are. Add `pontoonHostOp` to the import from `./netsync.js` (line 1099).
5. `adoptPontoon` (line ~6171): the toast condition becomes `if (!had || had.dir !== deck.dir || !sameLine)`.

Run the unit tests. Open the page once with `python3 -m http.server` only if a console check is needed; the browser test below is the gate.

## Task 5 - One targeted Playwright test

In `tests/test_multiplayer_pontoon.py`, add one test using the existing `pair_world` fixture and helpers (`place`, `press_u`, `wait_on`, `same_ends`, `pontoon`, `start_session`; copy the setup of `test_a_bridge_one_player_lays_shows_and_toggles_for_everyone`). Second bank: pick a spot on the Rhine bank at least 150 m from `BANK` where `crossingLine` succeeds; find it once with a throwaway probe loop in the test's own helper over candidates (for example `BANK` shifted along x by +/-150, +/-300 m, placed facing north), taking the first where pressing U on a solo page gives `pontoon().on`. Pin the found spot as a constant `BANK2`.

```python
@needs_world
def test_u_at_a_second_bank_moves_the_one_bridge_for_everyone(pair_world):
    host, guest = pair_world.host, pair_world.guest      # as in the existing test
    # ... start_session, place both on BANK, as in the existing test
    press_u(host); wait_on(host); wait_on(guest)
    first = pontoon(host)
    assert pontoon(guest)["prompt"] == "remove"
    place(guest, BANK2, NORTH)
    assert pontoon(guest)["prompt"] == "move"             # the bug: this was None
    guest.wait_for_function("() => /hierher verlegen|move the pontoon/.test(document.querySelector('#prompt').textContent)", timeout=T)
    press_u(guest)                                        # the host decides, then syncs
    host.wait_for_function("(a) => window.__mm.pontoon().on && Math.abs(window.__mm.pontoon().a.x - a) > 50", arg=first["a"]["x"], polling=250, timeout=T)
    assert same_ends(pontoon(host), pontoon(guest))
    assert pontoon(host)["dir"] == 1
    leave_session(guest); leave_session(host)
```

The test must fail on main (guest prompt `None`) and pass after Task 4. Run only this test, foreground, with the `systemd-run` cap. Also run `tests/test_pontoon.py::test_remove_hint_and_u_only_near_the_built_bridge` once (the remove path must be unchanged); no other browser tests.

## Task 6 - Changelog and commit

In `CHANGELOG.md` under `[Unreleased]`, `### Added`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Press <kbd>U</kbd> at another Rhine bank to **move the pontoon bridge** there; the old one comes down, in multiplayer too.
```

Branch `fix/1278-pontoon-move`, Conventional Commit `fix(multiplayer): move the pontoon bridge when U is pressed at another bank (#1278)`, PR with `Closes #1278`.
