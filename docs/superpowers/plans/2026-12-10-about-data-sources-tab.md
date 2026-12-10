# About Data Sources Tab Implementation Plan (#1723)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The About dialog gets a sixth tab, *Data sources* / *Datenquellen*. It lists every data source the game uses, grouped by country as cards.

**Architecture:** Static markup in `index.html`, same pattern as the Credits panel (`index.html:920-940`). Text goes through `data-i18n` keys in `strings.js` (`en` ~l.17, `de` ~l.1043); links go through `data-link` → `ABOUT_LINKS` (`about.js:3`, wired at `game.js:6892`). `ABOUT_TABS` gains `'sources'` after `'credits'`.

**Tech Stack:** vanilla HTML/CSS/JS, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-about-data-sources-tab-design.md`

## Global Constraints

- Files: `index.html`, `about.js`, `strings.js`, `tests/about.test.mjs`, `tests/test_about_tabs.py`, `CHANGELOG.md`. Nothing else.
- Every new string exists in **both** `en` and `de` with the same key.
- Do not touch the Credits panel's *Data* block.
- No flag emoji. The group badge is text: `CH`, `DE`, `INT`.
- Reuse the existing `ab-` design tokens (`--sun`, `--steel`, `--steel-l`, `--ink`, `--cream`). The panel must not scroll sideways at 360 px width.
- Run Playwright in the foreground, and commit and push before verifying.

## Review Focus

- **Language switch while the tab is open:** all text changes, no key names visible. The existing i18n pass covers this; the test checks `de`.
- **Phone width (360 px):** no horizontal overflow in `#aboutpanel-sources`.
- **Keyboard:** arrows and Home/End now cycle through 6 tabs (`aboutTabIndex` uses `ABOUT_TABS.length`).
- **Every `data-link` in the new panel resolves to a URL** (no `href="undefined"`).

---

### Task 1: The sources tab

**Files:**
- Modify: `about.js` (`ABOUT_TABS`, `ABOUT_LINKS`)
- Modify: `index.html` (tab button after `#abouttab-credits` ~l.893; panel section after `#aboutpanel-credits` ~l.940; CSS next to `.ab-credits` ~l.310)
- Modify: `strings.js` (`en` and `de`)
- Test: `tests/about.test.mjs`, `tests/test_about_tabs.py`
- Modify: `CHANGELOG.md`

**Interfaces:**
- `ABOUT_TABS = ['people', 'game', 'credits', 'sources', 'built', 'loading']`
- New `ABOUT_LINKS` keys:
  - `alti: 'https://www.swisstopo.admin.ch/en/height-model-swissalti3d'`
  - `surface: 'https://www.swisstopo.admin.ch/en/height-model-swisssurface3d'`
  - `tlm: 'https://www.swisstopo.admin.ch/en/landscape-model-swisstlm3d'`
  - `buildings: 'https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta'`
  - `boundaries: 'https://www.swisstopo.admin.ch/en/landscape-model-swissboundaries3d'`
  - `pixelkarte: 'https://www.swisstopo.admin.ch/en/national-map-swissmapraster'`
  - `geofabrik: 'https://download.geofabrik.de/europe/switzerland.html'`
  - `srf3: 'https://www.srf.ch/radio-srf-3'`
  - `argovia: 'https://www.argovia.ch/'`
- Reuse the existing keys:
  - `osm`
  - `otd`
  - `lgl`
  - `gwr`
  - `mapillary`
  - `hist`
  - `agis`
  - `copernicus`

- [ ] **Step 1: Write the failing tests**

`tests/about.test.mjs`: change the tab test to the six tabs, and add a links test:

```js
test('ABOUT_TABS: the six tabs in order, frozen', () => {
  assert.deepEqual([...ABOUT_TABS], ['people', 'game', 'credits', 'sources', 'built', 'loading']);
  assert.ok(Object.isFrozen(ABOUT_TABS));
});

test('ABOUT_LINKS: the data source links of #1723 are https', () => {
  for (const k of ['alti', 'surface', 'tlm', 'buildings', 'boundaries', 'pixelkarte', 'geofabrik', 'srf3', 'argovia'])
    assert.match(ABOUT_LINKS[k], /^https:\/\//, k);
});
```

Also update the existing `aboutTabIndex` wrap assertions for n = 6: `ArrowRight` from 5 gives 0, `End` gives 5.

`tests/test_about_tabs.py`:

- Insert `["abouttab-sources", "false", -1, "aboutpanel-sources", "Data sources"]` after the credits row and add `sources` to `IDS` in the same place.
- Update the keyboard-sequence expectation for six tabs.
- Add this test, using the module's existing open-the-dialog helper pattern:

```python
def test_sources_tab_groups_by_country(server):
    """#1723: the Data sources tab lists the sources by country, links resolve, nothing overflows at phone width."""
    # open About at viewport 360x740, click #abouttab-sources, then evaluate:
    #   groups = [h.textContent.trim() for h in #aboutpanel-sources .ab-src-group h3]
    #   hrefs  = [a.href for a in #aboutpanel-sources a[data-link]]
    #   overflow = panel.scrollWidth > panel.clientWidth
    # assert groups == ["CHSwitzerland", "DEGermany", "INTCross-border"]  (badge text + name, whitespace-stripped)
    # assert len(hrefs) == 16 and all(h.startswith("https://") for h in hrefs)
    # assert not overflow
    # then window.ggSetLang('de'): the tab label reads "Datenquellen" and the first group "CHSchweiz"
```

Fill the body with the file's own Playwright helpers. Assert exactly the values in the comments.

- [ ] **Step 2: Run RED**

  Run: `node --test tests/about.test.mjs` and `python3 -m pytest -q tests/test_about_tabs.py`

  Expected: the new and changed tests fail.

- [ ] **Step 3: Implement**
  - `about.js`: the `ABOUT_TABS` and `ABOUT_LINKS` changes above, with the comment `// #1723`.
  - `index.html`:
    - The tab button `<button id="abouttab-sources" type="button" role="tab" aria-selected="false" tabindex="-1" aria-controls="aboutpanel-sources" data-i18n="aboutTabSources">Data sources</button>` after the credits button.
    - The panel `<section id="aboutpanel-sources" class="ab-sec ab-panel" role="tabpanel" aria-labelledby="abouttab-sources" hidden>` after the credits panel. Inside it:
      - one `<p class="ab-lead" data-i18n="srcLead">`;
      - three `<div class="ab-src-group">`, each with `<h3><b class="ab-src-badge">CH</b> <span data-i18n="srcGroupCh"></span></h3>` and a `<ul class="ab-src">`;
      - one closing `<p class="ab-fine" data-i18n="srcMore">`.
    - Each source is `<li><a data-link="KEY" data-i18n="srcNameX"></a><span data-i18n="srcUseX"></span><small data-i18n="srcLicX"></small></li>`. Sources sharing a link reuse its key (`alti`, `surface`, `tlm` and `buildings` have their own; Siegfried uses `hist`).
  - CSS:
    - `.ab-src-group{margin:0 0 18px}`
    - `.ab-src-group h3{margin:0 0 8px;font-size:15px;letter-spacing:2px;text-transform:uppercase;color:var(--sun)}`
    - `.ab-src-badge{display:inline-block;min-width:34px;padding:1px 6px;margin-right:6px;background:var(--ink);border:2px solid var(--steel);color:var(--cream);font-size:13px;text-align:center}`
    - `.ab-src{margin:0;padding:0;list-style:none;display:grid;gap:8px}`
    - `.ab-src li{display:grid;grid-template-columns:minmax(0,max-content) minmax(0,1fr);gap:2px 14px;overflow-wrap:anywhere}`
    - `.ab-src a{font-weight:700}`
    - `.ab-src small{grid-column:1/-1;font-size:13px;color:var(--steel-l)}`
    - `@media (max-width:560px){.ab-src li{grid-template-columns:1fr}}`
  - `strings.js`: add the keys below to `en` and to `de`.

  | key | en | de |
  |---|---|---|
  | aboutTabSources | Data sources | Datenquellen |
  | srcLead | The world is built from open geodata. What each source does in the game: | Die Welt ist aus offenen Geodaten gebaut. Was jede Quelle im Spiel macht: |
  | srcGroupCh | Switzerland | Schweiz |
  | srcGroupDe | Germany | Deutschland |
  | srcGroupInt | Cross-border | Grenzübergreifend |
  | srcNameAlti / Use / Lic | swissALTI3D · Terrain and road heights · swisstopo, open data | swissALTI3D · Gelände und Strassenhöhen · swisstopo, Open Data |
  | srcNameSurface | swissSURFACE3D · Building and landmark heights · swisstopo, open data | swissSURFACE3D · Gebäude- und Landmark-Höhen · swisstopo, Open Data |
  | srcNameTlm | swissTLM3D · Heights of bridges, rail decks and underpasses · swisstopo, open data | swissTLM3D · Höhen von Brücken, Bahndecks und Unterführungen · swisstopo, Open Data |
  | srcNameBuildings | swissBUILDINGS3D · Fridolinskapelle Sisseln and the two churches of Stein · swisstopo, open data | swissBUILDINGS3D · Fridolinskapelle Sisseln und die zwei Kirchen in Stein · swisstopo, Open Data |
  | srcNameHist | Siegfried map, SWISSIMAGE HIST 1946 · The houses of Sisseln 1952, traced by hand · swisstopo, open data | Siegfriedkarte, SWISSIMAGE HIST 1946 · Die Häuser von Sisseln 1952, von Hand nachgezeichnet · swisstopo, Open Data |
  | srcNameFields | Agricultural land use · Fields by crop, with furrows · Kanton Aargau via geodienste.ch | Landwirtschaftliche Nutzungsflächen · Felder nach Kultur, mit Furchen · Kanton Aargau via geodienste.ch |
  | srcNameGwr | Register of Buildings and Dwellings (GWR) · Building ages for the 1952 layer · BFS, open data | Gebäude- und Wohnungsregister (GWR) · Baujahre für die Ebene 1952 · BFS, Open Data |
  | srcNameGtfs | Timetable (GTFS) · PostAuto buses, routes and stops · opentransportdata.swiss | Fahrplan (GTFS) · PostAuto-Busse, Linien und Haltestellen · opentransportdata.swiss |
  | srcNameRadio | SRF 3 · In-game radio, live stream · SRG SSR | SRF 3 · Radio im Spiel, Livestream · SRG SSR |
  | srcNameArgovia | Radio Argovia · In-game radio, live stream · CH Media | Radio Argovia · Radio im Spiel, Livestream · CH Media |
  | srcNameBoundaries | swissBOUNDARIES3D · Swiss border and Gemeinde names (region editor) · swisstopo, open data | swissBOUNDARIES3D · Landesgrenze und Gemeindenamen (Region-Editor) · swisstopo, Open Data |
  | srcNamePixel | Pixelkarte · Background map (region editor) · swisstopo, open data | Pixelkarte · Hintergrundkarte (Region-Editor) · swisstopo, Open Data |
  | srcNameDgm | DGM1 · Terrain and road heights of the German bank · LGL Baden-Württemberg, dl-de/by-2-0 | DGM1 · Gelände und Strassenhöhen am deutschen Ufer · LGL Baden-Württemberg, dl-de/by-2-0 |
  | srcNameOsm | OpenStreetMap · Roads, railways, water, buildings, forests, stations · OpenStreetMap contributors, ODbL | OpenStreetMap · Strassen, Bahn, Gewässer, Gebäude, Wald, Bahnhöfe · OpenStreetMap-Mitwirkende, ODbL |
  | srcNameCopernicus | Copernicus DEM · The hills on the horizon: Black Forest and Jura · ESA / DLR / Airbus | Copernicus DEM · Die Hügel am Horizont: Schwarzwald und Jura · ESA / DLR / Airbus |
  | srcNameMapillary | Mapillary · Facade photo of old farmhouses · ramap, CC BY-SA 4.0 | Mapillary · Fassadenfoto alter Bauernhäuser · ramap, CC BY-SA 4.0 |
  | srcNameGeofabrik | Geofabrik · OpenStreetMap extracts (region editor) · ODbL | Geofabrik · OpenStreetMap-Auszüge (Region-Editor) · ODbL |
  | srcMore | 3D models, music and fonts: see Credits. | 3D-Modelle, Musik und Schriften: siehe Credits. |

  Each row `srcNameX` stands for three keys: `srcNameX`, `srcUseX` and `srcLicX`, holding the three ` · `-separated parts, in the order the table lists them. Link keys:

  | Source | Link key |
  |---|---|
  | Alti | `alti` |
  | Surface | `surface` |
  | Tlm | `tlm` |
  | Buildings | `buildings` |
  | Hist | `hist` |
  | Fields | `agis` |
  | Gwr | `gwr` |
  | Gtfs | `otd` |
  | Radio | `srf3` |
  | Argovia | `argovia` |
  | Boundaries | `boundaries` |
  | Pixel | `pixelkarte` |
  | Dgm | `lgl` |
  | Osm | `osm` |
  | Copernicus | `copernicus` |
  | Mapillary | `mapillary` |
  | Geofabrik | `geofabrik` |

  The CH group has 11 entries, DE has 1 and INT has 4, so there are 16 links in all. The Playwright assertion in Step 1 checks for 16.

- [ ] **Step 4: Run GREEN**

  Run: `node --test tests/*.test.mjs` and `python3 -m pytest -q tests/test_about_tabs.py tests/test_about.py`

  Expected: all pass. For the new test, the link count is 16.

- [ ] **Step 5: CHANGELOG, commit, push**

```markdown
- `<timestamp>` **About** has a new tab **Data sources**: every geodata source by country, and what it does in the game.
```

```bash
git add about.js index.html strings.js tests/about.test.mjs tests/test_about_tabs.py CHANGELOG.md
git commit -m "feat(about): a Data sources tab, grouped by country (#1723)"
git push
```
