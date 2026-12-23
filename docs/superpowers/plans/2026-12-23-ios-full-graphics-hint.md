# iOS Full Graphics Hint Implementation Plan (#2435)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On iOS, show one discovery hint that the full graphics profile can be tried; a tap opens Settings at the graphics row.

**Architecture:** A pure rule in `gfxprofile.js` says whether full may be offered. `hints.js` gets a hint kind `device` that is gated by that rule and has its own tap action. `game.js` feeds the rule and runs the action.

**Tech Stack:** Vanilla ES modules, `node --test`, pytest with Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-ios-full-graphics-hint-design.md`

## Global Constraints

- iOS only: `reason === 'device'` also covers low-memory Android devices, which must not see the hint.
- Never pick full automatically. No change to `pickProfile`, the profiles or the crash-loop guard.
- The existing pace, mode scopes and off switch apply unchanged.
- Do not focus `#setgfx` from code: iOS may open its picker.
- German text uses `Du`/`Dein`, real umlauts and `ss`.
- No new package, no edit to `version.js`, no edit under `.github/workflows/`.
- Pipeline agents write the browser tests but do not run them (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is their evidence; say so in the PR body.
- PR body: `Closes #2435`.

## Review Focus

- A low-memory Android device: no hint. Pinned in Task 1.
- The player picks a profile through the pause menu while the card is waiting: the card must not return. Pinned in Task 3.
- "Reset seen hints" after a choice: still no hint. Pinned in Task 3.
- Back from Settings leads to a real pause, and Resume continues the run. Pinned in Task 3.
- Shared drives, Viewpoints and the Surprise hunt never show the hint. Pinned in Task 2.

---

### Task 1: The rule for offering full

**Files:** `gfxprofile.js`, `tests/gfxprofile.test.mjs`

- Modify: `gfxprofile.js`
- Test: `tests/gfxprofile.test.mjs`

**Interfaces:**
- Consumes: `isIos({ ua, platform, maxTouchPoints })`, already imported in `gfxprofile.js`.
- Produces: `offerFull({ reason, stored, ua, platform, maxTouchPoints }): boolean`

- [ ] **Step 1: Write the failing test.** Add `offerFull` to the import in `tests/gfxprofile.test.mjs` and append:

```js
// #2435: the hint that full can be tried -- iOS only, and only while nobody has chosen a profile
const IPHONE = { ...DESK, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5, deviceMemory: undefined };
const offered = (device, over = {}) => offerFull({ ...device, reason: 'device', ...over });

test('offerFull_iosByDevice_true', () => {
  assert.equal(offered(IPHONE), true);
  assert.equal(offered(IPAD), true);
  assert.equal(offered(IPHONE, { stored: 'ultra' }), true);   // junk is not a choice, as in pickProfile
});
test('offerFull_lowMemoryAndroid_false', () => assert.equal(offered({ ...DESK, ua: 'Mozilla/5.0 (Linux; Android 13)', platform: 'Linux armv8l', maxTouchPoints: 5, deviceMemory: 2 }), false));
test('offerFull_chosen_false', () => {
  for (const stored of ['light', 'full']) assert.equal(offered(IPHONE, { stored }), false);
});
test('offerFull_otherReason_false', () => {
  for (const reason of ['query', 'crash', 'choice', 'default']) assert.equal(offered(IPHONE, { reason }), false);
});
```

- [ ] **Step 2: Run it and see it fail.** `node --test tests/gfxprofile.test.mjs`. Expected: FAIL, `gfxprofile.js` has no export `offerFull`.

- [ ] **Step 3: Implement.** In `gfxprofile.js`, directly after `pickProfile`:

```js
// #2435: may the hint offer the full profile? Only on iOS, where light is a guess (Safari does not tell the memory), and
// only while the player has not chosen. The reason alone is not enough: 'device' is also a low-memory Android tablet.
export function offerFull({ reason, stored, ua, platform, maxTouchPoints }) {
  if (reason !== 'device' || stored === 'light' || stored === 'full') return false;
  return isIos({ ua, platform, maxTouchPoints });
}
```

- [ ] **Step 4: Run it and see it pass.** `node --test tests/gfxprofile.test.mjs`. Expected: PASS.

- [ ] **Step 5: Commit.** `git add gfxprofile.js tests/gfxprofile.test.mjs && git commit -m "feat(ui): rule for offering full graphics on iOS (#2435)"`

### Task 2: The hint in the catalogue

**Files:** `hints.js`, `strings.js`, `tests/hints.test.mjs`

- Modify: `hints.js`, `strings.js`
- Test: `tests/hints.test.mjs`

**Interfaces:**
- Consumes: `ctx.offerFull: boolean`, filled by `game.js` in Task 3. Missing means false.
- Produces: the hint `gfxFull` (`kind: 'device'`, `keys: []`, `act: 'graphics'`), and `hintTap(hint, coarse)` returning `{ via: 'act', act: 'graphics' }` for it.

- [ ] **Step 1: Write the failing tests.** In `tests/hints.test.mjs`, add `'gfxFull'` between `'freight'` and `'heli'` in the list of touch hints in `HINTS_OrderTextsTouch` (the catalogue grows; the assertion stays the same). Append:

```js
// #2435: on iOS the light profile is a guess -- one hint says that full can be tried
test('pickHint_OfferFull_FirstInCruiseOnly', () => {
  const on = { offerFull: true, coarse: true };
  eq(pick(on), 'gfxFull'); eq(pick({ coarse: true }), 'heli');
  eq(pick(on, ripe({ cruiseS: HINT_CFG.firstS - 1 })), null);
  eq(pick(on, ripe({ sinceLast: HINT_CFG.paceS - 1 })), null);
  eq(pick({ ...on, near: ['crash'] }), 'crash');                 // a spot the player stands at still comes first
  eq(pick({ ...on, multiplayer: true }), null);
  for (const mode of ['view', 'hunt', 'trial', 'tutorial']) eq(pick({ ...on, mode }), null);
});
test('OfferFull_ShowsOnce_TapOpensGraphics', () => {
  for (const how of ['timeout', 'closed', 'acted']) eq(after('gfxFull', how).seen, true, how);
  eq(pick({ offerFull: true }, ripe(), { gfxFull: { shown: 1, seen: true } }), 'heli');
  for (const coarse of [true, false]) assert.deepEqual(hintTap(H('gfxFull'), coarse), { via: 'act', act: 'graphics' });
  eq(hintCap(H('gfxFull')), null);
});
```

- [ ] **Step 2: Run them and see them fail.** `node --test tests/hints.test.mjs`. Expected: FAIL, there is no hint `gfxFull`.

- [ ] **Step 3: Implement in `hints.js`.**

Add to the comment block that lists the kinds, after the `'mp'` line:

```js
//       'device' (#2435: only while ctx.offerFull -- iOS picked the light graphics profile by itself)
// act: what a tap does when it is neither a key nor a button; game.js maps the name to a function.
```

In `entry`, after `touchSel`:

```js
  act: o.act ?? null,
```

As the first entry of `HINTS`:

```js
  entry('device', 'gfxFull', [], { act: 'graphics', icon: '✨' }),   // #2435: before the timed ones; no keys, so one showing is enough
```

In `hintAllowed`, after the `if (ctx.coarse && !hint.touch) return false;` line:

```js
  if (hint.kind === 'device' && !ctx.offerFull) return false;
```

In `pickHint`, the `told` line becomes:

```js
    const told = open.find(h => h.kind === 'device' || h.kind === 'time' || h.kind === 'mode');
```

In `hintTap`, as the first line:

```js
  if (hint.act) return { via: 'act', act: hint.act };
```

- [ ] **Step 4: Add the texts in `strings.js`.** Before `hintHeli` in the English block:

```js
  hintGfxFull: 'Your device may manage full graphics too – try it in Settings',   /* #2435 */
```

and before `hintHeli` in the German block:

```js
  hintGfxFull: 'Dein Gerät schafft vielleicht auch die volle Grafik – probier es in den Einstellungen',   /* #2435 */
```

- [ ] **Step 5: Run all node tests.** `node --test tests/*.test.mjs`. Expected: PASS.

- [ ] **Step 6: Commit.** `git add hints.js strings.js tests/hints.test.mjs && git commit -m "feat(ui): discovery hint for full graphics (#2435)"`

### Task 3: Show the card and open Settings at the graphics row

**Files:** `game.js`, `tests/test_gfx_profile.py`, `CHANGELOG.md`

- Modify: `game.js`, `CHANGELOG.md`
- Test: `tests/test_gfx_profile.py`

**Interfaces:**
- Consumes: `offerFull` (Task 1), the hint `gfxFull` and `{ via: 'act', act: 'graphics' }` (Task 2); existing `openPause()`, `openSettings(from)`, `gfxChoice()`, `endHint(how)`.
- Produces: `HINT_ACTS`, a map from an `act` name to a function.

- [ ] **Step 1: Write the browser tests.** Append to `tests/test_gfx_profile.py`:

```python
def iphone_cruise(p, server):
    """#2435: an iPhone in Cruise, tutorial done, with the first timed hint due."""
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, locale="en-US", user_agent=IPHONE).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    for url in ("**/data/terrain_*.mmh", "**/data/world_hochrhein.json"):
        page.route(url, lambda r: r.fulfill(status=404, body=""))
    page.add_init_script("localStorage.setItem('mm.tutorialDone', '1')")
    page.goto(f"{server}/index.html")
    page.wait_for_function(READY, timeout=T)
    page.tap("#cruisebtn", timeout=T)
    page.wait_for_function("() => document.querySelector('#overlay').hidden", timeout=T)
    hints = page.evaluate("() => window.__mm.hintsStep(0.1, { cruiseS: 1000 })")
    return b, page, errors, hints


def test_iphone_hint_opens_settings_at_the_graphics_row(server):
    with sync_playwright() as p:
        b, page, errors, hints = iphone_cruise(p, server)
        cap = page.inner_text("#hintcard .hc-key")
        boxes = page.evaluate("""() => Object.fromEntries(['#hintcard', '#tE', '#tMenu', '#radiobtn', '#pausebtn', '#map']
            .map(s => [s, document.querySelector(s)]).filter(([, e]) => e && getComputedStyle(e).display !== 'none' && e.offsetWidth)
            .map(([s, e]) => { const r = e.getBoundingClientRect(); return [s, [r.left, r.top, r.right, r.bottom]]; }))""")
        page.tap("#hintcard .hc-text")
        opened = page.evaluate("""() => {
            const row = document.getElementById('setgfx').closest('.st-row').getBoundingClientRect();
            const box = document.getElementById('settingspanels').getBoundingClientRect();
            return { settings: window.__mm.settings(), hints: window.__mm.hints(),
                     inView: row.top >= box.top - 1 && row.bottom <= box.bottom + 1 };
        }""")
        page.tap("#settingsback")
        paused = page.is_visible("#pause")
        page.tap("#pauseresume")
        resumed = not page.is_visible("#pause")
        later = page.evaluate("() => window.__mm.hintsStep(300)")
        b.close()
    assert hints["card"] == "gfxFull" and cap == "Tap", (hints, cap)
    c = boxes.pop("#hintcard")
    for k, o in boxes.items():
        assert c[2] <= o[0] or o[2] <= c[0] or c[3] <= o[1] or o[3] <= c[1], (k, c, o)
    assert opened["settings"]["open"] is True and opened["settings"]["from"] == "pause", opened
    assert opened["inView"] is True, opened
    assert opened["hints"]["card"] is None and opened["hints"]["store"]["gfxFull"]["seen"] is True, opened
    assert paused and resumed
    assert later["card"] == "heli", later     # seen once, so the next hint has its turn
    assert errors == []


def test_iphone_hint_gone_after_a_choice(server):
    """#2435: a profile chosen through the pause menu ends the waiting card, and a hint reset does not bring it back."""
    with sync_playwright() as p:
        b, page, errors, hints = iphone_cruise(p, server)
        page.tap("#pausebtn")
        page.tap("#pausesettings")
        page.select_option("#setgfx", "full")
        chosen = page.evaluate("() => window.__mm.hints()")
        page.tap("#sethintsreset")
        page.tap("#settingsback")
        page.tap("#pauseresume")
        later = page.evaluate("() => window.__mm.hintsStep(300)")
        b.close()
    assert hints["card"] == "gfxFull", hints
    assert chosen["card"] is None and chosen["store"]["gfxFull"]["seen"] is True, chosen
    assert later["card"] == "heli" and "gfxFull" not in later["store"], later
    assert errors == []
```

With a GPU browser (`PW_CDP_ENDPOINT` set): `python3 -m pytest tests/test_gfx_profile.py -k iphone_hint -v`. Expected: 2 FAIL, the card is `heli`. In the pipeline: do not run them.

- [ ] **Step 2: Feed the rule.** In `game.js`:

Add `offerFull` to the import from `./gfxprofile.js`.

`HINT_CARD` gets the field `offerFull`:

```js
const HINT_CARD = { hint: null, t: 0, sess: newHintSession(), near: [], nearT: 0, offerFull: false };
```

Directly above `hintCtx`:

```js
// #2435: GFX.reason stays what it was at page load, so the stored choice is read live
const fullOffered = () => offerFull({ reason: GFX.reason, stored: gfxChoice(), ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints });
```

In `hintCtx`, add `offerFull: HINT_CARD.offerFull` after `playTime: HINTS_S.play`.

In `stepHints`, extend the 250 ms block:

```js
  if (HINTS_S.on && HINTS_S.store && performance.now() - HINT_CARD.nearT > 250) { HINT_CARD.nearT = performance.now(); HINT_CARD.near = hintNear(); HINT_CARD.offerFull = fullOffered(); }
```

- [ ] **Step 3: Run the tap action.** In `game.js`, directly above the comment line of `tapHint`:

```js
// #2435: a run is paused before Settings opens (as in showAbout), so Back leads to the pause menu. The select is not
// focused: iOS may open its picker.
function openGraphicsSettings() { openPause(); openSettings('pause'); $('setgfx').closest('.st-row').scrollIntoView({ block: 'center' }); }
const HINT_ACTS = { graphics: openGraphicsSettings };
```

The last line of `tapHint` becomes:

```js
  if (act.via === 'act') HINT_ACTS[act.act](); else if (act.via === 'key') pressKey(act.cmd); else document.querySelector(act.sel).click();
```

- [ ] **Step 4: End the card on a choice.** The `setgfx` change handler becomes:

```js
$('setgfx').onchange = (e) => { try { localStorage.setItem(GFX_STORE.choice, e.target.value); } catch (e2) { } if (HINT_CARD.hint?.id === 'gfxFull') endHint('acted'); renderSettings(); };   // #2146; #2435: the waiting hint has done its job
```

- [ ] **Step 5: Add the changelog entry.** In `CHANGELOG.md` under `## [Unreleased]` / `### Added`, as the first entry. Take the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Auf **iPhone** und **iPad** weist Dich ein einmaliger Hinweis darauf hin, dass Dein Gerät vielleicht auch die **volle Grafik** schafft: **Tippen** öffnet die Einstellungen gleich bei der Grafik.
  - en: On **iPhone** and **iPad** a one-time hint tells you that your device may manage **full graphics** too: **Tap** opens Settings right at the graphics row.
```

- [ ] **Step 6: Run the tests.** `node --test tests/*.test.mjs`. Expected: PASS. With a GPU browser also `python3 -m pytest tests/test_gfx_profile.py tests/test_hints.py tests/test_settings.py -v`. Expected: PASS.

- [ ] **Step 7: Commit.** `git add game.js tests/test_gfx_profile.py CHANGELOG.md && git commit -m "feat(ui): iOS hint opens Settings at the graphics row (#2435)"`
