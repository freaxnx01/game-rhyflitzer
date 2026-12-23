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
- Der **GPU-Browser**: `PW_CDP_ENDPOINT` setzen (siehe `tests/gpu_browser.py`, lokal via
  direnv). Ohne ihn bricht das Skript mit einer Fehlermeldung ab.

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

## Intro-Film und Reels (#2460)

Das Intro (die Tour hinter dem Hauptmenü) als ein **Film** -- 1920x1080, 60 fps, alle
Szenen in Tour-Reihenfolge, mit Überblendung und 0,5 s Schwarz zwischen den Szenen --
und als ein **Reel pro Szene**, nativ 1080x1920 gerendert (nicht aus dem Film
zugeschnitten: das verliert zwei Drittel der Breite, das Fahrzeug liefe aus dem
Bild). `scripts/attract_video.py` nutzt dieselbe Aufnahme-Pipeline wie
`campath_video.py` (#875, Bild-für-Bild-Erfassung, ffmpeg) und dieselbe
Ablage-Regel wie `scene_videos.py` (#536) -- kein zweites Aufnahmesystem.

```bash
python scripts/attract_video.py                                  # Film + jedes Reel, 1920x1080 / 1080x1920, 60 fps
python scripts/attract_video.py --format film                    # nur der Film
python scripts/attract_video.py --format reels --only train      # ein Reel (mehrfach möglich)
python scripts/attract_video.py --lang en                         # englische Fassung (Standard: --lang de)
python scripts/attract_video.py --film-size 640x360 --reel-size 360x640 --fps 10 \
  --only train --out-dir /tmp/vorschau                            # Vorschau, klein und schnell
```

Ergebnis: `<out-dir>/rhyflitzer-intro-film-<Sprache>-<JJJJMMTT>.mp4` und je
`<out-dir>/rhyflitzer-intro-<id>-reel-<Sprache>-<JJJJMMTT>.mp4`. Wie bei `scene_videos.py`
gilt: `--out-dir` darf nicht im Repo liegen (Standard `~/Videos/rhyflitzer/attract/`),
das Skript weigert sich sonst.

`--lang {de,en}` (Standard **de**) setzt die Sprache des Spiels während der Aufnahme
(Browser-Locale `de-CH` / `en-US` und `localStorage['gg-lang']`), damit Texte im Bild
(Anzeige am Postauto-Heck, Schilder) in dieser Sprache stehen. Die 1952-Szene wird
schwarzweiss wie im Spiel: der CSS-Filter (`grayscale`, `contrast(1.05)`) und das
`#oldphoto`-Overlay (Vignette, leichtes Korn) gehen bei der Canvas-Aufnahme verloren,
deshalb setzt ffmpeg den gleichen Look nachträglich (das Korn ist eine Annäherung).

Die Szenenliste und ihre Reihenfolge kommen aus dem laufenden Spiel
(`__mm.attractOrder()`) -- eine Szene, die `ATTRACT_SCENES` (attract.js) neu
hinzugefügt wird, erscheint beim nächsten Lauf automatisch, zunächst mit der
Standard-Rahmung aus `marketing/youtube/attract-reels.json` (`default.fov` /
`default.shiftX`). Das Skript gibt pro Szene ohne eigenen Eintrag eine Warnzeile
aus; die Rahmung je Szene wird von Hand in dieser Datei nachgetragen (Scouting in
9:16, siehe Spec).

Wie bei den Szenenvideos: **stumm**. Musik kommt erst beim Hochladen dazu (siehe
"Musik" oben) -- über die YouTube-Audiomediathek oder einen Titel aus
[`CREDITS.md`](../../CREDITS.md), dessen Lizenz es erlaubt (Content-ID-sicher).

**Lauf-Regeln auf dem GPU-Browser:**

- **Ein Full-World-Tab pro GPU-Browser** (#2458): während des Laufs läuft dort kein
  zweiter voller Welt-Tab -- sonst geht dem Browser der Speicher aus. Niemand sonst
  arbeitet währenddessen auf demselben Browser.
- `PW_CDP_ENDPOINT` wählt den GPU-Browser, der Vorab-Check läuft auf
  `PW_CDP_ENDPOINT_FUTRO`. Nie mit SwiftShader rendern, die Endpoint-URL nie
  ausgeben.
- Grobe Kosten: rund 0,5 s pro Bild -- heute rund 6840 Bilder je Format (Film und
  jede Reel-Auflösung), also eher ein Lauf über Nacht als eine Kaffeepause.
- ffmpeg-lastige Schritte laufen unter einem Speicherlimit (`systemd-run --user
  --scope -q -p MemoryMax=2G -p MemorySwapMax=0`), damit ein hängender Encode nicht
  den ganzen Rechner mitreisst.

## Was hier nicht gemacht wird

Kanal, Playlist, Thumbnails und der Upload selbst sind Maintainer-Schritte (Zugangsdaten
und Veröffentlichung). Untertitel gibt es keine: In den Szenen wird nicht gesprochen,
Titel und Beschreibung tragen stattdessen de und en.
