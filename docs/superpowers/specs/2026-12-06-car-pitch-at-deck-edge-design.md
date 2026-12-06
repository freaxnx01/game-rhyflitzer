# The car does not tip over a deck edge it cannot reach (#347)

## Problem

Playtest 2026-10-16: on the Holzbrücke the car "touches" a side chapel and **tips nose-forward towards the river, as if it
were falling off the bridge**.

## Cause (measured, 2026-12-06)

Reproduced headless (`window.__mm.sim` driving the default car at 3 m/s into the wall for 3 s, synthetic terrain):

| where | ground across the deck at 0 / 1.5 / 2.5 / 2.7 / 3.0 / 4.0 m | car stops at | body pitch |
|---|---|---|---|
| chapel bay, pier 4, south | 0.3 / 0.3 / 0.3 / −6 / −6 / −6 | 1.30 m off the line | **−46.1°** |
| chapel bay, pier 4, north | same | 1.35 m | **−46.1°** |
| chapel bay, pier 2, south | same | 1.35 m | **−46.1°** |
| plain wall, pier 3 | same | 1.35 m | **−46.1°** |
| plain bay between piers 3 and 4 | same | 1.35 m | **−46.1°** |

- The physics deck (`onBridge`, `game.js:504`) ends at `hw` = 2.6 m from the line. The rail colliders (`game.js:2464`) start there.
- The default hatchback collides as one circle of r 1.25 m (`hatchback.js:9`), so it stops 1.35 m off the line.
- The body pitch (`game.js:6058`) samples `groundH` **2 m ahead and 2 m behind** the car's centre. Ahead is 3.35 m off the
  line, past the deck, on the riverbed 6.3 m below: `atan(-6.3 / 4) * 0.8` = −46.1°.

So this is not chapel geometry. Any wall of any deck shows it. At the chapel the wall is open, so the dive is in full view;
elsewhere the boarded parapet hides most of it.

## Design

A ground sample that steps more than **1 m** from the ground under the car is a deck edge, a quay or a kerb, not the slope
the car stands on. The body pitch leaves it out:

- both samples within 1 m of the centre → the slope as now, `(fore - aft) / 4`;
- one sample out → the one-sided slope from the centre to the other sample, `(centre - aft) / 2` or `(fore - centre) / 2`;
- both out → 0, level.

1 m is the threshold the car's own landing code already uses for "a kerb or a deck edge, not a jump" (`lift > 1`,
`game.js:6051`). The shadow's 0.5 m `SHADOW.step` is not used: it would flatten real terrain steeper than about 14°.

A pure function in a new module `bodypitch.js`, unit-tested with `node --test`, replaces the inline expression at
`game.js:6058`. The airborne case (`slope = 0`, `-P.vy * 0.03`) and the 0.8 factor stay. The shadow keeps reading `slope`,
so it follows the corrected value.

## Out of scope

- The hatchback's single collision circle lets its nose reach about 1 m past the rail's inner face at a head-on stop. That's
  the same at every wall and has been since #473. Changing it means capsules for every circle car. Noted, not done here.
- Drivable chapel floors. The colliders close the openings, and a 2 m sample would still reach past most of them.

## Acceptance

- Unit: `bodySlope` for flat ground, a ramp, a drop ahead, a drop behind, both, exactly 1 m, and a real slope just under it.
- Browser: driving into the wall at the pier-4 chapel bay (both sides) and at a plain bay leaves the body pitch under 2°.
- The existing Holzbrücke tests (bends, deck holes, no console errors) stay green.
