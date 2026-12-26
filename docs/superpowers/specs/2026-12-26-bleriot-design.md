# Blériot XI: Oskar Bider's wobbly monoplane (#2698)

## Intent

The user asked for an aircraft from the time of the First World War (2026-12-26). Oskar Bider crossed the Alps in a
Blériot XI in 1913 and became chief pilot of the new Swiss Fliegertruppe in 1914. She is the opposite of the jets: wood,
linen and wire, an open seat, very slow, and every gust rocks her.

## When

- **After the school visit** (2027-01-12). The owner decided on #2691 that #2692 to #2699 wait until then.
- **After #2697 (Ju 52) is merged.** What this design really needs is the table `LAZY_FLYERS` from #2693 (PC-7) and
  `jetCams`/`jetSide` from #2691. The aircraft in between edit the same lines, so they go in order.

## Goals

- J lists `Blériot XI (startbereit)` / `Blériot XI (ready for take-off)` right after the Ju 52; the pick seats the player on the runway.
- She flies at 45 to 85 km/h, banks slowly, and stalls early when pulled up without full power.
- Gusts rock her visibly. Nobody crashes because of them, and landing stays calm.
- She looks like Bider's: linen wings with Swiss roundels, a bare lattice tail, a wire pylon, spoked wheels, a rotary engine that turns with the propeller.
- From the open seat you see the whole aircraft around you and three simple dials.
- Nothing of her is fetched before the first pick.

## Non-goals

- No parked Blériot, no <kbd>E</kbd> boarding point, no flight over the Alps, no mission, no new sound voice, no moving wing warp.
- No wind for the other aircraft. #2183 decided against wind in flight for them, and that stands.
- No new Pedia text; the take-off page keeps naming the Cub and the Venom.

## Anti-goals

- A gust that decides a landing or takes the controls away.
- Any mention of Bider's death. He died in 1919 while performing aerobatics.

## Approaches

**Model**

| | Trade-off |
|---|---|
| **Built in code (chosen here, for the owner to confirm)** | No asset, no credit, a small download, the Swiss roundels and the rotary engine from the start. Less detail. |
| Sketchfab "Bleriot XI" by manilov.ap | 34.5k faces, 2.2 MB GLB, CC BY, by the author of the Hunter model the owner picked on 2026-12-26. The preview shows a good shape with a pilot, a wheel instead of the tail skid and no Swiss markings. Propeller and pilot would have to be split out and the roundels added. |
| Sketchfab "Blériot XI" by mgg8 | 53.7k faces, 3.5 MB, CC0. The preview shows the three-cylinder Anzani engine, not a rotary. |

If the owner prefers a model, only the outside mesh in the plan's Task 2, the sizes in Task 1 and the CREDITS rule change.

**Gusts**

| | Trade-off |
|---|---|
| **A bounded sway on bank and nose (chosen)** | Noticeable, harmless, testable. The bank turns her a little, so she wanders by herself. |
| Real drift with the wind | More physical, but it pushes a child off a 30 m strip and needs a crosswind technique. |
| No wind | Simplest, but "wobbly" is the point of this aircraft. |

## Design

**Modules.** `bleriot.js` is pure (sizes, flight values, seat, sway, flyer row). `bleriotmesh.js` builds the meshes and
re-exports the row. `game.js` gets one entry in `LAZY_FLYERS` and one line that calls the row's optional `sway`.

**Flight.** The Cub's model with these values, run through `stepPlane` on 2026-12-26:

| | Cub | Blériot XI |
|---|---|---|
| `accel` / `drag` | 5.5 / 0.11 | 2.9 / 0.115 |
| level speed, 90 s at full throttle | 174 km/h | 85 km/h |
| with <kbd>N</kbd> | 264 km/h | 131 km/h |
| `vStall` / `vFull` | 16 / 24 | 9.5 / 13 |
| `vRotate` / `vLiftAuto` | 18 / 23 | 12 / 15 |
| lift-off with a pull | 5.4 s, 44 m | 7.9 s, 48 m |
| 90 % of full bank | 0.7 s | 1.7 s |
| steepest bank | rolls through | 0.45 rad (26°) |

- A held pull climbs at full throttle. At 70 % throttle it stalls; she noses down and recovers by herself.
- No loop and no roll: both get an infinite entry speed, which the flight model already understands.
- A jump with J while flying puts every aircraft at 60 % throttle. She holds her height there.
- A simple approach counts as `landed`.

**Gusts.** Two slow sine waves rock the bank, one the nose. Each step adds only the wave's change, because the flight model
keeps any bank it is given. The strength comes from the live gust reading at Schupfart that the windsock already uses:
45 % without wind or offline, 100 % from 12 m/s. In 60 s hands-off she banked up to 3° in calm air and 6° in strong wind.
The sway fades out from 25 m to 5 m above the ground, is off on the ground and in a stall, and never exceeds the soft
limits, so it cannot become a roll or a loop.

**Look.** 7.62 m long, 7.79 m span, 2.69 m high (Wikipedia, for the 1909 version). Everything else is estimated from a
1913 photo of Bider taking off in Bern and is unchecked: a box fuselage covered in linen in front and open behind, a square
nose frame, a pylon with bracing wires, two spoked wheels on a frame, a tall skid under the lattice, a small rudder without
a fin. White crosses in red discs on the wings; a small one on the rudder. No lettering. A pilot in a leather cap sits in her.

The real rotary engine turned with its propeller. Here the seven cylinders are part of the propeller's mesh, so they do too.

**Seat view.** Only the pilot is hidden; the aircraft itself is the cockpit. Added are a small panel with altimeter, rev
counter and compass, and the little control wheel. Speed is on the HUD's road dial, which reaches 240 km/h.

**Nitro, sayings, Pedia.** <kbd>N</kbd> boosts as in every aircraft, with a small blue flame under the nose. The Cub's
propeller sound and take-off sayings fit. The Pedia opens at "Take-off and landing".

## Verification

- Node: flight numbers, early stall, no loop and no roll, a powered landing, the catapult, the sway's bounds, sizes, no static import.
- Browser (PR's GPU shards): no request before the pick; boarding, turning engine, sway in the air and none on the ground, seat view, nitro.
- By eye, by the maintainer: the aircraft from all five views, whether the thin wires flicker, and whether the sway feels right.
