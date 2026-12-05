# Address jump targets in the region editor (#1313)

## Intent

A player who builds a world in the region editor can list addresses (street + house number) as jump targets for it. In the game they show up in the J search as named entries, next to the world's places. Tester feedback: "Player soll im Editor Jumpziele (Adresse: Strasse/Nr) definieren können".

## Goals

- The editor takes up to 10 free-text addresses ("Bahnhofstrasse 12") before or after the build.
- The targets travel in the share and drive links (`&jt=`) and are remembered on the player's device per world id.
- The game resolves each target against the address list it already derives (`buildAddresses`, delivery.js) and lists the hits in J.
- No target text (street, house number) reaches Umami (#1094).

## Non-goals

- No change to the build service, `world.json` or `meta.json`. The world id is a hash of the frame, so one world is shared by everyone who builds that frame; per-player targets cannot live in it.
- No automatic landmarks (#1308), no custom display names, no map picking.
- No address validation inside the editor: the building data only exists in the built `world.json` (up to 16 MB), which the editor does not load.
- No server-side storage, no accounts; a target is only as durable as the link or the device that holds it.

## Design

**Pure module `jumptargets.js`** (repo root, shared by game and editor like `worlds.js`):

- `parseTarget(text)` returns `{street, no}` or null. Street 2 to 60 chars, no `<>`, no control chars; the number goes through `parseHouse` (delivery.js), so "6" and "36A" pass while ranges and "65/1" do not.
- `encodeTargets(list)` / `decodeTargets(str)`: `"Street No"` entries joined with `|`, max 10, duplicates and invalid entries dropped on decode (the link is untrusted input).
- `resolveTargets(targets, addresses)` returns `{found, missing}`. Matching is on normalised street (lowercase, no diacritics, `str.` = `strasse`, collapsed spaces) plus exact house number. A found entry is `{n: "Street No", g: null, x, z, kind: 'address'}`, using the address's own x/z; J's `jumpTo` snaps it to the nearest jumpable road.
- `targetsKey(id)` returns `mm.jt.<id>`.

**Editor.** A "Jump targets" card in the edit panel: one input + Add button, a list with remove buttons, textContent only, plus one line that addresses in a shared link are visible to whoever gets it. Invalid input shows an inline error. `shareUrl(id, targets)` and `driveUrl(id, targets)` in `editor/api.js` append `jt` when the list is non-empty. Strings in `editor/strings.js` (en, de). The targets are not sent to the build service (`POST /api/jobs` body stays `{lv95, altcha}`).

**Game.** At boot, `?jt=` (else `localStorage[targetsKey(worldId)]`) is decoded; a link value is saved to localStorage. On the first J open in a generated world the targets are resolved once against `deliveryPool()` and the hits are appended to `JUMP_ENTRIES` (after the world's jlist). If some are missing, one toast says how many (`jumpTargetsMissing`). Only generated worlds read targets.

**Privacy (#1094).** A jump to an address entry reports `target: 'address'` to Umami; `jumpData(name, kind)` maps `kind === 'address'` to that constant. The editor's `track` calls never carry targets; the query string is already excluded from Umami.

## Acceptance Criteria

- [ ] `parseTarget('Bahnhofstrasse 12')` returns `{street:'Bahnhofstrasse', no:'12'}`; '36A' is kept; '6a-6d', '65/1', no number, a 1-char street, a 61-char street and `<b>x</b> 1` return null.
- [ ] `decodeTargets(encodeTargets(list))` equals the list; decoding drops invalid and duplicate entries and caps at 10.
- [ ] `resolveTargets` matches "bahnhofstr. 12" to the address "Bahnhofstrasse 12", is exact on the house number and lists unmatched targets in `missing`.
- [ ] `shareUrl(id, targets)` and `driveUrl(id, targets)` carry `jt=`; without targets they are unchanged (existing editor-api tests stay green).
- [ ] The editor adds, lists and removes targets, rejects an invalid one with a message, allows at most 10, and the done card's links carry them.
- [ ] `POST /api/jobs` still sends exactly `{lv95}` or `{lv95, altcha}`.
- [ ] In a generated world opened with `?jt=`, J lists the resolved targets by name; a missing one yields one toast with the count.
- [ ] Without `?jt=` the world's own `mm.jt.<id>` entry is used; Hochrhein and Ehrendingen are unaffected.
- [ ] `jumpData('Bahnhofstrasse 12', 'address')` is `{target: 'address'}`; other jumps are unchanged; no editor or game Umami call contains a target string.
- [ ] Editor and game strings exist in en and de (parity tests green).

## Assumptions

- **A1** [high] Targets live in the link and on the player's device, not in the build service or world meta. Rejected: storing them in `meta.json` or the job body, because the world id is the frame hash (one shared world per frame), the body is capped at 8192 bytes and the build service contract is out of scope. service/rhyflitzer_api/app.py:123, service/rhyflitzer_api/store.py:2
- **A2** [high] The editor does not validate against real addresses; the game resolves and reports missing ones. Rejected: fetching `world.json` in the editor (up to 16 MB); a swisstopo address lookup (different data than the game's own, so a hit could still not be jumpable). worlds.js:5, editor/api.js:14
- **A3** [high] Match on the game's own `buildAddresses` list via `deliveryPool()`, so every listed target is one the game can reach by road. Rejected: raw geocoding. delivery.js:49, index.html:7164
- **A4** [high] Param name `jt`, `|`-separated, max 10 entries, so links stay short; `worldSearch` already keeps unrelated params. Rejected: JSON in the URL (longer, harder to harden). worlds.js:93
- **A5** [high] Umami gets the constant `address` for these jumps. Rejected: sending the street only (still identifies a household in a small village, #1094). analytics.js:63
- **A6** [medium] The targets card sits in the edit panel, so it works before a build and in tests without a real build (the altcha check fails off localhost). Rejected: only on the done card. editor/index.html:20
- **A7** [medium] Resolved lazily on first J open, not at boot, because `deliveryPool()` needs the road grid and graph that are built after `JUMP_ENTRIES`. Rejected: resolving where `generatedRegion` runs (no roads yet). index.html:5496
- **A8** [medium] No Gemeinde chip for targets (`g: null`, like the random spot); they appear unfiltered or when searched. Rejected: guessing the Gemeinde from `placeOf`. index.html:8781

## Consequences

- A target link only works where the building data has that address; a typo or a house without a street name is reported as missing, not silently dropped.
- A later #1308 can add landmarks to `jlist` without touching this; both lists end up in `JUMP_ENTRIES`.
- Addresses in a shared link are visible to whoever gets it; the editor card says so in one line.
- Moving targets into the world later would be a service contract change and needs its own issue.
