# Churches and chapels as delivery destinations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Churches and chapels become public delivery destinations, labelled "Church"/"Chapel" ("Kirche"/"Kapelle").

**Architecture:** A new rule in `classify()` of `pipeline/backfill_building_uses.py` gives `church` or `chapel`. The
world file gets `use` on the 34 matching buildings (measured on the agent box, applied as a patch because CI has no
OSM cache). `strings.js` `delivKind` gets the two labels; `delivery.js` needs no change (it pools any building with a
`use`).

**Tech Stack:** Python 3 + shapely + pytest (pipeline), vanilla JS ES modules + `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-delivery-churches-design.md`

## Global Constraints

- New `use` values are exactly `church` and `chapel`. No other kind changes.
- Existing rules win: `classify` checks the worship rule only after every existing tag and name rule.
- The world file changes only by adding `"use"` to buildings that lack it; every other byte stays as written by
  `json.dumps(world, ensure_ascii=False, separators=(",", ":"))`.
- Labels: EN `church: 'Church', chapel: 'Chapel'`; DE `church: 'Kirche', chapel: 'Kapelle'`.
- No change to `DELIV` or the pick logic in `delivery.js`.

## Review Focus

- A mosque (`amenity=place_of_worship`, `religion=muslim`) must not become a church. Test in Task 1.
- A shrine (`building=shrine`) or a wayside cross is no destination. Test in Task 1.
- A chapel tagged `building=church` (Kalvarienbergkapelle) must be labelled chapel. Test in Task 1.
- A school building on a church site keeps `school` (existing rules first). Test in Task 1.
- The world patch must not touch buildings that already carry `use`, nor any other field. Check in Task 2.

---

### Task 1: classify churches and chapels

**Files:**
- Modify: `pipeline/backfill_building_uses.py` (`classify`, module docstring's kind list)
- Test: `pipeline/tests/test_backfill_uses.py`

**Interfaces:**
- Produces: `classify(tags: dict) -> str | None` may now also return `"church"` or `"chapel"`.

- [ ] **Step 1: Write the failing tests** — add to `pipeline/tests/test_backfill_uses.py`:

```python
@pytest.mark.parametrize("tags,kind", [
    ({"building": "church"}, "church"),
    ({"building": "cathedral"}, "church"),
    ({"building": "chapel"}, "chapel"),
    ({"amenity": "place_of_worship", "building": "yes"}, "church"),
    ({"amenity": "place_of_worship", "religion": "christian", "name": "Neuapost. Kirche"}, "church"),
    ({"amenity": "place_of_worship", "name": "Marienkapelle"}, "chapel"),
    ({"building": "church", "name": "Kalvarienbergkapelle"}, "chapel"),
    ({"building": "chapel", "name": "Wendelinskappelle"}, "chapel"),
])
def test_classify_worship(tags, kind):
    assert BU.classify(tags) == kind


@pytest.mark.parametrize("tags", [
    {"amenity": "place_of_worship", "religion": "muslim", "building": "mosque", "name": "Mimar Sinan Camii"},
    {"amenity": "place_of_worship", "religion": "christian", "building": "shrine"},
    {"historic": "wayside_cross"},
])
def test_classify_rejects_non_church_worship(tags):
    assert BU.classify(tags) is None


def test_classify_existing_kinds_win_over_worship():
    assert BU.classify({"amenity": "school", "building": "church"}) == "school"
```

The last test pins the order: the worship rule runs only once every existing rule (tag tables and name regexes)
returned nothing. It passes today and must keep passing.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd pipeline && python -m pytest tests/test_backfill_uses.py -q`
Expected: the new worship cases FAIL (`None != 'church'`); the existing ones still pass.

- [ ] **Step 3: Implement the rule in `pipeline/backfill_building_uses.py`**

Split today's body into `_public_kind(tags) -> str | None` (the existing tag tables plus name regexes, unchanged)
and `_worship_kind(tags) -> str | None`; `classify` returns `_public_kind(tags) or _worship_kind(tags)`.
`_worship_kind`:

- `building` in `{"church", "cathedral"}` gives `church`; `building == "chapel"` gives `chapel`;
- else `amenity == "place_of_worship"` and `tags.get("religion", "christian") == "christian"` and
  `building != "shrine"` gives `church`;
- else `None`;
- a non-`None` result becomes `chapel` when `name` matches `re.compile(r"kapp?elle", re.I)`.

A `building=mosque` with `religion=muslim` falls through to `None`. Update the module docstring's kind list to
"school, kindergarten, station, gym, pool, werkhof, church, chapel" and mention #1068.

- [ ] **Step 4: Run the whole pipeline test file**

Run: `cd pipeline && python -m pytest tests/test_backfill_uses.py -q`
Expected: all PASS, including the untouched `test_backfill_*` and `test_main_*` tests.

- [ ] **Step 5: Commit**

```bash
git add pipeline/backfill_building_uses.py pipeline/tests/test_backfill_uses.py
git commit -m "feat(pipeline): classify churches and chapels for the delivery (#1068)"
```

### Task 2: patch the world file and add the labels

**Files:**
- Modify: `data/world_hochrhein.json`, `strings.js:882` (en `delivKind`), `strings.js:1856` (de `delivKind`),
  `CHANGELOG.md`
- Test: `tests/strings.test.mjs`

**Interfaces:**
- Consumes: Task 1's kinds `church` / `chapel`.

- [ ] **Step 1: Write the failing test** — add to `tests/strings.test.mjs`:

```javascript
test('#1068: delivery kinds name churches and chapels', () => {
  assert.equal(translate('en', 'delivKind', 'church'), 'Church');
  assert.equal(translate('en', 'delivKind', 'chapel'), 'Chapel');
  assert.equal(translate('de', 'delivKind', 'church'), 'Kirche');
  assert.equal(translate('de', 'delivKind', 'chapel'), 'Kapelle');
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test tests/strings.test.mjs`
Expected: FAIL (`'' !== 'Church'`).

- [ ] **Step 3: Add `church` and `chapel` to both `delivKind` maps** with the exact labels from Global Constraints.

- [ ] **Step 4: Patch the world file.** The OSM cache (`pipeline/cache/osm/hochrhein.osm.pbf`) is gitignored and not
  on the CI runner. The Task 1 rule was run against it on 2026-12-07 and gave exactly this map (church 24, chapel 10).
  If you do have the cache, run `cd pipeline && python backfill_building_uses.py --pbf cache/osm/hochrhein.osm.pbf
  --world ../data/world_hochrhein.json` instead and check its output equals this map. Otherwise apply it with a
  one-off script (not committed) that loads the file, asserts each id exists exactly once and has no `use`, sets
  `use`, and writes back with `json.dumps(world, ensure_ascii=False, separators=(",", ":"))`, UTF-8:

```json
{"25804173": "church", "88836615": "church", "91428417": "church", "91766746": "church", "92046230": "church",
 "92218241": "chapel", "92883964": "church", "154837436": "chapel", "159369293": "church", "160466123": "church",
 "161786294": "church", "161844514": "chapel", "166800851": "church", "168762186": "church", "168992208": "church",
 "169450480": "church", "169451127": "church", "170816048": "church", "171822707": "chapel", "174582128": "chapel",
 "180313520": "church", "180313521": "chapel", "184439736": "chapel", "185769206": "church", "210372688": "chapel",
 "210412290": "church", "210827224": "chapel", "210833541": "church", "223082166": "chapel", "390841597": "church",
 "407386050": "church", "414856303": "church", "414857727": "church", "757711827": "church"}
```

- [ ] **Step 5: Verify the world patch**

Run:
`python3 -c "import json,collections;w=json.load(open('data/world_hochrhein.json'));print(collections.Counter(b.get('use') for b in w['buildings']))"`
Expected: `church: 24, chapel: 10`, and school 57, kindergarten 14, gym 5, station 4, werkhof 3 unchanged (3165
buildings). `git diff --stat` shows `data/world_hochrhein.json` with a single changed line.

- [ ] **Step 6: Run the full JS suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (the existing `tests/delivery.test.mjs` `addresses` tests read `use` generically).

- [ ] **Step 7: Changelog.** Under `## [Unreleased]` → `### Added`, newest first, timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Im **Lieferdienst** gehen Bestellungen jetzt auch an **Kirchen** und **Kapellen**, etwa die Kirche St. Martin oder die Fridolinskapelle in Sisseln.
```

- [ ] **Step 8: Commit**

```bash
git add data/world_hochrhein.json strings.js tests/strings.test.mjs CHANGELOG.md
git commit -m "feat(delivery): churches and chapels as delivery destinations (#1068)"
```
