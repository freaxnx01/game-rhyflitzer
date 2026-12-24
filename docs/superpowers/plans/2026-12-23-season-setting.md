# Season Setting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Players choose the season (Automatic, Summer, Autumn, Winter) in Settings, remembered per device (#2581).

**Architecture:** Pure rules in `trees.js` turn the URL, the stored choice and the date into one season. `game.js` uses them for the existing `SEASON` constant at world build. The Settings row copies the Graphics row: a select, and a reload button when the choice differs from the running world.

**Tech Stack:** Vanilla ES modules, `node --test`, Playwright (pytest). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-season-setting-design.md`

## Global Constraints

- Store key `mm.season`; values `auto`, `green`, `autumn`, `winter`. "Summer" is `green`: never introduce a season value `summer`.
- Precedence: valid `?season=`, then the stored choice, then the date.
- `SNOW` in `game.js` stays as it is: `seasonForced` means "`?season=` is in the URL", never "a choice is stored".
- Do not add the key to `SETTINGS_STORE` (`settings.js`) and do not extend `window.__mm.settings()`: existing tests compare both as a whole.
- Every storage access is inside `try`/`catch`, like the code around it.
- Player texts in `de` and `en`; real umlauts, `ss` instead of `ß`.
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR.
- Line numbers are from `1cc2e2bd`; find the code by the quoted text if they moved.

## Review Focus

- A junk stored value or a junk `?season=`: the date decides, no broken world (Task 1).
- A chosen Winter in July: snow still falls on snow days (Task 1).
- A page opened with an old `?season=winter` link: the reload button gets the player out of it (Task 2).
- Choosing what is already running: no reload button (Task 2).
- Switching the language with the dialog open: the choice stays selected (Task 2).

---

### Task 1: Season rules

**Files:** `trees.js`, `tests/trees.test.mjs`, `tests/snow.test.mjs`

- Modify: `trees.js`
- Test: `tests/trees.test.mjs`, `tests/snow.test.mjs`

**Interfaces:**
- Consumes: `seasonFor(date)` in `trees.js`; `snowDay`, `snowFor` in `snow.js`.
- Produces, all exported from `trees.js`:
  - `SEASONS`: frozen `['green', 'autumn', 'winter']`
  - `SEASON_STORE`: `'mm.season'`
  - `seasonChoiceFrom(stored: string | null): 'auto' | 'green' | 'autumn' | 'winter'`
  - `seasonFromQuery(search: string, date: Date, stored: string | null = null): 'green' | 'autumn' | 'winter'`

- [ ] **Step 1: Write the failing tests**

Add the four names to the import from `../trees.js` in `tests/trees.test.mjs`, then:

```js
test('seasonChoiceFrom_StoredValue_KnownOrAuto', () => {
  assert.equal(SEASON_STORE, 'mm.season');
  assert.deepEqual([...SEASONS], ['green', 'autumn', 'winter']);
  for (const s of ['auto', ...SEASONS]) assert.equal(seasonChoiceFrom(s), s);
  for (const junk of [null, '', 'summer', 'WINTER', '1']) assert.equal(seasonChoiceFrom(junk), 'auto', String(junk));
});

test('seasonFromQuery_QueryThenStoredThenDate', () => {
  const july = new Date(2026, 6, 15, 12), january = new Date(2027, 0, 15, 12);
  assert.equal(seasonFromQuery('?season=autumn', january, 'green'), 'autumn', 'the query wins');
  assert.equal(seasonFromQuery('?gfx=light', january, 'green'), 'green', 'the stored choice beats the date');
  assert.equal(seasonFromQuery('', july, 'winter'), 'winter');
  assert.equal(seasonFromQuery('?season=foo', january, 'green'), 'green', 'a junk query is no override');
  for (const stored of [undefined, null, 'auto', 'summer']) {
    assert.equal(seasonFromQuery('', january, stored), 'winter', String(stored));
    assert.equal(seasonFromQuery('', july, stored), 'green', String(stored));
  }
});
```

In `tests/snow.test.mjs` (this one passes at once; it pins that a chosen Winter keeps its snow days outside December to February):

```js
test('snowFor_WinterChosenInSummer_SnowsOnSnowDaysOnly', () => {
  const days = Array.from({ length: 92 }, (_, i) => new Date(2026, 5, i + 1));   // June to August
  assert.ok(days.some(snowDay));
  for (const d of days) {
    assert.equal(snowFor(d, 'winter', {}), snowDay(d));
    assert.equal(snowFor(d, 'green', {}), false);
  }
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/trees.test.mjs tests/snow.test.mjs`
Expected: `trees.test.mjs` fails with a missing export; `snow.test.mjs` passes.

- [ ] **Step 3: Implement the four exports in `trees.js`**, directly below `seasonFor`, with a one-line `#2581` comment stating the precedence. If `SEASONS` and `seasonFromQuery` already exist there (#1954), extend them with the `stored` argument instead of adding a second version.

- [ ] **Step 4: Run them to see them pass**

Run: `node --test tests/trees.test.mjs tests/snow.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add trees.js tests/trees.test.mjs tests/snow.test.mjs
git commit -m "feat(settings): season rules for query, stored choice and date (#2581)"
```

---

### Task 2: The Settings row

**Files:** `game.js`, `index.html`, `strings.js`, `tests/test_settings.py`, `CHANGELOG.md`

- Modify: `game.js`, `index.html`, `strings.js`, `CHANGELOG.md`
- Test: `tests/test_settings.py`

**Interfaces:**
- Consumes: `SEASONS`, `SEASON_STORE`, `seasonChoiceFrom`, `seasonFromQuery` from Task 1; `renderSettings`, `tr`, `$` and the constant `SEASON` in `game.js`; the existing hook `window.__mm.season` (the running season).
- Produces: elements `#setseason` (select) and `#setseasonreload` (button).

- [ ] **Step 1: Write the browser test**

In `tests/test_settings.py` give `boot` a last parameter `query=""` and load `f"{server}/index.html{query}"`. Add:

```python
def test_season_choice_applies_after_the_reload(server):
    """#2581: the season row. ?season=winter pins the first world, so the test does not depend on today's date."""
    row = """() => ({ value: document.getElementById('setseason').value,
      labels: [...document.querySelectorAll('#setseason option')].map(o => o.textContent),
      reload: !document.getElementById('setseasonreload').hidden, stored: localStorage.getItem('mm.season') })"""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, query="?season=winter&snow=1&advent=0")
        page.click("#settingsbtn")
        first = page.evaluate(row)
        page.select_option("#setseason", "winter")
        same = page.evaluate(row)
        page.select_option("#setseason", "green")
        changed = page.evaluate(row)
        page.evaluate("() => window.ggSetLang('de')")
        german = page.evaluate(row)
        page.click("#setseasonreload")
        page.wait_for_function("() => window.__mm && window.__mm.season === 'green'", timeout=240000)   # the old page says winter
        page.wait_for_function(READY, timeout=240000)
        after = page.evaluate("() => ({ snow: window.__mm.snow, search: location.search })")
        page.click("#settingsbtn")
        kept = page.evaluate(row)
        b.close()
    assert first["value"] == "auto" and first["stored"] is None, first
    assert first["labels"] == ["Automatic", "Summer", "Autumn", "Winter"], first
    assert same["stored"] == "winter" and same["reload"] is False, same      # winter is what is running
    assert changed["stored"] == "green" and changed["reload"] is True, changed
    assert german["value"] == "green" and german["labels"] == ["Automatisch", "Sommer", "Herbst", "Winter"], german
    assert after == {"snow": False, "search": "?advent=0"}, after            # the old link's season and snow are gone
    assert kept["value"] == "green" and kept["reload"] is False, kept
    assert errors == []
```

Run: `python3 -m py_compile tests/test_settings.py`
Expected: no output. The PR's `Tests` workflow runs the test on a GPU runner.

- [ ] **Step 2: Strings**

Add after `setGfxReload` in both languages of `strings.js`:

| Key | en | de |
|---|---|---|
| `setSeason` | `Season` | `Jahreszeit` |
| `setSeasonAuto` | `Automatic` | `Automatisch` |
| `setSeasonGreen` | `Summer` | `Sommer` |
| `setSeasonAutumn` | `Autumn` | `Herbst` |
| `setSeasonWinter` | `Winter` | `Winter` |
| `setSeasonCap` | `automatic: follows the date · applies after a reload` | `automatisch: nach dem Datum · gilt nach dem Neuladen` |

- [ ] **Step 3: Markup in `index.html`**, directly below the Graphics row (`#setgfxlabel`), in the Display section:

```html
      <!-- #2581: the season, decided once at the world build (trees.js seasonFromQuery), so a change needs a reload -->
      <div class="st-row"><span class="st-label" id="setseasonlabel" data-i18n="setSeason">Season</span>
        <select id="setseason" class="btn small" aria-labelledby="setseasonlabel"></select>
        <button id="setseasonreload" class="btn small" type="button" data-i18n="setGfxReload" hidden>Reload now</button>
        <p class="st-cap" data-i18n="setSeasonCap">automatic: follows the date · applies after a reload</p></div>
```

- [ ] **Step 4: Wire `game.js`**

1. Import the Task 1 names from `./trees.js`; drop `seasonFor` from the import if nothing else uses it.
2. `SEASON` (line 335) becomes `seasonFromQuery(location.search, new Date(), <stored value of SEASON_STORE, or null when storage throws>)`. Read the storage inline here: the settings helpers further down are not initialised yet. Update the comment above it: the stored choice (#2581) sits between the query and the date. Leave `SNOW` alone.
3. Add `seasonChoice()` next to `gfxChoice()`: a function declaration returning `seasonChoiceFrom(<stored value>)`.
4. In `renderSettings()`, after the Graphics lines: fill `#setseason` with the options `auto`, `green`, `autumn`, `winter` in that order, labelled from the strings; set its value to `seasonChoice()`; hide `#setseasonreload` when `seasonFromQuery('', new Date(), seasonChoice()) === SEASON`.
5. `#setseason` `onchange`: store the value under `SEASON_STORE`, then `renderSettings()`.
6. `#setseasonreload` `onclick`: as `#setgfxreload` does, but delete `season` and `snow` from the URL.

- [ ] **Step 5: Changelog**

Newest first under `## [Unreleased]` → `### Added`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` In den **Einstellungen** wählst Du jetzt die **Jahreszeit**: Automatisch (nach dem Datum), Sommer, Herbst oder Winter. Dein Gerät merkt sich die Wahl; sie gilt nach dem Neuladen.
  - en: **Settings** now let you choose the **season**: Automatic (by date), Summer, Autumn or Winter. Your device remembers the choice; it applies after a reload.
```

- [ ] **Step 6: Run the node tests**

Run: `node --test tests/*.test.mjs`
Expected: all pass, among them the check that `de` and `en` have the same keys.

- [ ] **Step 7: Commit**

```bash
git add game.js index.html strings.js tests/test_settings.py CHANGELOG.md
git commit -m "feat(settings): choose the season in Settings (#2581)"
```
