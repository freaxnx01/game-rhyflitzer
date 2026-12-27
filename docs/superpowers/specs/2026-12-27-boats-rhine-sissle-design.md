# Boats for the Rhine and the Sissle: shared base and order (#2751)

**Status: not approved, no plan yet.** Three decisions below belong to the maintainer. This document holds the
measured facts, a proposal for the shared base, and a recommended answer to each decision.

## Intent

Watercraft the player can drive on the Rhine and the Sissle, in the spirit of #199 (cars) and #200 (aircraft): a
speedboat, a cable ferry, a Weidling, a hovercraft and a submarine. #2751 is the collection. Each boat becomes its own
issue when it is picked. No manufacturer names or logos.

## Decisions for the maintainer

1. **What gets built first, and as which issue?** Recommended: a new issue "shared boat base + motorboat on the Rhine",
   with #2751 staying open as the collection. The motorboat needs the least beyond the base.
2. **What happens to #1926 (boat ride on the Sissle)?** Its finished plan keeps the boat in course coordinates along
   the Sissle, rejects free x/z movement and makes the Rhine a non-goal. That cannot serve as the base for the open
   Rhine, though #2751 asks for the channel work to be done once for both. `boat.js` does not exist yet, so nothing is
   lost either way. Recommended: build the base first, then re-plan #1926 on top of it. Alternative: ship #1926 as
   planned and accept two boat models.
3. **Is the carrier there for boats?** #2751 lists collisions with the carrier. Today it exists only while a plane is
   flown (`carrierActive()`, `game.js:10094`), and the #2140 spec calls showing it before the player flies an
   anti-goal. Recommended: keep it hidden from boats, so there is no carrier collision. Alternative: show it to boats
   and give up that surprise.

Smaller open point: **where the player boards.** Proposal: a small jetty on the Swiss bank at Sisseln, boarded with E
like the planes (`planeNear`, `game.js`). The exact spot has not been chosen.

## What the world has (measured 2026-12-27)

- **The Rhine is two reaches, not one.** In `data/world_hochrhein.json` the water level is 5.46 to 5.74 from x = -804 to
  the eastern edge at x = 4777, about 5.6 km. From x = -716 westward the main channel is at about -1.46 and falls to -2.83.
  The step near Bad Säckingen is about 6.9 m, so a boat cannot pass it. Inside a reach the polygons differ by at most
  0.21 m, in small steps at their borders.
- **The Sissle is a centre line, not a water polygon.** It is five `streams` pieces, 12 m wide, with gaps of 5-13 m at
  culverts. The water distance field does not contain it: `WV.waterDist` gives 40-120 along the last piece. Only
  `WV.openWaterAt` knows it, through `streamH` (`hochrhein-water.js:27`).
- **The Sissle meets the Rhine.** Its last point (1139.1, -364.1) is 1 m from the Rhine polygon (level 5.53). The
  height of the draped stream at that point has not been measured, so a small step there is possible.
- **Water under a deck:** `WV.openWaterAt` answers under a bridge. `WV.waterLevelAt` returns null for something on the
  deck. At a culvert, under a road ribbon, `openWaterAt` returns null too.
- **River piers are drawn but do not collide.** `game.js` builds them as meshes (from line 3041 on); the colliders
  pushed there are the parapets and rails. A boat would drive through a pier.
- **The car sinks.** The car step treats water as a riverbed drive (`game.js:7444`), so a boat needs its own step.

## Goals of the shared base

- One pure module (no three.js, no DOM, node-tested) with boat state, step, bank contact and floating height.
- The same model works on the Rhine, on the Sissle and across the mouth.
- The boat stays in the water, floats on the surface, drifts with the current and passes under bridges.
- It hits bridge piers and a player's pontoon bridge.
- World access through `WV` only (#1802). `tests/test_world_fingerprint.py` stays green without re-recording.

## Non-goals of the shared base

- Locks, or any way past the Säckingen step.
- Waves that move the hull, multiplayer boats, modelled culvert tunnels.
- The five boats themselves, beyond the one that ships with the base.

## Approaches

1. **Free x/z with one signed channel distance (recommended).** The distance to the bank is the smaller of
   `WV.waterDist` (Rhine) and "distance to the joined Sissle centre line minus half its width". Negative means water.
   On contact the boat is pushed back along the gradient. Because the Sissle part measures against the whole polyline,
   bends and culvert gaps have no separate walls to snag on.
2. **Course coordinates, as in #1926.** Simple and safe on a 12 m stream, but it cannot turn around or roam on a river
   about 190 m wide.
3. **Course coordinates on the Sissle, free movement on the Rhine.** Reuses #1926, but needs a hand-over at the mouth
   and two sets of physics.

## Proposed base

- **Height:** `WV.openWaterAt`, smoothed so the small polygon steps do not jolt the hull. Across a culvert gap,
  interpolate between the two stream ends.
- **Current:** along the Sissle centre line, and roughly east to west on the Rhine. #1926 uses 1.5 m/s on the Sissle.
- **Colliders:** existing ones through `WV.collidersNear`, filtered by height so a parapet above does not stop a boat
  below. Piers come as the boat's own list of circles from the positions the bridge builder already computes, so the
  car's collider grid does not change. The pontoon deck is an obstacle.
- **Limits:** the upstream map edge and the Säckingen step stop the boat like a bank.
- **Mode:** its own state object and step beside `PLANE`, so a boat excludes flying, walking and driving.

## The boats, in the recommended order

| Order | Boat | Where | Needs beyond the base |
|---|---|---|---|
| 1 | Motorboat / speedboat | Rhine, slowly on the Sissle | wake and spray |
| 2 | Weidling | Rhine and Sissle | pole and oar controls; fits #1926 |
| 3 | Cable ferry | one fixed Rhine crossing | rope constraint, angle control, two landings |
| 4 | Hovercraft | Rhine and flat land | ground contact, sliding, land colliders |
| 5 | Submarine | Rhine bed (up to 6 m deep) | depth control; reuses the underwater look (#101) |

The ferry, the hovercraft and the submarine stay off the Sissle, which is 12 m wide.

## Acceptance criteria for the first issue (proposal)

- [ ] The player boards a motorboat on the Rhine and leaves it again; the car stands where it was.
- [ ] The hull floats on the water in the whole upper reach and never ends up on land.
- [ ] Without input the boat drifts downstream.
- [ ] It passes under a bridge between the piers and is stopped by a pier and by a pontoon bridge.
- [ ] It can turn into the Sissle at the mouth and come back.
- [ ] It stops before the step at Bad Säckingen and at the map edge.
- [ ] `tests/worldaccess.test.mjs` and `tests/test_world_fingerprint.py` pass without re-recording.
