# Multiplayer signal flare (#1280) Implementation Plan

**Goal:** in a shared drive key 3 (outside the Ferris room) fires a flare over the own car: a rocket, a ball in the
player's paint colour that hangs a few seconds, a smoke trail, a ping on the others' minimap; 10 s cooldown.
Spec: `docs/superpowers/specs/2026-12-03-signal-flare-design.md` (read it: numbers and phases live there).

**Architecture:** pure `flare.js` + one new reliable message `flare` in `netcodec.js` (host stamps the id and relays,
like `knock`) + `index.html` wiring: key, scene objects, minimap rings, hooks.

**Global Constraints:**

- TDD per task: failing test, red, implement, green. Never edit a test to go green.
- `index.html` is one ES module: **grep every new top-level name first** (`grep -c -w NAME index.html` must print 0).
  Planned: `FLARES`, `FLARE_PINGS`, `flareSeen`, `flareSentAt`, `pressFlare`, `launchFlare`, `netSendFlare`, `netFlare`,
  `stepFlares`, `drawFlarePings` (all 0 on 2026-12-03). A clash hangs the page and every browser test times out.
- Do not touch the race HUD (`#netopp`, `#netpos`, `netRaceBoard`, standings): #1281 edits that area in parallel.
- Node: `node --test tests/flare.test.mjs tests/netcodec.test.mjs`. Browser: only `pytest tests/test_multiplayer_flare.py`,
  foreground, after pushing the branch. No full suite.

### Task 1: pure module `flare.js`

**Files:** create `flare.js`, `tests/flare.test.mjs`

- [ ] **Step 1: failing test**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { FLARE, flareReady, flareAllowed, flareAt, smokeAt, pingAt } from '../flare.js';

test('FLARE_numbers', () => { assert.equal(FLARE.cooldown, 10); assert.equal(FLARE.hostGap, 9); assert.equal(FLARE.height, 80); });
test('flareReady_countsDownToZero', () => {
  assert.equal(flareReady(null, 5), 0); assert.equal(flareReady(0, 4), 6); assert.equal(flareReady(0, 10), 0);
});
test('flareAllowed_oncePerSlotPerGap', () => {
  const seen = {};
  assert.equal(flareAllowed(seen, 1, 1000), true); assert.equal(flareAllowed(seen, 1, 9999), false);
  assert.equal(flareAllowed(seen, 2, 9999), true); assert.equal(flareAllowed(seen, 1, 10000), true); assert.equal(flareAllowed(seen, 1, NaN), false);
});
test('flareAt_risesHangsFadesEnds', () => {
  assert.equal(flareAt(0).dy, 0); assert.equal(flareAt(0).phase, 'rise');
  const top = flareAt(FLARE.rise); assert.ok(Math.abs(top.dy - FLARE.height) < 1e-9); assert.equal(top.phase, 'hang'); assert.equal(top.glow, 1);
  assert.ok(flareAt(FLARE.rise + 2).dy < FLARE.height);
  const f = flareAt(FLARE.rise + FLARE.hang + FLARE.fade / 2); assert.equal(f.phase, 'fade'); assert.ok(f.alpha > 0 && f.alpha < 1);
  assert.equal(flareAt(FLARE.rise + FLARE.hang + FLARE.fade), null); assert.equal(flareAt(-1), null);
});
test('smokeAt_puffsAlongTheRise_growAndFade', () => {
  const a = smokeAt(FLARE.rise, 0), b = smokeAt(FLARE.rise, FLARE.smoke - 1);
  assert.ok(a.dy < b.dy && b.dy <= FLARE.height);
  assert.ok(smokeAt(3, 5).size > smokeAt(2, 5).size); assert.ok(smokeAt(6, 5).alpha < smokeAt(2, 5).alpha);
  assert.equal(smokeAt(0.1, FLARE.smoke - 1).alpha, 0);   // a puff above the rocket is not there yet
});
test('pingAt_ringGrowsAndFades', () => {
  assert.deepEqual(pingAt(0), { r: 6, alpha: 1 }); assert.ok(pingAt(5).r > 6 && pingAt(5).alpha < 1); assert.equal(pingAt(FLARE.ping), null);
});
```

- [ ] **Step 2:** red. **Step 3:** implement `flare.js` (pure, header `// flare.js -- #1280`): `FLARE = { cooldown: 10, hostGap: 9,
  rise: 1.2, height: 80, hang: 5, fade: 1, sink: 3, smoke: 24, ping: 10, size: 6 }`; `flareReady(lastAt, now)` =
  `lastAt == null ? 0 : max(0, cooldown - (now - lastAt))` (s); `flareAllowed` = `pontoonAllowed` (`netsync.js:48`) with
  `hostGap * 1000` ms; `flareAt(age)`: null outside `[0, rise + hang + fade)`; rise `dy = height * (1 - (1 - u)^2)`, glow 0.3;
  then `dy = height - sink * (age - rise)`, glow 1; alpha falls linearly over the last `fade` s. `smokeAt(age, k)`: puff k at
  `dy = height * (k + 0.5) / smoke`, born at `t = rise * (k + 0.5) / smoke` (alpha 0 before), `size = 1.5 + 2 * (age - t)`,
  `alpha = max(0, 0.6 * (1 - (age - t) / life))`. `pingAt(age)`: null past `ping`, else `{ r: 6 + 16 * age / ping, alpha: 1 - age / ping }`.
- [ ] **Step 4:** green. Commit `feat(flare): numbers, gate and phases of the signal flare (#1280)`.

### Task 2: the `flare` message, code version 7

**Files:** `netcodec.js`, `tests/netcodec.test.mjs`

- [ ] **Step 1: failing tests** (append; reuse the file's ctx object):

```js
test('parseMessage_flare_positionBoundsAndOptionalId', () => {
  assert.deepEqual(parseMessage(JSON.stringify({ type: 'flare', x: 1, y: 2, z: 3, junk: 1 }), CTX), { type: 'flare', x: 1, y: 2, z: 3 });
  assert.deepEqual(parseMessage(JSON.stringify({ type: 'flare', x: 1, y: 2, z: 3, id: 2 }), CTX), { type: 'flare', x: 1, y: 2, z: 3, id: 2 });
  for (const bad of [{ x: 60000, y: 0, z: 0 }, { x: 0, y: -2000, z: 0 }, { x: 0, y: 0, z: 'a' }, { x: 0, y: 0, z: 0, id: 4 }, { x: 0, y: 0, z: 0, id: 1.5 }])
    assert.equal(parseMessage(JSON.stringify({ type: 'flare', ...bad }), CTX), null);
});
test('codeVersion_is7', () => assert.equal(CODE_VERSION, 7));
```

- [ ] **Step 2:** red. **Step 3:** `parseFlare(m)` beside `parsePontoon`: `finite` x/y/z, `|x|,|z| <= POS_MAX`, `Y_MIN <= y <= Y_MAX`,
  `id` as in `parseKnock` (`netcodec.js:241`); `flare: parseFlare` in `VALIDATORS`; `CODE_VERSION = 7`, comment `#1280: the flare
  message`. A test pinning the literal `R6` gets `R7`, nothing else.
- [ ] **Step 4:** green. Commit `feat(netcodec): the flare message, code version 7 (#1280)`.

### Task 3: index.html wiring

**Files:** `index.html`, `strings.js`

- [ ] **Step 1:** `import { FLARE, flareReady, flareAllowed, flareAt, smokeAt, pingAt } from './flare.js';` beside the `netmarks.js`
  import (`:1140`). Grep the planned names first.
- [ ] **Step 2: state and net path**, beside `netSendKnock` (`:8176`): `const FLARES = [], FLARE_PINGS = []; let flareSeen = {},
  flareSentAt = null;`. `pressFlare()`: no session -> `toast(tr('flareOnlyMp'))`, false; `wait = flareReady(flareSentAt, performance.now() / 1000)`
  > 0 -> `toast(tr('flareWait', Math.ceil(wait)))`, false; host also `flareAllowed(flareSeen, NET.you, performance.now())` or false;
  else `flareSentAt = now; launchFlare(NET.you, netPaintHex(CHOICE.paint), P.x, P.y, P.z, false); SFX.hiss(0.6); toast(tr('flareFired'));
  netSendFlare(); return true`. `netSendFlare()`: host sends `{ type: 'flare', x, y, z, id: NET.you }` to every slot; guest sends
  `{ type: 'flare', x, y, z }` to `HOST_ID`. `netFlare(id, msg)`: colour = `netPaintHex` of player `id` in `NET.lobby.players`;
  `launchFlare(id, color, msg.x, msg.y, msg.z, true)`; `if (netGainTo(id) >= 0.02) SFX.hiss(0.6)`.
  `netHostMessage` (after knock, `:7679`): `flare` -> `flareAllowed(flareSeen, id, now)` else `NET.bad++`; `netFlare(id, msg)`; relay
  `{ type: 'flare', x, y, z, id }` to every other slot (the host stamps `id`; a guest's own `id` field is ignored).
  `netGuestMessage` (`:7721`): apply only when `msg.id !== undefined && msg.id !== NET.you` and that player is in `NET.lobby`, else
  `NET.bad++`. Reset `flareSeen = {}; flareSentAt = null;` where `knockSeen` is reset (grep `knockSeen = {}`; else in `netLeave`).
- [ ] **Step 3: scene objects.** `launchFlare(id, color, x, y, z, ping)`: drop a live flare of the same `id`; ball =
  `THREE.Sprite` (`SpriteMaterial({ color, blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false })`, scale
  `FLARE.size`); smoke = `THREE.Points` of `FLARE.smoke` vertices, `PointsMaterial({ color: 0x9a9a9a, size: 2, sizeAttenuation: true,
  transparent: true, depthWrite: false })`; both `frustumCulled = false`, added to `scene`; push `{ id, color, x, y, z, t0: performance.now(),
  ball, smoke }`; `ping` -> push `{ id, color, x, z, t0 }` to `FLARE_PINGS`. `stepFlares()` in `loop` right after `stepNetCars()` (`:9548`):
  `f = flareAt(age)`; null -> remove ball and smoke from the scene and the array; else `ball.position.set(x, y + f.dy, z)`,
  opacity `f.alpha * f.glow`, scale `size * (0.5 + 0.5 * f.glow)`; smoke: each vertex at `y + smokeAt(age, k).dy`, the material's
  opacity and size = the mean over the puffs (one material per cloud); drop pings whose `pingAt(age)` is null.
- [ ] **Step 4: minimap.** `drawFlarePings(v)` after `drawNetMarks` (`:9067`): per ping `p = pingAt(age)`, `[x, y] = mapPt(v, m.x, m.z)`,
  `onCanvas` check, `arc(x, y, p.r)`, `lineWidth 3`, `strokeStyle = m.color`, `globalAlpha = p.alpha`, stroke, `globalAlpha = 1`.
  Call it in `drawMap()` right after `drawNetMarks(v)`.
- [ ] **Step 5: key and help.** Keydown (`:5206`), the Ferris line becomes
  `if ((e.code === FERRIS_KEYS.fireworks || e.code === FERRIS_KEYS.show) && $('overlay').hidden && !e.repeat && !pressFerrisFx(e.code) && e.code === 'Digit3') pressFlare();`
  (in the Ferris room the salvo wins). Help row after `keyFerrisFireworks` (`:593`):
  `<kbd data-cmd="Digit3">3</kbd><span data-i18n="keyFlare">multiplayer: fire a signal flare over your car (10 s cooldown)</span>`.
  `strings.js` en and de: `keyFlare` (de 'Mehrspieler: eine Leuchtrakete über dem Auto zünden (10 s Abklingzeit)'), `flareFired`
  ('Flare!' / 'Leuchtrakete!'), `flareWait: (s) => \`Flare ready in ${s} s\`` / `Leuchtrakete bereit in ${s} s` (function strings like
  `mpGuestLeft`, `strings.js:901`), `flareOnlyMp` ('The flare is for multiplayer' / 'Die Leuchtrakete gibt es nur im Mehrspieler').
- [ ] **Step 6: hooks** beside `__mm.netHeard` (`:8375`): `__mm.pressFlare = () => pressFlare()`; `__mm.flares = () => FLARES.map(f =>
  ({ id: f.id, color: f.color, age: (performance.now() - f.t0) / 1000 }))`; `__mm.flarePings = () => FLARE_PINGS.map(p => ({ id: p.id, color: p.color }))`.
- [ ] **Step 7:** `node --test tests/*.test.mjs` green. Commit `feat(multiplayer): key 3 fires a signal flare over the car (#1280)`.

### Task 4: Playwright pair test

**Files:** create `tests/test_multiplayer_flare.py` (pattern: `tests/test_multiplayer_bump.py`)

```python
"""#1280: key 3 fires a signal flare; the other player sees it in the sender's colour and gets a map ping. Slow: foreground."""
from test_multiplayer_cruise import pair_fixture, ready_both  # noqa: F401
from test_multiplayer_lobby import T, connect, net

def test_flare_reaches_the_other_player_once_per_cooldown(pair):
    host, guest, errors = pair
    connect(host, guest); ready_both(host, guest); host.click("#mpgo")
    for page, other in ((host, 1), (guest, 0)):
        page.wait_for_function("(id) => window.__mm.netCars().some(c => c.id === id && c.visible)", arg=other, timeout=T)
    assert host.evaluate("() => window.__mm.pressFlare()") is True
    guest.wait_for_function("() => window.__mm.flares().some(f => f.id === 0)", polling=250, timeout=T)
    assert guest.evaluate("() => window.__mm.flares().find(f => f.id === 0).color") == host.evaluate("() => window.__mm.flares()[0].color")
    assert guest.evaluate("() => window.__mm.flarePings().filter(p => p.id === 0).length") == 1
    assert host.evaluate("() => window.__mm.pressFlare()") is False            # cooling down
    assert host.evaluate("() => window.__mm.flarePings().length") == 0        # the own flare makes no ping
    assert guest.evaluate("() => window.__mm.pressFlare()") is True
    host.wait_for_function("() => window.__mm.flares().some(f => f.id === 1)", polling=250, timeout=T)
    assert net(host)["bad"] == 0 and net(guest)["bad"] == 0
    assert errors == []
```

- [ ] Commit, push the branch, then `pytest tests/test_multiplayer_flare.py` in the foreground; fix until green.

### Task 5: the multiplayer hint (A9)

**Files:** `hints.js`, `tests/hints.test.mjs`, `strings.js`, `index.html` (only where `pickHint` gets its ctx)

- [ ] **Step 1: failing tests** in `tests/hints.test.mjs`: `hintScope('cruise', true) === 'mp'`; with ctx `{ multiplayer: true, racing: false }`
  `pickHint` returns the `flare` hint on a fresh store and session; with `racing: true` it returns null; in single player
  (`multiplayer: false`) `flare` is never picked; in scope 'mp' no other hint is picked. An existing assertion that multiplayer
  gives scope 'none' changes with this request (A9), it is not bent to go green.
- [ ] **Step 2:** `hints.js`: kind 'mp' in the kind comment; `entry('mp', 'flare', ['Digit3'], { touch: false, icon: '🎆' })`;
  `hintScope` returns 'mp' when `multiplayer`; `hintAllowed` rejects kind 'mp' outside scope 'mp', and in scope 'mp' allows only
  kind 'mp' and only while `!ctx.racing`; `pickHint` returns an open kind-'mp' hint right after the pace check.
- [ ] **Step 3:** `strings.js` en/de `hintFlare` (texts in A9). `index.html`: pass `racing` (a race in countdown or running) into
  the ctx `pickHint` already gets; grep that the name is free in that object. Pressing 3 marks the hint acted as for any key cap.
- [ ] **Step 4:** `node --test tests/*.test.mjs` green. Commit `feat(multiplayer): a hint for the flare key in a session (#1280)`.

### Task 6: changelog

**Files:** `CHANGELOG.md`, under `[Unreleased]` / `Added`, newest first, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

`` - `YYYY-MM-DD HH:MM` Im Mehrspieler zündet <kbd>3</kbd> eine **Leuchtrakete** über dem Auto: in der eigenen Farbe, mit Rauchspur und einem Ring auf der Karte der anderen (10 s Abklingzeit); ein Hinweis zeigt die Taste. Im Riesenrad-Raum bleibt <kbd>3</kbd> das Feuerwerk. ``

- [ ] Commit `docs(changelog): signal flare (#1280)`.
