# Map Madness: Zürich — brainstorm state (draft, not approved)

Planning-only session, 2026-12-20 … 2026-12-25. No code was written. This file
captures every decision so far so the brainstorm can resume cold. It is **not**
an approved design: the next step is to confirm the carry-over list (below),
then lay out build approaches, then write the real design doc.

Terminology: **Pipeline** = agent-workflow (ai-implement) only. The repo folder
`pipeline/` (world-data prep) is called **Weltbau**; its precomputed geometry
files are **Bakes**.

## Phases (decided)

1. **Now → school visit (Tue 12.1., 19.1. or 26.1.2027):** Rhyflitzer 1 only gets
   small visual fixes, load/perf for the school iPads (epic #2200, runs in a
   separate session), and social media content + video recordings. No new features.
2. **After the visit:** Rhyflitzer 1 gets a fixed final list, then maintenance only:
   planes finished (no expansion), touch for heli + loco (PR#2020), churches as
   delivery targets (PR#2019), hideout info plaque (PR#1869).
3. **Then:** Map Madness (R2), WebGPU, own repo.

## Map Madness: product decisions

- **Name:** "Map Madness" is the umbrella brand; regions are editions
  ("Map Madness: Zürich" first, later "Map Madness: Rhyflitzer" for Hochrhein).
  R1 keeps "Rhyflitzer – Map Madness". Possible trademark echo of "Midtown
  Madness" noted; fine while non-commercial.
- **Repo:** own repo (e.g. `game-map-madness`, name not fixed). How shared code
  (Weltbau, net code, vehicles) moves between repos: open.
- **One game, region chosen on the start screen.** A region = a tile set from the
  Weltbau; features may differ per region (tram only in Zürich, border bridges on
  the Hochrhein).
- **WebGPU is mandatory** (re-confirmed even though the iPad 7 / A10 likely gets no
  iPadOS 26 — unverified). Devices without WebGPU play R1. No WebGL2 path in R2.
- **Audience:** primarily the maintainer's 11-year-old daughter and her
  classmates — not experienced gamers. Multiplayer also for the maintainer and
  adult friends.
- **Step away from Midtown Madness** as the model; races are no longer the centre.
- **Core:** "Zürich als Spielplatz": flitzen, springen, umfahren, spritzen, and
  get to know the city on the way (discovery + "mit allem unterwegs").
  Based on what the daughter enjoys in R1: nitro over long stretches (Autobahn),
  jumps over bumpy rails, Sisslerfeld (Christmas tree, crash yard), knocking over
  hydrants/bins/Robidogs, driving through water.
- **Progress:** unlocks — found places and knocked-over things unlock vehicles,
  colours, playgrounds. No losing, no time pressure.
- **Proposed UX implications (not yet confirmed):** touch first, forgiving driving,
  5–10 min sessions, simple German first (EN too), multiplayer only with known
  people.
- **Multiplayer connection:** reuse the existing own relay on VPS-DE
  (`wss://relay.freaxnx01.ch/`, `docs/adr/0001-own-signaling-relay.md`,
  `docs/relay-protocol.md`) with its own game id/prefix and `relayclient.js`.
  Up to 8 guests per room. No TURN: strict school Wi-Fi may block P2P — test
  with two iPads at the school visit.

## Hochrhein → Map Madness (decided)

- Port the **data, not the code**: the Weltbau bakes the world and exports tiles in
  the Zürich format; the R1 world fingerprint is the oracle.
- **Pilot area: Sisseln** (`poc/webgpu-sisseln/` exists as an early reference), then
  district by district.
- **Rule from now on:** R1 world fixes go into Weltbau/Bake first, runtime code only
  where unavoidable.
- Map Madness must eventually have **all R1 features incl. multiplayer**; gameplay
  modules that don't touch the renderer are ported as shared modules.
- **No crossplay** between R1 and R2.

Zürich PoC today (`poc/webgpu-zuerich/`): fully baked — `tools/tile-world.mjs`
cuts the world into 500 m tiles (`.zth` + `.json`, ~44 MB for 8.5 × 6.5 km,
~30k buildings); the browser streams tiles around the car. Already has car, heli
(`F`), game handling, engine sound, minimap/big map, video recording, `?webgl=1`.

## Carry-over list R1 → Map Madness: Zürich (PROPOSED, awaiting confirmation)

**At launch:** driving physics, nitro, jumps; knockable props (`knock.js`, Robidog);
driving through water (Limmat, lake); crash yard (→ Sechseläutenplatz); vehicle
selection with some cars (unlockable); heli; touch controls; J list + landmarks +
info plaques; minimap + big map; video recording.

**Later:** multiplayer (relay, flag, sumo, race); tram, boat, mountain railways;
Christmas tree / advent; on foot + enterable buildings; deliveries/courier as a
mode; planes (once finished in R1).

**Not carried over:** timed races as the main mode (checkpoint, blitz); hideout and
levels below; 1952 layer; two graphics styles, region editor; steam loco with
turntable (comes back with the Hochrhein region).

Zürich ideas proposed for the playground: Autobahn bits in the west/Hardturm,
Seestrasse/Mythenquai for long runs; HB track field and tram tracks for jumps;
Zürich props (hydrants, Robidogs, bike racks, bins, poster columns); Limmat and
lake for water; Sechseläutenplatz as the "Sisslerfeld of Zürich" with crash yard
and a seasonal tree (or the tree at HB).

## Open

1. Maintainer confirms or edits the carry-over list.
2. Lay out build approaches (own repo bootstrap from the PoC vs. fresh; how shared
   modules travel), pick one.
3. Write the full design doc (`docs/superpowers/specs/YYYY-MM-DD-map-madness-zuerich-design.md`
   — or in the new repo), builder check, approval, then writing-plans.
4. Also open, parked: R1 feature inventory (shared / adapt / rebuild) as a doc;
   repo name; shared-code mechanism; Instagram/social plan location (not found in
   repo); a "New York PoC" the maintainer mentioned (not found).
