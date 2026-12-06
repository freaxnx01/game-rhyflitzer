# Hard landings cause damage again (#971)

Found while enriching #969: a car never takes landing damage, however high it falls from.

## Cause (measured 2026-12-06, headless, procedural terrain, default hatchback, `__mm.sim` replayed frame by frame)

The landing check and the snap are two branches of the same `if` in `stepCar`:

- `game.js:5988`: `if (P.y <= gh2) { if (landingHurts(P.vy)) { ...crashHit... } P.y = gh2; ... }` sees the fall only when
  the car has reached the ground **inside one frame**.
- `game.js:5989`: `else if (P.y - gh2 < 0.6 && P.vy <= 0.5) { P.y = gh2; P.vy = 0; }` is the 0.6 m snap window. It runs
  when the car is still above ground but within 0.6 m, and **zeroes `vy` without asking `landingHurts`**.

A falling car crosses the 0.6 m window before the ground unless it drops more than 0.6 m in one frame, i.e. faster than
36 m/s at 60 fps. So every fall slower than that is snapped, and `landingHurts` (`wreck.js:26`, `landMin` 9 m/s) only ever sees
falls of 36 m/s or more.

Ramp at x 252.3..277.7 (h 3.4), run-up from x0 - 40, full gas, `vy` = frame-to-frame `dy` x 60, `dmg` = `__mm.damage().dmg`:

| frame | y above ground | vy | what happens |
|---|---|---|---|
| 268 | 0.668 | -14.08 | still in the air |
| 269 | 0.428 after the step (was 0.668) | **-14.45 at touchdown** | snap: y set to ground, vy -> 0, **dmg stays 0** |
| 270.. | 0 | -0.01 | rolling |

Drops from a standstill (`sim(x, z, 0, 0, t, [], groundH + h)`), 60 fps. Sink = fall speed at touchdown:

| drop height | sink at touchdown | snapped from (above ground) | dmg |
|---|---|---|---|
| 3 m | -10.3 | 0.52 m | 0 |
| 6 m | -15.4 | 0.48 m | 0 |
| 10 m | -20.2 | 0.51 m | 0 |
| 15 m | -25.3 (full impact strength is 25) | 0.24 m | 0 |

All dmg values stay 0 even for the 15 m drop, which `impactStrength` rates as the hardest hit in the game.

## Design

Ask `landingHurts` in the snap branch too, with the same hit as the first branch, then snap:

1. `game.js`: one helper next to `crashHit` (`game.js:4753`): `function landHit(vy) { if (landingHurts(vy)) { const s = impactStrength(-vy); crashHit(s); SFX.crash(s); } }`.
   The first branch calls it instead of its inline copy; the snap branch calls it before `P.y = gh2; P.vy = 0`.
2. `wreck.js`: `landMin` 9 -> 20 m/s. With the check working at 9 m/s every Sprungschanze jump would hurt (it lands at
   14.5 m/s), which the owner excluded (A1).

The snap itself, its 0.6 m window and the kerb/edge logic of #902 stay as they are.

## Landing speeds, so 20 m/s is not a guess

Sink after a Sprungschanze jump is `sqrt((0.30 vx)^2 + 2 x 22 x 3.4)` (kick `RAMP_KICK` 0.30, lip 3.4 m over flat ground):

| lip speed | sink | hurts at landMin 20 |
|---|---|---|
| 27 m/s (measured here) | 14.5 | no |
| 31 m/s (J run-up) | 15.4 | no |
| 44 m/s | 18.0 | no |
| 52.7 m/s | 20.0 | limit |
| 64 m/s (hatchback top) | 22.8 | yes, dmg ~0.27 |

A fall from a high edge: 9.1 m = 20 m/s. A fall of 10 m = 20.9 m/s (dmg 0.24), 15 m = 25 m/s (dmg 0.30).
Damage per hit is the existing `impactDamage(impactStrength(-vy), mass)`: strength (vy - 3) / 22 times `perHit` 0.3 / mass.

## Assumptions

- A1 [confirmed] "Nur harte Landungen": normal jumps from the Sprungschanze stay damage-free; only a fall from a high edge
  (high sink speed) causes damage. (Answer given for this issue; recorded, not re-decided.)
- A2 [high] The fix is the check in the snap branch. Rejected: removing the snap or shrinking its window; `game.js:5989` is
  #902's kerb and edge behaviour and many tests depend on it.
- A3 [med] Threshold `landMin` = 20 m/s (a fall of about 9 m), one constant in `wreck.js:6`. Rejected: keeping 9 (a normal
  Schanze jump, 14.5 m/s, would hurt); a ramp-only exemption (does not cover hill crests or other jumps, and keys the rule to
  one object). A nitro run-up beyond ~52 m/s lip speed lands harder than 20 m/s and hurts: accepted as a hard landing.
- A4 [med] Damage scale unchanged: damage starts at about 0.23 at the threshold (20 m/s), 0.30 at 25 m/s. Rejected: scaling
  from the threshold (strength of `vy - landMin`) which would make a 25 m/s landing (0.07) weaker than any wall hit, and
  would need a second formula next to `impactStrength` (`impact.js:7`, shared with the crash sound #104).
- A5 [high] Water is untouched: the `wl !== null` branch (`game.js:5987`) sets `vy` 0 and never calls `landingHurts`.

## Consequences

- A hard landing now also plays the crash sound and squashes a carried pizza (`crashHit` -> `deliveryImpact`), as an
  inline-branch landing always did.
- Falls between 9 and 29 m now hurt; before, only falls of 36 m/s or more (about 29 m of free fall) did.
- Falls faster than 36 m/s already reached the first branch and keep hurting; nothing changes for them except the shared helper.
- A wreck that lands still plays the sound but takes no damage (`hurt` returns early while `WRECK_S.on`): unchanged.
- The #969 spec's Consequences note ("no damage because of the snap, pre-existing") is resolved by this issue.
