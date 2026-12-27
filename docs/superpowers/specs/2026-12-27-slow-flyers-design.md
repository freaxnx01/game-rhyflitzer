# Slow flyers: Zeppelin, balloon, glider, paraglider (#2752)

**Status: not approved, no plan yet.** Two decisions below belong to the maintainer. This document holds the measured
facts, a recommended answer to each decision, and a proposal for the part the four share.

## Intent

Slow and engineless aircraft next to the jets and propeller aircraft. The fun is in the view and in using the air, not
in speed. #2752 is the collection. Each aircraft becomes its own issue when it is picked. No manufacturer names or logos.

## Decisions for the maintainer

1. **What gets built first, and as which issue?** Recommended: a new issue "rising air + glider from Schupfart", with
   #2752 staying open as the collection. The glider flies on the existing flight model, starts at the existing airfield,
   and brings the rising air the paraglider needs too. Alternative: the Zeppelin first. It needs no wind and no rising
   air, but nothing built for it helps the other three.
2. **When?** On #2691 (2026-12-26) the owner put #2692 to #2699 on hold until after the school visit. That comment is
   older than this issue and does not name it. Recommended: the same hold applies here.

## What the game has today (checked 2026-12-27)

- **One flight model with a table per aircraft.** `stepPlane(s, input, dt, ground, cfg)` (`plane.js:228`) takes its
  numbers from `FLYERS` (`jet.js:67`); lazily loaded aircraft register in `LAZY_FLYERS` (`game.js:10284`).
- **It can glide, if the values are right.** Trial values through `stepPlane`, hands off, from 300 m:

  | | Distance per metre of height | Speed at the end |
  |---|---|---|
  | Super Cub, engine off | 1.7 | 11 m/s |
  | Glider, trim +0.03 (the Cub's) | 3.8 | 16 m/s |
  | Glider, trim -0.02 | 10 | 17 m/s |
  | **Glider, trim -0.035** | **29** | **24 m/s** |
  | Glider, trim -0.05 | 20 | 33 m/s |

  Glider values: `accel` 0, `drag` 0.0085, `vStall` 16, `vFull` 20. The nose has to rest slightly down. Otherwise it
  slows below `vFull` and the missing lift makes it sink quickly. The result is sensitive to trim, so tests must pin it.
- **It cannot start by itself.** With `accel` 0 it never rolls (`plane.js:77`). The carrier's catapult already pulls an
  aircraft from outside the flight model (`stepCatapult`, `game.js:10382`), which is the pattern for a winch.
- **The air stands still.** #2183 rejected wind in flight. The live wind at Schupfart drives the windsock, the wind
  board, the HUD line and the choice of runway end. Offline there is no reading (`WIND.cur` is null).
- **There is a ceiling 600 m above the ground** (`maxAgl`, `plane.js:10`). In a steady 2 m/s of rising air the trial
  glider reached it and stayed there.
- **The edge of the world is handled by banking** (`boundsTurn`, `plane.js:234`). A balloon cannot bank.
- **The area flown in is 8.9 × 7.5 km** (`BOUNDS`, `plane.js:27`). A balloon in 3 m/s of wind needs about 50 minutes
  from west to east, and in calm air it goes nowhere.
- **There are hills for a paraglider.** On the 8 m terrain grid, these spots drop 100 m or more within 300 m and are
  clear of forest at the start and at 40 and 80 m ahead: (-2536, 1344), (-1496, 3424), (-1616, 2304), (3304, 1464),
  (4344, 1464), (-3456, 1544). They are candidates only. Buildings, roads, power lines and landing sites are unchecked.

## The shared part: moving air

One pure module (no three.js, no DOM, node-tested) answers two questions:

- **Wind at a height:** direction and strength, turning and growing with height, so a balloonist can choose a direction
  by choosing a height. It starts from the live Schupfart reading and has a fixed light breeze for offline or calm.
- **Rising air at a place:** metres per second up or down.

Only the slow flyers read it. The Cub, the Venom and all other aircraft fly exactly as before.

### Approaches for the rising air

| | Trade-off |
|---|---|
| **Fixed thermals over sunny fields, plus lift on slopes that face the wind (recommended)** | The player learns the places. The same input gives the same result, so node tests can cover it. Needs a hand-picked list of places. |
| Random thermals that come and go | More like a real day, but luck decides a flight, and tests need a seed. |
| Slope lift only | Smallest, but the Schupfart runway then has no lift near the launch unless a slope is close. |

The player has to be able to find the lift: circling birds or a small cloud over each thermal, and a climb indicator
(variometer) in the HUD, with an optional tone.

## The four, in the recommended order

| Order | Aircraft | Reuses | Needs beyond that |
|---|---|---|---|
| 1 | Glider | flight model, runway, landing rules | rising air, winch, climb indicator, long-wing mesh |
| 2 | Paraglider | rising air, climb indicator | change between walking and flying, launch hills, very low speeds, landing on foot |
| 3 | Hot-air balloon | the shared wind | wind by height, its own step with burner and slow reaction, its own rule at the edge of the world, a faster-than-real drift |
| 4 | Zeppelin | camera and boarding | its own slow, floating step, a very large mesh and collision shape, the gondola view, a mooring place |

**How the glider gets up:** by winch (proposal). It pulls the glider along the runway and releases it by itself at about
300 m. A tow plane would need a second aircraft that flies on its own.

## Goals of the first issue (glider)

- A launch, a search for lift, and a landing back at Schupfart, without an engine at any point.
- A player who finds no lift still has several minutes and an easy way home.

## Non-goals of the first issue

- Wind drift for the glider, tow planes, wind for other aircraft, multiplayer, tasks or rankings.
- The other three aircraft.

## Anti-goals

- A glider that sinks so fast that the flight is over before the player has found a thermal.
- Lift that nobody can see and that feels like a bug.
- Any change to how the existing aircraft fly.

## Acceptance criteria for the first issue (proposal)

- [ ] J lists the glider, ready at Schupfart; picking it seats the player on the runway.
- [ ] One key starts the winch; the glider releases by itself at about 300 m above the runway.
- [ ] Hands off, in still air, it covers at least 6 km from 300 m and does not stall.
- [ ] In a marked thermal it climbs while circling, and stops at the existing ceiling.
- [ ] Each thermal can be seen from a distance, and the HUD shows metres per second up or down.
- [ ] It lands on the runway by the existing landing rules and can be winched up again.
- [ ] No engine sound; the throttle keys and nitro do nothing.
- [ ] Nothing of it is downloaded before the first pick.
- [ ] The existing plane, jet and wind tests pass unchanged.
- [ ] All new texts exist in German and English.
