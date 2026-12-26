# F/A-18 Hornet: a modern jet that traps on the Rhine carrier (#2692)

## Intent

The user asked for more Swiss Air Force aircraft (2026-12-26). The Hornet is the modern one: faster and more agile than
the Venom and the Hunter, with a real afterburner, and a real carrier aircraft, so the arrester wires and the catapult on
the Rhine carrier work for it as they do for the Venom.

## When

- **After the school visit** (2027-01-12). The owner decided on #2691 that #2692 to #2699 wait until then.
- **After #2691 (Hunter) is merged.** This design uses what the Hunter adds: the loader, the `jet` flag, and the
  parameterised cameras, cockpit and flame.

## Goals

- J lists `F/A-18 Hornet (startbereit)` / `F/A-18 Hornet (ready for take-off)` right after the Hunter and seats the player on the runway.
- The hook catches a wire, a miss is a bolter, and <kbd>K</kbd> catapults: the same rules and messages as the Venom.
- A visible hook comes down near the carrier.
- A drawn cockpit with four working dials and the green HUD.
- Nothing of it is fetched before the first pick.

## Non-goals

- No parked Hornet at Schupfart and no <kbd>E</kbd> boarding point; the jets parked on the carrier stay Venoms.
- No weapons, tip missiles, folding wings, airbrake, new sound voice, HUD layout or intro scene.
- No carrier change: wires, catapult and deck keep their numbers.
- The Pedia's texts stay about the Cub and the Venom.

## Approaches

| | Trade-off |
|---|---|
| **Built in code (chosen)** | No asset, no credit, a small download on boarding, gear and hook in our own groups. Less detail than a downloaded model. |
| Sketchfab model | Downloadable C-model candidates on 2026-12-26: "McDonnell Douglas F/A-18C Hornet" (9.9k faces, 4.8 MB, CC BY), "F/A-18C Hornet (USA)" (4.2k, 2.1 MB, CC BY-NC), "Low Poly F/A-18 Hornet" (6.9k, 0.44 MB, CC BY-SA). They were listed, not previewed. They would need checking for US markings and splitting for gear, hook and cockpit. |
| Hunter mesh with other numbers | Cheapest, but one pipe, one fin and no carrier hook is not a Hornet. |

## Design

**Modules.** `hornet.js` is pure (sizes, flight config, atlas layout, flyer row). `hornetmesh.js` builds the meshes and
re-exports the row. The Hunter's one-off loader in `game.js` becomes a small table with one entry per lazily loaded jet,
so the next jets need an entry and not a copy. The Hunter behaves exactly as before.

**Flight.** The Venom's model with these values, run through `stepPlane` on 2026-12-26:

| | Venom | Hunter | Hornet |
|---|---|---|---|
| `accel` / `drag` | 10.5 / 0.06 | 13 / 0.0625 | 16 / 0.074 |
| level top speed | 170 m/s | 203 m/s | 212 m/s (765 km/h) |
| with <kbd>N</kbd> | 255 m/s | 304 m/s | 319 m/s (1150 km/h) |
| 60 to 150 m/s, level | 27.1 s | 15.5 s | 11.9 s |
| `vRotate` / `vLiftAuto` | 38 / 48 | 42 / 52 | 40 / 50 |
| `vStall` / `vFull` | 32 / 45 | 35 / 50 | 33 / 47 |
| `rollRateMax` / `rollSpin` | 1.4 / 2.2 | 1.8 / 3 | 2.2 / 3.6 |
| full roll | 4.35 s | 3.55 s | 3.15 s |
| `vLoop` / `loopRate` / `vRoll` | 80 / 0.8 / 45 | 90 / 0.75 / 50 | 85 / 0.95 / 45 |

She lifts off after 3.7 s and 61 m, and stops from 50 m/s in 115 m. Top speed is only a little above the Hunter's because the
boosted speed has to stay on the 1200 km/h dials; the character is in the acceleration, the roll and the slow-speed margin.

**Carrier.** With `carrier.js` unchanged, the catapult lets her fly at 50.3 m/s without sinking below the deck, and a
touchdown at 50 m/s catches the first wire. The three places in `game.js` that ask `kind === 'venom'` about the hook ask
a `hook: true` flag in the flyer row instead. The Venom and the Hornet have it, the Hunter does not. The Venom has no
drawn hook and keeps that; the Hornet's is a mesh shown while `hookDown` holds near the active carrier. Its tip sits
6 m behind the origin, where `CARRIER.hookBack` measures the catch.

**Look.** 17.1 m long and 4.7 m high, wing swept 20° at the leading edge, leading-edge extensions, two outward-canted fins
and two engines (Wikipedia). The 12.3 m span there is not split into wing and tip missiles; ours is 11.44 m without
missiles, from general knowledge and unchecked, as are the 20° cant and all other proportions. Two light greys, white-cross roundels on the wings,
the red flash on the fins, the made-up serial J-5099 on the intakes. No manufacturer name or logo.

**Afterburner.** <kbd>N</kbd> lights a flame at each of the two pipes. Boost and sound rules are the Venom's.

## Verification

- Node: flight numbers, carrier maths with the Hornet's config, proportions, atlas, the hook flags, no static import.
- Browser (PR's GPU shards): no request before the pick; boarding, HUD, cockpit; trap, bolter, catapult, visible hook;
  the Hunter still rolls out freely.
- By eye, by the maintainer: the jet from all five views.
