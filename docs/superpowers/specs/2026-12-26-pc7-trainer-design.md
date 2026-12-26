# PC-7: a red-white aerobatic trainer with a propeller (#2693)

## Intent

The user asked for more Swiss Air Force aircraft (2026-12-26). The PC-7 fills the gap between the Super Cub and the
jets: as easy to fly as the Cub, twice as fast, and made for loops and rolls. It wears the red and white of the PC-7 Team.

## When

- **After the school visit** (2027-01-12). The owner decided on #2691 that #2692 to #2699 wait until then.
- **After #2692 (Hornet) is merged**, which itself needs #2691 (Hunter). This design uses the table of lazily loaded
  aircraft that the Hornet's plan creates, and the `jet` flag and the parameterised cameras and cockpit from the Hunter's.

## Goals

- J lists `PC-7 (startbereit)` / `PC-7 (ready for take-off)` right after the Hornet and seats the player on the runway.
- It lifts off, stalls, loops and rolls at speeds between the Cub's and the Venom's, and lands as gently as the Cub.
- A turning three-blade propeller, retracting tricycle gear, the propeller sound the Cub has.
- A drawn cockpit with four working dials, without the jets' gunsight and green HUD.
- Its speed is readable: a HUD dial to 600 km/h instead of the road dial's 240.
- Nothing of it is fetched before the first pick.

## Non-goals

- No parked PC-7 at Schupfart and no <kbd>E</kbd> boarding point.
- No smoke trail, formation, team badge, second pilot, flaps, arrester hook or new sound voice.
- No new Pedia text; its take-off page keeps naming the Cub and the Venom.
- No change to the Cub, the Venom, the Hunter or the Hornet.

## Approaches

| | Trade-off |
|---|---|
| **Built in code (chosen)** | No asset and no credit, a small download, propeller and gear in our own groups, the livery exactly as wanted. Less detail than a downloaded model. |
| Sketchfab model | One real hit on 2026-12-26: "Pilatus PC-7 Mk I", 41.8k faces, 4.7 MB GLB, CC BY. It was listed, not previewed. It would need the propeller, gear and cockpit split out and possibly a repaint. |
| Cub mesh with other numbers | Cheapest, but a high-wing taildragger is not a PC-7. |

## Design

**Modules.** `pc7.js` is pure (sizes, flight config, livery bands, atlas layout, flyer row). `pc7mesh.js` builds the
meshes and re-exports the row. `game.js` gets one entry in the table of lazily loaded aircraft. The table is called
`LAZY_JETS` there; since a propeller aircraft joins, it becomes `LAZY_FLYERS`.

**Flight.** The Cub's model with these values, run through `stepPlane` on 2026-12-26:

| | Cub | PC-7 | Venom |
|---|---|---|---|
| `accel` / `drag` | 5.5 / 0.11 | 7.7 / 0.07 | 10.5 / 0.06 |
| level speed, 90 s at full throttle | 48 m/s | 107 m/s (387 km/h) | 172 m/s |
| with <kbd>N</kbd>, at most | 75 m/s | 165 m/s (594 km/h) | 262 m/s |
| `vRotate` / `vLiftAuto` | 18 / 23 | 28 / 35 | 38 / 48 |
| `vStall` / `vFull` | 16 / 24 | 24 / 34 | 32 / 45 |
| lift-off with a pull | 5.4 s, 44 m | 5.4 s, 67 m | 5.1 s, 86 m |
| full roll | 4.4 s | 3.6 s | 4.35 s |
| `vLoop` / `loopRate` / `vRoll` | 38 / 1.0 / 24 | 60 / 0.95 / 36 | 80 / 0.8 / 45 |

A loop entered at 65 m/s never drops below 51 m/s. An approach at 39 m/s with the throttle cut at 2 m touches
down as `landed` at 31 m/s and stops after 60 m; the same simple pilot gives the Cub a `hard` landing. The strip is 529 m long. The real aircraft's maximum cruise is 412 km/h (Wikipedia).

**Look.** 9.78 m long, 10.40 m span, 3.21 m high (Wikipedia). All other proportions were estimated from Wikimedia photos
and are unchecked. Low wing with a little dihedral, long tandem canopy, swept fin with a fillet along the spine, one exhaust
stack on each side of the nose. Livery from the same photos:

- fuselage red above and white below, with a thin black line between them that rises towards the tail;
- wings on top white inside and red outside, underneath red inside and white outside with red tips;
- white crosses in red discs on both sides of the wings and on the red fin;
- a made-up serial, A-950, on the white rear fuselage. No manufacturer name, no logo, no team badge.

**Cockpit.** The jets' drawn cabin around the PC-7's front seat, without gunsight. `buildJetCockpit` learns to leave it
out. The nose deck runs out to the propeller, which stays in sight and turns, as in the Cub.

**HUD.** No green HUD. The speedometer gets a third scale, 0 to 600 km/h. Heading, vertical speed and g show in the
flight cells as they do for the jets, because an aerobatic aircraft is flown by them.

**Nitro.** <kbd>N</kbd> boosts as in the Cub, with a small blue flame at each exhaust.

**Sayings and Pedia.** The Cub's take-off sayings fit as they are. The Pedia opens at "Take-off and landing".

## Verification

- Node: flight numbers, a powered landing, the catapult, proportions, livery bands, dial range, no static import.
- Browser (PR's GPU shards): no request before the pick; boarding, propeller, gear, dial, cells, cockpit, take-off, nitro.
- By eye, by the maintainer: the aircraft from all five views.
