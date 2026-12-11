# YouTube-Szenenvideos (#536)

Kurze, stumme Videos von vier Rhyflitzer-Szenen — Holzbrücke, Dampflok, Hideout,
Plattform Sisslerfeld — für die **Playlist «Rhyflitzer»** im gemeinsamen Games-Kanal
(freaxnx01/freaxnx01.github.io#35). Jede Szene ist ein gespeicherter Kamerapfad
(#900), den `scripts/campath_video.py` (#875) Bild für Bild rendert: 1920x1080,
60 fps, H.264, ohne HUD und ohne Ton.

| Datei | Was drin steht |
|---|---|
| `scenes.json` | die vier Szenen: Pfad-Datei, Bezugspunkt, Titel und Beschreibung (de + en) |
| `scenes/<id>.json` | der Kamerapfad der Szene (`rhyflitzer-campath` v1) |

Die **fertigen Videos liegen nie im Repo** — Standardablage ist `~/Videos/rhyflitzer/`.
Das Skript weigert sich, in ein Verzeichnis innerhalb des Repos zu rendern.

## Voraussetzungen

- `ffmpeg` im PATH (encodiert H.264).
- Python mit Playwright (wie für die Browsertests).
- Möglichst der **GPU-Browser**: `PW_CDP_ENDPOINT` setzen (siehe `tests/gpu_browser.py`,
  lokal via direnv). Ohne die Variable startet ein lokales SwiftShader-Chromium — das
  rendert dieselben Bilder, braucht aber ein Vielfaches an Zeit.

Der Renderer friert die Spieluhr ein und schaltet pro Bild genau 1/fps Sekunde weiter.
Das Video ist darum auch dann flüssig, wenn der Browser nur ein paar Bilder pro Sekunde
zeichnet — es dauert einfach länger.

## Rendern

```bash
python scripts/scene_videos.py                       # alle vier Szenen, 1920x1080, 60 fps
python scripts/scene_videos.py --only hideout        # nur eine Szene (mehrfach möglich)
python scripts/scene_videos.py --out-dir /mnt/video  # andere Ablage, ausserhalb des Repos
```

Ergebnis: `~/Videos/rhyflitzer/rhyflitzer-<id>-<JJJJMMTT>.mp4`, eine Datei pro Szene.
Die Szenen werden der Reihe nach gerendert; scheitert eine, hält der Lauf dort an.

**Vorschau** (klein und schnell, nicht zum Hochladen):

```bash
python scripts/scene_videos.py --only plattform --size 640x360 --fps 10 --out-dir /tmp/vorschau
```

## Eine Szene ändern

1. Das Spiel öffnen, an den Ort fahren oder fliegen und den Pfad aufnehmen: <kbd>[</kbd>
   setzt einen Wegpunkt, <kbd>;</kbd> nimmt den letzten zurück, <kbd>'</kbd> spielt ihn ab.
   Im Debug-Fenster (<kbd>Ctrl</kbd>+<kbd>D</kbd>) steht unter «Kamerafahrt» auch
   *Import*, *Export* und *Löschen*. Die exportierte Datei ersetzt die Datei in `scenes/`
   (gleicher Name, `region` bleibt `hochrhein`).
2. Prüfen:

   ```bash
   node --test tests/scenes.test.mjs      # Format, Region, Dauer 20-40 s, Nähe zum Motiv
   python -m pytest tests/test_scene_paths.py -v   # jeder Wegpunkt mindestens 1 m über dem Boden
   ```

   Der zweite Test lädt das echte Gelände im Browser und dauert ein paar Minuten — im
   Vordergrund laufen lassen.
3. Danach neu rendern (oben) und die Vorschau anschauen.

Dauert eine Szene zu lange oder zu kurz, lässt sich das in der Pfad-Datei über `speed`
(Meter pro Sekunde), `ease` (Anfahr- und Bremsrampe in Sekunden) und ein `dt` am einzelnen
Wegpunkt (Sekunden für den Abschnitt davor) einstellen.

## Musik

Die gerenderten Videos sind **stumm**. Musik kommt erst beim Hochladen dazu, im
YouTube Studio unter «Bearbeiten → Audio»:

- die **YouTube-Audiomediathek** (sicherste Variante), oder
- ein Titel, dessen Lizenz es erlaubt. Die Musik des Spiels steht mit Quelle und Lizenz
  in [`CREDITS.md`](../../CREDITS.md) (Pixabay Content License bzw. mit Suno erzeugt);
  die Wahl trifft der Maintainer.

Verwendete Musik gehört in die Videobeschreibung (siehe Vorlage unten).

## Upload-Checkliste (aus freaxnx01/freaxnx01.github.io#35)

- [ ] Video in die **Playlist «Rhyflitzer»** des gemeinsamen Games-Kanals legen.
- [ ] **«Für Kinder gemacht»** bewusst setzen (jedes Video einzeln).
- [ ] **Keine Monetarisierung** für Rhyflitzer-Videos (CC-BY-NC-SA-Modell im Spiel).
- [ ] Titel und Beschreibung aus `scenes.json` übernehmen — **de und en**.
- [ ] **Credits** in die Beschreibung (Vorlage unten).
- [ ] Format kontrollieren: MP4/H.264, 1080p, 60 fps.
- [ ] Musik nur mit passender Lizenz, und in der Beschreibung genannt.

## Vorlage für die Beschreibung

```text
<Beschreibung de aus scenes.json>

<Beschreibung en aus scenes.json>

Spiel im Browser: https://github.freaxnx01.ch/game-rhyflitzer/
Alle Games: https://github.freaxnx01.ch/games/

Credits
- Kartendaten © OpenStreetMap-Mitwirkende, ODbL (https://www.openstreetmap.org/copyright)
- Höhen, Gebäude- und Brückendaten © swisstopo (swissALTI3D/swissSURFACE3D, swissBUILDINGS3D 3.0,
  swissTLM3D, swissBOUNDARIES3D), Open Government Data, Quellenangabe Pflicht
- Gelände ausserhalb der Schweiz: Copernicus DEM GLO-30 (© DLR e.V. 2010-2014,
  © Airbus Defence and Space GmbH 2014-2018, ESA/EU)
- Modelle unter CC BY 4.0 und weitere Quellen: siehe CREDITS.md im Repo
  (https://github.com/freaxnx01/game-rhyflitzer/blob/main/CREDITS.md)
- Musik: <Titel, Urheber, Quelle, Lizenz — oder: YouTube-Audiomediathek>
```

Die Liste ist der Auszug für ein Szenenvideo; massgeblich bleibt
[`CREDITS.md`](../../CREDITS.md). Zeigt ein Video ein Modell aus einer CC-BY-Quelle
(zum Beispiel im Hideout), gehört dessen Nennung ebenfalls in die Beschreibung.

## Was hier nicht gemacht wird

Kanal, Playlist, Thumbnails und der Upload selbst sind Maintainer-Schritte (Zugangsdaten
und Veröffentlichung). Untertitel gibt es keine: In den Szenen wird nicht gesprochen,
Titel und Beschreibung tragen stattdessen de und en.
