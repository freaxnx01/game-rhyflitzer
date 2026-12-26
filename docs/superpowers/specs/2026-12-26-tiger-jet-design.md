# F-5E Tiger II: the nimble Patrouille Suisse jet (#2694)

## Intent

The user asked for more Swiss Air Force aircraft (2026-12-26) and described this one as a small, nimble jet in the
red and white of the Patrouille Suisse. She rolls quicker than any other jet in the game, and pays for her small wing
with the highest take-off and stall speeds.

## When

- **After the school visit** (2027-01-12). The owner decided on #2691 that #2692 to #2699 wait until then.
- **After #2693 (PC-7) is merged**, which itself needs #2692 (Hornet) and #2691 (Hunter). This design uses the Hunter's
  parameterised cameras and cockpit, the Hornet's loader table and two-pipe flame, and the table's name after the PC-7.

## Goals

- J lists `F-5E Tiger II (startbereit)` / `F-5E Tiger II (ready for take-off)` right after the PC-7 and seats the player on the runway.
- The quickest roll of all aircraft; level speed between the Hunter's and the Hornet's.
- Recognisable at a glance: needle nose, small thin wings, one fin, two close-set nozzles, the Patrouille Suisse livery.
- A drawn cockpit with four working dials and the green HUD.
- Nothing of her is fetched before the first pick.

## Non-goals

- No parked Tiger at Schupfart and no <kbd>E</kbd> boarding point.
- No smoke trail, formation, missiles, tanks, brake chute, arrester hook, new sound voice or intro scene.
- No team badge, web address, anniversary or pilot lettering from the real aircraft.
- No change to the other aircraft. The Pedia's texts stay about the Cub and the Venom.

## Approaches

| | Trade-off |
|---|---|
| **Built in code (chosen)** | No asset and no credit, a small download on boarding, gear and flames in our own groups, the livery exactly as wanted. Less detail than a downloaded model. |
| Sketchfab model | Downloadable hits on 2026-12-26, listed but not previewed: "Northrop F-5E Tiger II" (169k faces, 8.8 MB GLB, CC0) and "Swiss F-5E Tiger II (War Thunder)" (222k faces, 18.5 MB, marked CC BY, but by its title taken from another game, so the licence is doubtful). Far too heavy for school iPads, and gear and cockpit would have to be split out. |
| Hornet mesh with other numbers | Cheapest, but two fins and a big wing are not a Tiger. |

## Design

**Modules.** `tiger.js` is pure (sizes, flight config, livery lines, atlas layout, flyer row). `tigermesh.js` builds the
meshes and re-exports the row. `game.js` gets one entry in `LAZY_FLYERS`, one J row and one boarding hint.

**Flight.** The Venom's model with these values, run through `stepPlane` on 2026-12-26:

| | Hunter | Tiger | Hornet |
|---|---|---|---|
| `accel` / `drag` | 13 / 0.0625 | 14.5 / 0.068 | 16 / 0.074 |
| level speed, 60 s at full throttle | 203 m/s | 209 m/s (752 km/h) | 212 m/s |
| with <kbd>N</kbd>, at most | 312 m/s | 320 m/s (1151 km/h) | 324 m/s |
| 60 to 150 m/s, level | 15.5 s | 13.4 s | 11.9 s |
| `vRotate` / `vLiftAuto` | 42 / 52 | 45 / 55 | 40 / 50 |
| `vStall` / `vFull` | 35 / 50 | 38 / 53 | 33 / 47 |
| lift-off with a pull | 4.6 s, 84 m | 4.5 s, 87 m | 3.7 s, 61 m |
| `rollRateMax` / `rollSpin` | 1.8 / 3 | 2.8 / 4.6 | 2.2 / 3.6 |
| full roll | 3.55 s | 2.8 s | 3.15 s |
| `vLoop` / `loopRate` / `vRoll` | 90 / 0.75 / 50 | 92 / 0.85 / 52 | 85 / 0.95 / 45 |

A loop entered at 97 m/s never drops below 91 m/s. A simple approach at 61 m/s with the throttle cut at 2 m touches down
as `landed` at 48 m/s and stops after 109 m; the strip is 529 m long. The airspeed dials run to 1200 km/h, so the boosted
speed stays on them.

**Carrier.** No hook flag: she lands and rolls out freely like the Hunter. <kbd>K</kbd> catapults her; with `carrier.js`
unchanged she leaves the bow at 55 m/s without sinking.

**Look.** 14.69 m long, 8.13 m span, 4.08 m high (Wikipedia; the length is taken to include the thin nose probe). All other
proportions were estimated from Wikimedia photos of the Patrouille Suisse and are unchecked. Livery from the same photos:

- white above and red below, parted by a red and a white line that run from the nose along the side and sweep up the fin;
- the rear of the fin red with a white cross, a white nose cone, bare metal around the two nozzles;
- wings and tailplane white on top with a roundel near each tip, red underneath;
- one large white cross under the belly, reaching onto the wing roots;
- slim white launch rails at the wing tips, without missiles;
- a made-up serial, J-3099. No manufacturer name or logo.

**How the livery is painted.** One small canvas holds the side view and the view from below. The fuselage and the fin take
their colour from the side view, everything facing the ground from the view from below. So the lines run unbroken from
the fuselage onto the fin, and the cross from the belly onto the wings.

**Cockpit, HUD, sound, sayings, Pedia.** The jets' own, through the `jet` flag. <kbd>N</kbd> lights a flame at both pipes.

## Verification

- Node: flight numbers, a powered landing, the catapult, proportions, livery lines, atlas, no static import.
- Browser (PR's GPU shards): no request before the pick; boarding, HUD, cockpit, gear, roll, flames; the last pick wins;
  free roll-out on the carrier.
- By eye, by the maintainer: the jet from all five views, and from below.
