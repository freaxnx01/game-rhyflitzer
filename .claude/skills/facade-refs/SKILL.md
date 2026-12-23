---
name: facade-refs
description: Sammelt Referenzfotos (Nord/Ost/Süd/West) eines Gebäudes über Google Street View im Chrome des Maintainers (Claude-in-Chrome), mit Bildersuche als Fallback. Verwenden bei "Fassadenfotos", "Street View", "Nord/Süd/Ost/West", "Vorlage für Fassade", wenn Fenster, Türen, Farben oder Materialien einer Landmark-Fassade abgeleitet werden sollen. Collects N/E/S/W reference photos of one building for facade work.
---

# facade-refs: Referenzfotos einer Fassade

Holt pro Gebäude 1-3 Aufnahmen je Seite (N/E/S/W) aus Street View, damit daraus Fenster, Türen, Farben und
Materialien der Fassade abgeleitet werden können. Spec: `docs/superpowers/specs/2026-12-23-facade-refs-skill-design.md`.

## Grundregeln

- **Nur Referenz.** Die Bilder werden angeschaut, um die Fassade abzuleiten. Nie committen, hochladen, als Textur
  zuschneiden oder in Issues/PRs/Chats ausserhalb der eigenen Session teilen. Ausgabe liegt lokal in
  `~/facade-refs/<id>/`, ausserhalb des Repos.
- **Kein Massenabruf.** Budget ca. 20 Seitenaufrufe pro Gebäude, höchstens 3 Standpunkt-Versuche pro Seite, ein
  Gebäude pro Lauf, ausser der Mensch will mehr.
- Kein Login, keine Einstellungen ändern. Die Google-Consent-Seite nur akzeptieren, wenn der Mensch sie in diesem
  Browser schon akzeptiert hat; sonst anhalten und fragen.

## Werkzeuge

Claude-in-Chrome-Tools sind deferred: **ein** ToolSearch für alle auf einmal:
`select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__find,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__gif_creator,mcp__claude-in-chrome__upload_image`

Mit `tabs_context_mcp` starten, dann einen **eigenen neuen Tab** (`tabs_create_mcp`) benutzen. Es können zwei Browser
verbunden sein (PC, Chromebook): den vom Menschen genannten nehmen, sonst nachfragen. Keine Alerts/Dialoge auslösen.

Helfer (nur stdlib, ausser Contact Sheet):

- `python3 -I .claude/skills/facade-refs/scripts/viewpoints.py <osm-way-id | relation/<id>>` liefert JSON mit den
  vier Seiten (längste Wand je Ausrichtung), je Standpunkt (Lat/Lon, Heading, Pitch, FOV) und der Street-View-URL.
  Seiten ohne öffentliche Strasse 10-40 m davor haben `viewpoint: null` und eine Notiz.
- `python3 -I .claude/skills/facade-refs/scripts/contact_sheet.py <dir>` baut `<dir>/contact.jpg` (eine Zeile je Seite).
  Braucht Pillow: in einem Wegwerf-venv unter `mktemp -d` installieren, **nicht** ins Repo aufnehmen.

## Ablauf

1. **Eingabe:** Landmark-id aus `landmarks.yaml`, OSM-Way-id oder Name + Ort. Bei Name die OSM-id zuerst klären
   (Rückfrage, nicht raten).
2. **Seiten und Standpunkte:** `viewpoints.py` laufen lassen. Overpass verlangt einen User-Agent (macht das Skript).
3. **Street View je Seite:** die URL im eigenen Tab öffnen, auf das Panorama warten, UI-Ballast möglichst ausblenden,
   Screenshot machen und **anschauen**: Ist die Zielwand zu sehen und frei? Ist es wirklich Street View und nicht der
   Karten-Fallback (Maps zeigt die Karte, wenn dort kein Panorama existiert)? Wenn nein: anderer Standpunkt (±15-30 m
   entlang der Strasse, andere Strasse), höchstens 3 Versuche. Aufnahmedatum notieren, das Street View anzeigt.
4. **Fallback:** Wo kein Panorama die Seite zeigt, Google-Bildersuche (`<Name> <Ort>`), Gemeindewebsite,
   Wikimedia Commons. Treffer einer Seite zuordnen, indem man Strassen, Nachbarn und Dachform mit OSM/Orthofoto
   vergleicht. Seiten-URL festhalten.
5. **Ausgabe** in `~/facade-refs/<id>/`: `N-1.png`, `S-1.png`, ... (Endung png oder jpg), `contact.jpg`
   (Contact Sheet) und `notes.md`. Pro Bild in `notes.md`: Seite, Quelle, URL, Aufnahmedatum/Jahr, Sicherheit;
   Seiten ohne Fund mit Grund. Ordnerpfad nennen und `contact.jpg` dem Menschen zeigen.

## Screenshot auf die Platte

**Noch zu bestätigen im ersten Lauf.** Es ist offen, wie die Pixel eines Screenshots der Erweiterung als Datei im
Ausgabeordner landen. Kandidaten:

- `computer` (screenshot) und das Bild über `upload_image` auf die Platte bringen,
- `gif_creator` mit Export eines einzelnen Frames.

Beim ersten Lauf ausprobieren, die funktionierende Methode hier eintragen (mit dem Stolperstein, falls einer
auftrat) und die nicht funktionierende streichen.

## Qualität eines Fotos

Gut ist ein Bild, auf dem die Zielwand frontal oder leicht schräg zu sehen ist, ohne Autos, Bäume oder Gerüste
davor, bei Tageslicht, mit erkennbaren Fensterachsen und Türen. Lieber ein ehrliches "nicht sichtbar" in
`notes.md` als ein Bild einer anderen Wand.

If you run into blockers, find a solution and update this skill for the future.
