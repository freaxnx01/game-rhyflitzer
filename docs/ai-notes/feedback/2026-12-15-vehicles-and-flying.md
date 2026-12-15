# Feedback 2026-12-15: vehicles and flying

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | Vehicle gallery loads models slowly; show pre-made JPEG/PNG photos at once (default colour), load the 3D in the background | | area:ui (carselect) | Improvement | No action, comment on #794 | #794 measured it (21 glTF, 12.4 MB, `toDataURL` readback) and already proposes pre-rendered thumbnails; it is enriched with a plan. Comment: tester accepts photos in the default colour | done (comment on #794) |
| 02 | The Ente model looks unfinished, especially from the front (B look-back) | | area:vehicles | Improvement (bug) | Issue | No open issue; Ente from #2063 | done (#2130) |
| 03 | Rhy Wedge says 290 km/h but never reaches it on a long straight, not even with nitro; check the other vehicles too | | area:vehicles | Improvement (bug) | Issue | No open issue about top speed vs the stated one | done (#2131) |
| 04 | Venom: cockpit missing | | area:vehicles (plane) | New feature | Issue | Phase 2 of #1946 (drawn jet cockpit), listed only in its spec, no issue yet | done (#2132) |
| 05 | Flying: hide the car gauges (gear etc.), show plane values instead: height above ground, g-forces | | area:ui (HUD) | Improvement | Issue | No open issue; the HUD already shows altitude m ü. M., not AGL | done (#2133) |
| 06 | At least the Venom must do rolls and loops | | area:vehicles (plane) | New feature | No action, #1939 | #1939 (enriched) covers the Venom too: A6, `vLoop 80`, `vRoll 45`. Dispatch after #1955 (both touch `planeInput`) | done (#1939) |
| 07 | Which basic plane controls do we need? Rudder (yaw) is missing | | area:vehicles (plane) | New feature | Issue | Today: throttle, bank, pitch only; Q is blocked in the plane (plane.js:179). No issue about a rudder | done (#2134) |
| 08 | The gear should be operable with a key (G?) | | area:vehicles (plane) | New feature | Issue | #1994 (merged) made the gear automatic and rejected a key (its A4); this reverses that, maybe as an override. G is the bounds toggle in the car | done (#2135) |
| 09 | Venom: ejecting must be possible (E?) | | area:vehicles (plane) | New feature | Issue | Key decided: Shift+E (E is the rudder in the air, #2134) | done (#2137) |

## Raw notes

- [#01] Fahrzeug Galerie: Modelle laden dauert lange. Können wir nicht JPEG/PNG machen, diese sofort anzeigen und im Hintergrund nachladen? Die Fotos wären dann in der klassischen Farbe und nicht in der gewählten Farbe.
- [#02] Das Modell der Ente sieht unfertig aus. Vor allem von vorne (Taste B)
- [#03] Beim Rhy Wedge steht 290 km/h in der Beschreibung. Auf einer langen Geraden hab ich die max. Geschwindigkeit nicht hinbekommen. Nicht mal mit Nitro. Stimmt es auch für andere Fahrzeuge nicht?
- [#04] venom: cockpit fehlt.
- [#05] fliegen: autoanzeigen ausblenden wie Gang usw. Dafür Flugzeugspezifische Dinge anzeigen wie Höhe über Boden und G-Kräfte
- [#06] Zumindest beim Venom müssen Rollen und Loopings möglich sein
- [#09] venom: Eject (E?) soll möglich sein
- [#07, #08] Welche Grundsteuerungen brauchen wir eigentlich für die Flieger? Da war doch noch was mit Ruder und das Fahrwerk soll mit Taste (G?) bedienbar sein
