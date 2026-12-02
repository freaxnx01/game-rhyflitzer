# Fridolinsbrücke: no invisible wall in the Stein T-junction (#1283)

## Problem

Playtest 2026-12-01: at the T-junction on the Swiss (Stein) end of the Fridolinsbrücke the surface feels uneven, and driving across the middle of the junction the car crashes into something invisible. Single and multiplayer alike.

## Reproduction (headless, OSM world, main be38769e)

Junction: the Fridolinsbrücke ways `175815139`, `632437676`, `1382560045..48` meet Schaffhauserstrasse `632437673` around (-1205, 538). Bank top H = 14.65 (`__mm.stoneChain().banks[1]`), abutment surface 14.95.

Straight coasting runs at 12 m/s (`__mm.sim(x, z, th, 12, t, [])`, damage reset each run):

| Run (OSM centre line) | Result |
|---|---|
| Schaffhauserstrasse N->S, (-1209.7, 546.3) -> (-1196.2, 526.9) | hit at (-1207.7, 543.5), damage 0.099, car stops dead |
| Schaffhauserstrasse S->N | hit at (-1201.4, 534.1), damage 0.018, stops |
| Across the middle W->E, (-1214, 540) -> (-1196, 536) | hit at (-1210.4, 539.0), damage 0.079, stops |
| Bridge -> SE along `175815139`, bridge -> N along `632437676` | no hit |

`__mm.pushAt` is non-zero in a band from (-1210, 540) to (-1198, 534), right across the junction.

## Cause

`heroStone` (`index.html:3182-3196`) draws a parapet along both sides of every stone-chain piece. That includes the #78 abutments (`approachPieces`/`addApproach`, `index.html:1583-1595`) laid over the bank-climbing roads at Stein. Each 2 m wall segment is a `pushOBB` (`index.html:3189`: `hd 0.4`, `bridge: true`, `y0 = hs - 1.5`). `onOther` drops a segment only where it stands on another chain piece. Schaffhauserstrasse is not a chain piece, so these walls stay standing on its carriageway:

- `175815139` outer parapet: 6 OBBs from (-1208.0, 539.7) to (-1199.6, 535.0)
- `632437676` outer parapet: (-1208.5, 539.9), (-1207.6, 541.0), (-1206.5, 542.4)

`collide` (`index.html:6585`) skips a `bridge` OBB only when `P.y < y0` (13.45). The car at 14.4-15.4 hits it. All that is drawn is the parapet `strip`: a flat, upward-facing 0.5 m ribbon at hs + 1.0 = 15.95 (`strip`, `index.html:2233`, no side faces). From the car it is seen edge-on, so the wall looks like nothing.

The terrain at those walls is 14.31-15.25, so they guard a drop of at most 0.64 m (some none at all, -0.54). The walls that do hold a car on the abutment, at the bank edge (z 528-531), guard 1.3 m to more than 6 m.

"Uneven", measured along the same lines (`__mm.ground`, 0.5 m steps): the largest step is -0.264 m at (-1202.57, 536.83). There the physics road surface (15.37) is 0.29 m above the drawn `roadOsm` (15.08). The `175815139` fill also sags 0.24 m over its last 5 m (deck offset fade to H). With the junction walls switched off in the probe, every run (N->S, S->N, W->E, E->W, bridge->SE, bridge->N, at 12 and 20 m/s) crosses with damage 0 and at most 0.029 m airborne. The crash is the bug. The steps are below the 0.3 m bound `tests/test_fridolinsbruecke.py` uses.

## Decision

An abutment parapet stands only where it guards a drop. In `heroStone`, an approach piece's side segment is skipped when the terrain at its midpoint is within `minDrop` = 1.0 m of the abutment surface there: `terrainH(mx, mz) > hs(mx, mz) - minDrop`. The same `continue` drops the segment's strip, OBB and skirt, so nothing invisible and nothing floating is left. Main (non-approach) chain pieces are unchanged. They stand over the river, where `onOther` and the existing parapet test already apply.

## Acceptance

- The four junction runs above (N->S, S->N, W->E, E->W at 12 m/s) cross with no damage, keep at least half their speed, and stay within 0.3 m of the ground.
- `__mm.pushAt` is zero along the Schaffhauserstrasse centre line through the junction.
- The bank-edge parapet of the Stein abutment still pushes: `pushAt(-1218.133, 531.292, 14.95)` is non-zero.
- `tests/test_fridolinsbruecke.py` stays green.

## Assumptions

- **A1** [high] The fix keys the parapet on the drop it guards, not on crossing roads. Rejected: skipping segments that stand on a non-chain road's carriageway. That needs a road lookup while the world is still being built, and it misses the same kind of buried walls beside the link road `175815144` (drops 0.08-0.99 m at x -1219). Evidence: probe table above, `index.html:3188-3189`.
- **A2** [med] Threshold `minDrop` = 1.0 m. The junction walls guard at most 0.64 m. The bank-edge walls guard 1.3 m or more ((-1204.96, 526.52) is the lowest). Rejected: 0.5 m, which leaves the 0.56 and 0.64 m walls at (-1208.0, 539.7) and (-1208.5, 539.9) on the carriageway.
- **A3** [confirmed] ("Ja, nur Mauern") The 0.264 m physics-vs-drawn road step at (-1202.57, 536.83) and the 0.24 m fill sag at the end of `175815139` are left as they are. With the walls gone the car stays grounded (0.029 m max). Rejected: re-profiling the junction roads, which touches the #1152 smoothed profiles and the #78 deck-offset fade for one sub-0.3 m step.
- **A4** [high] Strip, collider and skirt go together (one `continue`). Rejected: dropping only the OBB, which would leave a floating stone ribbon where no wall stands.
- **A5** [high] The test goes into `tests/test_fridolinsbruecke.py`, which already opens the OSM world for this bridge. Rejected: a new test file with its own 4-minute world load.

## Consequences

- Any Bad Säckingen abutment parapet over less than 1 m of drop also goes. Nothing can fall off there either. `test_drive_*_without_a_jump` and `test_jump_spot_lands_on_the_abutment` cover that bank.
- About 17 wall OBBs fewer in the Stein box (measured). The broad-phase cost is a little lower.
- The thin stone band seen floating over the junction is gone too.
