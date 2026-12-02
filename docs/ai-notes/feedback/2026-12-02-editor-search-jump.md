# Feedback 2026-12-02: editor frame, search and jump targets

status: done

Context: https://rhyflitzer.ch/editor/

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 1 | Frame can only be moved once zoomed in far enough | | area:editor | Improvement (bug) | No action + tester-confirmed comment on #1306 | #1306 point 1: the 44 px handles cover the small frame when zoomed out | done (tester-confirmed on [#1306](https://github.com/freaxnx01/game-rhyflitzer/issues/1306#issuecomment-7349483681)) |
| 2 | Editor: search for a place or postcode to move the map there | | area:editor | New feature | Issue | Editor has no search (`editor/editor.js`); #733 builds an OSM draft world from a typed place, which is a different thing; #221 is the in-game J search | done (#1312) |
| 3 | Editor: player defines jump targets (street + number) for their world | | area:editor | New feature | Issue | J already lists street addresses (`buildAddresses` in `delivery.js`), but custom worlds have no named targets (`landmarks: []`); related #1308 | done (#1313) |
| 4 | Game: jump to coordinates pasted from a Google Maps URL | | area:navigation | New feature | Issue | No WGS84 parsing in the game today; related #221 (search in J), #165 (teleport to clicked point) | done (#1314) |

## Raw notes

```text
https://rhyflitzer.ch/editor/
- Man kann Frame nur verschieben wenn man gewissen Grad reingezoomt hat   [#1]

- Suche nach Ort/Postleitzahl implementieren   [#2]

- Player soll im Editor Jumpziele (Adresse: Strasse/Nr) definieren können   [#3]

- Let player jump to Google Maps Coordinates (which is correct part of url like https://www.google.com/maps/place/47%C2%B032'44.9%22N+7%C2%B057'02.9%22E/@47.5458,7.9501693,19z/data=!3m1!4b1!4m13!1m8!3m7!1s0x47904918299a830f:0x400ff8840197b20!2s4332+Stein!3b1!8m2!3d47.544055!4d7.9551774!16zL20vMDVxYm5y!3m3!8m2!3d47.5458!4d7.950813?entry=ttu&g_ep=EgoyMDI2MTEyMy4wIKXMDSoASAFQAw%3D%3D)   [#4]
```
