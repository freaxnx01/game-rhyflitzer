# Häfeli DH-3: the Swiss-built biplane of 1917 (#2699)

## Intent

The user asked for "something from the First World War" (2026-12-26). The Häfeli DH-3 was designed by August Häfeli and
built in Thun from 1917: a two-seat biplane of wood and linen. On 8 January 1919 a DH-3 opened the first Swiss air mail
service, from Zürich to Bern. She sits between the wobbly Blériot XI and the Super Cub.

## When

- **After the school visit** (2027-01-12). The owner decided on #2691 that #2692 to #2699 wait until then.
- **After #2698 (Blériot XI) is merged.** This design uses her gust sway and the table `LAZY_FLYERS` from #2693 (PC-7).

## Goals

- J lists `Häfeli DH-3 (startbereit)` / `Häfeli DH-3 (ready for take-off)` right after the Blériot XI; the pick seats the player on the runway.
- She lifts off from about 60 km/h, reaches 135 km/h, leans into a turn more slowly than the Cub, and stalls when pulled up at little throttle.
- Gusts are felt, but about half as much as in the Blériot. They never decide a landing.
- She looks like the 1917 DH-3: two pairs of wings with struts and wires, the engine standing out of a grey nose, radiators
  on its sides, linen everywhere else, a red rudder with a white cross, two open seats with two people.
- From the pilot's seat you look over the engine and under the upper wing, with three simple dials.
- Nothing of her is fetched before the first pick.

## Non-goals

- No parked DH-3, no <kbd>E</kbd> boarding point, no air mail mission, no seat in the back, no new sound voice.
- No wind for the aircraft that have none today (#2183).
- No new Pedia text; the take-off page keeps naming the Cub and the Venom.

## Anti-goals

- A weapon. The real aircraft carried a machine gun in the rear seat; hers is left out and not mentioned.

## Approaches

**Model**

| | Trade-off |
|---|---|
| **Built in code (chosen)** | No asset, no credit, a small download, the Swiss look from the start. Less detail. |
| A DH-3 from Sketchfab | There is none. Searches on 2026-12-26 for Häfeli, Haefeli, Hafeli DH-3, DH-3 biplane and Swiss biplane found no such aircraft. |
| Another biplane, repainted: Sketchfab "Rumpler C.IV" by mgg8 | CC0, but 213.7k faces, and a different aircraft: round brown nose with a spinner, camouflage, its own tail. It would need decimating and still not be a DH-3. |

**Gusts**

| | Trade-off |
|---|---|
| **The Blériot's sway at about half its size, moved into a module of its own (chosen)** | Felt but calm. The Blériot's module may only be loaded with her, so the shared part has to move out. |
| The same sway as the Blériot | Two aircraft that feel alike. |
| No wind | Simplest, but the issue asks about it, and a light biplane that sits still in the air feels like the Cub. |

## Design

**Modules.** `gustsway.js` (new, pure) takes over the sway from `bleriot.js` and makes one per aircraft; `bleriot.js` keeps
all its names and values. `dh3.js` is pure (sizes, flight values, seat, flyer row). `dh3mesh.js` builds the meshes and
re-exports the row. `game.js` gets one entry in `LAZY_FLYERS`; its line that applies `sway` stays as it is.

**Flight.** The Cub's model with these values, run through `stepPlane` on 2026-12-26:

| | Blériot XI | Häfeli DH-3 | Cub |
|---|---|---|---|
| `accel` / `drag` | 2.9 / 0.115 | 4.2 / 0.1075 | 5.5 / 0.11 |
| level speed, 90 s at full throttle | 85 km/h | 135 km/h | 174 km/h |
| with <kbd>N</kbd> | 131 km/h | 205 km/h | 264 km/h |
| `vStall` / `vFull` | 9.5 / 13 | 12.5 / 17.5 | 16 / 24 |
| `vRotate` / `vLiftAuto` | 12 / 15 | 15.5 / 19.5 | 18 / 23 |
| lift-off with a pull | 7.9 s, 48 m | 6.3 s, 46 m | 5.4 s, 44 m |
| 90 % of full bank | 1.7 s | 1.2 s | 0.7 s |
| steepest bank | 26° | 32° | rolls through |

- Wikipedia gives 145 km/h for the later DH-3a with 150 hp. The DH-3 had 120 hp; 135 km/h is scaled down from that.
- A held pull climbs at full throttle. At 60 % throttle it stalls after about 12 s; she noses down and recovers by herself.
- No loop and no roll, like the Blériot.
- A jump with J while flying, a simple approach (`landed`, 18 m of roll) and the catapult all work.

**Gusts.** Hands-off she banks up to 1.3° in calm air and 3.0° in strong wind; the Blériot 3° and 6°. As with her, the
sway fades out from 25 m to 5 m above the ground and is off on the ground and in a stall.

**Look.** 7.95 m long, 12.5 m span, 3.1 m high (Wikipedia, for the DH-3a). Everything else is estimated from photos on
Wikimedia Commons (the replica in Dübendorf, No. 549 in flight, a machine being pushed across a field) and is unchecked.
The upper wing is a little longer than the lower one and has a cut-out over the pilot. Two pairs of struts a side, crossed
wires, a box fuselage that tapers to the tail, a triangular fin, two spoked wheels, a wooden tail skid. The six-cylinder
engine stands open on top of the nose with a black exhaust pipe. White crosses in red discs on the upper side of the upper
wing and the under side of the lower one; a white cross on the all-red rudder. No lettering and no number.

**Seat view.** Only the pilot is hidden. The aircraft itself is the cockpit, with a small panel (altimeter, rev counter,
compass) and a stick. The engine stays under the horizon and the wing above it. Speed is on the HUD's road dial (to 240 km/h).

**Nitro, sayings, Pedia.** <kbd>N</kbd> boosts as in every aircraft, with a small blue flame under the nose. The Cub's
propeller sound and take-off sayings fit. The Pedia opens at "Take-off and landing".

## Verification

- Node: flight numbers, no loop and no roll, landing, catapult, sway, sizes, sight line, no static import; the Blériot's tests stay unchanged.
- Browser (PR's GPU shards): no request before the pick; boarding, take-off, sway in the air and none on the ground, seat view, nitro.
- By eye, by the maintainer: the aircraft from all five views, whether the thin wires flicker, and how the seat view feels.
