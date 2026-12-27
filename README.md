# Rhyflitzer – Map Madness

An open-world arcade racing game for the browser, in the spirit of Midtown Madness 1. Race through real towns built from open geodata, starting at home on the Hochrhein: Bad Säckingen, Stein, Sisseln and Sisslerfeld, with the Rhine and the old wooden bridge right in the middle.

Later: pick any region on a map, and the game builds it into a world you can race.

Dedicated to my daughter.

**Play it in the browser: [rhyflitzer.ch](https://rhyflitzer.ch)**

## Screenshots and videos

**Plattform Sisslerfeld**

<p>
  <a href="docs/gallery/plattform-luftbild-3840.jpg"><img src="docs/gallery/plattform-luftbild-1920.jpg" width="32%" alt="Plattform Sisslerfeld from above"></a>
  <a href="docs/gallery/plattform-auto-3840.jpg"><img src="docs/gallery/plattform-auto-1920.jpg" width="32%" alt="Postauto in front of the Plattform Sisslerfeld"></a>
  <a href="docs/gallery/plattform-aussicht-3840.jpg"><img src="docs/gallery/plattform-aussicht-1920.jpg" width="32%" alt="View from the Plattform Sisslerfeld"></a>
</p>

**More screenshots** (curated list: [`docs/gallery/shots.json`](docs/gallery/shots.json), click a thumbnail for the 3840x2160 image)

<!-- shots:start -->
<p>
  <a href="docs/gallery/plattform-auto-3840.jpg"><img src="docs/gallery/plattform-auto-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Plattform Sisslerfeld with the Postauto"></a>
  <a href="docs/gallery/plattform-dsm-3840.jpg"><img src="docs/gallery/plattform-dsm-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Plattform Sisslerfeld, the DSM chimney behind"></a>
  <a href="docs/gallery/plattform-luftbild-3840.jpg"><img src="docs/gallery/plattform-luftbild-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Plattform Sisslerfeld from above"></a>
  <a href="docs/gallery/plattform-aussicht-3840.jpg"><img src="docs/gallery/plattform-aussicht-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: View from the Plattform Sisslerfeld to DSM"></a>
  <a href="docs/gallery/plattform-nah-3840.jpg"><img src="docs/gallery/plattform-nah-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Plattform Sisslerfeld up close"></a>
  <a href="docs/gallery/plattform-treppe-3840.jpg"><img src="docs/gallery/plattform-treppe-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Plattform Sisslerfeld, stair and deck"></a>
  <a href="docs/gallery/plattform-kombi-3840.jpg"><img src="docs/gallery/plattform-kombi-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Plattform Sisslerfeld with the estate"></a>
  <a href="docs/gallery/felder-luftbild-3840.jpg"><img src="docs/gallery/felder-luftbild-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: The fields of the Sisslerfeld from the air"></a>
  <a href="docs/gallery/maehdrescher-feld-3840.jpg"><img src="docs/gallery/maehdrescher-feld-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Combine harvester in a field by the Plattform"></a>
  <a href="docs/gallery/holzbruecke-aussen-3840.jpg"><img src="docs/gallery/holzbruecke-aussen-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Holzbrücke Bad Säckingen across the Rhine"></a>
  <a href="docs/gallery/holzbruecke-nah-3840.jpg"><img src="docs/gallery/holzbruecke-nah-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Holzbrücke, close, along its length"></a>
  <a href="docs/gallery/dsm-sisseln-3840.jpg"><img src="docs/gallery/dsm-sisseln-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: DSM Sisseln and its chimney"></a>
  <a href="docs/gallery/dsm-wasserturm-3840.jpg"><img src="docs/gallery/dsm-wasserturm-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: DSM water tower"></a>
  <a href="docs/gallery/helikopter-rhein-3840.jpg"><img src="docs/gallery/helikopter-rhein-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Helicopter over the Rhine at the Holzbrücke"></a>
  <a href="docs/gallery/dampflok-sisseln-3840.jpg"><img src="docs/gallery/dampflok-sisseln-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Steam loco on the tracks at Bahnhof Sisseln"></a>
  <a href="docs/gallery/dorfstrasse-hausnummern-3840.jpg"><img src="docs/gallery/dorfstrasse-hausnummern-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: Hinterdorfstrasse Sisseln with house-number plates"></a>
  <a href="docs/gallery/smile-kreisel-3840.jpg"><img src="docs/gallery/smile-kreisel-1920.jpg" width="32%" alt="Rhyflitzer – Map Madness: The Smile roundabout"></a>
</p>
<!-- shots:end -->

Regenerate all images (JPG, 1920x1080 and 3840x2160, into `docs/gallery/`) with one command. It drives the real game, hides the HUD, the footer and the debug panel, and waits until the camera has arrived and the world is loaded:

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python scripts/shots.py
```

Retake single motifs (the GPU browser is unstable; a failed motif is reported with the exact retake command): `python scripts/shots.py --only dsm-sisseln holzbruecke-aussen`. List the motifs with `--list`. After a run, `python scripts/shots.py --readme` rewrites the thumbnails above from `shots.json`. `PW_CDP_ENDPOINT` must point to a GPU browser; without one the script exits. The same list is the shot list for the video takes. Needs Playwright (`pip install playwright`).

**Player worlds: Dornach.** Taken in a world built with the region editor, by hand and with the HUD on, so they are not part of `shots.json`:

<p>
  <a href="docs/gallery/community/dornach-hochwald-auto.jpg"><img src="docs/gallery/community/dornach-hochwald-auto.jpg" width="32%" alt="Rhyflitzer – Map Madness: Dornach, the car on a wooded ridge towards Hochwald"></a>
  <a href="docs/gallery/community/dornach-aussicht-aesch.jpg"><img src="docs/gallery/community/dornach-aussicht-aesch.jpg" width="32%" alt="Rhyflitzer – Map Madness: Dornach, the view down to Aesch BL and Dornach"></a>
  <a href="docs/gallery/community/dornach-hochwald-tal.jpg"><img src="docs/gallery/community/dornach-hochwald-tal.jpg" width="32%" alt="Rhyflitzer – Map Madness: Dornach, forested hills and the valley towards Hochwald"></a>
  <a href="docs/gallery/community/dornach-feldweg.jpg"><img src="docs/gallery/community/dornach-feldweg.jpg" width="32%" alt="Rhyflitzer – Map Madness: Dornach, a field track over the hill at dusk"></a>
  <a href="docs/gallery/community/dornach-abendsonne.jpg"><img src="docs/gallery/community/dornach-abendsonne.jpg" width="32%" alt="Rhyflitzer – Map Madness: Dornach, the evening sun over the meadows"></a>
</p>

**Videos:** [YouTube playlist „Rhyflitzer – Map Madness"](https://www.youtube.com/playlist?list=PLZK1QeqP1C2E)

## Status

Early prototype.

- `index.html`: playable three.js prototype (buildless; markup in `index.html`, game code in `game.js` and the root ES modules). Hochrhein layout (Sisseln, Sisslerfeld, Stein, Bad Säckingen) from OpenStreetMap when `data/world_hochrhein.json` exists (built by `pipeline/osm.py`), hand-traced fallback otherwise; checkpoint race, two graphic styles (T), synthesized sound. Serve it over HTTP (`python -m http.server`) and open it in a browser.
- A second region, **Ehrendingen** AG (with the Wanderweg and Im Böndlern), is chosen on the start screen or with `?region=ehrendingen`; the Hochrhein stays the default. See [docs/11](docs/11-pipeline-osm.md).
- `pipeline/terrain.py`: pipeline step 1, measured terrain from swisstopo and LGL. See [docs/08](docs/08-pipeline-terrain.md).
- `pipeline/osm.py`: pipeline step 2, OSM world (roads, Rhine, bridges, buildings, landmarks, markings) as one JSON file the prototype loads automatically. See [docs/11](docs/11-pipeline-osm.md).

## Idea in short

- **Arcade, not simulation**: lots of grip, big jumps, forgiving crashes
- **Real places**: buildings, roads and terrain from OpenStreetMap, swisstopo and LGL Baden-Württemberg, plus hand-built landmarks
- **Forbidden shortcuts**: the pedestrian-only Holzbrücke is fair game
- **Two graphic styles**, switchable: chunky MM1 retro and a soft, atmospheric low-poly look
- **Modes** from MM1: Checkpoint, Blitz, Circuit, Cruise
- **Region editor** (`editor/`): drag a frame on a swisstopo map of Switzerland, get a playable world — see `docs/04-region-editor.md`

## Tech

three.js, vanilla JS, buildless. Rapier (WASM) for vehicle physics. A separate data pipeline turns geodata into game tiles. Self-hosted.

## Docs

| Document | Content |
|---|---|
| [Status and next steps](docs/10-status-and-next-steps.md) | **Start here:** decisions, prototype internals, known issues, next steps |
| [Background](docs/00-background-midtown-madness.md) | Midtown Madness, fan-made European cities, why this project exists |
| [Concept](docs/01-concept.md) | Pillars, modes, graphic styles, starting region, hero assets |
| [Data sources](docs/02-data-sources.md) | OSM, swisstopo, LGL; what each provides; licenses |
| [FAQ](https://rhyflitzer.ch/faq/) | Frequently asked questions: playing, the world's data, the project, press and schools |
| [Technical architecture](docs/03-tech-architecture.md) | Stack, hard parts, performance, large worlds, terrain LOD |
| [Region editor](docs/04-region-editor.md) | Player-picked regions, pipeline design, limits |
| [Glossary](docs/05-glossary.md) | Graphics and geodata terms explained |
| [Project glossary](docs/12-project-glossary.md) | Our own names: places and landmarks, game features, world data, workflow |
| [Data sources by country](docs/13-data-sources-by-country.md) | Every data source, grouped by country, and how the game uses it |
| [Photo capture](docs/06-photo-capture.md) | Photogrammetry, GoPro street capture, texture source licences |
| [Brands and permissions](docs/07-brands-and-permissions.md) | Logos, trademarks, who to ask, permission tracker |
| [Pipeline: terrain](docs/08-pipeline-terrain.md) | swissALTI3D + LGL DGM1 → `.mmh` heightmap |
| [Design workflow](docs/09-design-workflow.md) | Claude Design ↔ CLI round trip, tokens, rules, checklist |
| [Pipeline: OSM world](docs/11-pipeline-osm.md) | Geofabrik extract + osmium → `world_hochrhein.json` (roads, water, buildings, anchors) |
| [UI mockups](design/mockups/README.md) | Claude Design artboards: title, setup, car select, HUD, results, style sheet |
| [Ideas](ideas.md) | Loose ideas, not yet planned |

## Datenschutz / Privacy

Das Spiel und der Region-Editor (`editor/`) zählen Besuche mit **Umami**, selbst gehostet auf einem Server in **Deutschland** (`stats.freaxnx01.ch`). Es werden keine Cookies gesetzt und keine personenbezogenen Daten gespeichert. Im **Spiel** werden gezählt: das gewählte Fahrzeug und dessen Wechsel, der gestartete Spielmodus und sein Ende (Zeit auf 5 Sekunden gerundet), die Fortbewegung (Auto, zu Fuss, Helikopter, Dampflok, Hideout, Gebäude), welche Hübel-Ringe und -Räume Du besuchst (je einmal pro Seitenaufruf, nie eine Position), Sprungziele (ein Ziel, das eine Strasse mit Hausnummer ist, zählt nur als „Adresse“), die Sprache, bei einer im Editor erstellten Welt die Namen ihrer Gemeinden (nie die Welt-ID) sowie Region, Gerätetyp und Herkunftsseite (Referrer, Kampagnen-Tags `utm_*`). Im **Editor**: die Namen der Gemeinden des Rahmens, seine Grösse und die Lage seines Mittelpunkts auf etwa 5 km gerundet, nie die genauen Koordinaten und nie die Welt-ID. Weder im Spiel noch im Editor wird die Adresszeile mit Abfrageteil (`?world=`, `?bbox=`) übermittelt. Die IP-Adresse wird nicht gespeichert, sondern nur kurzzeitig für die Bestimmung von Land und Region verwendet. Browser mit „Do Not Track“ werden nicht gezählt. Wird das Skript blockiert, läuft alles unverändert weiter.

The game and the region editor (`editor/`) count visits with **Umami**, self-hosted on a server in **Germany** (`stats.freaxnx01.ch`). No cookies are set and no personal data is stored. In the **game** it counts: the chosen vehicle and changes of it, the started game mode and its end (time rounded to 5 seconds), how you get around (car, on foot, helicopter, steam loco, hideout, building), which Hübel rings and rooms you visit (each once per page load, never a position), jump targets (a destination that is a street address with a house number is counted only as „address“), the language, for a world built in the editor the names of its Gemeinden (never the world id), plus region, device type and referrer (campaign tags `utm_*`). In the **editor**: the names of the frame's Gemeinden, its size and the position of its centre rounded to about 5 km, never the exact coordinates and never the world id. Neither the game nor the editor sends the address with its query part (`?world=`, `?bbox=`). The IP address is not stored, only used briefly to determine country and region. Browsers with „Do Not Track“ are not counted. If the script is blocked, everything runs unchanged.

**Mein Haus (#1340).** Die Farben, die Du im Editor für Dein eigenes Haus wählst (Fassade, Fensterläden, Fensterrahmen, Garagentor), stehen nur im Link (`my=`) und in der Erinnerung Deines Geräts (`localStorage mm.my.<Welt-ID>`) — sie gehen nie an den Bauservice und nie an Umami. Das Foto für die Pipette wird nur lokal in ein Canvas gezeichnet und nie hochgeladen oder gespeichert.

**My house (#1340).** The colours you pick in the editor for your own house (facade, shutters, window frames, garage door) live only in the link (`my=`) and in this device's memory (`localStorage mm.my.<world id>`) — they never reach the build service and never Umami. The photo for the eyedropper is drawn into a canvas locally and is never uploaded or stored.

## License

- **Code**: [MIT](LICENSE.md)
- **Geodata** keeps its own license and requires attribution:
  - © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/)
  - © swisstopo
  - Datenquelle: LGL, www.lgl-bw.de, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0)
- **Hand-made assets** (models, textures, sounds): license to be decided once the first ones exist
- **Third-party 3D models** keep their own license, are credited here and in the game, and live under `assets/models/`:
  - „Eiffel Tower" ([skfb.ly/AIU9](https://skfb.ly/AIU9)) by Johnson Martin, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); converted to metal/rough and compressed (meshopt), materials replaced in-game (see `assets/models/eiffel_tower.LICENSE.txt`)
  - „Atomium" ([3D Warehouse](https://3dwarehouse.sketchup.com/model/68a2be51efafd7a5b3132afb1c62c517/Atomium)) by Sebastian S. (SketchUp 3D Warehouse, 2013); the surrounding terrain patch is removed from the file, otherwise unchanged (see `assets/models/atomium.LICENSE.txt`)
  - „177_ Manneken Pis In Brussels, Belgium" ([Sketchfab](https://sketchfab.com/3d-models/177--manneken-pis-in-brussels-belgium-fd4be588ea3d4a0fa349ae393a4f3b9f)) by RascalFR, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); joined into one mesh, simplified to 18k triangles, rescaled to the bronze's real 0.61 m and given our own bronze material, in the Atomium room's fountain corner (see `assets/models/manneken_pis.LICENSE.md`)
  - „RMS Titanic" ([Sketchfab](https://sketchfab.com/3d-models/rms-titanic-f0a6aa63294f45a2bf330c28502b2b67)) by Union, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); decimated and compressed (meshopt), otherwise unchanged (see `assets/models/titanic.LICENSE.txt`)
  - „Enterprise D 2 8 Simple Bake Export" ([Sketchfab](https://sketchfab.com/3d-models/enterprise-d-2-8-simple-bake-export-02aeda1aaafd4a3591892ed5a2aeac33)) by HaughtyGrayAlien, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); scaled to life size, decimated, textures converted to WebP and compressed (meshopt), otherwise unchanged (see `assets/models/enterprise_d.LICENSE.txt`)
  - „Deep Space Nine - Star Trek" ([Sketchfab](https://sketchfab.com/3d-models/deep-space-nine-star-trek-3e1743fc00be4d83848c7d890b8a5988)) by rossrobotics, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); decimated, scaled to 50 % (726 m across), one plain hull material, compressed (meshopt) — in `assets/models/ds9.glb` together with the Defiant below (see `assets/models/ds9.LICENSE.md`)
  - „U.S.S. Defiant" ([Sketchfab](https://sketchfab.com/3d-models/uss-defiant-8e875133c49240699d3b19de324826cf)) by Feltman_Langer, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); decimated, scaled to the same 50 % (85.4 m long), docked at the station's outer docking ring, lamps and windows lit (see `assets/models/ds9.LICENSE.md`)
  - „2020 Mazda 3 Hatchback" ([skfb.ly/pAOpM](https://skfb.ly/pAOpM)) by OUTPISTON, [CC BY-NC-SA 4.0](http://creativecommons.org/licenses/by-nc-sa/4.0/); simplified, repainted and without the badges, in the game as the **Hatchback** car (`assets/hatchback.glb`, see `assets/hatchback.LICENSE.md`). The modified model file stays under CC BY-NC-SA 4.0, and because of it **the game must stay non-commercial** (no paid release, no paid downloads).
  - „Mr Bean Car FBX" ([Sketchfab](https://sketchfab.com/3d-models/mr-bean-car-fbx-428dfc665ab4473fa1cdc42e498e64b2)) by Sxi.Sai, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to 3.05 m, recoloured to Citron Green, the boot sticker removed, textures shrunk, in the game as the **Little Classic** car (`assets/mini.glb`, see `assets/mini.LICENSE.md`)
  - „Mercedes+CITARO+II+RATP" ([Sketchfab](https://sketchfab.com/3d-models/mercedescitaroiiratp-93010eea7663482e8f1ca17168af6d8a)) by moussasy.sy715, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); repainted to a yellow Swiss regional bus look, logos, stickers and lettering removed, wheels simplified, in the game as the **Regional Bus** (`assets/bus.glb`, see `assets/bus.LICENSE.md`)
  - „Ford Model T Downloadable" ([Sketchfab](https://sketchfab.com/3d-models/ford-model-t-downloadable-8cb1c1243c394144837a15f4722a2867)) by Libau Media (robinmikart), [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.54 m wheelbase, new plain materials, a tail lamp added, in the game as the **Tin Lizzie** car (`assets/modelt.glb`, see `assets/modelt.LICENSE.md`)
  - „Citroen 2cv" ([Sketchfab](https://sketchfab.com/3d-models/citroen-2cv-6da92f7b78414f5a89bccabdb7830a93)) by 3DDomino, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.40 m wheelbase, the grille badge and the single wing mirror removed, simplified to 31k triangles, new plain materials, in the game as the **Tin Snail** car (`assets/duck.glb`, see `assets/duck.LICENSE.md`)
  - „2013 Hyundai - i20 WRC" ([3D Warehouse](https://3dwarehouse.sketchup.com/model/4082138f-6179-4762-ba76-d2910a315f27)) by D3NK, [3D Warehouse General Model License](https://3dwarehouse.sketchup.com/tos/); rescaled to the real 2.57 m wheelbase, simplified, emblems removed, painted in our own rally livery, in the game as the **Rhy Rally** car (`assets/rally.glb`, see `assets/rally.LICENSE.md`)
  - „VW Beetle Florida v2" ([Sketchfab](https://sketchfab.com/3d-models/vw-beetle-florida-v2-aa3c40db85234d1c9b261c5734ea99a9)) by Libau Media (robinmikart), [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.40 m wheelbase, new plain materials, the front wheels turned straight, the open door closed, the licence plate and a timeslip sticker blanked, in the game as the **Ladybug** car (`assets/beetle.glb`, see `assets/beetle.LICENSE.md`)
  - „1998 Volkswagen New Beetle" ([Sketchfab](https://sketchfab.com/3d-models/1998-volkswagen-new-beetle-81d1dbbf18e841a184c51f028e652879)) by ddiaz-design, [CC BY-NC-SA 4.0](http://creativecommons.org/licenses/by-nc-sa/4.0/); rescaled to the real 2.51 m wheelbase, simplified, new plain materials with a paintable body, the emblems and brake calipers removed, in the game as the **Rhy Bubble** car (`assets/newbeetle.glb`, see `assets/newbeetle.LICENSE.md`). The modified model file stays under CC BY-NC-SA 4.0.
  - „Batmobile-The Dark Knight Tumbler" ([Sketchfab](https://sketchfab.com/3d-models/batmobile-the-dark-knight-tumbler-7ae346a9724a40faa467a3107dfb09e9)) by Gravity Jack, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the film car's 4.57 m length, wheels split into their own nodes, plain glass and lamp materials, textures compressed, in the game as the **Rhy Tumbler** car without any logo (`assets/tumbler.glb`, see `assets/tumbler.LICENSE.md`)
  - „2012 BMW 1M" ([Sketchfab](https://sketchfab.com/3d-models/2012-bmw-1m-b011893b8f8049568610be2abb3ecf8e)) by OUTPISTON, [CC BY-NC-SA 4.0](http://creativecommons.org/licenses/by-nc-sa/4.0/); rescaled to the real 2.66 m wheelbase, new plain materials with a paintable body, the badges removed, in the game as the **Rhy Coupé** car (`assets/coupe.glb`, see `assets/coupe.LICENSE.md`). The modified model file stays under CC BY-NC-SA 4.0.
  - „Free Bugatti Chiron" ([Sketchfab](https://sketchfab.com/3d-models/free-bugatti-chiron-374890e62c5a44e9a739ca638b6e0a18)) by ALIEEEN, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.711 m wheelbase, simplified, new plain materials with a paintable body, the badge removed, in the game as the **Rhy Hyper** car (`assets/hyper.glb`, see `assets/hyper.LICENSE.md`).
  - „McLaren P1" ([Sketchfab](https://sketchfab.com/3d-models/mclaren-p1-e791b5aee5c6497c83994f4e5f1db84b)) by hartwelkisaka, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.67 m wheelbase, simplified, new plain materials with a paintable body, the number plate removed, wheels split into their own nodes, in the game as the **Rhy Papaya** car (`assets/mclaren.glb`, see `assets/mclaren.LICENSE.md`).
  - „1989 Lamborghini Countach" ([Sketchfab](https://sketchfab.com/3d-models/1989-lamborghini-countach-525b7214f99247758f6532e4e8f79605)) by SINNIK, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.5 m wheelbase, simplified, new plain materials with a paintable body, the badge and lettering removed, the aerial cut away, wheels split into their own nodes, in the game as the **Rhy Wedge** car (`assets/wedge.glb`, see `assets/wedge.LICENSE.md`).
  - „Chevrolet Caprice Classic Sedan" ([Sketchfab](https://sketchfab.com/3d-models/chevrolet-caprice-classic-sedan-96200ce146014b858e2b284c123bbe42)) by popit228fm, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.946 m wheelbase, new plain materials and our own flame livery, a push bar and tail lamps added, the badges and the number plate removed, wheels split into their own nodes, in the game as the **Rhy Bulldog** car (`assets/bulldog.glb`, see `assets/bulldog.LICENSE.md`).
  - „Reliant-regal-supervan" ([Sketchfab](https://sketchfab.com/3d-models/reliant-regal-supervan-6c868a7d53d04f04a6319ec016a05c10)) by 3DDomino, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to a 2.17 m wheelbase, simplified, new plain materials with a paintable body, the badge removed, the wheels in their own nodes (the front wheel as two halves), in the game as the **Rhy Wobbler** car (`assets/wobbler.glb`, see `assets/wobbler.LICENSE.md`).
  - „Magirus D serie mixer truck" ([Sketchfab](https://sketchfab.com/3d-models/magirus-d-serie-mixer-truck-2816fbf6ca4d489592282b77dbf1c28e)) by Randonavt, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to 1.07 m tyres, simplified, plain materials beside the cab and drum livery, the number plates removed, six wheels and the drum in their own nodes, in the game as the **Rhy Mixer** truck (`assets/mixer.glb`, see `assets/mixer.LICENSE.md`).
  - „XYZ School - NY marathon - Coca-Cola truck" ([Sketchfab](https://sketchfab.com/3d-models/xyz-school-ny-marathon-coca-cola-truck-ec3b1538e99848a39153c8533a5658ff)) by leslava, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); taken out of its diorama, levelled, the bent trailer straightened, fairy lights and tail lamps added, the ten wheels in their own nodes; the model carries no brand, logo or lettering, and neither does the game. In the game as the **Rhy Fizz** truck (`assets/fizz.glb`, see `assets/fizz.LICENSE.md`).
  - „Harvester Near Completion" ([Sketchfab](https://sketchfab.com/3d-models/harvester-near-completion-cc4bf1104f2840ddad4b3aaa68fc3f74)) by webbsketches, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to 1.8 m front tyres, simplified, plain materials with a paintable body (the textures and a small emblem on them removed), the wheels and the reel in their own nodes, in the game as the **Rhy Harvester** combine (`assets/harvester.glb`, see `assets/harvester.LICENSE.md`).
  - „KITT - Knight Rider" ([Sketchfab](https://sketchfab.com/3d-models/kitt-knight-rider-60443abd88ef4cb7ab1df9ac5f622a36)) by thenerdybirdy, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to a 2.565 m wheelbase, plain materials in the interior, the number plate painted out of the texture, the lamps split off by their texture colour, the scanner light rebuilt as eight segments that sweep, the wheels in their own nodes, in the game as the **Rhy Knight** car (`assets/knight.glb`, see `assets/knight.LICENSE.md`).
  - „Low Poly Fire Truck" ([Sketchfab](https://sketchfab.com/3d-models/low-poly-fire-truck-688b7c17a0e54a05b0b2d51a8aee061b)) by jg-3d, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); turned and re-centred, new plain materials, the blank front number plate removed, the blue lights split to flash in turn, the wheels in their own nodes, in the game as the **Rhy Blaze** fire engine (`assets/blaze.glb`, see `assets/blaze.LICENSE.md`).
  - „2009 Skoda Octavia Combi" ([Sketchfab](https://sketchfab.com/3d-models/2009-skoda-octavia-combi-9b9f212d14b34d44bebf9fbb22afa54a)) by tonielpro520, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to a 2.578 m wheelbase, simplified, plain materials with a paintable body, the badges removed. In the game: the Rhy Estate.
  - „Aston Martin DB5" ([Sketchfab](https://sketchfab.com/3d-models/aston-martin-db5-bf1fe23e1578417ab11db67dc89fbe32)) by AngryBearr, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to a 2.54 m wheelbase, simplified, plain materials with a paintable body, the badges, lettering and number plates removed. In the game: the Rhy Tourer (`assets/tourer.glb`, see `assets/tourer.LICENSE.md`).
  - „1965 Ford Mustang Convertible" ([Sketchfab](https://sketchfab.com/3d-models/1965-ford-mustang-convertible-05f2a294087541ab82f681136d134344)) by kristian123, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to a 2.69 m wheelbase, simplified, plain materials with a paintable body, the badges and lettering removed (the number plates become blank panels), the folded soft-top removed so the roof stays down, wheels split into their own nodes, in the game as the **Rhy Pony** car (`assets/pony.glb`, see `assets/pony.LICENSE.md`).
  - „DeLorean DMC 12 (Animated)" ([Sketchfab](https://sketchfab.com/3d-models/delorean-dmc-12-animated-e90955c1dce945dfbcac09886b9f310e)) by JEX-D, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.41 m wheelbase, new plain materials (the body in the game's brushed steel), the number plate and the lettering removed, the gull-wing doors and the wheels in their own nodes, in the game as the **Rhy Gullwing** car (`assets/delorean.glb`, see `assets/delorean.LICENSE.md`).
  - „MAN TGX 2010 V8 – High-Detail Semi-Truck" ([Sketchfab](https://sketchfab.com/3d-models/man-tgx-2010-v8-high-detail-semi-truck-34ce748d9a4b4de7b035cfe5cb97f5d1)) by DevPoly3D, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); only the cab and wheels used, rescaled to 1.07 m tyres, simplified, plain materials, the badges and lettering removed, a chassis with a third axle, the tank, fittings and a drawbar tank trailer added, the wheels in their own nodes. In the game: the Rhy Tanker (`assets/tanker.glb`, see `assets/tanker.LICENSE.md`).
  - „2006 Subaru Impreza WRX STI" ([Sketchfab](https://sketchfab.com/3d-models/2006-subaru-impreza-wrx-sti-d2a7a11fec074476a797fec81ac4b0e8)) by iammoney45, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to a 2.525 m wheelbase, plain materials in blue with gold rims, dark opaque glass, the rear wing and the bonnet scoop rebuilt, the wheels in their own nodes, no badge or lettering, in the game as the **Rhy Boxer** car (`assets/boxer.glb`, see `assets/boxer.LICENSE.md`).
  - „1962 Jaguar XKE Coupe" ([Sketchfab](https://sketchfab.com/3d-models/1962-jaguar-xke-coupe-2cd3e69ac2244bb8a32199e394bc5f7b)) by tonielpro520, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to a 2.438 m wheelbase, simplified, plain materials with a paintable body, the tailgate lettering and the grille badge removed, the whitewall tyres made plain black, the wheels split per triangle into their own nodes, in the game as the **Rhy Cat** car (`assets/etype.glb`, see `assets/etype.LICENSE.md`).
  - „Ford Model A downloadable" ([Sketchfab](https://sketchfab.com/3d-models/ford-model-a-downloadable-a47c505c928c4706b32231ac4c8f802a)) by Libau Media (robinmikart), [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); rescaled to the real 2.629 m wheelbase, the sedan roof cut off to an open roadster with a rear deck and a folded top added, new plain materials with a paintable body, the Ford oval and the number plate removed, in the game as the **Rhy Rumble** car (`assets/rumble.glb`, see `assets/rumble.LICENSE.md`).
  - „Hunter" ([Sketchfab](https://sketchfab.com/3d-models/hunter-0bdd0fc7a68e4d0b8306f4ddb2846a26)) by manilov.ap, [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/); turned into the game's frame and scaled to 14 m, the missiles and drop tanks removed, simplified to 12k triangles, repainted into one atlas in a Swiss Air Force look (camouflage above, red below with the white cross, Swiss roundels) with the Swedish markings and all lettering gone, the gear in its own nodes, in the game as the **Hunter** jet (`assets/hunter.glb`, see `assets/hunter.LICENSE.md`)
  - „Dassault Mirage IIIE — 538 / 3-QH" ([Sketchfab](https://sketchfab.com/3d-models/f3f1df902ae94101983774a288a7eaa1)) by mgg8, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); turned into the game's frame, simplified, repainted in a Swiss Air Force look (green and grey camouflage, white-cross roundels) with the French markings and all lettering gone, small canards added, the gear in its own nodes, in the game as the **Mirage III S** jet (`assets/mirage.glb`, see `assets/mirage.LICENSE.md`)

Not affiliated with Microsoft, Angel Studios or Rockstar Games. Midtown Madness is a trademark of its respective owner.
