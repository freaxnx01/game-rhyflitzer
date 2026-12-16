# Latched bank for the planes (#2164)

## Problem
In the air ←/→ (A/D) is a spring: `nextRoll` settles the roll to `input.bank * rollMax`, so the wings level the moment the key is released. The user finds this odd (2026-12-16).

## Decided (user, 2026-12-16)
- A tap tilts slightly and the plane **stays** banked; the opposite key tilts back (through level to the other side). No auto-level.
- Holding ramps the bank, releasing freezes it.
- Holding at full bank for `rollHoldS` from `vRoll` still rolls through (#1939 unchanged). Released mid-roll the wings level by the shortest way (unchanged).
- Air only. On the ground ←/→ stays plain steering.
- Pitch (↓/↑) stays a spring back to trim; throttle is already latched. Q/E rudder (#2134) comes after this issue.

## Design
- New optional state field `bankSet` in [-1, 1] (absent = 0): the latched bank target. New cfg `bankRate: 3` (full range in ~0.67 s, a 0.1 s tap = 0.3 · rollMax ≈ 10°).
- `stepAir`: `bankSet' = clamp(bankSet + input.bank · bankRate · dt, -1, 1)`; `nextRoll` settles to `bankSet' · rollMax` instead of `input.bank · rollMax`. Roll spin, `nextHold` and `rolling` keep reading `input.bank`.
- `bankSet' = 0` in a loop, and after a roll key is released while rolling or spinning (`rolling(s)` or `hold >= rollHoldS`), so the wings level exactly as before.
- Edge turn: `boundsTurn` is an autopilot, not a key. `planeInput` consumers pass `bankTo` (absolute target in [-1, 1]); when present it replaces the ramp (`bankSet' = bankTo`), so a 0 from `boundsTurn` levels the wings instead of keeping the tilt.
- Ground states never carry `bankSet` (`planeStart` / `stepGround` output stays as is), so touchdown and take-off start level.
- Touch stick `x` is analog: it feeds the same ramp (rate ∝ deflection).

## Consequences
- The existing test "with no input, roll and pitch ease back" asserts the old spring; it is replaced by a roll-latches test and a pitch-only spring test (a deliberate behaviour change, not a shortcut to green).
- Existing #1939 roll tests must stay green unchanged: the ramp is faster than the roll's own settle (`rollRate`), so the roll timing is dominated by the latter.
- Help text `keyPlane` (en/de) and `CHANGELOG.md` change.
