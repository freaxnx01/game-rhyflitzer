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

Bestätigt im ersten Lauf (2026-12-23, Gemeindehaus Sisseln):

- `computer` mit `action: "screenshot"` oder `"zoom"` und `save_to_disk: true` speichert das Bild unter
  `/tmp/claude-chrome-screenshots-*/screenshot-*.jpg|png`; der Pfad steht im Tool-Ergebnis. `zoom` immer mit `scale: 1`,
  sonst wird der Ausschnitt verkleinert.
- Danach mit `ffmpeg -vf crop=W:H:X:Y` den Bildteil in den Ausgabeordner schneiden (Koordinaten = Screenshot-Pixel,
  Rahmen 1523x784 bei voller Grösse). Kontaktbogen notfalls auch mit ffmpeg `xstack`, wenn kein Pillow da ist.
- `upload_image` und `gif_creator` braucht es dafür nicht.

## Erkenntnisse aus dem ersten Lauf

- **Street-View-Abdeckung zuerst prüfen.** Der `viewpoint`-Link springt nicht zum nächsten Panorama: ohne Abdeckung
  kommt ein schwarzer Bildschirm mit „Hierzu gibt es keine Street View-Bilder“. Vorher die Karte mit Street-View-Ebene
  öffnen (`https://www.google.com/maps/@<lat>,<lon>,18z/data=!5m1!1e5`) und nur Standorte auf blauen Linien nehmen.
  In Dörfern fehlt die Abdeckung oft in Nebenstrassen (Sisseln: nur Hauptstrasse, Winkelackerstrasse, Friedweg).
- **Datenschutz:** Die Maps-Seitenleiste zeigt gespeicherte Orte des Nutzers (Zuhause, Arbeit). Solche Screenshots nie
  speichern oder weitergeben; nur den Bildausschnitt ohne Seitenleiste sichern.
- **Bildersuche:** `https://www.google.com/search?q=<Name>+<Ort>&udm=2`. Ein Klick auf ein Vorschaubild öffnet rechts
  ein Panel (ca. x 951-1489, y 283-576); davon einen Vollbild-Screenshot speichern und das Panel zuschneiden.
  Ein Klick auf das grosse Panel-Bild öffnet die Quellseite in neuem Tab: vermeiden bzw. Tab gleich schliessen.
- Quelle und Urheber (steht im Panel, z. B. „Urheberrecht: …“) in `notes.md` festhalten.

## Qualität eines Fotos

Gut ist ein Bild, auf dem die Zielwand frontal oder leicht schräg zu sehen ist, ohne Autos, Bäume oder Gerüste
davor, bei Tageslicht, mit erkennbaren Fensterachsen und Türen. Lieber ein ehrliches "nicht sichtbar" in
`notes.md` als ein Bild einer anderen Wand.

If you run into blockers, find a solution and update this skill for the future.
