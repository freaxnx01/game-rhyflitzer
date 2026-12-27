# Mirage III S: the fast delta that lands nose-high (#2695)

## Intent

The user asked for more Swiss Air Force aircraft (2026-12-26) and described this one by three traits: high speed, a high
landing speed with the nose up on approach, and camouflage. Those three are what sets her apart from the other jets.

## Changed on 2026-12-26, before she was built

The owner chose to build her **now, right after the Hunter** and ahead of the PC-7, the Hornet and the Tiger (#2692 to #2694). Where
the text below says otherwise, this section wins:

- **The model is a file, not code:** `assets/mirage.glb`, prepared by `tools/prepare-mirage.mjs` from „Dassault Mirage IIIE — 538 / 3-QH"
  by mgg8 (Sketchfab, CC0), simplified and repainted in the green and grey camouflage, with canards added. It is credited like the others.
- **Row order:** after the Hunter. The `LAZY_FLYERS` table and the `dial` row field come with her, not with the Hornet and the PC-7.
- **Compared with** the Venom and the Hunter; the numbers for the Tiger and the Hornet stay as notes for their own issues.
- **No serial**, because the model carries no lettering at all.

## Goals

- J lists `Mirage III S (startbereit)` / `Mirage III S (ready for take-off)` right after the Hunter and seats the player on the runway.
- The fastest aircraft in the game, clearly, and the only one that passes 1225 km/h (Mach 1 at sea level) with <kbd>N</kbd>.
- The highest take-off, stall and landing speeds.
- Slow flight looks like a delta: the nose stands about 11 degrees above the flight path, stays up after touchdown and comes down as she slows.
- Recognisable at a glance: 60 degree delta, no tailplane, half-round intakes with cones, big swept fin, small canards.
- Nothing of her is fetched before the first pick.

## Non-goals

- No parked Mirage and no <kbd>E</kbd> boarding point.
- No arrester hook, brake chute, take-off or booster rockets, missiles, tanks, sonic boom, new sound voice or intro scene.
- No badge or lettering from a real aircraft.
- No change to `plane.js` or to how the other aircraft fly and look. The Pedia's texts stay about the Cub and the Venom.

## Approaches

**The model**

| | Trade-off |
|---|---|
| **Built in code (chosen)** | No asset and no credit, a small download on boarding, gear and flame in our own groups, the camouflage exactly as wanted. Less detail than a downloaded model. |
| Sketchfab model | Found on 2026-12-26, listed but not previewed: "Dassault Mirage III" (13.7k faces, 0.36 MB GLB, CC BY) is small enough; the two titled III S have 246k faces and 18 to 23 MB. Any of them needs gear and cockpit split out, a repaint and a credit. |
| Tiger mesh with other numbers | Cheapest, but the delta is the point. |

**The nose-up attitude.** In the game's flight model the nose always points along the flight path, so no jet can fly nose-high today.

| | Trade-off |
|---|---|
| **An extra angle, drawn only (chosen)** | Added to the drawn jet from her speed. Flying, landing rules and the other aircraft stay untouched. |
| Real angle of attack in `plane.js` | Correct, but it changes lift, landing verdicts and tests for every aircraft. |
| A wide range of reduced lift, so the player has to hold the nose up | No new code, but the player must hold ↓ through the whole approach, and letting go drops her. Too hard for this game. |

## Design

**Modules.** `mirage.js` is pure (sizes, flight config, the nose rule, atlas layout, flyer row). `miragemesh.js` builds the
meshes and re-exports the row. `game.js` gets one entry in `LAZY_FLYERS`, one J row, one boarding hint and the hook for the nose angle.

**Flight.** The Venom's model with these values, run through `stepPlane` on 2026-12-26. Hunter to Hornet from their specs:

| | Hunter | Tiger | Hornet | Mirage |
|---|---|---|---|---|
| `accel` / `drag` | 13 / 0.0625 | 14.5 / 0.068 | 16 / 0.074 | 14 / 0.058 |
| level speed, 60 s at full throttle | 203 m/s | 209 m/s | 212 m/s | 234 m/s (843 km/h) |
| with <kbd>N</kbd>, after 60 s | | | | 351 m/s (1264 km/h) |
| 60 to 150 m/s, level | 15.5 s | 13.4 s | 11.9 s | 12.1 s |
| `vRotate` / `vLiftAuto` | 42 / 52 | 45 / 55 | 40 / 50 | 52 / 63 |
| `vStall` / `vFull` | 35 / 50 | 38 / 53 | 33 / 47 | 44 / 60 |
| full roll | 3.55 s | 2.8 s | 3.15 s | 3.0 s |

The Hornet still accelerates quickest and the Tiger still rolls quickest. A loop entered at 106 m/s never drops below
100 m/s. A simple approach at 69 m/s (248 km/h) with the throttle cut at 2 m touches down as `landed` at 55 m/s and stops
after 142 m; the strip is 529 m long. <kbd>K</kbd> catapults her off the carrier at 63.6 m/s without sinking.

**Dials.** Her boosted speed does not fit the jets' 1200 km/h. She gets a scale to 1500 km/h, on the HUD speedometer through
the PC-7's `dial` row field and on the cockpit dial through `gauge.vMax`.

**The nose.** An angle in radians added to the drawn pitch, eased at 0.25 rad/s:

- in the air 0.2 (11.5 degrees) up to 65 m/s, fading to 0 at 110 m/s; none in a stall, a loop or a roll;
- on the ground 0 up to 32 m/s, rising to 0.2 at 48 m/s. So she rotates before lift-off, and after touchdown the nose stays up for about 1.3 s of braking;
- flight-path pitch and extra angle together never exceed 0.2 through this rule, so the tail does not dig in: at full angle the nozzle clears the ground by 0.2 m;
- **not in the cockpit view**: the extra angle would lift the view off the runway, and the HUD's flight-path symbol sits fixed in the middle of the picture.

The airframe's origin sits just ahead of the main wheels, not mid-length as on the other jets, because the drawn jet turns about it.

**Look.** 15.03 m long, 8.22 m span, 4.5 m high (Wikipedia, III E). Proportions measured from Wikimedia's three-view drawing of the
III C; the canards, which Swiss aircraft got from 1988, estimated from a photo. Camouflage from photos of the reconnaissance
Mirage III RS in Dübendorf: soft-edged olive green and grey above, light grey below, a large roundel on each wing, one on the fin,
a white serial on the rear fuselage. The fighters in the photos found are bare metal or plain grey; the issue asks for
camouflage. The serial, J-2399, is made up. No manufacturer name or logo.

**Cockpit, HUD, sound, sayings, Pedia.** The jets' own, through the `jet` flag.

## Verification

- Node: flight numbers, a powered landing, the catapult, the nose rule, ground clearance, proportions, atlas, no static import.
- Browser (PR's GPU shards): no request before the pick; boarding, HUD, cockpit, gear, dial; nose up on approach from outside
  and not in the cockpit; no nose angle on other aircraft.
- By eye, by the maintainer: the jet from all five views, and an approach in the side view.
