# F-35B: the jet that hovers and lands vertically (#2749)

## Intent

The user asked on 2026-12-27 for the short take-off, vertical landing sister of the F-35A (#2696): she can hover, take off from a
short run and land vertically, for example on the Rhine carrier. Switzerland did not order this one, so she is not a Swiss Air
Force aircraft. What sets her apart from every other plane in the game is standing still in the air.

## When

- **After #2696 (F-35A) is merged.** She shares its airframe, cockpit, helmet HUD and flight values. #2696 is on hold itself:
  the owner decided on #2691 that #2692 to #2699 wait until after the school visit (2027-01-12 according to the repo's specs).

## Goals

- J lists `F-35B (startbereit)` / `F-35B (ready for take-off)` right after the F-35A and seats the player on the runway.
- <kbd>V</kbd> takes her from flight into the hover and back, at any speed, without stalling or dropping.
- In the hover she is flown like the game's helicopter.
- Short take-off: <kbd>↓</kbd> lifts her off from 90 km/h, after about 25 m.
- Vertical take-off and landing, on the carrier's deck and on any dry ground.
- The fan door behind the canopy opens and the nozzle turns down, seen from outside.
- Nothing of her is fetched before the first pick.

## Non-goals

- No weapons, no manufacturer name or logo, no parked F-35B, no <kbd>E</kbd> boarding point, no new sound voice.
- No fuel, weight or heat rule: a vertical take-off always works.
- No ground dust or water spray under the hover, no landing on roofs.
- No change to how any other aircraft flies, and none to `plane.js`'s flight model, `carrier.js` or `carriermesh.js`.

## Approaches

**Changing between flight and hover**

| | Trade-off |
|---|---|
| **One key, the game flies the change (chosen)** | The player decides when; braking, height and the return to flight are done for them. Forgiving, and one key to learn. |
| Automatic by speed | No key, but every slow approach and every stall would turn into a hover, and landing on the runway like the F-35A would be gone. |
| Nozzle angle by hand | Closest to a simulator, and the easiest way to crash. The game leans arcade. |

**Hover controls**

| | Trade-off |
|---|---|
| **The plane's keys with the helicopter's meaning (chosen)** | Space climbs, W and S move, A and D turn, Q and E slide, as in the helicopter. Alt sinks where the helicopter uses Shift, because Alt already is the plane's "less". |
| Own keys | Nothing to confuse, but a third set of flying keys to learn. |

**The flight code**

| | Trade-off |
|---|---|
| **An own step function in `f35b.js`, reached through a `step` field in the flyer row (chosen)** | `stepPlane` stays untouched and still flies her outside the hover. |
| New branches inside `stepPlane` | One place, but every aircraft would run through them. |
| `stepHeli` with other numbers | Its brake is exponential and made for 40 m/s; from 200 m/s it would stop her within a second. |

## Design

**States.** A `lift` field on the plane's state. Missing means normal flight, so a fresh state (stand, beam, reset) needs nothing.

| `lift` | What happens | Ends |
|---|---|---|
| none | `stepPlane`, exactly the F-35A | <kbd>V</kbd>; or <kbd>↓</kbd> on the ground between 25 and 41 m/s, which goes to `out` and climbs |
| `in` | above 60 m/s: throttle closed, the open doors brake, the wings still carry | at 60 m/s, on its own, into `hover`; <kbd>V</kbd> again cancels |
| `hover` | the lift system carries her | <kbd>V</kbd> |
| `out` | speeds up at the same height | at 55 m/s, on its own, above the 48 m/s where the wings carry fully |

**Numbers**, run through the step function on 2026-12-27 with the F-35A's planned values:

- Short take-off from the deck: lifts after 2.7 s and 25 m, on the wings 2.1 s later, never below deck height.
- Into the hover: 6 s to a standstill from 60 m/s, 9 s from 100 m/s, 14 s from 200 m/s, never below the starting height.
- Out of the hover: 4 s, at the same height.
- In the hover: 25 m/s forward, 8 m/s back and sideways, climb 8 m/s, sink 6 m/s, easing to 1 m/s near the ground. 30 m down takes 7.4 s and counts as a good landing.

**Forgiving rules.**

- The sink always eases off, and the attitude stays inside `touchdown()`'s limits, so a hover landing cannot be too hard.
- Up to 8 m/s she may set down on any dry ground, not only on a strip, road or deck.
- Over open water she stays 2 m above it.
- Touching a wall or the carrier's island at up to 10 m/s only stops her. Faster, the usual rules apply.
- Past the world's edge she goes back onto the wings, and the edge turn flies her home.

**Carrier.** She has no hook and does not use the catapult: <kbd>K</kbd> does nothing for her, and the hint at rest on the deck
names the short and the vertical take-off instead. A runway-style landing still works; she brakes on the deck.

**Gear, afterburner, HUD.** The gear is down whenever `lift` is set, because over the river the deck's height is not her height
above ground. <kbd>N</kbd> does nothing while `lift` is set. The helmet HUD stays as it is.

**Touch.** ▲ and ▼ climb and sink, the stick pushes her the way it points. The ☰ menu gets a hover row, for her only.

**Look.** The F-35A's airframe with a hump behind the canopy, a fan door hinged at its rear edge, the fan under it, and the
nozzle as its own mesh that turns down by 90°. Neutral light grey, a made-up round mark with two waves for the Rhine, the made-up
serial RH-35B, no Swiss cross. The fan door, the missing hook and the catapult rule are from general knowledge: this run had no
web access to check them.

**Modules.** `f35b.js` is pure. `f35bmesh.js` builds on `f35mesh.js`, which gains one exported builder with options. `game.js`
reads the new row fields `step`, `lift` and `catapult`; aircraft without them behave as before.

## Verification

- Node: all states and numbers above, the landing limits, the row, no static import from the start.
- Browser (PR's GPU shards): no request before the pick; hover, vertical landing and short take-off on the deck; <kbd>V</kbd> and
  <kbd>K</kbd> per aircraft; the touch row.
- By eye, by the maintainer: the open door, the turned nozzle and the marking.
