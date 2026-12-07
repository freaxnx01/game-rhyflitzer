# Plan: keep stream beds out of the TLM rail embankment (#1416)

Spec: `docs/superpowers/specs/2026-12-07-mumpf-stream-zigzag-design.md`.

**Goal:** the Fischingerbach (Mumpf) and the Sissle (Sisseln) no longer climb the #1202 rail fill under their rail
bridges. `embankFill` (`game.js:657-675`) treats a stream like a road: no fill in its bed, banks rising at
`EMBANK.fall` beside it.

**Global constraints:** buildless repo, no new packages. Do not touch the ribbon code (`game.js:1242-1260`, `2376`) or
the pipeline. Node tests: `node --test tests/tlm.test.mjs`. Browser: run only `tests/test_tlm_heights.py` (one page
load), in the foreground, never the full suite. Keep new top-level names unique in `game.js` (grep first).

## Task 1: `streamBankCap` in `world.js` (TDD)

**Files:** `world.js` (next to `EMBANK`/`embankAt`, ~line 262), `tests/tlm.test.mjs`.

- [ ] **Step 1: failing tests.** Add `streamBankCap` to the import from `../world.js` at the top of
  `tests/tlm.test.mjs`, then append after the `embankAt_*` tests:

```js
// #1416: a stream keeps its bed under a TLM rail embankment
test('streamBankCap_inTheBed_givesNoFill', () => {
  assert.equal(streamBankCap(0, 1.5, 8), -Infinity);
  assert.equal(streamBankCap(1.5 + EMBANK.bed - 0.01, 1.5, 8), -Infinity);
});
test('streamBankCap_pastTheBed_risesAtTheFall', () => {
  close(streamBankCap(1.5 + EMBANK.bed, 1.5, 8), 8);
  close(streamBankCap(1.5 + EMBANK.bed + 3, 1.5, 8), 8 + 3 * EMBANK.fall);
});
test('EMBANK_bed_isOneMetre', () => { assert.equal(EMBANK.bed, 1); });
```

  Run `node --test tests/tlm.test.mjs`: red (`streamBankCap` is not exported).

- [ ] **Step 2: implement.** In `world.js` change `EMBANK` and add the helper below `embankAt`:

```js
export const EMBANK = { run: 6, fall: 0.67, lip: 0.3, bed: 1 };
```

```js
// #1416: the rail embankment never buries a stream: within its half-width + EMBANK.bed of the centre line the ground keeps
// its bed (-Infinity: no fill); beyond that the fill may rise from `ground` at EMBANK.fall, as beside a road
export function streamBankCap(d, hw, ground) {
  const off = d - hw - EMBANK.bed;
  return off < 0 ? -Infinity : ground + off * EMBANK.fall;
}
```

  Update the `#1202` comment above `EMBANK` with one clause: "kept off stream beds (streamBankCap, #1416)".

- [ ] **Step 3:** `node --test tests/tlm.test.mjs` green; then `node --test tests/` green.

## Task 2: use it in `embankFill` (`game.js`)

**Files:** `game.js`.

- [ ] **Step 1: import.** Add `streamBankCap` to the `./world.js` import list on `game.js:6` (check with
  `grep -n "streamBankCap" game.js` that the name is new).

- [ ] **Step 2: stream index.** Directly after `const EMBANK_REACH = 20;` (~`game.js:661`), add:

```js
// #1416: the streams' centre lines, for embankFill: a stream keeps its bed through a rail embankment. Padded by the reach
// at which a bank cap can still be under the fill (EMBANK.fall over the deck's ~20 m height)
const STREAM_BANK_REACH = 32, STREAM_LINES = makeGrid(32);
if (L) for (const st of L.streams) for (let i = 0; i < st.pts.length - 1; i++) gridAddSegment(STREAM_LINES, ...st.pts[i], ...st.pts[i + 1], st.w / 2 + STREAM_BANK_REACH, { st, i });
```

  It must stay above `fillBridgeHeights();` (`game.js:869`), which reaches `embankFill` through `addFineCentres` →
  `patchGround`: a top-level `const` read before its declaration throws and the world never loads.

- [ ] **Step 3: cap the fill.** In `embankFill`, right after `if (f === -Infinity) return f;`, insert:

```js
  for (const { st, i } of gridQuery(STREAM_LINES, x, z, 0)) {   // #1416: no fill in a stream bed, banks beside it
    const cap = streamBankCap(segDist(x, z, ...st.pts[i], ...st.pts[i + 1]), st.w / 2, ground);
    if (cap === -Infinity) return cap;
    f = Math.min(f, cap);
  }
```

  Extend the `#1202` comment above `embankFill` with: "nor in a stream's bed (#1416)".

- [ ] **Step 4:** `node --check game.js`.

## Task 3: browser assertions in `tests/test_tlm_heights.py`

**Files:** `tests/test_tlm_heights.py` (no new page load).

- [ ] **Step 1: probe in `load()`.** After the `for d in out["decks"]:` loop and before `b.close()`, add:

```python
        probe = lambda x, z: page.evaluate(f"() => window.__mm.probe({x}, {z}).terrain")
        out["streams"] = {"fischingerbach": [(z, probe(x, z), probe(x - 1.5, z), probe(x + 1.5, z), probe(x + 8, z)) for x, z in FISCHINGERBACH],
                          "sissle": probe(*SISSLE)}
```

  and with the other constants at the top of the file:

```python
# #1416: the Fischingerbach centre line under the Mumpf rail decks (railBridges[2]/[3]), and the Sissle under railBridges[16]
FISCHINGERBACH = [(-3362.5, 744), (-3363.6, 740), (-3364.7, 736), (-3365.8, 732)]
SISSLE = (1688.0, 602)
```

- [ ] **Step 2: the test.** Append:

```python
@needs_world
def test_streams_keep_their_bed_under_rail_decks(world):
    """#1416: the #1202 rail fill rose up to 22 m over the Fischingerbach (DTM ~8 m) and the ribbon climbed it."""
    rows = world["streams"]["fischingerbach"]
    for z, c, l, r, east in rows:
        assert c <= 10.5, (z, c)
        assert max(c, l, r) - min(c, l, r) <= 1.5, (z, c, l, r)
    z, c, _, _, east = next(row for row in rows if row[0] == 740)
    assert east >= c + 3, (z, c, east)   # the embankment is kept beside the channel
    assert world["streams"]["sissle"] <= 14.6, world["streams"]["sissle"]
```

- [ ] **Step 3: red first.** Run the new test once with the `embankFill` insert of Task 2 Step 3 commented out
  (never `git stash`: the stash is shared); expect `c <= 10.5` to fail at about 19-22 m. Restore the insert.

- [ ] **Step 4: green.** Commit and push the branch, then run in the foreground with a long timeout:
  `python3 -m pytest tests/test_tlm_heights.py -x -q` (all tests in the file, incl.
  `test_rail_deck_ends_meet_the_ground`). If the browser lane is busy, use the GPU runner (`ssh agent-jobs`).

## Task 4: CHANGELOG

**Files:** `CHANGELOG.md`, under `## [Unreleased]` → `### Fixed` (create the heading if missing), newest first:

```markdown
- `YYYY-MM-DD HH:MM` In **Mumpf** the Fischingerbach no longer climbs the **railway embankment** under the A3 bridge, and the **Sissle** at Sisseln flows under its railway bridge instead of over a hump.
```

  Timestamp: `TZ=Europe/Zurich date '+%F %H:%M'`.

## Verify

- [ ] `node --test tests/` green.
- [ ] `tests/test_tlm_heights.py` green (one page load).
- [ ] PR body: before/after numbers from the new test's assertion values.
