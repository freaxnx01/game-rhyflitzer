# Münchwilen knot: Hauptstrasse bridge over the Laufenburg line (#1141)

## Problem

A player reported that the Hauptstrasse between Stein and Münchwilen is "übel" where it crosses the
A3 and the railway (`Bahnunterführung und Autobahn bei Münchwilen`). #1151 (merged in #1203, 2026-11-25) put the
rail decks over the Hauptstrasse at swissTLM3D height. This spec looks at what is still wrong in the knot
after #1151.

### Measured on main 228bced (headless, `__mm` hooks)

**The rail underpass is fixed.** The two rail decks over the Hauptstrasse at (-212, 1090):

| deck | road under (TLM) | clearance | cut depth | walls |
|---|---|---|---|---|
| 33.84 | 27.91 (27.90) | 4.73 | 0.41 | none |
| 33.82 | 27.92 (27.92) | 4.69 | 0.47 | none |

The road profile through the knot is now nearly flat: 28.9 at (-241, 1067), 27.9 under the decks, 28.5 at (-199, 1102).
The old 3.4 m dip is gone.

**The Hauptstrasse's own bridge over the Laufenburg line has a hump.** OSM way w49207822, (-288, 1045) to
(-262, 1056), is a single-carriageway TLM road deck. swissTLM3D measures it as flat: 29.37 m at the west end,
29.31 m at the east end. The Laufenburg line passes under it at 22.76 m (TLM) and 23.40 m (game rail).
`fillTlmDecks` (`game.js:643-647`) pins a road deck end to the bank road's surface (`surf(...end(k))`) unless
`b.lift[k]` is set. The bank roads' profiles follow the DTM into the rail valley right up to the bridge:

- w36801043 (west bank): its `zp` falls from 29.08 to 24.69 over its last ~20 m.
- w49207823 (east bank): its `zp` starts at 27.12.

So the deck gets `h0 = 24.77` and `h1 = 27.14`, with the TLM 29.37 in between. In game, the road surface
(`__mm.ground`) runs 24.88 at (-288, 1045), then 28.52 at (-282, 1047) and 29.37 at (-277, 1050): a **3.6 m rise over
6 m** at the west end. At the east end it drops from 28.34 at (-266, 1054) to 27.38 at (-262, 1056). Both bank roads also
dip into the valley before the bridge (west: 29.12 at (-314, 1040) down to 24.88).

#1272 already solved this problem for paired carriageways. `liftBankProfiles` (`game.js:841-849`) keeps the
measured end height and ramps each bank road up to it over `DECK_LIFT.ramp` = 40 m (`rampProfileEnd`,
`game.js:864-869`). But it skips every deck that is not in `DECK_TWINS` (`game.js:842`), and w49207822 is not.

## Design

Widen `liftBankProfiles` from twin decks to every generic swissTLM3D road deck. The rule stays the same:

- An end that stands more than `DECK_LIFT.min` (1 m) above its bank roads keeps its measured height.
- Each bank road below it ramps to it over 40 m.
- The ramped road's patches take its fit in full (`RAMPED`), so the ground under it becomes an embankment.

For w49207822:

- **West end:** the deck stays at 29.37. w36801043 ramps from 29.37 to its own profile 40 m away (about 28.6), so the grade is about 2 %.
- **East end:** the deck stays at 29.31. w49207823 is about 25 m long, so it ramps over its full length to 28.7 at (-240, 1067), about 2.5 %.

This is a one-line filter change plus its comment. Nothing changes for twin decks.

## Acceptance criteria

1. w49207822's deck ends are within 0.1 m of the TLM end samples: 29.37 west, 29.31 east.
2. The surface the car drives on along each bank road, from the deck end outwards for 24 m in 2 m steps, never
   has a 2 m step steeper than 8 %. Where it meets the deck end, it is within 0.1 m of the deck end height.
3. Both rail decks over the Hauptstrasse at (-212, 1090) keep a clearance of at least 4.45 m. The road under them
   stays within 0.5 m of the TLM road height.
4. Under w49207822, the deck surface stands at least 4 m above the Laufenburg line's rail at (-281.1, 1048.5).
5. `tests/test_tlm_heights.py`, `tests/test_underpass.py`, `tests/test_a3_bridge_stein.py`,
   `tests/test_kaistenberg_decks.py` and `tests/test_fridolinsbruecke.py` all stay green, with no test edited.
6. The PR shows an in-game screenshot taken at (-258, 1058) facing (-212, 1090) (the view that matches the
   player's description) and one taken at (-325, 1038) facing (-262, 1056) (the bridge).
7. CHANGELOG `[Unreleased]` has a player-facing entry.

## Out of scope

The Laufenburg line itself still lies on the terrain (`railY`, `game.js:4867`). Between (-289, 1051) and
(-242, 1036) it climbs from 23.2 to 29.4 m (up to ~13 %). It also passes under the A3 bridge w49207826 at ground level.
Grading a rail line that is not on a deck is a different subsystem. It is recorded here and not fixed.
