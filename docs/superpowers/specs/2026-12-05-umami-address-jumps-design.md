# Address-free jump events (#1094)

## Intent

A `jump` event sends the destination name to Umami as `target`. A street address with a house number in that field
puts a player's home address into the statistics, which contradicts the README ("no personal data is stored").
After this change no `jump` event carries a house number.

## Goals / Non-goals

Goals:

- Every jump whose destination name is address-shaped (street + plain house number) reports `{ target: 'address' }`.
- Landmarks, "Von der Karte", "Gebeamt!" and "Zufälliger Ort" keep their names.
- The README privacy paragraph says so.

Non-goals:

- Deleting the addresses already stored in Umami (manual, see A5).
- Street + Gemeinde as a target; no new event fields.
- Changing `buildAddresses` or the delivery mode.

## Current state (verified on main f0121758)

- `jumpData(name, kind)` (`analytics.js:64`) already returns `{ target: 'address' }` for `kind === 'address'` (PR#1373, #1313).
- `jumpTo(p)` (`index.html:5547`) passes `p.kind` to `placeOnRoad` (`index.html:5545`, the only `jump` tracking call).
- Only the editor's `resolveTargets` entries (`jumptargets.js:50`) carry `kind: 'address'`.
- The J list holds no delivery addresses: `JUMP_ENTRIES` (`index.html:5520`) is landmarks, a generated world's `jlist`
  (village centres plus public POI kinds, `pipeline/places.py:12`) and the crash yard. `buildAddresses` (`delivery.js:49`)
  feeds only the delivery mode and the editor-target pool. `regions.js:48` drops `kind` from `jlist` entries.
- An address-shaped name still reaches Umami when it is a built-in entry: the landmark "Bodenackerstrasse 6"
  (`enterables.js:12`; the 2026-11-19 stats showed "6c" under its old name, renamed in b34f01e4) or an OSM-named POI such as "Bahnhofstrasse 1".

## Design

New pure `entryKind(entry)` in `jumptargets.js`: `'address'` when `entry.kind === 'address'` or `parseTarget(entry.n)`
is non-null, otherwise `entry.kind`. `jumpTo(p)` passes `entryKind(p)` instead of `p.kind`. One rule, no per-source
plumbing, so future entry sources are covered too.

Other `placeOnRoad` callers pass fixed strings or public names and stay unchanged: depot, ramp, wreck and yard names,
`tr('fromMap')`, `tr('beamed')`, `tr('randomSpot')`, `'era'`, debug crossing names, Testhub labels.
`startNavi` and `startAuto` (street names without numbers) track nothing.

## Acceptance Criteria

- [ ] `entryKind({ n: 'Bodenackerstrasse 6' })` and `entryKind({ n: 'x', kind: 'address' })` return `'address'`.
- [ ] `entryKind({ n: 'Bahnhof Mumpf' })` and `entryKind({ n: 'Plattform Sisslerfeld' })` are not `'address'`; `{ n: 'Hauptstrasse', kind: 'village' }` keeps `'village'`.
- [ ] `jumpData(e.n, entryKind(e))` is `{ target: 'address' }` for an address-shaped landmark and keeps the name for a landmark.
- [ ] A J jump to the landmark "Bodenackerstrasse 6" sends a `jump` event with `target: 'address'` (Playwright, stubbed `umami.track`).
- [ ] The README privacy paragraph states that address-like targets are counted only as "address".
- [ ] `CHANGELOG.md` `[Unreleased]` has a German player entry.
- [ ] `tests/analytics.test.mjs` and `tests/jumptargets.test.mjs` pass.

## Assumptions

- **A1** [high] No built-in J list source produces delivery addresses; the fix is one uniform `entryKind` rule, not a kind per source. Rejected: tagging `kind: 'address'` in `buildAddresses` (it feeds no J entries). evidence delivery.js:49, index.html:5520, regions.js:48
- **A2** [medium] Address shape means `parseTarget(n) !== null` (street + plain number); the category `address` is sent, not street + Gemeinde. Rejected: street + Gemeinde (needs a place lookup, the issue allows category only). evidence jumptargets.js:11
- **A3** [medium] The landmark "Bodenackerstrasse 6" also reports `address`: it is the origin of the leaked stat and a residential block address. Rejected: a landmark whitelist (more code, keeps the leak). evidence enterables.js:12
- **A4** [medium] False positives (an OSM POI like "Route 66" reporting `address`) are acceptable; a lost name in the stats is harmless. Rejected: a tighter heuristic. evidence jumptargets.js:7
- **A5** [high] Cleaning stored data is a manual maintainer step outside the implementation plan: in Umami (stats.freaxnx01.ch) delete the `jump` events whose `target` is a street plus house number (e.g. `Bodenackerstrasse 6c`). A deletion on an external service is a one-way door. Rejected: an agent task or script. evidence issue #1094
- **A6** [high] Event name and payload shape stay; only the `target` value changes. Rejected: a new event. evidence analytics.js:64

## Consequences

- The stats can no longer show which address-named landmarks (e.g. the Sisseln block) are popular.
- Old address targets stay in Umami until the maintainer deletes them (A5).
- New entry sources are covered automatically; a street-only entry (no number) is not treated as an address.
