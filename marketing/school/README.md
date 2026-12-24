# Schulklasse-Videos (#2554)

Fallback-Videos für den Klassenbesuch der 4. Klasse in Sisseln Dorf
(#1178, geplant am 2027-01-12). Die Lektion hat drei Rückfall-Stufen:

1. **Live im Browser** — das Spiel läuft online während des Unterrichts.
2. **Offline auf dem Notebook** — das Spiel lokal ausgeliefert, ohne Internet.
3. **Diese Videos** — vorher aufgenommen, läuft vom Notebook oder vom USB-Stick,
   ganz ohne Spiel und ohne Netz.

Dieser Ordner ist Stufe 3: Wenn am Tag selbst weder Notebook noch Tablet das
Spiel zeigen können (kein WLAN, Beamer-Probleme, Absturz), läuft die Lektion
mit diesen sechs Dateien.

## Die sechs Videos

Die Dateinamen sind die Reihenfolge der Lektion — `1-dorf.mp4` bis `6-menue.mp4`.

| Datei | Teil der Lektion | Was man sieht |
|---|---|---|
| `1-dorf.mp4` | Einstieg «Das ist unser Dorf» | Die Fahrt durch Sisseln zum Schulhausplatz: Schulhaus, Primarschule, Turnhalle, Kindergarten, Gemeindehaus und Kapelle |
| `2-dreiecke.mp4` | «Alles ist aus Dreiecken» | Fridolinskapelle und Schulhaus; das Drahtgitter geht zweimal an und wieder aus |
| `3-karte-welt.mp4` | Karte → Welt | Eine OpenStreetMap-Karte der Schulzone, eingeblendet über dem Spiel, blendet in das echte 3D-Bild über |
| `4-infotafel.mp4` | «Mit KI gebaut» | Am Info-Tafel-Computer wird «Klasse 4 war hier» getippt und erscheint auf der Tafel |
| `5-fahren.mp4` | Selbst fahren | Die Tablet-Ansicht mit den Touch-Reglern: zwei Fingerpunkte fahren vom Dorfeingang zur Schule |
| `6-menue.mp4` | Hauptmenü und Intro | Das Vier-Kachel-Menü über der Intro-Tour, dann «Losfahren» und die ersten Sekunden der Fahrt |

Alle Videos: 1920x1080, H.264, 20–60 Sekunden, stumm, Deutsch, ohne Datumsspiel
(grüne Saison, kein Adventsbaum). Sie liegen **nie im Repo** — Standardablage ist
`~/Videos/rhyflitzer/schule/`.

| Datei | Inhalt |
|---|---|
| `videos.json` | die Drehliste: Reihenfolge, Kamerapfad, Ereignisse (Drahtgitter, Info-Computer, Karten-Fade, Menü-Klick), die Touch-Route |
| `paths/*.json` | die vier Kamerapfade (`rhyflitzer-campath` v1) |
| `mapoverlay.js` | die OpenStreetMap-Karte aus den Spieldaten, mit «© OpenStreetMap-Mitwirkende» |
| `README.md` | diese Anleitung |

## Voraussetzungen

- Der **GPU-Browser**: `PW_CDP_ENDPOINT` setzen (siehe `tests/gpu_browser.py`,
  lokal via direnv). Ohne ihn bricht das Skript ab — es startet nie einen
  Chromium mit Software-Darstellung.
- `ffmpeg` und `ffprobe` im PATH (encodiert H.264 und prüft jede Datei).
- Das Rendering belegt den GPU-Browser mit **einer** Ganzwelt-Seite nach der
  anderen (#2458): Andere Läufe am selben Browser warten derweil.

## Rendern

```bash
python scripts/school_videos.py --preview        # zuerst: 10 fps, schnell, nach vorschau/
python scripts/school_videos.py                  # dann: alle sechs, 30 fps, endgültig
python scripts/school_videos.py --only 4-infotafel   # nur eines (mehrfach möglich)
```

Ergebnis: `~/Videos/rhyflitzer/schule/1-dorf.mp4` … `6-menue.mp4`, eine Datei pro
Drehlisten-Eintrag. Scheitert ein Video, laufen die anderen weiter; der Exit-Code
ist dann 1 und Du renderst die Fehlenden mit `--only` nach.

Jede fertige Datei prüft das Skript mit `ffprobe`: 1920x1080, H.264, yuv420p,
20–60 Sekunden. Eine Datei, die die Prüfung nicht besteht, heisst `<id>.fehler.mp4`
und trägt nie den endgültigen Namen — ein abgebrochener Lauf hinterlässt keine
halb fertigen Datei.

## Prüfen

Sie Dir **jede Datei einmal an, mit ausgeschaltetem Netz** — so wie sie am
Unterrichtstag läuft. Worauf Du achten solltest:

1. **1-dorf**: Die Fahrt bleibt über dem Boden, kein Gebäude im Bild, alle
   Schul-Gebäude kommen vor.
2. **2-dreiecke**: Das Drahtgitter schaltet zweimal an und aus, Kapelle und
   Schulhaus sind erkennbar.
3. **3-karte-welt**: Die Karte liegt exakt über dem Spiel-Bild (Strassen auf
   den Strassen); die Überblendung springt nicht; der OSM-Kredit bleibt lesbar.
4. **4-infotafel**: «Klasse 4 war hier» wird Buchstabe für Buchstabe getippt,
   der Text erscheint auf der Tafel und bleibt bis zum Schluss sichtbar.
5. **5-fahren**: Die beiden Fingerpunkte lenken sichtbar, die Fahrt endet an
   der Schule, das Auto hält an.
6. **6-menue**: Die vier Kacheln sind lesbar, der Klick auf «Losfahren» startet
   die Fahrt.

Kamera, Timing und Route sind Zahlen, die bisher niemand als Bild gesehen hat
(#2554): Rechne mit einer Korrekturrunde und rendere danach neu.

## Kopieren

```bash
cp ~/Videos/rhyflitzer/schule/[1-6]-*.mp4 /media/<USB-Stick>/     # auf den Stick
cp ~/Videos/rhyflitzer/schule/[1-6]-*.mp4 ~/Videos/schule-notebook/  # gleicher Ordner auf dem Notebook
```

Dann **spiele eine Datei vom Stick ab** (Netz aus, VLC oder der Browser-Player)
und eine auf dem Notebook — beide Wege müssen ohne Internet laufen.

## Ändern

Kamerapfade, Ereignis-Zeiten und die Touch-Route stehen in `videos.json` und
`paths/*.json`. Nach jeder Änderung:

```bash
node --test tests/school-videos.test.mjs    # prüft die Drehliste, die Pfade (Boden- und Gebäude-Freiraum), die Ereignisse, die Route
python scripts/school_videos.py --preview   # und wieder ansehen
```

Ein Pfad muss dem Spiel als `rhyflitzer-campath` v1 genügen; `campath.js` prüft
das Format, der Test prüft die Geometrie.
