# Zürich tunnels in the jump list (J) — Implementation Plan (#1974)

**Goal:** named tunnels appear in J (group `Tunnels`); picking one puts the car 15 m before a drawn mouth, heading into the tube. Spec: `docs/superpowers/specs/2026-12-12-zuerich-tunnels-in-jump-design.md`.

**Architecture:** a new pure module builds the entries from `data/tunnels.json`; `main.js` appends them to the jump index at load. jump.json is NOT regenerated.

**Global constraints:** vanilla JS ES modules, no new packages, no `package.json`. Tests first (TDD). The Zürich changelog is `poc/webgpu-zuerich/CHANGELOG.md` (NOT the root CHANGELOG): a German line under `[Unreleased]` / `### Added` with time `TZ=Europe/Zurich date '+%F %H:%M'`, then an indented `  - en:` line; bold 1-3 keywords. Run only the tests named here, not the full suite. Page tests run on the GPU browser via `PW_CDP_ENDPOINT` (never SwiftShader).

### Task 1: Pure module `tunnelEntries`
**Files:** `poc/webgpu-zuerich/js/zuerich-jump-tunnels.js`, `tests/poc-zuerich-jump-tunnels.test.mjs`

- [ ] Write the failing test first in `tests/poc-zuerich-jump-tunnels.test.mjs` (node --test). Helper `piece(name, kind, pts, portals)` builds `{ id, kind, name, cls: '', w: 7, gallery: false, pts: [[x, z, y], ...], portals }`.

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tunnelEntries } from '../poc/webgpu-zuerich/js/zuerich-jump-tunnels.js';

const piece = (name, kind, pts, portals) => ({ id: 1, kind, name, cls: '', w: 7, gallery: false, pts, portals });
const ROAD = piece('Testtunnel', 'road', [[0, 0, 10], [50, 0, 11], [200, 0, 12]], [true, true]);

test('tunnelEntries_namedTunnel_oneRowPerMouth', () => {
  const rows = tunnelEntries([ROAD], null);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.group), ['Tunnels', 'Tunnels']);
  assert.deepEqual(rows.map((r) => r.label).sort(), ['Testtunnel (Ost)', 'Testtunnel (West)']);
});

test('tunnelEntries_pose_is15mBeforeTheMouthHeadingIn', () => {
  const west = tunnelEntries([ROAD], null).find((r) => r.label.endsWith('(West)'));
  assert.ok(Math.abs(west.pose.x - -15) < 0.5 && Math.abs(west.pose.z) < 0.5);
  assert.ok(Math.abs(west.pose.th) < 0.05);               // +x: into the tube
  const east = tunnelEntries([ROAD], null).find((r) => r.label.endsWith('(Ost)'));
  assert.ok(Math.abs(Math.abs(east.pose.th) - Math.PI) < 0.05);
});

test('tunnelEntries_unnamedAndEdgeOnlyPieces_haveNoRow', () => {
  assert.deepEqual(tunnelEntries([{ ...ROAD, name: '' }], null), []);
  assert.deepEqual(tunnelEntries([{ ...ROAD, portals: ['edge', false] }], null), []);
});

test('tunnelEntries_oneMouthOnly_noCompassSuffix', () => {
  const rows = tunnelEntries([{ ...ROAD, portals: [true, 'edge'] }], null);
  assert.deepEqual(rows.map((r) => r.label), ['Testtunnel']);
});

test('tunnelEntries_samePiecesOfOneNameAreMerged_nearEndsFormOneMouth', () => {
  const twin = piece('Testtunnel', 'road', [[0, 8, 10], [200, 8, 12]], [true, true]);
  assert.equal(tunnelEntries([ROAD, twin], null).length, 2);
});

test('tunnelEntries_nameWithoutTunnel_getsTheSuffixTunnelAndRailIsBahntunnel', () => {
  const rows = tunnelEntries([piece('Wasserwerkstrasse', 'road', [[0, 0, 1], [90, 0, 1]], [true, 'edge']),
    piece('Zürichbergtunnel', 'rail', [[0, 0, 1], [90, 0, 1]], [true, 'edge'])], null);
  assert.deepEqual(rows.map((r) => [r.label, r.sub]), [['Wasserwerkstrasse (Tunnel)', 'Strassentunnel'], ['Zürichbergtunnel', 'Bahntunnel']]);
});
```

- [ ] Implement `tunnelEntries(tunnels, districts)` (exported, pure; small helpers `mouthsOf`, `poseBefore`, `labelsOf`, `entryOf`, each ≤20 lines, guard clauses):
  - group pieces by non-empty `name`; per name collect ends with `portals[i] === true` (end 0 = `pts[0]`, end 1 = last); single-link cluster within `CLUSTER_M = 60`; representative = end of the piece with most points.
  - outward = from the first axis point at least 10 m from the end (else the other end) to the end, normalised; `x,z = end + 15 * outward`; `th = Math.atan2(-outward.z, -outward.x)`; `distance: 0`.
  - label per spec (design section 4): compass from the cluster centroid minus the tunnel's centroid, dominant axis, +x East (`Ost`), -x `West`, +z `Süd`, -z `Nord`; duplicates get ` 2`, ` 3`; a single mouth gets no suffix.
  - entry: `{ group: 'Tunnels', label, sub, ref: { kind: 'tunnel', name }, keys: keysOf(label), aliasKeys: null, kreise, quartiere, where, pose }` with `districtsOfPoints([[pose.x, pose.z]], districts)` and `districtLabel(found)`, same helpers as `makeEntry` in `zuerich-jump.js`. Reuse by exporting `makeEntry` from `zuerich-jump.js` (it is the shape source) and set `pose` on the returned entry; import `foldText`-free helpers only (no cycle: `zuerich-jump-tunnels.js` imports from `zuerich-jump.js`, never the reverse).
- [ ] Run `node --test tests/poc-zuerich-jump-tunnels.test.mjs` until green.

### Task 2: Group order and the shipped-data test
**Files:** `poc/webgpu-zuerich/js/zuerich-jump.js`, `tests/poc-zuerich-jump-tunnels.test.mjs`, `tests/poc-zuerich-jump.test.mjs`

- [ ] Failing test (append to `tests/poc-zuerich-jump-tunnels.test.mjs`): over the shipped `poc/webgpu-zuerich/data/tunnels.json`, with `data/index.json` for the frame:

```js
import fs from 'node:fs';
const shipped = (name) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url)));
test('shippedTunnels_namedOnesAreListed_posesInTheFrame_15mFromAMouth', () => {
  const rows = tunnelEntries(shipped('tunnels.json').tunnels, shipped('jump.json').districts);
  const { frame } = shipped('index.json');
  const labels = rows.map((r) => r.label);
  for (const name of ['Milchbucktunnel', 'Ulmbergtunnel', 'Zürichbergtunnel', 'Uetlibergtunnel', 'Käferbergtunnel']) {
    assert.ok(labels.some((l) => l.startsWith(name)), `${name} missing`);
  }
  assert.equal(new Set(labels).size, labels.length, 'labels are unique');
  for (const r of rows) {
    assert.ok(r.pose.x > frame.x0 && r.pose.x < frame.x1 && r.pose.z > frame.z0 && r.pose.z < frame.z1, `${r.label} outside the frame`);
    assert.ok(r.kreise.length > 0, `${r.label} has no Kreis`);
  }
});
```

  If a pose is outside the frame or has no Kreis, fix the implementation (e.g. the cluster choice), do not weaken the test.
- [ ] In `zuerich-jump.js` set `GROUP_ORDER = ['Orte', 'Wahrzeichen', 'Bahnhöfe', 'Tunnels', 'Strassen']`; export `makeEntry`. Update the one assertion in `tests/poc-zuerich-jump.test.mjs` that pins `GROUP_ORDER` (`GROUP_ORDER_bahnhoefeComeAfterWahrzeichen_noAddresses`, around line 177) to the new array.
- [ ] Run `node --test tests/poc-zuerich-jump-tunnels.test.mjs tests/poc-zuerich-jump.test.mjs tests/poc-zuerich-jump-ui.test.mjs`.

### Task 3: Wire into the page
**Files:** `poc/webgpu-zuerich/js/main.js`

- [ ] In `loadJumpIndex` (around `main.js:454`), after `indexFromJumpData`, append the rows: `jumpIndex.entries.push(...tunnelEntries(tunnels, jumpIndex.districts))` (`tunnels` is the array `loadFrame` returned, in scope at `main.js:237`). Add the import. No other change: `jumpTo` already teleports an entry with a `pose` (`main.js:471-473`).
- [ ] Run `node --test tests/poc-zuerich-jump-ui.test.mjs`.

### Task 4: One page test on the GPU browser
**Files:** `tests/test_poc_webgpu_zuerich.py`

- [ ] Add `test_j_tunnel_jumps_to_a_point_before_the_portal(poc_page)` modelled on `test_j_stadelhofen_jumps_to_the_road_point_at_the_station` (line ~971): open J, type `milchbuck`, assert the list shows a `Tunnels` row, pick the first, then assert (via the page's debug hook used by that test) the car is within 20 m of the row's pose and `inTunnel` is false.
- [ ] Run ONLY that test on the GPU browser, foreground: `PW_CDP_ENDPOINT=... python -m pytest tests/test_poc_webgpu_zuerich.py -k test_j_tunnel -x`. Not the whole file.

### Task 5: Changelog
**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Under `## [Unreleased]` / `### Added`, newest first, a German line, then an indented English line:
  `` - `<time>` Die **Tunnel** stehen in der **Sprungliste** (<kbd>J</kbd>): das Auto steht **vor dem Portal** und schaut in die Röhre. ``
  `` - en: The **tunnels** are in the **jump list** (<kbd>J</kbd>): the car is placed **before the portal**, facing into the tube. ``
- [ ] Final check: `node --test tests/poc-zuerich-jump-tunnels.test.mjs tests/poc-zuerich-jump.test.mjs tests/poc-zuerich-jump-ui.test.mjs tests/poc-zuerich-tunnel-drive.test.mjs`.

**Done when:** J lists the tunnel rows with Kreis/Quartier, a pick lands the car 15 m before a drawn mouth facing in, `tunnels.json`/`jump.json` unchanged.
