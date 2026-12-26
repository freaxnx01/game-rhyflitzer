---
name: ch-landmarks
description: Lädt 3D-Gebäudemodelle aus swissBUILDINGS3D 3.0 (swisstopo) für Schweizer Landmarks wie die Holzbrücke Stein–Bad Säckingen oder Feldschlösschen Rheinfelden und baut sie als GLB ins Spiel ein. Verwenden, wenn ein Gebäude, eine Brücke oder ein Areal auf Schweizer Boden ins Spiel soll oder landmarks.yaml geändert wurde.
---

# CH-Landmarks: swissBUILDINGS3D → Rhyflitzer

Holt Gebäude aus den offenen 3D-Daten von swisstopo, wählt sie über Koordinaten aus,
prüft sie und legt sie als GLB in Spielkoordinaten ab. Nur Schweiz und Liechtenstein —
für die deutsche Rheinseite (Bad Säckingen) braucht es später eine eigene Quelle (LGL BW LoD2).

## Dateien

| Pfad | Rolle | Git |
|---|---|---|
| `landmarks.yaml` | Was geladen wird — pflegt der Mensch | ja |
| `landmarks.lock.json` | Aufgelöste Kachel, Prüfsumme, `gml:id` | ja |
| `assets/landmarks/<id>.glb` | Modelle im Spiel (`mode: block`) | ja |
| `assets/landmarks/index.json` | Ladeliste fürs Spiel inkl. Nullpunkt | ja |
| `blender/ref/<id>.ref.glb` | Massstabs-Käfig zum Nachmodellieren (`mode: hero`) | ja |
| `CREDITS.md` | Quellenangabe swisstopo (Pflicht) | ja |
| `.cache/geodata/` | Heruntergeladene Kacheln | **nein**, in `.gitignore` |

## Referenzierung in landmarks.yaml

```yaml
crs: EPSG:2056
origin: {e: 2640000, n: 1266000, h: 300}   # Spiel-Nullpunkt LV95, einmalig, nie ändern
landmarks:
  - id: holzbruecke-saeckingen
    select: {point: [2638590.49, 1266920.23]}
    expect: {typ: "Brücke gedeckt", roof_max: 296.56, tolerance_m: 1.0}
    mode: hero
```

- **`select.point`** — ein Punkt *auf* dem Objekt in LV95. Treffer = Objekt, dessen 2D-Grundriss den Punkt enthält (±0.5 m). Muss genau ein Objekt treffen.
- **`select.polygon`** — Areal in LV95; alle Objekte, deren Grundriss im Polygon liegt. Optional `egids: [...]` als zusätzlicher Filter.
- **`expect`** — Plausibilitätsprüfung; bei Abweichung wird nichts geschrieben:
  - `typ`: irgendein Attributwert des Objekts muss exakt passen — ohne Gross/Klein, und
    `ä/ö/ü` gelten als `ae/oe/ue` („Brücke gedeckt“ trifft `Bruecke gedeckt`)
  - `roof_max`: höchster Punkt in m ü. M., Toleranz `tolerance_m`
  - `min_count`: Mindestanzahl Treffer (für Polygone)
- **`mode`** — `block` = direkt ins Spiel; `hero` = nur Referenz für Blender

Koordinaten liest der Mensch in map.geo.admin.ch ab (Statusleiste unten, LV95).
Die Werte für `typ` und `roof_max` zeigt dort der Klick auf das Objekt (Objekt-Information).

`gml:id` und EGID werden **nicht** als Schlüssel in landmarks.yaml verwendet: `gml:id` kann
sich zwischen Jahrgängen ändern, und Brücken haben keine EGID. Die aufgelöste `gml:id`
steht in `landmarks.lock.json`.

## Ablauf

1. **Abhängigkeiten** (einmalig):
   `pip install pyproj lxml shapely trimesh numpy requests pyyaml mapbox-earcut`
   Für `--draco` zusätzlich Node/npx (lädt `@gltf-transform/cli` bei Bedarf).
2. **Neuer Landmark:** Eintrag in `landmarks.yaml` ergänzen. Fehlen Koordinaten, den Menschen
   danach fragen — **niemals Koordinaten raten oder aus dem Gedächtnis einsetzen**.
3. **Immer zuerst prüfen:**
   `python .claude/skills/ch-landmarks/scripts/fetch_landmarks.py --config landmarks.yaml --only <id> --inspect`
   Ausgabe dem Menschen zeigen: Kachel, Treffer, Objekttyp (`Building`/`Bridge`/…), alle Attribute, Höhen.
4. **Kein Treffer oder `expect` verletzt:** nicht anpassen, bis es passt. Die Ausgabe listet die
   drei nächsten Objekte mit Abstand — dem Menschen zeigen und den richtigen Punkt bestätigen lassen.
   `expect` nur mit Werten befüllen, die aus `--inspect` oder dem Viewer stammen.
5. **Export:** gleicher Aufruf ohne `--inspect`, für `block` mit `--draco`.
6. **Prüfen:** Dreieckszahl in der Ausgabe, `index.json` angesehen, Modell im Spiel geladen.
7. **Commit:** `landmarks.yaml`, `landmarks.lock.json`, GLB, `index.json`, `CREDITS.md` —
   Conventional Commit, z. B. `feat(landmarks): add holzbruecke-saeckingen`.
8. **Issue für die Integration:** Der Export bringt den Landmark noch nicht ins Spiel. Nach jedem
   erfolgreichen Export pro Landmark ein Issue mit `gh issue create` anlegen, Labels
   `needs-enrichment` und `area:world`, Titel `feat(world): bring landmark <id> into the game`.
   Vorher mit `gh issue list --state all --search "<id>"` prüfen, ob es schon eins gibt — dann
   dort kommentieren statt ein zweites anzulegen. In den Body gehört, was die Integration braucht:
   Pfad der GLB, `mode`, Bounds und Dreieckszahl aus der Ausgabe, der Nullpunkt aus
   `landmarks.yaml` samt Versatz zum Welt-Ursprung in `data/world_hochrhein.json`, und was das
   Spiel an der Stelle heute schon zeigt (z. B. ein Eintrag in `landmarks.js`), damit
   nichts doppelt steht. Bei `mode: hero` gehört das Nachmodellieren in Blender ins selbe Issue.

Exit-Code ≠ 0 heisst: mindestens ein Landmark wurde nicht geschrieben. Nicht ignorieren.

## Viele Landmarks aus generierter Config

Für generierte Sets (z. B. `landmarks-churches.yaml` aus `pipeline/churches_osm.py`, #1717):

- Ein `meta:`-Block am Config-Eintrag (`osm`, `year`, `tile`, `religion`, `denomination`) wird in den
  `index.json`-Eintrag übernommen (auf oberster Ebene); jeder Eintrag trägt ausserdem `triangles`
  (Zahl nach Entfernen exakter Doppel-Dreiecke).
- `--require-objektart-prefix Sakral`: Landmarks, deren Treffer kein `OBJEKTART` mit diesem Präfix haben,
  werden nicht exportiert, sondern mit den Treffer-Attributen in `skipped.json` neben `index.json` geschrieben.
- `--max-triangles 12000`: ein Modell über dem Budget wird verworfen (GLB gelöscht) und ebenfalls in `skipped.json` vermerkt.
- Kirchenlauf: `python .claude/skills/ch-landmarks/scripts/fetch_landmarks.py --config poc/webgpu-zuerich/landmarks-churches.yaml --out poc/webgpu-zuerich/assets/landmarks/churches --require-objektart-prefix Sakral --max-triangles 12000 --draco`.
  `skipped.json` danach durchsehen.

## Datenquelle (STAC)

- Collection `ch.swisstopo.swissbuildings3d_3_0` auf `https://data.geo.admin.ch/api/stac/v0.9`
- Das Skript nimmt nur Items mit `geoadmin:variant: tiled` und CityGML-Asset
  (`application/x.gml+zip`), pro Kachel den neuesten Jahrgang.
  Die schweizweiten `fullcoverage`-Items (FileGDB, ganze Schweiz) werden bewusst ignoriert.
- Downloads werden per `checksum:multihash` (SHA-256) geprüft.
- STAC erwartet `bbox` in WGS84; das Skript rechnet aus LV95 um.

## Koordinaten im Spiel

`x = E − origin.e`, `y = H − origin.h`, `z = −(N − origin.n)` — Meter, Y-up, echte Rotation
(Winding bleibt erhalten). Die Geometrie ist relativ zu `landmarks.yaml → origin` verschoben
(steht auch in `index.json → origin`).

**Achtung: Das ist nicht der Welt-Ursprung des Spiels.** Die Spielwelt rechnet ab
`pipeline/geo.py` `DEFAULT_ORIGIN` (47.5506, 7.9671) ≈ LV95 E 2639781.35 / N 1266787.08.
Der Landmark-Nullpunkt (E 2640000 / N 1267000) liegt rund 219 m östlich und 213 m nördlich davon.
Ein GLB darum **nicht** an `(0,0,0)` einhängen, sondern um `x = origin.e − E_welt`,
`z = −(origin.n − N_welt)` verschieben (heute ≈ `x +218.65`, `z −212.92`). Den Höhen-Bezug
(`origin.h` gegenüber dem `y` der Spielwelt) vor dem Einbau am Gelände nachmessen, nicht annehmen.

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
const loader = new GLTFLoader().setDRACOLoader(draco);
const { landmarks } = await (await fetch('assets/landmarks/index.json')).json();
for (const [id, lm] of Object.entries(landmarks)) {
  const gltf = await loader.loadAsync(`assets/landmarks/${lm.file}`);
  gltf.scene.name = id;
  scene.add(gltf.scene);
}
```

## Bekannte Grenzen

- **Brücken:** swissBUILDINGS3D liefert nur die Hülle (Dach + Wände), kein Fachwerk, keine
  Pfeiler. Darum `mode: hero` — die Hülle ist Massstab und Achsverlauf für das handmodellierte Asset.
- **Objekttyp:** Ob ein Objekt im CityGML als `Building` oder `Bridge` vorliegt, und wie das
  Attribut für den Typ heisst, beim ersten `--inspect` nachsehen statt annehmen.
  Befund Kachel 1049-33 (Jahrgang 2024, geprüft 2026-10-10): alle 1164 Top-Level-Objekte sind
  `Building`, es gibt kein `Bridge`. Der Typ steht im generischen Attribut `OBJEKTART`, die
  Werte sind ohne Umlaute geschrieben (`Bruecke gedeckt`, `Gebaeude Einzelhaus`) — der Viewer
  zeigt dagegen „Brücke gedeckt“; der `typ`-Vergleich toleriert das. Die Dachhöhe steht in `DACH_MAX`.
- **Sammel-Objekte:** Die Holzbrücke ist kein eigenes Top-Level-Objekt, sondern ein
  `BuildingPart` (`ID_62E48E33-707A-4079-8CA2-B966E2A4E3D5`) in einem `Building` mit der
  `gml:id` `ID_`, das zusätzlich ein fremdes Gebäude 690 m weiter enthält. Solche Sammel-Objekte
  ohne eigene Attribute (keine EGID) löst das Skript in ihre Teile auf; der Treffer heisst dann
  `BuildingPart`. Gebäude mit eigener EGID bleiben mitsamt ihren Teilen ein Objekt.
- **Laufzeit:** Ein Parse einer Stadt-Kachel (z. B. 1091-41, 258 MB zip) dauert 20–25 min und ~4.5 GB RAM; jedes `select()` rechnet danach alle Grundrisse neu (~10 min bei zwei Kacheln). Darum alle Landmarks **in einem Aufruf** exportieren (das Skript parst jede Kachel nur einmal pro Lauf), nicht per `--only` einzeln. Auf agent-jobs mit `nohup … python -u`, `systemd-run --user --scope -p MemoryMax=8G` und `--cache` laufen lassen.
- **Hintergrundlauf auf agent-jobs:** `nohup … &` und `systemd-run --scope` sterben still, sobald die ssh-Sitzung endet (Log bleibt bei „parse …“ stehen, 30 min verloren). Als transienter User-Dienst starten: `systemd-run --user --collect --unit=lmexport -p MemoryMax=8G -p MemorySwapMax=0 -p WorkingDirectory=… -p StandardOutput=file:…/export.log -p StandardError=file:…/export.log <python> -u fetch_landmarks.py …`; Ende prüfen mit `systemctl --user is-active lmexport`. Ergebnisse erst nach dem Zurückkopieren und Prüfen löschen. Auf agent-jobs ist `Linger=no`: endet die letzte ssh-Sitzung des Users, stoppt systemd auch diesen Dienst (Befund 2026-12-09, Lauf nach 30 s weg). Darum für die ganze Laufzeit eine ssh-Sitzung offen halten, z. B. lokal `setsid nohup ssh … 'while systemctl --user is-active -q lmexport; do sleep 30; done' &`.
- **Nur neue Landmarks exportieren:** `--only` nimmt genau eine id. Für mehrere neue neben bestehenden eine Lauf-Konfiguration mit nur den neuen Einträgen (gleiches `crs`/`origin`) schreiben und das bestehende `index.json` sowie `landmarks.lock.json` an ihre Plätze im Lauf-Verzeichnis kopieren: das Skript ergänzt beide und lässt die alten Einträge und GLBs unberührt. Richtwert Zürich: Parse 8 min pro Kachel, danach 3 bis 9 min pro Landmark (12 Landmarks, 3 Kacheln: 83 min, 4 GB).
- **Modell kann eine Kiste sein:** Neubauten sind zum Teil nur ein Quader (Kunsthaus-Erweiterung: 33 Dreiecke, vier Wände). Das ist die Quelle, kein Exportfehler.
- **Kirche = mehrere Objekte:** Turm und Schiff können getrennte Top-Level-Objekte sein (St. Peter Zürich: Schiff `OBJEKTART` „Sakrales Gebaeude“, Turm eigenes Building „Sakraler Turm“ mit eigener EGID). Ein Punkt trifft dann nur eines. Lösung: `select.polygon` um beide Grundrisse (Eckpunkte aus den Bounds des Klärungs-Skripts) plus `egids: [...]`, dazu `expect.min_count`.
- **Dachhöhe:** `roof_max` ist die höchste Geometrie-z, nicht `DACH_MAX` (Landesmuseum: Geometrie 456.2, `DACH_MAX` 432.6, Hauptbahnhof 433.8 gegenüber 425.65).
- **Lock-Datei:** `landmarks.lock.json → output` steht relativ zum `--out`-Aufruf; bei Export in ein anderes Verzeichnis den Pfad nachziehen.
- **Hohe Treffer prüfen:** Ein auffällig hoher Wert (Fraumünster 80 m) ist oft ein Turm/Helm als `BuildingPart` im selben Gebäude (hier: Teil mit 14 m² Grundriss, z bis 484.8) und kein verschmolzener Nachbar. Vor dem Anpassen die Teile mit Grundfläche und z-Bereich auflisten (Einmal-Skript, liest dieselben Parser-Funktionen).
- **Ersetzte OSM-Gebäude (Zürich-PoC):** Nach jedem Export `poc/webgpu-zuerich/tools/landmark-replaces.mjs` laufen lassen (Aufruf im Dateikopf, braucht `draco3dgltf` in einem Ordner ausserhalb des Repos). Es schreibt `assets/landmarks/replaces.json`: welche OSM-Gebäude aus `data/world.json` ein Modell ersetzt, gewählt nach Grundriss-Überlappung. Ohne Eintrag steht das Gebäude doppelt.
- **Doppelte Dreiecke:** Im Export steht jedes Dreieck zweimal (gleiche Orientierung, Befund Zürich 2026-12-09); die Dreieckszahl der Ausgabe ist also das Doppelte der sichtbaren Flächen. Harmlos, aber beim Zählen beachten.
- **Wände reichen unter das Gelände:** Die Modelle gehen bis zum tiefsten Keller (Zürich: 2 bis 15 m unter swissALTI3D). Die Unterkante ist darum kein Mass für die Höhenlage; `roof_max` gegen das Gelände prüfen.
- **Keine Texturen:** Modelle sind untexturiert; Materialien setzt das Spiel.
- **Normalen:** CityGML garantiert keine konsistente Orientierung. Bei Löchern im Mesh im Spiel
  `side: THREE.DoubleSide` setzen und melden.
- **Lizenz:** freie Nutzung mit Quellenangabe. `CREDITS.md`-Eintrag nie entfernen.

## Selbstverbesserung

Wenn du auf Blocker stösst, finde eine Lösung und halte sie in dieser Datei fest, damit der
nächste Lauf sie nicht neu herleiten muss. Davon ausgenommen und nie zu lockern: „niemals
Koordinaten raten oder aus dem Gedächtnis einsetzen“ und „`expect` nicht anpassen, bis es passt“.
