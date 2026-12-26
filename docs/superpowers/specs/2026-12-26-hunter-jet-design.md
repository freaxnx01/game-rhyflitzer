# Hunter: a second vintage jet beside the Venom (#2691)

## Intent

The user asked for more Swiss Air Force aircraft (2026-12-26). The Hunter is the one built before the school visit, on
two conditions from the owner's comment: its code and mesh load only on boarding, with nothing added to the start, and
load time and memory are measured against `main` **before the merge**.

It should feel like the Venom's faster sister: same controls, a longer swept-wing silhouette, its own colours.

## Goals

- J lists `Hunter (startbereit)` / `Hunter (ready for take-off)` right after the Venom's row and seats the player on the runway.
- Faster than the Venom in level flight, quicker in the roll, and it needs more speed to lift off and to stay up.
- A drawn cockpit with the four dials and the green HUD.
- `hunter.js` and `huntermesh.js` are fetched on the first pick, never before.

## Non-goals

- No parked Hunter at Schupfart: a mesh there would be in the start. So there is no <kbd>E</kbd> boarding point either.
- No arrester hook, smoke trail, drop tanks, weapons, intro scene or new sound voice.
- No change to the Cub or to how the Venom flies, looks or is boarded.
- The Pedia's texts and numbers stay about the Cub and the Venom.

## Anti-goals

- A slow or failed download that teleports the player long after the pick, or leaves the game stuck.
- An unattended merge before the measurement.

## Approaches

| | Trade-off |
|---|---|
| **Built in code (chosen)** | No asset and no credit; a few thousand triangles; the geometry helpers and the glass cockpit exist already. Less detail than a scan. |
| Sketchfab model | Search on 2026-12-26 found four downloadable ones: a wreck scan (850k faces), "Hunter" (27k, 2.0 MB GLB, CC BY), "Hawker Hunter Model" (23k, 1.1 MB, CC BY), and an F.6 (190k, 9.4 MB, CC0). All cost at least 1.1 MB on boarding, need repainting to the Swiss livery, and have no cockpit or gear in our group layout. |
| Venom mesh with other numbers | Cheapest, but twin booms and a pod are not a Hunter. |

The Venom and the Cub are both built in code, and the measurement condition favours the smallest payload.

## Design

**Modules.** `hunter.js` is pure (sizes, flight config, cameras, atlas layout, the flyer row). `huntermesh.js` builds the
meshes and re-exports the flyer row, so one `import()` brings everything. Its other imports (`venommesh.js`,
`venomcockpit.js`, `planemesh.js`) are already in the start. The game keeps only the loader, the J row and the strings.

**Boarding.** The first pick closes the J dialog, shows a "rolling out" toast and loads. When the module is there, the
existing synchronous jump-and-seat path runs. It does not run when the situation changed during the wait: a newer pick,
another jump, another vehicle or on foot, a race, 1952, or a multiplayer session. During a session or a delivery the pick
loads nothing and behaves as the Venom's row does there. A failed load leaves the player where they are, says so, and the next pick
tries again. Once loaded, later picks are synchronous. Cub and Venom boarding stays synchronous throughout.

**Flight.** Same model as the Venom with these values:

| | Venom | Hunter |
|---|---|---|
| `accel` / `drag` | 10.5 / 0.06 | 13 / 0.0625 |
| level top speed | 170 m/s (612 km/h) | 203 m/s (730 km/h) |
| with <kbd>N</kbd> | not measured | 304 m/s (1095 km/h) |
| `vRotate` / `vLiftAuto` | 38 / 48 | 42 / 52 |
| `vStall` / `vFull` | 32 / 45 | 35 / 50 |
| `rollRateMax` / `rollSpin` | 1.4 / 2.2 | 1.8 / 3 |
| full roll | 4.35 s | 3.55 s |
| `vLoop` / `loopRate` / `vRoll` | 80 / 0.8 / 45 | 90 / 0.75 / 50 |

The Hunter numbers were run through `stepPlane` on 2026-12-26: it lifts off after 4.6 s and 84 m, a loop entered at
95 m/s never drops below 87 m/s, and it stops from 50 m/s in 119 m. The strip is 529 m long. The airspeed dial runs to
1200 km/h, because the boosted speed would peg the Venom's 1000.

**Look.** About 14 m long, 10.26 m span, 4 m high; mid-mounted wing swept 35° at the leading edge, triangular intakes in
the wing roots, one jet pipe at the tail, swept fin and tailplane, a teardrop canopy and the two blisters under the nose.
Dark grey and green camouflage on top, red with a big white cross underneath. That nods to the display team without
copying a particular machine (the serial J-4291 is meant to be made up); the 35° sweep, the intakes, the single pipe and "later on … a distinctive red-and-white
livery" come from Wikipedia, while length, span and height are from general knowledge and were not checked. No
manufacturer name or logo: the game says "Hunter".

**Behaviour shared by both jets** (a `jet: true` flag in the flyer row): jet sound, jet speed dial, green HUD, the
heading/VS/g cells, and the take-off and boost sayings. The Pedia opens at the HUD entry. **The hook stays the
Venom's**: on the Rhine carrier the Hunter lands and rolls out freely like the Cub, and <kbd>K</kbd> catapults it.

## The merge gate

The pipeline has no GPU browser, so the implementing agent cannot measure. The issue carries `ai-review-human-merge`,
which wins over `ai-review-ai-merge` in the pipeline, so the PR stops at "ready" and a person measures and merges.

## Verification

- Node: flight numbers, geometry proportions, atlas layout, and that no static import reaches a `hunter*` module.
- Browser (PR's GPU shards): no `hunter*` request before the pick; boarding, HUD, dial, cockpit, gear, take-off; a
  delayed load that is superseded; a failed load that can be retried.
- By hand before the merge: load time and memory, branch against `main`.
