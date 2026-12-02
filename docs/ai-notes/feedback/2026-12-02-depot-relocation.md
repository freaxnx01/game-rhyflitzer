# Feedback 2026-12-02 — depot relocation

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | Move the vehicle depot off the main road to a secluded spot: driving past it always causes loading stutter | | area:world (depot, #553) | Improvement (bug) | Issue | Depot sits on the DSM car park at 832/−107 (`depot.js:9`), right next to the through road; models start building within `DEPOT.build` 400 m (`index.html:8393`), so every pass-by triggers loading. Related but not a duplicate: #1032 covers models flickering while standing *at* the depot. Needs a site choice (secluded, still reachable by J/jump and landmarks.js) → real change. | done (#1301) |

## Raw notes

- [#01] Depot/car park muss umplatziert werden. Wenn man vorbeifährt gibt es immer Verzögerungen beim Laden. Wir müssen einen abgelgenen Platz finden nicht direkt an der Strasse.
