# Feedback 2026-12-02: houses in a generated world look generic

status: done

Context: generated world Belp · Muri bei Bern (fe94e085be67), around Kehrsatz. Address and photos withheld on purpose (private home, public repo).

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 1a | A wooden house with a steep solar roof is mapped in OSM as `building=barn`, no roof/material tags | 2 photos (private, not committed) | OSM data | Improvement (data) | User task: fix the OSM tags | Not a code fix | done (handed to the maintainer) |
| 1b | Generated worlds render every house the same; use OSM roof shape, colour, material, levels and swisstopo heights | | area:region | Improvement | Issue | `pipeline/world_buildings.py` reads only height, levels and building type; roof guessed from footprint | done (#1316) |

## Raw notes

```text
feedback zu Kehrsatz, [address withheld]   [#1a, #1b]
Das rehcts sollte mein Haus sein   [#1a, #1b]
sieh tin echt so aus   [#1a, #1b]
```
