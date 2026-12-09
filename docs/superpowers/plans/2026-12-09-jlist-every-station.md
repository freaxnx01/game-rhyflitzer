# Every railway station and halt in the J list (#1624) - Implementation Plan

**Goal:** every named `railway=station` and `railway=halt` in a generated world is in its J list, and `J_MAX` never drops one.
**Architecture:** `kind_of` learns `halt` and the station exclusions; `jlist` reserves slots for stops; the client limit follows.
**Spec:** `docs/superpowers/specs/2026-12-09-jlist-every-station-design.md`. Do not bump `PIPELINE_VERSION`. Do not touch `race.py`, `landmarks.js` or `index.html`.
**Run tests:** `cd pipeline && python -m pytest tests/test_places.py tests/test_region.py tests/test_race.py -q` and `node --test tests/worlds.test.mjs`. Python runs from `pipeline/` (bare imports such as `import places as P`).

## Global constraints

- Surgical edits only; guard clauses, small functions.
- Never edit a test to make it pass; fix the code.
- Foreground commands only. No `package.json` or new dependency.

## Task 1: `kind_of` knows halts and the exclusions

**Files:** `pipeline/places.py`, `pipeline/tests/test_places.py`

- [ ] **Step 1: failing test.** In `test_places.py` extend the `test_kind_of` parametrize list with these rows (keep the existing ones):

```python
({"railway": "halt"}, "halt"),
({"railway": "station", "station": "subway"}, None),
({"railway": "station", "station": "tram"}, None),
({"railway": "halt", "station": "bus"}, None),
({"railway": "station", "station": "funicular"}, None),
({"railway": "station", "station": "light_rail"}, "station"),
({"railway": "tram_stop"}, None),
```

- [ ] **Step 2:** run `python -m pytest tests/test_places.py -k kind_of -q`; expect the new rows to fail.
- [ ] **Step 3: implement** in `pipeline/places.py`. Add `from stations_osm import EXCLUDED_STATION_TYPES` under the imports (`stations_osm.py` imports only the standard library at module level). Then:

```python
STOP_KINDS = ("station", "halt")                                        # J list: never cut by the cap
J_KINDS = ("station", "halt", "townhall", "place_of_worship", "school", "attraction", "viewpoint", "stadium", "square")
NOT_J_STATION_TYPES = EXCLUDED_STATION_TYPES | {"funicular"}            # tram, bus, subway, funicular-only


def _stop_kind(tags) -> str | None:
    if tags.get("railway") not in STOP_KINDS or tags.get("station") in NOT_J_STATION_TYPES:
        return None
    return tags["railway"]


def kind_of(tags) -> str | None:
    stop = _stop_kind(tags)
    if stop:
        return stop
    ...                      # the existing amenity / tourism / leisure / place lines, unchanged
```

Keep the existing `kind_of` body for the other kinds; only the first `if railway == "station"` block is replaced. `race.CP_KINDS` stays `{"station", ...}` untouched.

- [ ] **Step 4:** the `kind_of` tests pass. Commit: `fix(region): the J list knows railway halts and skips tram, bus, subway and funicular stops (#1624)`.

## Task 2: stops are never cut by the cap

**Files:** `pipeline/places.py`, `pipeline/tests/test_places.py`

- [ ] **Step 1: failing tests** (add to `test_places.py`, reuse `node`, `CLIP`, `Area`, `P`):

```python
def test_jlist_halts_after_stations_and_one_entry_per_name():
    nodes = [node(1, 0, 0, place="village", name="Kehrsatz"), node(2, 100, 0, railway="halt", name="Kehrsatz Nord"),
             node(3, 400, 0, railway="station", name="Gümligen"), node(4, 410, 0, railway="halt", name="Gümligen"),
             node(5, 500, 0, railway="halt", name="Tramhalt", station="tram")]
    out = P.jlist(nodes, [], CLIP)
    assert [(e["n"], e["kind"]) for e in out] == [("Kehrsatz", "village"), ("Gümligen", "station"), ("Kehrsatz Nord", "halt")]


def test_jlist_never_cuts_a_station_or_halt():
    centres = [node(i, -900 + i * 20, 500, place="village", name=f"V{i:02d}") for i in range(20)]
    stops = [node(100 + i, -900 + i * 30, -500, railway="halt" if i % 2 else "station", name=f"H{i:02d}") for i in range(17)]
    out = P.jlist(centres + stops, [], CLIP)
    assert {f"H{i:02d}" for i in range(17)} <= {e["n"] for e in out}        # 17 stops, above J_MAX
    assert len(out) == 17                                                       # no room left for a centre
    few = P.jlist(centres + stops[:3], [], CLIP)
    assert len(few) == P.J_MAX and sum(e["kind"] in ("station", "halt") for e in few) == 3
    assert [e["n"] for e in few if e["kind"] == "village"] == [f"V{i:02d}" for i in range(12)]   # west to east, tail dropped
```

The existing `test_jlist_centres_first_then_kinds_dedupe_and_limit` must still pass unchanged (30 schools -> 15).

- [ ] **Step 2:** run them; expect the new ones to fail.
- [ ] **Step 3: implement.** In `jlist` replace `return picked[:limit]` with `return _capped(picked, limit)` and add:

```python
def _capped(picked: list[dict], limit: int) -> list[dict]:
    """Every station and halt, plus as many of the other entries as still fit under `limit`, in the given order."""
    room = max(0, limit - sum(p["kind"] in STOP_KINDS for p in picked))
    out = []
    for p in picked:
        if p["kind"] in STOP_KINDS:
            out.append(p)
        elif room:
            out.append(p)
            room -= 1
    return out
```

Update the `jlist` docstring: "every station and halt always; the other entries up to `limit` in all".

- [ ] **Step 4:** `python -m pytest tests/test_places.py tests/test_region.py tests/test_race.py -q` all green (`test_region.py` Ahausen list and the race tests must not change). Commit: `fix(region): J_MAX never drops a station or halt (#1624)`.

## Task 3: the client accepts a longer J list

**Files:** `worlds.js`, `tests/worlds.test.mjs`

- [ ] **Step 1:** in `tests/worlds.test.mjs:62` change the rejected case `length: 51` to `length: 201`; add one accepted case: a world with a 150-entry `jlist` passes `checkWorld`. Look at how line 61-62 and the accepting tests at the top of the file build a world (`mk`-style helper at line 25) and follow it. Run `node --test tests/worlds.test.mjs`; the new accepted case fails.
- [ ] **Step 2:** `worlds.js:51` `r.jlist.length <= 50` becomes `<= 200`.
- [ ] **Step 3:** `node --test tests/worlds.test.mjs tests/regions.test.mjs` green. Commit: `fix(region): a world may list up to 200 J places (#1624)`.

## Task 4: docs and changelog

**Files:** `docs/11-pipeline-osm.md`, `CHANGELOG.md`

- [ ] `docs/11-pipeline-osm.md:289`: the J list sentence becomes: "**J list**: every village/town centre first (west to east), then by kind in the order station, halt, town hall, church, school, attraction, viewpoint, stadium, square, each kind by name. Every `railway=station` and `railway=halt` is always listed (not tram, bus, subway or funicular stops), so the 15-entry cap (`J_MAX`) only limits the other entries."
- [ ] `CHANGELOG.md`: one entry at the top of `[Unreleased]` / `### Fixed`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, English, 1-3 bold keywords: "In a **generated world** every **railway station and halt** is now in the **J list**, also small S-Bahn stops like Kehrsatz Nord. Worlds already built show them after a rebuild."
- [ ] Commit: `docs(region): every station and halt is in the J list (#1624)`.

## Final check

- [ ] Run the full pipeline suite once: `cd pipeline && python -m pytest -q` (no `-k` filter) and `node --test tests/worlds.test.mjs tests/regions.test.mjs`. No browser test: no client behaviour changed, only data limits.
- [ ] Open the PR (`Closes #1624`). Do not bump `PIPELINE_VERSION`; if #1620 landed first, rebase and keep its bump.
