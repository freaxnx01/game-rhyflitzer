# Plane feedback (2026-12-10)

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 1 | Hold B (look back) should also work in the plane | | area:camera | Improvement | Issue | `plane.js:128` PLANE_BLOCKED swallows KeyB; heli look-back is #762 (not the plane) | done #1675 |
| 2 | C cycles plane cameras like the car's, incl. a cockpit view | | area:camera | New feature | Issue | `plane.js:128` blocks KeyC; the plane has only PLANE_CAM (#1629) | done #1676 |
| 3 | Grass runway green looks unnatural | | area:world | Improvement | Issue | `planemesh.js` buildRunwayMarks strip is a flat `0x8fb35a` MeshStandardMaterial over the terrain | done #1677 |
| 4 | Plane sounds like a helicopter; should be a propeller piston engine | | area:audio | Improvement (bug) | Issue | `game.js:4758` plane reuses the heli rotor voice (`sound.js` ROTOR, rotorMix) | done #1678 |

## Raw notes

- [#1] Taste B, also Back, soll auch für Flugzeug gelten.
- [#2] C Kameras für Flugzeug wie für Auto (auch Cockpit)
- [#3] Das Grün der Graspiste wirkt etwas unnatürlich.
- [#4] Der Ton des Flugzeugs ist wie ein Helikopter. Es soll ein Rotor-Motorengeräusch sein.
