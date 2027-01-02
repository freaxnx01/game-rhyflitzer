# Changelog

All notable changes to this project are documented here, following
[Keep a Changelog](https://keepachangelog.com) and
[Semantic Versioning](https://semver.org).

Every entry carries the date and time it went live, in Swiss local time (Europe/Zurich).
New entries are written in German with an indented `- en:` line for the English text; older
entries written before this rule show unchanged in both languages. The Zürich PoC has its own
changelog: [`poc/webgpu-zuerich/CHANGELOG.md`](poc/webgpu-zuerich/CHANGELOG.md).

## [Unreleased]
### Added

- `2026-12-29 16:33` Im Debug-Fenster (<kbd>F3</kbd>) gibt es einen Block **Meldedienst**: Adresse und **Token** des Meldedienstes lassen sich dort eintragen, ohne Konsole, also auch am Tablet. Eine Statuszeile zeigt, ob der Dienst **verbunden** ist, und gemeldet wird sofort, ohne Neuladen.
  - en: The debug panel (<kbd>F3</kbd>) has a new **Report service** block: enter the service address and **token** there, no console needed, so it works on a tablet too. A status line shows whether the service is **connected**, and reporting starts at once, without a reload.
- `2026-12-28 10:14` Videos gibt es jetzt auch **mit allen Anzeigen**: <kbd>Ctrl</kbd>+<kbd>§</kbd> nimmt das Bild so auf, wie Du es siehst, mit **Tacho**, Windanzeige, G-Anzeige und **Head-up-Display**. Der Browser fragt zuerst, ob er diesen Tab freigeben darf. <kbd>§</kbd> allein filmt weiterhin nur die Welt.
  - en: Videos now also come **with all displays**: <kbd>Ctrl</kbd>+<kbd>§</kbd> records the picture just as you see it, with **speedometer**, wind, G reading and **head-up display**. The browser first asks whether it may share this tab. <kbd>§</kbd> alone still films only the world.
- `2026-12-27 16:29` Die **Infotafel** von SisselnOS kann jetzt mehr als Text: 16 **Emojis** als LED-Pixelbilder (Herz, Auto, Zug, Fisch …), ein **Pixelbild-Editor** mit ASCII-Import und eigener Seite in der Rotation, und mit der **Laufschrift** läuft der Text einmal quer über beide Tafeln. Alles in der gewählten LED-Farbe, und Tafel zurücksetzen räumt auf.
  - en: The SisselnOS **info board** app now does more than text: 16 **emojis** as LED pixel pictures (heart, car, train, fish …), a **pixel art** editor with ASCII import on its own page in the rotation, and with **scrolling text** the line runs once across both boards. All in the chosen LED colour, and resetting the board clears it all.
- `2026-12-27 12:22` Schneller fliegt hier niemand: die **Mirage III S** mit Deltaflügel und Tarnanstrich. Drück <kbd>J</kbd> und wähl **Mirage III S (startbereit)**. Mit <kbd>N</kbd> fliegt sie schneller als der **Schall**. Dafür landet sie auch am schnellsten, mit hoch erhobener Nase. 3D-Modell „Dassault Mirage IIIE" von mgg8 (Sketchfab), CC0.
  - en: Nothing here flies faster: the **Mirage III S** with her delta wing and camouflage. Press <kbd>J</kbd> and pick **Mirage III S (ready for take-off)**. With <kbd>N</kbd> she flies faster than **sound**. In return she also lands the fastest, with her nose held high. 3D model „Dassault Mirage IIIE" by mgg8 (Sketchfab), CC0.
- `2026-12-26 16:15` Neben der Venom gibt es jetzt einen zweiten Jet der Schweizer Luftwaffe: den **Hunter**. Drück <kbd>J</kbd> und wähl **Hunter (startbereit)**. Er ist schneller als die Venom, rollt flinker und trägt Tarnfarben mit einem grossen **Schweizerkreuz** auf dem roten Bauch. 3D-Modell „Hunter" von manilov.ap (Sketchfab), CC BY 4.0.
  - en: Beside the Venom there is now a second Swiss Air Force jet: the **Hunter**. Press <kbd>J</kbd> and pick **Hunter (ready for take-off)**. She is faster than the Venom, rolls quicker and wears camouflage with a big **Swiss cross** on her red belly. 3D model „Hunter" by manilov.ap (Sketchfab), CC BY 4.0.
- `2026-12-25 12:52` Die **Patrouille** (`?patrol=1`) findet jetzt auch **schwebende Fahrbahnen**.
  - en: The **patrol** (`?patrol=1`) now also finds **floating roads**.
- `2026-12-24 14:44` Im Debug-Fenster gibt es neu einen **Schulmodus**: **Drahtgitter** und **Schwarzweiss** zum Anklicken, **Texturen** aus (dann zeigt die Welt nur noch ihre Farben), die **Koordinaten** des Autos ganz gross über dem Bild, und zwei Regler, mit denen die **Sonne** um das Auto wandert — Schatten inklusive. <kbd>Zurücksetzen</kbd> stellt die Sonne wieder hin, wo sie immer stand.
  - en: The debug panel has a new **School mode**: **wireframe** and **black and white** at the click of a button, **textures** off (the world then shows only its colours), the car's **coordinates** in big letters over the picture, and two sliders that walk the **sun** around the car — shadows and all. <kbd>Reset</kbd> puts the sun back where it always stood.
- `2026-12-24 11:08` Beim **Schulhaus Sisseln** ist der **Pausenplatz** jetzt **asphaltiert**, die **Turnhalle** hat auf der Ostseite vier ganz grosse Fenster, und der **Kindergarten** hat seinen Eingang auf der Strassenseite. Jeder Eingang der Schulhäuser liegt unter einem Vordach.
  - en: At the **Sisseln school** the **school yard** is now **asphalted**, the **gym** has four very large windows on its east side, and the **kindergarten** has its entrance on the street side. Every school entrance sits under a canopy.
- `2026-12-24 09:56` Mit <kbd>←</kbd>/<kbd>→</kbd> (am Handy: **Wischen** nach links/rechts auf dem freien Bild) springst Du im **Intro** eine Szene zurück oder vor; die Rundfahrt läuft danach von dort ganz normal weiter, und an beiden Enden wird gewickelt.
  - en: With <kbd>←</kbd>/<kbd>→</kbd> (on a phone: **swiping** left/right on the free picture) you step one scene back or forward in the **Intro**; the tour then carries on from there as usual, and both ends wrap.
- `2026-12-24 00:10` Auf dem **Rhein** liegt etwas Unerwartetes, das Du nur **im Flug** findest. Mit dem **Venom** musst Du dort mit dem **Haken** einen Fangdraht erwischen, sonst heisst es durchstarten und nochmals anfliegen; mit <kbd>K</kbd> startet der **Katapult**. Die **Cub** landet dort ganz frei.
  - en: Something unexpected lies on the **Rhine**, and you only find it **while flying**. The **Venom** has to catch an arrester wire with its **hook**, otherwise go around and try again; <kbd>K</kbd> fires the **catapult**. The **Cub** can land there freely.
- `2026-12-23 22:37` In den **Einstellungen** wählst Du jetzt die **Jahreszeit**: Automatisch (nach dem Datum), Sommer, Herbst oder Winter. Dein Gerät merkt sich die Wahl; sie gilt nach dem Neuladen.
  - en: **Settings** now let you choose the **season**: Automatic (by date), Summer, Autumn or Winter. Your device remembers the choice; it applies after a reload.
- `2026-12-23 22:36` **Rückenflug**: Lass in der Rolle <kbd>A</kbd> oder <kbd>D</kbd> los, wenn die Super Cub oder die Venom **kopfüber** liegt, und sie bleibt auf dem Rücken. Nochmals halten rollt sie weiter oder zurück.
  - en: **Inverted flight**: let go of <kbd>A</kbd> or <kbd>D</kbd> in a roll while the Super Cub or the Venom is **upside down**, and she stays on her back. Hold a key again to roll on or back.
- `2026-12-23 21:27` Im **Lieferdienst** gehen Bestellungen jetzt auch an **Kirchen** und **Kapellen**, etwa die Kirche Bruder Klaus in Stein oder die Fridolinskapelle in Sisseln.
  - en: In the **delivery job** orders now also go to **churches** and **chapels**, such as the Bruder Klaus church in Stein or the Fridolinskapelle in Sisseln.
- `2026-12-23 21:21` Das **Gemeindehaus** in Sisseln hat jetzt sein **verglastes Obergeschoss** rund um den Neubau und das runde **Wappen** an der Westwand. Dazu: grosse **Westfenster** an der Turnhalle.
  - en: The **municipal building** in Sisseln now has its **glass top storey** all round the new part and the round **coat of arms** on the west wall. Also: big **west windows** on the gym.
- `2026-12-23 18:39` Das **Regionsschild** im Hauptmenü erscheint erst, wenn es gefüllt ist, und blendet dann weich ein, statt beim Laden als leerer Platzhalter zu stehen.
  - en: The main-menu **region plate** only appears once it is filled and then fades in, instead of showing as an empty placeholder while loading.
- `2026-12-23 15:45` Auf dem Handy passt **Herausforderungen** jetzt in seine Kachel, das ☰-Menü im Spiel überlappt nichts mehr (opak, Zeilen laufen nicht mehr ineinander, Navi tritt zur Seite), **Schwarzweiss** ist dort ein Eintrag mit An/Aus, ein Tipp daneben schliesst das Menü, und der Pfeil der **Regionswahl** ist gross und gelb.
  - en: On a phone **Challenges** now fits its tile, the in-game ☰ menu no longer overlaps anything (opaque, rows no longer run into each other, the Navi steps aside), **black and white** is an entry there with on/off, a tap outside closes the menu, and the **region picker** arrow is big and yellow.
- `2026-12-23 13:40` Die Sisseler Schulgebäude haben jetzt **Fenster und Türen** wie in Wirklichkeit: Primarschule und Kindergarten mit senkrechter **Holzverkleidung**, das Schulhaus mit Dachfenstern, das Gemeindehaus mit Glaseingang und Schriftzug.
  - en: The Sisseln school buildings now have **windows and doors** like the real ones: the Primarschule and the kindergarten with vertical **timber cladding**, the school with dormer windows, the municipal building with a glass entrance and lettering.
- `2026-12-23 10:48` Das **Schulhaus**, die **Turnhalle**, der Kindergarten und das Gemeindehaus in Sisseln stehen jetzt in ihrer echten Form und mit ihren echten Farben da; die Turnhalle ist nicht mehr flach.
  - en: The **school**, the **gym**, the kindergarten and the municipal building in Sisseln now stand in their real shape and colours; the gym is no longer flat.
- `2026-12-23 08:07` <kbd>Ctrl</kbd>+<kbd>G</kbd> (am Tablet: im Menü ☰) zeigt die ganze Welt als **Drahtgitter**: Häuser, Boden und Fahrzeuge bestehen aus lauter **Dreiecken**. Nochmals drücken bringt Dir die normale Ansicht zurück.
  - en: <kbd>Ctrl</kbd>+<kbd>G</kbd> (on a tablet: in the ☰ menu) shows the whole world as a **wireframe**: houses, ground and vehicles are all made of **triangles**. Press it again for the normal view.
- `2026-12-23 21:17` Ein **Doppelklick** (am Handy: Doppeltippen) auf das freie Bild des **Intros** startet die Fahrt direkt aus der laufenden Szene: mit deren Fahrzeug an Ort, Stelle und Tempo — dem Coupé, dem Postauto, der Ente samt Jahrgang 1952, der Seilbahn samt Zukunft, dem Super Cub, dem Venom oder dem Helikopter — oder zu Fuss bzw. schwebend dort, wo die Kamera gerade steht. Zurück im Hauptmenü ist das eigene Auto wieder da.
  - en: A **double-click** (on a phone: double-tap) on the free picture of the **Intro** starts the drive right out of the running scene: with that scene's vehicle at its place, heading and speed — the coupé, the Postauto, the Ente with its 1952, the cable car with the future, the Super Cub, the Venom or the helicopter — or on foot (hovering) where the camera happens to stand. Back at the main menu, your own car is back.
- `2026-12-23 05:29` Neu gibt es ein **Lexikon** im Spiel: Es erklärt das grüne **Venom-HUD** Teil für Teil, dazu Starten und Landen, Looping und Rolle, Strömungsabriss, die Instrumente, Nitro und die Spielmodi. Du findest es im **Pausenmenü** und mit <kbd>F1</kbd>.
  - en: The game now has an **encyclopedia**: it explains the green **Venom HUD** part by part, plus take-off and landing, loops and rolls, stalls, the gauges, nitro and the modes. Find it in the **pause menu** and with <kbd>F1</kbd>.
- `2026-12-22 20:19` Das **Hauptmenü** besteht nur noch aus vier Kacheln, so bleibt die **Intro** dahinter sichtbar; Auto, Stil und Musik findest Du in der Pause und in den Einstellungen.
  - en: The **main menu** is now four tiles so the **Intro** behind it stays visible; car, style and music live in the pause menu and Settings.
- `2026-12-22 18:08` Das **Debug-Panel** teilt in der Zeile **Bild** die Bildzeit auf (z. B. 31+18+17 ms): in die Schritte des Spiels, den Zeichenaufruf und den Rest. Ist das Panel höher als der Bildschirm, lässt es sich jetzt **scrollen**, so bleiben die Knöpfe unten erreichbar.
  - en: The **debug panel**'s **frame** line now splits the frame time (e.g. 31+18+17 ms): the game's own steps, the render call and the rest. When the panel is taller than the screen it now **scrolls**, so the buttons at its bottom stay reachable.
- `2026-12-22 19:01` Das **Intro** hat drei neue **Landmark**-Szenen: Die Kamera gleitet ohne Auto um die **Fridolinskapelle** und das Holzhaus **Winkelacker 10**, um den **LANDI-Turm**, den **DSM-Kamin** und den **Wasserturm**, um die **Reformierte Kirche** und die **Holzbrücke** — und **fliegt durch die gedeckte Holzbrücke**.
  - en: The **Intro** has three new **landmark** scenes: the camera glides around the **Fridolinskapelle** and the wood house **Winkelacker 10**, around the **LANDI tower**, the **DSM chimney** and the **water tower**, around the **Reformed church** and the **Holzbrücke** — and **flies through the covered wooden bridge**.
- `2026-12-22 18:04` Das **Intro** zeigt neu auch die **Landschaft** selbst: Drei harte Schnitte zu ruhigen Drohnenblicken — vom Jurakamm mit weiter Sicht übers Fricktal, vom Hügel südlich des Sisslerfelds und aus dem **Wiesental** bei Sisseln — zusammen 15 Sekunden.
  - en: The **Intro** now also shows the **landscape** itself: three hard cuts to calm drone views — from the Jura ridge with a wide view over the Fricktal, from the knoll south of the Sisslerfeld and out of the **meadow valley** by Sisseln — 15 seconds altogether.
- `2026-12-22 17:20` Das **Intro** hat eine neue Szene: Der **Venom** fliegt tief durchs Tal der **Eikerstrasse** von Schupfart nach Eiken und schneidet dabei für 4 Sekunden ins **Cockpit** mit dem grünen **HUD**, das die eigenen Flugwerte des Jets zeigt.
  - en: The **Intro** has a new scene: the **Venom** flies low through the Eikerstrasse valley from Schupfart to Eiken, and cuts to its **cockpit** with the green HUD.
- `2026-12-22 15:06` Rhyflitzer ist auf **Instagram**: [@freax.games](https://www.instagram.com/freax.games/) zeigt Neuigkeiten und **Reels** zu Rhyflitzer und den anderen Spielen. Der Link steht im **Pressebereich** und in der **FAQ**.
  - en: Rhyflitzer is on **Instagram**: [@freax.games](https://www.instagram.com/freax.games/) shows news and **reels** about Rhyflitzer and the other games. The link is in the **press kit** and the **FAQ**.
- `2026-12-22 12:29` Neben beiden **Infotafeln** in Sisseln steht eine graue Box: Mit <kbd>E</kbd> (am Tablet: der Knopf **Computer**) öffnet sich der **SisselnOS**-Desktop mit der App **Infotafel** — drei kurze Zeilen in vier LED-Farben, und **Senden** stellt den Text sofort auf beide Tafeln, bis er mit **Tafel zurücksetzen** oder einem Neuladen wieder verschwindet.
  - en: A grey **box** stands beside both **info boards** in Sisseln: <kbd>E</kbd> (on a tablet: the **Computer** button) opens the **SisselnOS** desktop with its **Infotafel** app — three short lines in four LED colours, and **Send** puts the text onto both boards at once, until **Reset the board** or a reload clears it.
- `2026-12-22 11:59` Am **Handy** fliegst Du jetzt den **Helikopter** (Stick fliegen und drehen, ▲ steigen, ▼ sinken) und fährst die **Dampflok** (▲ Dampf, ▼ bremsen und rückwärts).
  - en: On a phone you can now fly the **helicopter** (stick to fly and turn, ▲ climb, ▼ sink) and drive the **steam loco** (▲ steam, ▼ brake and reverse).
- `2026-12-21 19:23` Im **Debug-Panel** zeigt der neue Knopf **Bodengitter**, wo der Boden unter den Fahrbahnrändern liegt: ein Drahtgitter auf dem Boden im Umkreis von 40 m und an jedem Fahrbahnrand ein farbiger Pfosten (grün bis 10 cm Abstand, gelb bis 30 cm, rot darüber), dazu die Zeile **Fahrbahnrand** mit dem Abstand beim Auto, im Mittel und am höchsten.
  - en: In the **debug panel** the new **Ground grid** button shows where the ground lies under the road edges: a wire lattice on the ground within 40 m and a coloured post at every road edge (green up to 10 cm gap, yellow up to 30 cm, red beyond), plus a **road edge** line with the gap at the car, the mean and the highest.
- `2026-12-21 16:43` Im **Venom-Cockpit** zeigt ein grünes **HUD** die Flugwerte: laufende Bänder für Geschwindigkeit, Höhe (m ü. M.) und Kurs, dazu **g-Kraft**, Steigrate und Gas als grüne Zahlen — und kein Wert steht doppelt. Ausserhalb des Cockpits und in der Super Cub verteilen sich die **Flugwerte** in kleinen Zellen am Bildrand: Kurs und Wind oben mittig, Höhe über Grund und Steigrate links, g-Kraft und Gas rechts.
  - en: In the **Venom cockpit** a green **HUD** shows the flight values: moving tapes for speed, altitude (m above sea level) and heading, plus **g-force**, vertical speed and throttle as green numbers — and no value appears twice. Outside the cockpit, and in the Super Cub, the **flight values** sit in small cells at the screen edges: heading and wind top centre, height over the ground and vertical speed left, g-force and throttle right.

### Changed

- `2026-12-29 19:10` Die **Patrouille** (`?patrol=1`) meldet **Gras über der Strasse** erst ab 15 cm: Die ganz kleinen Stellen von 1 bis 11 cm waren auf keinem Bild zu sehen.
  - en: The **patrol** (`?patrol=1`) reports **grass over the road** only from 15 cm: the tiny spots of 1 to 11 cm showed in none of the pictures.
- `2026-12-29 17:25` Kein **Fahrtwind-Rauschen** und kein **Nitro-Zischen** mehr: Beim Fahren hörst Du nur noch den Motor und das Abrollen der Reifen, auch bei hohem Tempo.
  - en: No more **wind rush** and no **nitro hiss**: while driving you only hear the engine and the tyres rolling, even at high speed.
- `2026-12-29 13:58` **SisselnOS**: Die neue LED-Farbe **Zufällig pro Buchstabe** (das Regenbogenfeld) malt jeden Buchstaben und jeden Punkt des Pixelbilds in einer eigenen Farbe. Im ASCII-Feld steht jetzt gleich ein **Herz**, das **← Übernehmen** ins Pixelbild holt.
  - en: **SisselnOS**: the new LED colour **Random per letter** (the rainbow swatch) paints every letter and every pixel-art dot its own colour. The ASCII field now starts with a **heart**, which **← Apply** copies into the pixel picture.
- `2026-12-29 13:56` Neben dem Motor rauscht es beim Fahren weniger: **Reifen** und **Fahrtwind** sind leiser, die Reifen brummen dumpfer, und der Wind kommt in leichten **Böen** statt als gleichmässiges Zischen.
  - en: Less hiss beside the engine while driving: **tyres** and **wind** are quieter, the tyres rumble lower, and the wind comes in light **gusts** instead of an even hiss.
- `2026-12-28 09:36` **SisselnOS** öffnet sich jetzt **oben rechts** und dunkelt das Bild nicht mehr ab: Die Infotafel bleibt beim Schreiben im Blick, auch die **Laufschrift**. Im ASCII-Feld zeigt ein grau vorgezeichnetes Herz, wie es geht.
  - en: **SisselnOS** now opens in the **top right** corner and no longer dims the picture: the info board stays in view while writing, the **Laufschrift** too. A grey heart in the ASCII field shows how it works.
- `2026-12-24 09:58` **Flüssiger fahren** auf schwachen Tablets: Tacho, Distanz und **Rennuhr** aktualisieren ihre Ziffern jetzt, ohne dass der Browser das ganze **HUD** neu berechnen muss (rund 1,5 ms weniger pro Bild, gedrosselt etwa 5 ms).
  - en: **Smoother driving** on slow tablets: the speedo, the distance and the **race clock** now update their digits without making the browser restyle the whole **HUD** (about 1.5 ms less per frame, about 5 ms when throttled).
- `2026-12-24 10:06` **Leichte Grafik** (Tablets): Was hinter dem Nebel liegt, wird nach dem Laden in kleinen Häppchen **vorab auf die Grafikkarte** geladen. Fährst Du in eine neue Gegend, **ruckelt** es nicht mehr, wenn Häuser und Strassen aus dem Nebel auftauchen.
  - en: **Light graphics** (tablets): what lies past the fog is **uploaded to the graphics card ahead of time** in small bites after loading. Driving into a new area no longer **stutters** when houses and roads come out of the fog.
- `2026-12-24 00:01` Im **Venom-Cockpit** sitzt Du jetzt unter einer durchgehenden, leicht getönten **Glashaube** wie von aussen zu sehen: kein Bügel über dem Kopf, keine Seitenschienen, kein Bogen hinten, nur ein schmaler Rahmen um die Frontscheibe mit dem Reflexvisier. Die Blendhaube sitzt etwas tiefer, so ist mehr **Welt voraus** zu sehen.
  - en: In the **Venom cockpit** you now sit under one continuous, lightly tinted **glass bubble** as seen from outside: no bar over your head, no side rails, no arch behind, only a slim frame round the windscreen with the reflector gunsight. The anti-glare hood sits a little lower, so more of the **world ahead** shows.
- `2026-12-23 23:04` Stürzt das Spiel auf einem **schwachen Gerät** (z. B. einem iPad) ab, obwohl es schon mit Grafik «leicht» lief, schaltet es beim nächsten Öffnen auf eine **sparsame Stufe**: ohne die fernen Häuser, mit weniger Bäumen und näherem Nebel, damit es nicht wieder abstürzt. Erkannt wird jetzt auch ein Absturz **während des Fahrens**. Eine Grafik-Wahl in den Einstellungen beendet die Stufe.
  - en: If the game crashes on a **slow device** (e.g. an iPad) although it already ran with graphics "light", it opens next time in a **spare tier**: without the far houses, with fewer trees and the fog nearer, so it does not crash again. A crash **while driving** is now noticed too. A graphics choice in the settings ends the tier.
- `2026-12-23 22:56` Mit <kbd>R</kbd> zurück auf den Stand kommen die **Flug-Sprüche** gleich wieder, ohne die 45-Sekunden-Sperre: Der nächste Start sagt seinen **Startspruch** sofort.
  - en: Back to the stand with <kbd>R</kbd>, the **flying sayings** come again at once, without the 45-second wait: the next take-off says its **take-off saying** right away.
- `2026-12-23 20:01` Das Spiel läuft **flüssiger**, vor allem auf schwachen Geräten: Tempo, Kompass, Kilometer und Zeit werden nur noch neu geschrieben, wenn sich die Zahl ändert (vorher musste der Browser die **Anzeigen** jedes Bild neu anordnen), die Höhe formatiert nicht mehr jedes Bild neu, und das Ausblenden im **Nebel** (Grafik «leicht») prüft die ganze Welt seltener.
  - en: The game runs **smoother**, above all on slow devices: speed, compass, trip and time are only rewritten when the number changes (before, the browser had to lay out the **HUD** again every frame), the altitude is no longer formatted anew every frame, and hiding what lies in the **fog** (graphics "light") checks the whole world less often.
- `2026-12-23 19:02` Ab dem **zweiten Besuch** holt das Spiel die **Weltdaten** (Karte, Gelände, vorberechnete Teile) vom Gerät statt sie neu herunterzuladen, solange sie sich nicht geändert haben – auch nach einem Update des Spiels. Das spart auf langsamem Netz (Schul-WLAN) einige Sekunden bis zum Menü.
  - en: From the **second visit** on, the game takes the **world data** (map, terrain, pre-computed parts) from the device instead of downloading it again, as long as it has not changed – also after a game update. On a slow line (school Wi-Fi) that saves a few seconds to the menu.
- `2026-12-23 19:11` Im **leichten Grafikprofil** (Tablets wie das Galaxy Tab A8) rechnet das Spiel die Lage von **Wald** und Boden nur noch einmal statt in jedem Bild aus: Pro Bild bleibt mehr Zeit, das Spiel läuft **flüssiger**. Zu sehen ist alles wie vorher.
  - en: In the **light graphics profile** (tablets like the Galaxy Tab A8) the game now works out where the **forest** and the ground sit once instead of every frame: each frame has more time left and the game runs **smoother**. Everything looks as before.

- `2026-12-22 16:36` Auf **schwachen Geräten** (Grafik «leicht») zeichnet das Spiel nur noch den **sichtbaren Teil** von Boden, Strassen und Feldern: Die Karte ist dafür in Kacheln von 512 m geteilt. An der Hauptstrasse Sisseln sind das rund drei Viertel weniger Dreiecke.
  - en: On **slow devices** (graphics "light") the game draws only the **visible part** of the ground, roads and fields: the map is split into 512 m tiles for it. At the Sisseln Hauptstrasse that is about three quarters fewer triangles.
- `2026-12-22 15:08` Beim **Laden** stecken die **Intro-Bilder** (Helikopter, Zug, Ente, Postauto, Seilbahn) nicht mehr hinter dem Ladefenster: Alle Motive sind neu aufgenommen und liegen im unteren Bilddrittel.
  - en: While **loading**, the **Intro pictures** (helicopter, train, Deux Chevaux, Postauto, cable car) are no longer hidden behind the load box: all subjects are re-shot and sit in the lower third.
- `2026-12-22 14:25` Der Spruch **«Die Brücke ist für Fussgänger. Wissen wir. Wir fahren trotzdem drüber.»** steht nicht mehr als Sticker im Hauptmenü, sondern erscheint im Spiel, wenn Du über die **Holzbrücke** fährst.
  - en: The line **"The bridge is for pedestrians. We know. We drive over it anyway."** left the main menu sticker and now shows in the game when you drive over the **Holzbrücke**.
- `2026-12-22 14:06` Auf **schwachen Geräten** (Grafik «leicht») läuft das Spiel **flüssiger**: Was ganz im Nebel liegt, wird nicht mehr gezeichnet. An der Hauptstrasse Sisseln sind das rund zwei Drittel der Zeichenaufrufe; sichtbar ändert sich nichts.
  - en: On **slow devices** (graphics "light") the game runs **more smoothly**: what lies wholly in the fog is no longer drawn. At the Sisseln Hauptstrasse that is about two thirds of the draw calls; nothing visible changes.
- `2026-12-22 13:39` Auf dem **Handy** schliesst ein Tipp **neben das Pausenmenü** das Menü und das Spiel läuft weiter, wie mit **Weiter**.
  - en: On a **phone**, a tap **beside the pause menu** closes it and the game carries on, like **Resume**.
- `2026-12-22 11:49` Die **Sprüche** beim Fliegen kommen nur noch **einmal pro Flug**: „Sprich mit mir, Goose!“ meldet sich nicht mehr bei jedem Nachbrenner, und der Startspruch kommt erst nach der nächsten Landung wieder.
  - en: The **sayings** while flying now come only **once per flight**: "Talk to me, Goose!" no longer pipes up on every afterburner, and the take-off saying waits for the next landing.
- `2026-12-22 11:11` Im **Intro** kommt eine Szene, deren Modell beim ersten Mal noch geladen hat, gleich als **nächste Szene**, sobald es da ist. Bisher wartete sie eine ganze Runde, so kam das **Coupé** oft erst nach etwa 2 Minuten.
  - en: An **Intro** scene whose model was still loading the first time now comes **next** as soon as it is in, instead of waiting a whole loop, so the **coupé** no longer turns up only after about 2 minutes.
- `2026-12-21 21:29` Jeder Eintrag im **☰ Touch-Menü** hat ein kleines **Icon** vor dem Text (Hupe 📯, Kamera 🎥, Landen 🛬, Reset ↺ …) in einer festen Spalte, und die Liste sieht frischer aus: etwas Abstand zwischen den Zeilen, ein dezenter Zeilenhintergrund und ein Druckeffekt. Lässt sich auf dem Tablet schneller überblicken.
  - en: Every entry in the **☰ touch menu** now carries a small **icon** before the label (horn 📯, camera 🎥, land 🛬, reset ↺ …) in a fixed column, and the list looks a little fresher: more space between rows, a subtle row background and a pressed state. It reads at a glance on a tablet.
- `2026-12-21 19:41` Eine **Rolle** lässt sich jetzt wie der **Looping** abbrechen: Mit <kbd>↑</kbd> oder <kbd>↓</kbd> während der Rolle geht die Nase sofort nach unten oder oben, und die Flügel richten sich auf. Erst nach dem Loslassen der Seitentaste rollt das Flugzeug wieder. Gilt für Super Cub und Venom.
  - en: A **roll** can now be broken off like a **loop**: <kbd>↑</kbd> or <kbd>↓</kbd> mid-roll moves the nose down or up at once while the wings level. The plane only rolls again once the bank key has been let go. Applies to the Super Cub and the Venom.
- `2026-12-21 12:11` Auf **schwachen Geräten** lädt die Welt schneller: der **Boden** mit Flussbett, Waldboden und **Bächen** ist vorberechnet und in deutlich kürzerer Zeit gebaut, die Welt sieht genau gleich aus.
  - en: On **slow devices** the world loads faster: the **ground** with its riverbed, forest floor and **streams** is precomputed and built in much less time, and the world looks exactly the same.
- `2026-12-21 12:01` Auf **schwachen Geräten** und langsamen Leitungen geht das Laden schneller: die **Kartendaten** (Welt, Gelände, vorberechnete Teile) kommen **gleichzeitig** statt nacheinander, und die **3D-Grafikbibliothek** wird sofort angefordert.
  - en: On **slow devices** and slow connections loading is quicker: the **map data** (world, terrain, precomputed parts) arrives **all at once** instead of one file after the other, and the **3D graphics library** is requested right away.
- `2026-12-21 11:57` Auf **schwachen Geräten** sind die **fernen Häuser** früher fertig, und ihr Abschluss **ruckelt** kaum noch: Sie werden stückweise zusammengesetzt statt in einem langen Bild am Schluss.
  - en: On **slow devices** the **far houses** are done sooner and finishing them barely **stutters** any more: they are put together piece by piece instead of in one long frame at the end.
- `2026-12-21 00:09` Das **Holzhaus** an der Winkelackerstrasse 10 in Sisseln sieht aus wie in echt: **Holzfassade** mit grauen Storen, weit auskragendes Flachdach, zurückversetztes Attikageschoss, graue Betonseite und **Solarpanel-Geländer**.
  - en: The **wood house** at Winkelackerstrasse 10 in Sisseln now looks like the real one: a **wood façade** with grey blinds, a wide-cantilevered flat roof, a set-back top floor, a grey concrete side and a **solar-panel railing**.
- `2026-12-20 23:38` **Looping** mit beiden Fliegern: Er beginnt erst, wenn Du <kbd>S</kbd>/<kbd>↓</kbd> etwa **1,5 Sekunden** am Anschlag hältst, vorher steigst Du nur. Und er läuft nur, solange Du ziehst: **Loslassen** oder <kbd>A</kbd>/<kbd>D</kbd> bzw. <kbd>←</kbd>/<kbd>→</kbd> beendet ihn, auf dem Rücken dreht sich der Flieger mit einer halben Rolle wieder aufrecht.
  - en: **Loops** in both planes: one starts only once you hold <kbd>S</kbd>/<kbd>↓</kbd> at the stop for about **1.5 seconds** — before that you just climb. And it lasts only while you pull: **letting go** or <kbd>A</kbd>/<kbd>D</kbd> or <kbd>←</kbd>/<kbd>→</kbd> ends it; on its back the plane rights itself with a half roll.
- `2026-12-20 23:38` Der **Venom** steht beim Einsteigen jetzt wie die Super Cub am Pistenende **gegen den Wind**.
  - en: Boarding the **Venom** now puts it on the runway end **into the wind**, like the Super Cub.
- `2026-12-20 21:58` Der **LANDI-Turm** in Eiken sieht jetzt aus wie das echte Vorbild: zwei Blöcke aus bewittertem **Ortbeton**, verbunden durch einen schmalen Teil mit Verkleidung aus Rippenblech, ein Wellblech-**Ladevordach** über der Zufahrt, eine kleine Plattform, ein Dachgeländer und seine kleinen Fenster.
  - en: The **LANDI tower** in Eiken now looks like the real one: two blocks of weathered **cast concrete** joined by a narrow part clad in ribbed metal, a corrugated **loading canopy** over the lane, a small platform, a roof railing and its small windows.
- `2026-12-20 19:41` Auf **schwachen Geräten** lädt die Welt schneller: **Bäume**, **Häuser**, Parkplätze und Bushaltestellen sind schneller gebaut, und die restlichen **Shader** werden erst hinter dem Startmenü vorbereitet.
  - en: On **slow devices** the world loads faster: **trees**, **houses**, car parks and bus stops are built faster, and the remaining **shaders** are prepared behind the start menu.
- `2026-12-20 19:27` Auf **schwachen Geräten** lädt die Welt schneller: **Strassen**, **Markierungen**, **Brücken**, **Bahnlinie** und **Rhein** sind in rund der Hälfte der Zeit gebaut.
  - en: On **slow devices** the world loads faster: the **roads**, **markings**, **bridges**, **railway** and **Rhine** are built in about half the time.
- `2026-12-20 19:25` Auf **schwachen Geräten** lädt die Welt schneller: das **Gelände** unter Brücken und Unterführungen ist rund dreimal so schnell vorbereitet, die Welt bleibt dabei genau gleich.
  - en: On **slow devices** the world loads faster: the **terrain** under bridges and underpasses is prepared about three times as fast, and the world stays exactly the same.
- `2026-12-20 19:23` Auf **schwachen Geräten** lädt die Welt schneller: **Boden**, **Felder** und Wiesen sind in etwa der halben Zeit gebaut, und die Welt sieht genau gleich aus.
  - en: On **slow devices** the world loads faster: the **ground**, **fields** and meadows are built in about half the time, and the world looks exactly the same.
- `2026-12-20 18:38` Im **Debug-Panel** zeigt die Zeile „load“ auf schwachen Geräten auch, wie viele Sekunden nach dem Menü die **fernen Häuser** fertig waren („far +23.5“).
  - en: In the **debug panel** the „load“ line on weak devices also shows how many seconds after the menu the **far houses** were done („far +23.5“).

- `2026-12-20 12:51` Beim **Laden** ist das erste **Intro-Bild** neu: Das **Flugzeug** fliegt vor der Holzbrücke und der Altstadt von Bad Säckingen und steckt nicht mehr hinter dem Ladefenster.
  - en: While **loading**, the first **Intro picture** is new: the **plane** flies past the Holzbrücke and the old town of Bad Säckingen and is no longer hidden behind the load box.

### Fixed

- `2027-01-02 09:26` Die **Grafik** bleibt nicht mehr für immer auf «leicht», nur weil Du die Seite beim Laden neu geladen hast oder das Chromebook den Tab schlafen gelegt hat. Nach einem echten Absturz läuft das Spiel einmal leicht und versucht es dann wieder normal. Steht Deine Grafik noch auf «leicht»? Stell sie in den **Einstellungen** einmal auf «voll».
  - en: The **graphics** no longer stay on light for good just because you reloaded the page while it was loading or the Chromebook put the tab to sleep. After a real crash the game runs on light once and then tries the normal graphics again. Still on light? Set it to full once in **Settings**.
- `2026-12-29 21:01` Im **Meldedienst**-Block (<kbd>F3</kbd>) reicht jetzt der **Token**: Bleibt das Adressfeld leer, nimmt das Spiel die Standard-Adresse, statt den Token zu verwerfen.
  - en: In the **report service** block (<kbd>F3</kbd>) the **token** alone is enough now: with the address field left empty the game takes the default address instead of dropping the token.
- `2026-12-28 22:57` In der **leichten Grafik** hängen keine **Wiesen** mehr in der Luft: Am steilen **Rheinufer** in Sisseln stand ein grosser grüner Keil über dem Wasser, und an weiteren Hängen schwebten Felder mehrere Meter über dem Boden. Sie liegen jetzt auf dem Gelände.
  - en: In the **light graphics** no **meadows** hang in the air any more: on the steep **Rhine bank** in Sisseln a big green wedge stood over the water, and on other slopes fields floated several metres above the ground. They now lie on the terrain.
- `2026-12-28 22:07` Die **Laufschrift** läuft jetzt schon, während **SisselnOS** offen ist: Vorher blieb die Infotafel hinter dem Fenster schwarz, bis man es schloss.
  - en: The **scrolling text** now runs while **SisselnOS** is open: before, the info board stayed black behind the window until it was closed.
- `2026-12-26 22:41` Die Bilder der **Patrouille** für **Versinken**, **Steckenbleiben** und **Fall** sind nicht mehr schwarz: Sie zeigen wieder die Verfolgeransicht des Autos.
  - en: The **patrol** pictures for **sinking**, **getting stuck** and **falling** are no longer black: they show the car's chase view again.

- `2026-12-26 17:04` Die **Patrouille** meldet einen Fund jetzt von einem **Standort an der Strasse** aus, der den Fund ansieht: Der **Link** zum Nachprüfen stellt Dich ein paar Meter davor hin, und auf dem **Bild** ist der Fund mit dem **Bodengitter** zu sehen, nicht mehr nur die Sicht hinter dem Auto.
  - en: The **patrol** now reports a finding from a **spot on the road** that looks at it: the **link** to check it puts you a few metres in front of it, and the **picture** shows the finding with the **ground grid**, no longer just the view behind the car.
- `2026-12-24 19:10` Beim **Gemeindehaus Sisseln** schwebt die Zufahrtsstrasse der Schule nicht mehr über dem **Hang** hinunter zur **Kirchgasse**.
  - en: At the **Sisseln municipal hall** the school's access road no longer **floats** over the **slope** down to the **Kirchgasse**.
- `2026-12-24 17:55` In den **Einstellungen** sind die Einträge der **Auswahllisten** (Jahreszeit, Grafik, Sender, Strecke) wieder lesbar: helle Schrift auf dunklem Grund statt dunkel auf dunkel.
  - en: The entries of the **dropdowns** in **Settings** (season, graphics, station, course) are readable again: light text on dark instead of dark on dark.
- `2026-12-24 13:59` Die **Eingänge** der Schulhäuser Sisseln sitzen jetzt dort, wo sie wirklich sind: beim **alten Schulhaus** unter dem Vordach in der Mitte der Ostwand, beim **neuen Schulhaus** im Winkel des Pausenplatzes unter dem überdachten Gang.
  - en: The **entrances** of the Sisseln school buildings now sit where they really are: at the **old school** under the porch roof in the middle of the east wall, at the **new school** in the corner of the school yard under the covered walkway.
- `2026-12-24 09:20` Die **Flugzellen** oben in der Mitte (Kurs und Wind) sitzen jetzt **unter** der Tastenleiste und dem **Checkpoint-Pfeil**, statt darüber; auf dem Handy bleibt alles wie bisher.
  - en: The **flight cells** at the top centre (heading and wind) now sit **below** the key bar and the **checkpoint arrow** instead of on top of them; on the phone nothing changes.
- `2026-12-24 00:10` Flugzeuge können jetzt **unter Brücken** durchfliegen, statt am Brückenboden zu **zerschellen**; von oben auf der Brücke landen geht weiterhin.
  - en: Planes can now fly **under bridges** instead of **crashing** into the deck from below; landing on top of a bridge still works.
- `2026-12-23 16:33` **Wohnblöcke** in selbst gebauten Welten sehen jetzt richtig aus: Ein **Flachdach** bleibt flach, auch mit Liftaufbau, Blöcke ab 1990 haben eine **moderne Fassade**, und normale Häuser tragen nicht mehr die alte Bauernhaus-Fassade aus Sisseln. Für die Dächer und Blöcke musst Du die Welt neu bauen.
  - en: **Apartment blocks** in worlds you build yourself now look right: a **flat roof** stays flat even with a lift housing on it, blocks from 1990 on have a **modern facade**, and ordinary houses no longer wear the old Sisseln farmhouse facade. For the roofs and blocks you need to build the world again.
- `2026-12-23 06:51` An einigen Stellen lag die **Strasse** unter dem Boden, am stärksten in der **Ankengasse** (bis 49 cm). Strassen, Gleise und Markierungen liegen jetzt überall auf der richtigen Höhe.
  - en: In a few places the **road** lay under the ground, worst in the **Ankengasse** (up to 49 cm). Roads, tracks and markings now lie at the right height everywhere.
- `2026-12-23 02:52` Die blauen **Hausnummern** hängen nicht mehr über Fenstern: Sie sitzen neben oder über der **Haustür** oder auf einem freien Stück Wand.
  - en: The blue **house numbers** no longer hang over windows: they sit beside or above the **front door** or on a free piece of wall.

### Added

- `2026-12-21 19:19` Das **Intro** startet jetzt mit einer neuen Szene: Ein oranger **Rhy Coupé** fährt die Eikerstrasse hinab und dreht am Lampet eine **Handbremskehre** mit **Reifenqualm** — gezeigt in vier harten Kameraschnitten.
  - en: The **Intro** now opens with an orange **Rhy Coupé** on the Eikerstrasse and the Lampet hairpin: four camera cuts and a **handbrake turn** with tyre smoke.
- `2026-12-21 19:13` Mit <kbd>J</kbd> → **„Super Cub (startbereit)“** oder **„Venom (startbereit)“** sitzt Du sofort im Flugzeug auf der Piste, gegen den Wind ausgerichtet und bereit zum Start. Das Auto bleibt am Flugplatz stehen.
  - en: <kbd>J</kbd> → **"Super Cub (ready for take-off)"** or **"Venom (ready for take-off)"** puts you straight into the plane on the runway, facing into the wind and ready to roll. The car waits at the airfield.
- `2026-12-21 12:13` Im **Region-Editor** kannst Du nach dem Bauen **Dein eigenes Haus** auf der Karte anklicken und ihm Deine Farben geben: **Fassade**, **Fensterläden**, **Fensterrahmen** und **Garagentor**, die Farbe wahlweise mit der Pipette aus einem **Foto**. Die Farben reisen im Link mit und bleiben sonst auf Deinem Gerät — das Foto verlässt es nie.
  - en: In the **region editor** you can now click **your own house** on the map once the world is built and give it your colours: **facade**, **shutters**, **window frames** and **garage door**, the colour optionally picked from a **photo** with the eyedropper. The colours travel in the link and stay on your device otherwise — the photo never leaves it.
- `2026-12-21 10:48` Das **Intro** hat eine neue Szene: Ein grüner **Mähdrescher** fährt über ein Feld, die **Haspel** dreht sich.
  - en: The **Intro** has a new scene: a green **combine harvester** drives across a field, its **reel** turning.
- `2026-12-20 23:37` Auf der **Karte** und der **Minimap** sind jetzt die **Piste** und das Gelände vom **Flugplatz Schupfart** eingezeichnet, als Landehilfe.
  - en: The **map** and the **minimap** now show the **runway** and the grounds of the **Schupfart airfield**, as a landing aid.
- `2026-12-20 23:21` Das **Intro** hat eine neue Szene: Der **Rhy Boxer** rast mit **Höchsttempo** über eine lange gerade Strecke der A3, die **Nitro-Flammen** brennen die ganze Szene.
  - en: The **Intro** has a new scene: the **Rhy Boxer** races at **top speed** along a long straight stretch of the A3, its **nitro flames** lit the whole scene.
- `2026-12-20 23:08` Das **Intro** hat eine neue Szene: Der **Rhy Tanker** mit seinem Anhänger fährt die **Südspange** entlang, von der Seite gefilmt, leicht erhöht.
  - en: The **Intro** has a new scene: the **Rhy Tanker** with its drawbar trailer drives along the **Südspange**, filmed from the side, slightly high.
- `2026-12-20 22:01` Die **Intro**-Tour hat eine neue Szene: Die Kamera schwebt in acht Sekunden eine **halbe Runde** um die **Plattform Sisslerfeld** und zeigt Treppe und Aussichtsdeck von zwei Seiten.
  - en: The **intro** tour has a new scene: in eight seconds the camera floats a **half orbit** around the **Plattform Sisslerfeld**, showing the stair and the viewing deck from two sides.
- `2026-12-20 15:21` Das Flugzeug lässt sich jetzt mit <kbd>W</kbd> oder <kbd>↑</kbd> bis etwa **70°** in den **Sturzflug** drücken, dabei wird es **schneller**.
  - en: The plane can now be pushed into a **dive** of about **70°** nose-down with <kbd>W</kbd> or <kbd>↑</kbd>, and it picks up **speed**.

- `2026-12-20 14:07` Zwei **Windsäcke** neben den Pistenenden sehen jetzt aus wie echte, zeigen auch **leichten Wind** deutlich, und eine **Windtafel** am Flugplatz nennt Stärke, Richtung und die Piste, von der man starten soll.
  - en: Two **windsocks** beside the runway ends now look like real ones and show **light wind** clearly, and a **wind board** at the airfield gives the strength, direction and the runway to take off from.

- `2026-12-20 13:01` Im **Looping** lässt sich das Flugzeug jetzt mit <kbd>A</kbd>/<kbd>D</kbd> oder <kbd>←</kbd>/<kbd>→</kbd> **rollen**. Der Looping läuft dabei weiter.
  - en: During a **loop** the plane can now **roll** with <kbd>A</kbd>/<kbd>D</kbd> or <kbd>←</kbd>/<kbd>→</kbd>. The loop keeps running.

- `2026-12-20 02:43` Auch beim **Zu-Fuss-Hinweis** und in den **Tour-Hinweisen** (Seilbahn, Weg zum Auto) werden die Tasten <kbd>Z</kbd> und <kbd>E</kbd> jetzt als **Taste** dargestellt.
  - en: The **on-foot hint** and the **tour hints** (cable car, way back to the car) now draw the <kbd>Z</kbd> and <kbd>E</kbd> keys as **key caps**.

- `2026-12-19 22:59` Im **Tutorial** wird die <kbd>E</kbd>-Taste bei der Treppe (hoch und runter) jetzt als **Taste** dargestellt, genau wie die Pfeiltasten.
  - en: In the **tutorial**, the <kbd>E</kbd> key at the stair (up and down) is now drawn as a **key cap**, just like the arrow keys.

- `2026-12-19 22:55` In der Kabine der **Seilbahn** sagt die Tour schon beim Einsteigen, wie man sich **umschaut** (Maus, oder Wischen auf Touch).
  - en: In the cable car's cabin the tour now tells you right away how to **look around** (mouse, or swipe on touch).

- `2026-12-19 20:42` Das **Intro** hat eine neue Szene: Der **Venom** fliegt einen **Looping** vor einer seitlichen Kamera und wackelt beim Wegfliegen mit den Flügeln. Die Cub fliegt jetzt allein den Rhein entlang.
  - en: The **Intro** has a new scene: the **Venom** flies a **loop** past a side camera and then rocks its wings as it flies off. The Cub flies the Rhine alone.

- `2026-12-19 10:41` Beim Start sagt jemand etwas: der **Super Cub** und der **Venom**-Jet beim Abheben und Landen, der Venom beim **Nachbrenner** (<kbd>N</kbd>), der **Helikopter** beim Start und die **Dampflok** bei der Abfahrt — je ein zufälliger Spruch aus einer kleinen Liste, auf Deutsch oder Englisch je nach Spracheinstellung.
  - en: Something gets said on start-off: the **Super Cub** and the **Venom** jet on take-off and landing, the Venom on the **afterburner** (<kbd>N</kbd>), the **helicopter** on take-off and the **steam loco** on departure — a random pick from a short list each time, in German or English depending on the language setting.

### Changed

- `2026-12-20 15:29` Auf **schwachen Geräten** (Grafik light) kannst Du schneller losfahren: Die **fernen Häuser** werden erst gebaut, wenn das Menü schon da ist. Bis sie stehen, geht nur **Cruise**.
- `2026-12-19 23:25` Im **Intro** fliegt der **Venom** näher an der Kamera und füllt viel mehr vom Bild, und er wackelt langsamer und ruhiger mit den **Flügeln**. Der Looping bleibt.
  - en: In the **Intro** the **Venom** flies closer to the camera and fills much more of the frame, and it rocks its **wings** slower and smoother. The loop stays.

### Fixed

- `2026-12-23 09:50` Auf **schwachen Geräten** (Grafik «leicht») steht die Zufahrt zur **Sissle-Brücke** am Smiley-Kreisel nicht mehr bis zu 1,3 m über dem Boden: Neben einer zur Brücke angehobenen Rampe liegt der Boden jetzt als **Damm** auf Fahrbahnhöhe.
  - en: On **slow devices** (graphics "light") the approach to the **Sissle bridge** at the Smile roundabout no longer stands up to 1.3 m over the ground: beside a ramp lifted to a bridge the ground now lies level with the road as its **embankment**.
- `2026-12-23 02:58` Die **Ente** ist hinten sauber: Die hinteren **Kotflügel** enden ohne Zacken und ohne Loch, auch aus der Nähe.
  - en: The **Tin Snail** is tidy at the back: its rear **fenders** end without a spike or a hole, even close up.
- `2026-12-22 20:49` An der **Fridolinsbrücke** zwischen Stein und Bad Säckingen liegen keine **grauen Scheiben** mehr auf dem Rhein, und der Strassenname **Fridolinsbrücke** steht auf der **Fahrbahn** statt gespiegelt im Wasser neben dem Pfeiler.
  - en: At the **Fridolinsbrücke** between Stein and Bad Säckingen there are no more **grey discs** on the Rhine, and the street name **Fridolinsbrücke** now lies on the **deck** instead of mirrored on the water beside the pier.
- `2026-12-22 17:07` Im **Intro** steht die **Ente** am Ende ihrer Fahrt beim **Smiley-Kreisel** wieder **auf der Strasse** und nicht mehr ein halber Meter darin.
  - en: In the **Intro** the **Duck** at the end of its drive by the **Smile roundabout** stands **on the road** again instead of half a metre sunk into it.
- `2026-12-22 16:20` Das **Bodengitter** zeigt am **Brückenanfang** keine falschen roten Pfosten mehr: Wo die Fahrbahn auf eine Brücke übergeht, misst es gegen die Brücke statt gegen den Boden darunter.
  - en: The **ground grid** no longer shows false red posts where a road runs onto a **bridge**: there it measures against the deck, not the ground under it.
- `2026-12-22 16:08` Im **Cockpit** von Super Cub und Venom fehlt bei **Tacho** und **Drehzahl/Gas** der Strich unten auf 6 Uhr: Dort zeigt der Zeiger nie hin. Höhenmesser und Kompass drehen ganz herum und behalten ihn.
  - en: In the Super Cub's and the Venom's **cockpit** the **airspeed** and **rpm/throttle** dials lose the tick at 6 o'clock, where their needles never point. The altimeter and the compass turn full circle and keep it.
- `2026-12-22 14:57` Vom **Smiley-Kreisel** auf die **Sissle-Brücke** fällt die Strasse nicht mehr in eine **Senke**: Die Brücke beginnt auf ihrer gemessenen Höhe, und die kurze Zufahrt läuft gleichmässig vom Kreisel hinunter. Dasselbe gilt für weitere Brücken, deren Ende bis zu 3 m zu tief sass.
  - en: From the **Smile roundabout** onto the **Sissle bridge** the road no longer drops into a **dip**: the bridge starts at its measured height and the short approach runs evenly down from the roundabout. The same goes for other bridges whose end sat up to 3 m too low.
- `2026-12-22 14:51` Fährst Du **rückwärts**, zeigt das Feld **Gang** neben dem Tacho jetzt **R** statt 1.
  - en: When you drive **in reverse**, the **gear** plate next to the speedometer now shows **R** instead of 1.
- `2026-12-22 11:42` Die **Strassen schweben** nicht mehr: Der Boden neben einer Strasse liegt jetzt auf der Höhe der Fahrbahn statt bis zu 1 m darunter, vor allem an Steigungen und in Kurven wie auf der **Hauptstrasse Sisseln** und am **Smiley-Kreisel**. Wer über den Fahrbahnrand fährt, kippt nicht mehr eine Stufe hinunter.
  - en: **Roads** no longer **float**: the ground beside a road now lies level with the carriageway instead of up to 1 m below it, mostly on grades and in bends such as the **Sisseln Hauptstrasse** and the **Smiley roundabout**. Driving over the road edge no longer tips the car down a step.
- `2026-12-22 10:45` Im **Intro** stehen keine gelben **Checkpoint-Säulen** und kein Zieltor mehr in den Szenen.
  - en: The **Intro** scenes no longer show the yellow **checkpoint pillars** or the finish gate.
- `2026-12-22 10:33` Auf dem **Handy** passt der Knopf **‹ Zurück** in den Einstellungen, bei „Über Rhyflitzer“ und bei den Welten auf den Bildschirm: Er bleibt einzeilig und rutscht unter den Titel, statt umzubrechen und rechts abgeschnitten zu werden.
  - en: On a **phone**, the **‹ Back** button in Settings, About and Worlds fits the screen: it stays on one line and drops below the title instead of wrapping and being cut off at the right edge.
- `2026-12-22 09:47` Im **Intro** bleibt das Menü bei der **Abblende** zwischen zwei Szenen ganz sichtbar: Nur die Szene dahinter wird schwarz. Bisher verschwanden die Buttons kurz, und nur der **Musik-Schalter** blieb stehen.
  - en: In the **Intro**, the menu stays fully visible during the **dip to black** between two scenes: only the scene behind it goes dark. The buttons used to vanish for a moment while only the **music switch** stayed.
- `2026-12-21 20:23` Das grüne **HUD** im Venom-Cockpit passt jetzt auch bei **Bildschirmskalierung** (z. B. 125 %) aufs Bild: Die Mitte sitzt über dem Visier, das Höhenband rechts ist nicht mehr abgeschnitten. Beim **Blick nach hinten** (<kbd>B</kbd>) und beim Umschauen mit der Maus ist das HUD ausgeblendet.
  - en: The green **HUD** in the Venom cockpit now fits the picture with **display scaling** too (e.g. 125 %): its centre sits over the gunsight and the altitude tape on the right is no longer cut off. **Looking back** (<kbd>B</kbd>) or looking around with the mouse hides the HUD.
- `2026-12-21 13:47` Die **Säule** beim Balkon des Holzhauses an der Winkelackerstrasse 10 in Sisseln **flackert** nicht mehr.
  - en: The **post** by the balcony of the wood house at Winkelackerstrasse 10 in Sisseln no longer **flickers**.
- `2026-12-21 13:16` Auf **schwachen Geräten** (Grafik «leicht») liegt die **Fahrbahn** wieder auf dem Boden: Am **Smile-Kreisel**, in der Kurve der **Hauptstrasse** in Sisseln und überall sonst schwebten die Strassen bis zu einem halben Meter über der Wiese, jetzt trifft der Boden die Strassenränder wie bei Grafik «voll».
  - en: On **slow devices** (graphics "light") the **roads** lie on the ground again: at the **Smile roundabout**, on the bend of the **Hauptstrasse** in Sisseln and everywhere else they floated up to half a metre over the grass; the ground now meets the road edges as it does on "full" graphics.
- `2026-12-21 12:16` Auf dem **Tablet** lässt sich das **☰ Menü** jetzt **scrollen**, auch die untersten Einträge sind erreichbar, und lange Beschriftungen **brechen um**, statt am Rahmen anzustossen.
  - en: On a **tablet** the **☰ menu** now **scrolls**, the bottom entries can be reached, and long labels **wrap** instead of touching the frame.
- `2026-12-20 22:46` Die **Wind-Tafel** am Flugplatz Schupfart ist kürzer und passt wieder ganz drauf: nur noch **Wind** und **Startrichtung** („Start nach Westen“), keine Pistennummer mehr.
  - en: The **wind board** at Schupfart airfield is shorter and fits again: just the **wind** and the **take-off direction** („Take off to the west“), no runway number any more.
- `2026-12-20 21:52` In Sisseln kann man nicht mehr durch die **Info-Stelen** an den Dorfeingängen und den Mast der **Smiley-Geschwindigkeitsanzeige** fahren: Sie sind jetzt **fest** wie Häuser und Zäune.
  - en: In Sisseln you can no longer drive through the **info steles** at the village entrances or the pole of the **smiley speed display**: they are now **solid** like houses and fences.
- `2026-12-20 21:32` Die **Bild-für-Bild-Aufnahme** (Videostudio) hält das Spiel zwischen zwei Bildern wieder an.
  - en: The **frame-by-frame capture** (video studio) holds the game between two frames again.
- `2026-12-20 18:05` Im **Intro** bleibt das **letzte Ladebild** stehen, bis die **erste Szene** läuft, und blendet dann einmal in sie über — kein Schwarz und kein harter Schnitt mehr dazwischen.
  - en: In the **Intro** the **last loading still** now stays on screen until the **first scene** is running, then crossfades into it once — no black and no hard cut in between.
- `2026-12-20 14:50` Die **Ladebilder** beim Aufbau der Welt **überholen** sich nicht mehr: jedes Bild blendet vollständig ins nächste über, der Reihe nach, auch wenn ein Ladeschritt lange dauert.
  - en: The **loading stills** no longer **overtake** each other while the world is built: each picture crossfades fully into the next, in order, even when a build stage takes long.
- `2026-12-20 10:24` In der **Intro**-Zugszene drehen sich die **Räder und Stangen der Lok** jetzt mit der gefahrenen Strecke mit, genau wie beim Selberfahren — bei Stillstand stehen sie still.
  - en: In the **Intro**'s train scene the **loco's wheels and rods** now turn with the distance driven, exactly as when driving it yourself — they stand still when the track speed is 0.
- `2026-12-19 23:39` Die **Ente** hat wieder ihre **Türen** und **Seitenteile**, die Sitze scheinen nicht mehr durch die Karosserie.
  - en: The **Tin Snail** has its **doors** and **side panels** back; the seats no longer show through the body.
- `2026-12-19 22:37` Beim Herausfahren aus dem **Hideout-Tunnel** kommt das Tageslicht gleichmässig zurück, kein plötzliches Aufblitzen in der Öffnung mehr.
  - en: Driving out of the **Hideout tunnel** the daylight now comes back evenly, no sudden flash in the opening.
- `2026-12-19 21:08` Die **Rütistrasse** in Stein senkt sich hinter dem **A3**-Deck nicht mehr in die Erde und hebt sich danach nicht mehr einen Meter über den Rasen: der Graben und die Schwelle hinter dem Autobahndeck sind weg. Auch vor dem Deck fällt die Strasse nicht mehr in einen **Graben**.
  - en: The **Rütistrasse** in Stein no longer dips into the ground behind the **A3** deck and then rises a metre over the grass: the trench and the hump behind the motorway deck are gone. The road also no longer drops into a **trench** before the deck.

- `2026-12-19 21:50` Die **Autos** der Rundfahrt im Startmenü fahren auf der **rechten Spur** und stehen auf der **Strasse**, statt darüber zu schweben — auf der Sisseler Brücke folgen sie dem Brückendeck.
  - en: The **cars** of the start-menu tour drive in the **right-hand lane** and stand on the **road** instead of floating over it — on the Sisseln bridge they follow the deck.
- `2026-12-19 20:59` Im **Intro** fahren die **Ente** und der **Mazda** nicht mehr durcheinander durch: die Fahrzeuge früherer Szenen bleiben nicht mehr auf der Strasse stehen.
  - en: In the **Intro** the **Ente** and the **Mazda** no longer drive through each other: vehicles of earlier scenes no longer stay parked on the road.

- `2026-12-19 19:40` In der **Intro** fährt die **Tour-Lok** nicht mehr durch die **geparkte Lok**: sie ist aus dem Bild, solange die Zugszene läuft.
  - en: In the **Intro**, the **tour loco** no longer drives through the **parked loco**: it is out of the shot while the train scene runs.

- `2026-12-19 20:05` Während die Welt lädt, sind **1952**, **Zukunft** und der **Musik**-Schalter im Startmenü nicht mehr sichtbar und anklickbar über dem Ladebild; das Label **Zeitreise** ist weg (die Buttons bleiben für Screenreader angekündigt).
  - en: While the world loads, **1952**, **Future** and the **Music** switch in the start menu no longer show through, and are no longer clickable over, the loading intro; the **Time travel** label is gone (the buttons stay announced for screen readers).

- `2026-12-19 19:45` Der **Mazda** im **Intro** ist immer **dunkelblau** und der **E-Type** immer britisch-rennsportgrün, egal welche Farbe Du gewählt hast.
  - en: The **Mazda** in the **Intro** is always **dark blue** and the **E-Type** always British racing green, whatever paint you picked.

- `2026-12-19 19:41` Im **Videostudio** passt die Überschrift jetzt ins Fenster und läuft nicht mehr über den Rand.
  - en: In the **video studio** the title now fits inside the window instead of running past its edge.
- `2026-12-19 19:15` Die **Flügelleisten** der **Venom** sind jetzt **grau** wie die Airframe-Farbe (nur die **Stummel** unter dem Flügel bleiben gelb), und ihre **Flamme** endet vor dem **Leitwerk**, statt es von der Seite und der Drohne scheinbar zu treffen.
  - en: The **Venom**'s **wing fences** are now **grey** like the airframe colour (only the **pylon stubs** under the wing stay yellow), and its **flame** ends before the **tailplane** instead of seeming to strike it from the side and the drone view.

- `2026-12-19 18:59` Im **Flugzeug** (Super Cub und Venom) blendet das Cockpit-HUD die Auto-Anzeigen **Gang** und **Trip** aus; im Auto sind sie wieder da.
  - en: In the **plane** (Super Cub and Venom) the HUD hides the car readouts **Gear** and **Trip**; they are back in the car.
- `2026-12-19 14:55` Die **Hochrheinbahn** auf der deutschen Seite hat wieder **Gleise** über die ganze Karte, auch am **Bahnhof Bad Säckingen**.
- `2026-12-19 13:46` Nach der **Seilbahnfahrt** in „Sisslerfeld morgen" bleibt der Tour-Hinweis sichtbar, bis Du im **Auto** sitzt: er nennt jetzt auch die Taste zum Einsteigen (<kbd>Z</kbd>).
  - en: After the **cable car** ride in „Sisslerfeld morgen" the tour hint stays visible until you're in the **car**: it now also names the key to get in (<kbd>Z</kbd>).

- `2026-12-19 09:50` Das **Zeitreise**-Paar (**1952** und **Zukunft**) im Startmenü hängt nicht mehr tiefer als die anderen Knöpfe der ersten Reihe.
  - en: The **time travel** pair (**1952** and **Future**) in the start menu no longer hangs lower than the other buttons in the first row.

- `2026-12-19 09:20` Das **Ergebnis** am Ende einer Fahrt ist wieder zu sehen und anzuklicken: seit dem neuen Startbildschirm blieb der Textkasten im Menü unsichtbar, die **Zeit**, der Rekord und das **Schlussbild der Zukunftstour** mit dem Knopf *Zurück zum Hauptmenü* lagen durchsichtig hinter dem Titel.
  - en: The **result** at the end of a run shows and clicks again: since the new start screen the menu's text box stayed invisible, so the **time**, the record and the **future tour's closing screen** with its *Back to main menu* button sat see-through behind the title.

- `2026-12-18 23:32` Auf der **Rheinbrücke** der Zukunftstour wirst du nicht mehr aufgefordert, eine **Pontonbrücke** zu bauen.
  - en: On the **Rhine bridge** of the Future tour you are no longer asked to build a **pontoon bridge**.

- `2026-12-18 22:32` Die **Rolle** der Flugzeuge baut sich auf und klingt ab wie im Flugsimulator: kein **Ruck** mehr, wenn eine gehaltene <kbd>←</kbd> / <kbd>→</kbd> aus der Kurve in die Rolle durchbricht, und losgelassen rollt die Maschine erst aus, bevor sie sich aufrichtet.
  - en: The **roll** of the planes builds up and dies away like in a flight simulator: no more **kick** when a held <kbd>←</kbd> / <kbd>→</kbd> breaks through from the turn into the roll, and when let go the plane rolls out before it levels itself.

- `2026-12-18 22:34` **Keine halben Fenster** mehr an den Häusern: Fensterreihen enden an jeder Hausecke **ganz**, werden vom **Gelände** am Hang nicht mehr angeschnitten (die unterste Reihe bleibt dort einfach weg) und hören unter der **Dachkante** auf.
  - en: **No half windows** on the houses any more: window rows end **whole** at every corner, the **ground** on a slope no longer cuts the bottom row (it is simply left out there), and the rows stop under the **roof edge**.

- `2026-12-16 16:31` Die **Zeitreise**-Gruppe im Startmenü rückt gerade: das Label **ZEITREISE** sitzt mittig über **1952** und **Zukunft**, und beide Tasten haben wieder Rand — vorher hing das Label links und **ZUKUNFT** quetschte an den Rand.
  - en: The **Time travel** group in the start menu lays out cleanly: the **ZEITREISE** label sits centred over **1952** and **Future**, and both buttons have padding again — before, the label hung left and **ZUKUNFT** touched the edge.

### Added

- `2026-12-19 09:53` Am Flugplatz Schupfart steht jetzt ein **Windsack**, der den echten, aktuellen Wind zeigt (Open-Meteo); die Super Cub startet beim Einsteigen auf der Schwelle der Piste **gegen den Wind**, und das Cockpit-HUD zeigt z. B. „Wind 3 m/s aus 240°".
  - en: A **windsock** now stands at Flugplatz Schupfart, showing the real, live wind (Open-Meteo); the Super Cub starts on the runway threshold **into the wind** when you board it, and the cockpit HUD shows e.g. "Wind 3 m/s from 240°".

- `2026-12-19 11:00` Die **Venom** hat ein **Cockpit**: in der Sitzansicht (<kbd>C</kbd>) sitzt du hinter einem dunklen **Instrumentenbrett** mit vier Rundinstrumenten — Fahrt bis 1000 km/h, Höhe, Schub und Kompass —, davor ein **Reflexvisier** mit Ring und Punkt auf dem Horizont, darüber der **Kabinendachbügel** mit der schrägen Frontscheibe, und voraus läuft die **Rumpfnase** bis zur Spitze. Die Höhenanzeige rückt dabei in das Himmelsband unter den Bügel.
  - en: The **Venom** has a **cockpit**: in the seat view (<kbd>C</kbd>) you sit behind a dark **instrument panel** with four round dials — airspeed up to 1000 km/h, altitude, thrust and compass —, a **reflector gunsight** with its ring and dot on the horizon ahead of it, the **canopy bow** with the raked windscreen above, and the **nose** running out to its point in front. The altitude plate moves into the sky band under the bow.

- `2026-12-19 18:35` Die Debug-Anzeige hat eine Zeile **Build**: Spielversion und wann sie veröffentlicht wurde, z.B. „build v0.48.2 · 2026-12-19 18:10“. So siehst Du, ob das Gerät schon den neusten Stand hat.
  - en: The debug panel has a **build** line: the game version and when it was deployed, e.g. “build v0.48.2 · 2026-12-19 18:10”, so you can tell whether a device runs the latest version.

- `2026-12-19 11:29` Die Debug-Zeile **load** nennt nach der Gesamtzeit die **vier langsamsten Ladeschritte**, z.B. „load 70.2 s · paint 31.0 · ground 9.1 · …“.
  - en: The debug line **load** lists the **four slowest loading steps** after the total, e.g. “load 70.2 s · paint 31.0 · ground 9.1 · …”.

- `2026-12-19 09:10` Unten im **Startmenü** steht klein, wie lange das Laden gedauert hat („Geladen in 43.6 s“), und im Debug-Panel die Zeile **load**: Messen ohne Stoppuhr.
  - en: The **start menu** shows in small print how long loading took (“Loaded in 43.6 s”), and the debug panel has a **load** line: measuring without a stopwatch.

- `2026-12-19 00:04` Der **Startbildschirm** zeigt jetzt das Spiel: während die Welt gebaut wird, laufen hinter dem Ladebalken **Bilder aus dem Spiel**, danach eine **Rundfahrt** durch acht Szenen — ein Auto durch Sisseln, das Postauto mit „Vielen Dank!" auf der Heckanzeige, beide Flugzeuge über dem Rhein, der Helikopter an der Holzbrücke, der Zug, die Seilbahn in der Zukunft, die Ente von 1952 und ein Sportwagen auf der Landstrasse. Ein Klick auf einen Modus startet wie immer.
  - en: The **start screen** now shows the game: while the world is built, **pictures from the game** run behind the loading bar, and after that a **tour** through eight scenes — a car through Sisseln, the Postauto with "Thank you!" on its rear display, both planes over the Rhine, the helicopter at the Holzbrücke, the train, the cable car in the future, the Ente of 1952 and a sports car on a country road. Clicking a mode starts it as always.

- `2026-12-18 23:25` Die Station **Rhyflitzer FM Cruise** hat ein neues Instrumental, **Rhyflitzer FM Cruise**: melancholischer Indie-Pop mit gezupfter Gitarre und weichen Synths.
  - en: The station **Rhyflitzer FM Cruise** has a new instrumental, **Rhyflitzer FM Cruise**: melancholic indie-pop with fingerpicked guitar and soft synths.

- `2026-12-18 11:09` In den **Einstellungen** lässt sich die **Debug-Anzeige** jetzt auch auf Handy und Tablet einschalten (⏸ → Einstellungen).
  - en: The **debug panel** can now be switched on in the **Settings** on phones and tablets too (⏸ → Settings).

- `2026-12-16 18:37` Die Flugzeuge bekommen ein **Seitenruder**: <kbd>Q</kbd> / <kbd>E</kbd> drehen die Nase in der Luft nach links / rechts (zum Halten, ohne zu kippen).
  - en: The planes get a **rudder**: <kbd>Q</kbd> / <kbd>E</kbd> yaw the nose left / right in the air (held, no bank change).

- `2026-12-16 16:38` Bank und Rolle im Flugzeug sind jetzt eine **smooth** Bewegung: ein Tip auf <kbd>←</kbd> / <kbd>→</kbd> kippt ein wenig und die Neigung bleibt, voll gehalten rollt es ohne Ruck.
  - en: Banking and rolling in the planes are now one **smooth** motion: a tap tilts a little and stays, holding rolls without a jerk.

- `2026-12-16 15:29` In der **Super Cub** kippt ein Tip auf <kbd>←</kbd> / <kbd>→</kbd> das Flugzeug ein wenig und die **Neigung bleibt**; die Gegenrichtung kippt zurück. Voll gehalten rollt es weiter.
  - en: In the **Super Cub** a tap on <kbd>←</kbd> / <kbd>→</kbd> now **tilts** a little and the plane **stays** banked; the opposite key tilts it back. Holding at full bank still rolls.

- `2026-12-16 11:40` **Leichte Grafik** für Tablets und ältere Geräte: iPads und Geräte mit wenig Speicher starten damit, und bricht das Laden ab, nimmt der nächste Start sie von selbst. Umstellen unter Einstellungen → **Grafik**.
  - en: **Light graphics** for tablets and older devices: iPads and low-memory devices start with it, and if loading breaks off, the next start switches to it by itself. Change it in Settings → **Graphics**.

### Changed

- `2026-12-20 02:32` Die **Strassen** laden schneller: ihre Randhöhen kommen jetzt **vorgebacken** aus der Pipeline statt beim Start im Browser berechnet zu werden, besonders auf schwachen Tablets spürbar. Die Strasse sieht exakt gleich aus.
  - en: **Roads** load faster: their edge heights now come **pre-baked** from the pipeline instead of being computed in the browser at start, especially on weaker tablets. The road looks exactly the same.

- `2026-12-19 19:42` Die **Übergänge** zwischen den Szenen im **Intro** werden **weich**: statt eines Schnitts auf Schwarz blendet der Bildschirm jetzt aus und wieder ein.
  - en: The **transitions** between scenes in the **Intro** are now **soft**: instead of a cut to black, the screen now fades out and back in.

- `2026-12-19 16:48` Die **Debug-Anzeige** bleibt eingeschaltet, wenn Du die Seite neu lädst: das Spiel merkt sich den Schalter in den Einstellungen (und <kbd>Ctrl</kbd>+<kbd>D</kbd> / <kbd>F3</kbd>).
  - en: The **debug panel** stays on when you reload the page: the game remembers the switch in Settings (and <kbd>Ctrl</kbd>+<kbd>D</kbd> / <kbd>F3</kbd>).

- `2026-12-19 13:49` Mit der Grafik **leicht** (schwache Geräte) zeigt das Laden nur den Ladebalken, ohne **Bilder aus dem Spiel**, und hinter dem Menü steht ein ruhiges Bild statt der **Rundfahrt**: Das spart Speicher und Rechenzeit.
  - en: With **light** graphics (weak devices) loading shows only the progress bar, without the **pictures from the game**, and the menu sits on a still frame instead of the **tour**: this saves memory and computing time.

- `2026-12-19 09:01` Das **Sissler Wappen** auf den Infostelen am Dorfeingang ist jetzt **originalgetreu** gezeichnet: grüner Schild, der weisse Rhein mit der einmündenden Sissle und oben links das dreizackige **Fischspeereisen**.
  - en: The **Sisseln coat of arms** on the info steles at the village entrance is now drawn **true to the original**: a green shield, the white Rhine with the Sissle flowing into it and the three-pronged **fish spear head** in the upper left.

- `2026-12-19 03:22` Die **Strassenmarkierungen** und **Kreuzungsscheiben** kommen jetzt **vorgebacken** aus der Pipeline: die Welt lädt einige Sekunden schneller, besonders auf schwachen Tablets.
  - en: Road **markings** and **junction discs** now come **pre-baked** from the pipeline: the world loads a few seconds faster, especially on weaker tablets.
- `2026-12-19 00:33` Die **Infotafeln** am Dorfeingang und -ausgang von **Sisseln** sehen jetzt aus wie in echt: hohe **Stele** mit Wappen, „Herzlich willkommen“ und blauer Welle, der **Bildschirm** seitlich zur Strasse; in der Adventszeit mit **Adventskranz**.
  - en: The **info boards** at the entrance and exit of **Sisseln** now look like the real ones: a tall **stele** with the coat of arms, "Herzlich willkommen" and the blue wave, the **screen** hanging out sideways towards the road; in Advent with an **Advent wreath**.
- `2026-12-18 23:49` Die **Strassenmarkierungen** sind beim Laden schneller gebaut: das Spiel ist **gut eine Sekunde früher** fahrbereit.
  - en: The **road markings** are built faster while loading: the game is driveable **over a second sooner**.
- `2026-12-18 22:52` Im **leichten Grafikprofil** lädt die Welt schneller: die **Felder** liegen fertig berechnet bei, statt beim Start dem Gelände angepasst zu werden.
  - en: In the **light graphics profile** the world loads faster: the **fields** ship already fitted to the ground instead of being fitted at start.
- `2026-12-18 21:23` Die Welt lädt schneller: das **Gelände** an Strassen und Unterführungen kommt fertig berechnet mit, statt beim Start im Browser gebaut zu werden.
  - en: The world loads faster: the **terrain** along roads and underpasses ships precomputed instead of being built in the browser at start.
- `2026-12-18 11:19` Die **Felder** sind beim Laden schneller angepasst: in voller Grafik startet das Spiel bis zu **~4 s früher**.
  - en: The **fields** are fitted faster while loading: with full graphics the game starts up to **~4 s sooner**.
- `2026-12-16 21:10` Das Spiel **lädt schneller**: die **Postauto-Haltestellen** suchen die nächste Strasse nur noch in der Nähe statt in der ganzen Karte, das spart etwa 1-2 Sekunden beim Start.
  - en: The game **loads faster**: the **Postauto stops** look for the nearest road only nearby instead of across the whole map, saving about 1-2 seconds at start.
- `2026-12-16 19:12` Die Welt **lädt schneller**: rund 14 Sekunden weniger bis zum Losfahren (voll 58 → 44 s, leicht 46 → 37 s auf dem Testrechner), auf schwachen Geräten entsprechend mehr. Die Welt sieht exakt gleich aus.
  - en: The world **loads faster**: about 14 seconds less until you can drive (full 58 → 44 s, light 46 → 37 s on the test machine), more on slow devices. The world looks exactly the same.
- `2026-12-16 16:31` Die Welt braucht beim **Laden** weniger **Speicher**: jeder Teil wird gleich zusammengefügt, sobald er fertig ist, statt alle am Schluss. Das hilft iPads, die beim Laden abstürzten.
  - en: Building the world needs less **memory** while **loading**: each part is merged as soon as it is complete instead of all at the end. This helps iPads that crashed while loading.

- `2026-12-16 15:58` Das **Gelände** lädt schneller: die Höhendaten sind rund **2,8 MB kleiner** (neues Format, Höhen auf den Zentimeter genau).
  - en: The **terrain** loads faster: the height data is about **2.8 MB smaller** (new format, heights exact to the centimetre).
- `2026-12-15 19:41` Neue Reihenfolge in **„Sisslerfeld morgen"**: Südspange, Bachem, dann die **Seilbahn** über den Rhein, und zuletzt fährst Du vom deutschen Ufer über die **Rheinbrücke** zurück nach Sisseln. Nach der Seilbahnfahrt wartet Dein Auto auf dem Murger Weg, geh zu ihm und steig mit <kbd>Z</kbd> ein.
  - en: New order in **„Sisslerfeld morgen"**: Südspange, Bachem, then the **cable car** over the Rhine, and finally you drive from the German bank over the **Rhine bridge** back to Sisseln. After the ride your car waits on the Murger Weg, walk to it and get in with <kbd>Z</kbd>.
- `2026-12-15 11:47` Das **Flugzeug** fliegt sich jetzt wie im **Flugsimulator**: <kbd>↓</kbd> zieht die Nase hoch, <kbd>↑</kbd> drückt sie runter, <kbd>Leertaste</kbd> gibt Gas, <kbd>Alt</kbd> nimmt es weg. Gilt für die Super Cub und die Venom.
  - en: The **plane** now flies like in a **flight simulator**: <kbd>↓</kbd> pulls the nose up, <kbd>↑</kbd> pushes it down, <kbd>Space</kbd> opens the throttle, <kbd>Alt</kbd> takes it back. For the Super Cub and the Venom.

### Fixed

- `2026-12-16 16:42` In der **Future**-Tour folgt der gelbe Pfeil jetzt der **Strasse** zur nächsten Station, statt quer über die Felder zu zeigen.
  - en: In the **Future** tour the yellow arrow now follows the **road** to the next station instead of pointing straight across the fields.

### Added

- `2026-12-15 21:01` Neue **FAQ-Seite** unter rhyflitzer.ch/faq/ mit Antworten für Spielende, Presse und Schulen, auch im Info-Dialog verlinkt.
  - en: New **FAQ page** at rhyflitzer.ch/faq/ with answers for players, press and schools, also linked from the About dialog.
- `2026-12-15 15:07` **Loopings** und **Rollen** im Flugzeug: mit genug Tempo (Super Cub ab 137 km/h) trägt <kbd>↓</kbd> die Maschine durch einen ganzen Looping. Wer <kbd>←</kbd> oder <kbd>→</kbd> bei vollem Einschlag länger als eine halbe Sekunde hält (Cub ab 86 km/h, Venom ab 162 km/h), macht eine **Rolle**; loslassen richtet sie wieder auf. Normale Kurven bleiben, wie sie sind.
  - en: **Loops** and **rolls** in the plane: with enough speed (Super Cub from 137 km/h) a held <kbd>↓</kbd> carries it through a full loop. Hold <kbd>←</kbd> or <kbd>→</kbd> at full bank for more than half a second (Cub from 86 km/h, Venom from 162 km/h) and it **rolls**; let go and it levels again. Normal turns stay as they are.
- `2026-12-15 00:01` Neues Auto **Rhy Rumble**, ein **Roadster** von 1930, offen und ab Werk in Rheinblau: ein Vierzylinder mit **105 km/h**, drei Gänge, ein Rumble-Sitz hinten und die Ahooga-Hupe. Lackierbar in jeder Farbe. 3D-Modell „Ford Model A downloadable" von Libau Media (robinmikart, Sketchfab), CC BY 4.0.
  - en: New car **Rhy Rumble**, a 1930s **roadster**, open and Rhine blue from the factory: a four-cylinder with **105 km/h**, three gears, a rumble seat in the back and the ahooga horn. Paintable in any colour. 3D model „Ford Model A downloadable" by Libau Media (robinmikart, Sketchfab), CC BY 4.0.
- `2026-12-14 23:39` Neues Auto **Rhy Katz**, ein **klassischer Sportwagen** der Sechziger ab Werk in **British Racing Green**: ein Reihensechser unter der langen Motorhaube, 240 km/h, vier Gänge, die runden Scheinwerfer hinter Glasklappen. Lackierbar in jeder Farbe. 3D-Modell „1962 Jaguar XKE Coupe" von tonielpro520 (Sketchfab), CC BY 4.0.
  - en: New car **Rhy Cat**, a **classic sports car** of the sixties in **British racing green** from the factory: a straight six under the long bonnet, 240 km/h, four gears, the round headlamps under glass covers. Paintable in any colour. 3D model „1962 Jaguar XKE Coupe" by tonielpro520 (Sketchfab), CC BY 4.0.
- `2026-12-14 21:56` Neu im Pausenmenü: das **Videostudio**. Es spielt eine vorbereitete **Szene** von selbst ab (fahren mit dem Autopiloten, aussteigen, schweben, umschauen) und **nimmt sie mit Ton auf**. Mit <kbd>C</kbd> und <kbd>B</kbd> wechselst Du dabei die Kamera, <kbd>Esc</kbd> bricht ab. Erste Szene: vom Bahnhof Sisseln zur Plattform Sisslerfeld.
  - en: New in the pause menu: the **video studio**. It plays a prepared **scene** by itself (driving on autopilot, getting out, hovering, looking around) and **records it with sound**. <kbd>C</kbd> and <kbd>B</kbd> still switch the camera, <kbd>Esc</kbd> stops it. First scene: from Bahnhof Sisseln to the Plattform Sisslerfeld.
- `2026-12-14 15:54` Am **Übergang Stein–Bad Säckingen** in „Sisslerfeld morgen" steht jetzt an beiden Enden ein **Fahrverbot** mit der Zusatztafel „Bus, Velo gestattet" — drüberfahren geht trotzdem.
  - en: At the **Stein–Bad Säckingen crossing** in „Sisslerfeld morgen" a **no-vehicles sign** with a „Bus, Velo gestattet" plate now stands at both ends — you can still drive over it.
- `2026-12-14 01:12` Neues Auto **Ente**, ein grauer **Kleinwagen** der Fünfziger mit **Stoffdach**: ein knatternder Zweizylinder vorn, 65 km/h, vier Gänge, und eine Federung, die sich in jede Kurve legt. Ab Werk grau, lackierbar in jeder Farbe. 3D-Modell „Citroen 2cv" von 3DDomino (Sketchfab), CC BY 4.0.
  - en: New car **Tin Snail**, a grey fifties **economy car** with a **canvas roof**: a chugging two-cylinder up front, 65 km/h, four gears, and suspension that leans into every bend. Grey from the factory, paintable in any colour. 3D model „Citroen 2cv" by 3DDomino (Sketchfab), CC BY 4.0.
- `2026-12-14 15:00` Neue **Fahrzeuge** und **Spielmodi** tragen **30 Tage** lang ein **NEU**-Schild (in der Galerie und im Startmenü), bis Du sie einmal gewählt oder gestartet hast.
  - en: New **vehicles** and **game modes** carry a **NEW** label for **30 days** (in the gallery and on the start menu), until you have picked or started them once.
- `2026-12-14 14:23` Im **Debug-Modus** (<kbd>Ctrl</kbd>+<kbd>D</kbd>) zeigt das Höhenlabel der Schweizer Gebäude jetzt das **Baujahr** aus dem Gebäuderegister, z.B. `12.3 m dsm · 1967` oder `· vor 1919`.
  - en: In **debug mode** (<kbd>Ctrl</kbd>+<kbd>D</kbd>) the height label of Swiss buildings now shows the **build year** from the federal building register, e.g. `12.3 m dsm · 1967` or `· vor 1919`.
- `2026-12-14 01:12` Neues Auto **Ente**, ein grauer **Kleinwagen** der Fünfziger mit **Stoffdach**: ein knatternder Zweizylinder vorn, 65 km/h, vier Gänge, und eine Federung, die sich in jede Kurve legt. Ab Werk grau, lackierbar in jeder Farbe. 3D-Modell „Citroen 2cv" von 3DDomino (Sketchfab), CC BY 4.0.
  - en: New car **Tin Snail**, a grey fifties **economy car** with a **canvas roof**: a chugging two-cylinder up front, 65 km/h, four gears, and suspension that leans into every bend. Grey from the factory, paintable in any colour. 3D model „Citroen 2cv" by 3DDomino (Sketchfab), CC BY 4.0.
- `2026-12-14 01:07` Am **Dorfeingang und Dorfausgang von Sisseln** stehen zwei **LCD-Tafeln** an der Hauptstrasse und begrüssen Dich mit Datum und Uhrzeit und Hinweisen der Gemeinde.
  - en: At the **Sisseln** village entrance and exit two **LCD info boards** by the Hauptstrasse now greet you, with the date and time and notes from the Gemeinde.
- `2026-12-13 23:33` Die **Venom** zieht in der Luft ihr **Fahrwerk** ein und fährt es zur Landung wieder aus.
  - en: The **Venom** retracts her **gear** in the air and lowers it again for landing.
- `2026-12-13 23:20` Neues Auto **Rhy Tourer**, ein **Gran Turismo von 1964** ab Werk in **Silberbirke**: ein glatter Reihensechser unter langer Motorhaube, 233 km/h, fünf Gänge, Nussbaum am Armaturenbrett — und Rechtslenker. Lackierbar in jeder Farbe. 3D-Modell „Aston Martin DB5" von AngryBearr (Sketchfab), CC BY 4.0.
  - en: New car **Rhy Tourer**, a **1964 grand tourer** in **silver birch** from the factory: a smooth straight six under a long bonnet, 233 km/h, five gears, walnut on the dash — and right-hand drive. Paintable in any colour. 3D model „Aston Martin DB5" by AngryBearr (Sketchfab), CC BY 4.0.
- `2026-12-13 18:51` Neues Auto **Rhy Pony**, ein **gelbes Cabrio** der Sechziger mit offenem Verdeck und Sitzbank: ein gemütlicher V8 vorn, 185 km/h, vier Gänge, Trommelbremsen. Ab Werk sonnengelb, lackierbar in jeder Farbe. 3D-Modell „1965 Ford Mustang Convertible" von kristian123 (Sketchfab), CC BY 4.0.
  - en: New car **Rhy Pony**, a **yellow** sixties **convertible** with the roof down and bench seats: a lazy V8 up front, 185 km/h, four gears, drum brakes. Sunflower yellow from the factory, paintable in any colour. 3D model „1965 Ford Mustang Convertible" by kristian123 (Sketchfab), CC BY 4.0.
- `2026-12-13 14:16` Im **Zukunfts-Rundgang** reisst das rote **Eröffnungsband** auf der Südspange, wenn Du hindurchfährst: die Hälften fallen flatternd zu den Pfosten. Beim nächsten Rundgang ist es wieder ganz.
  - en: In the **future tour** the red **opening ribbon** on the Südspange tears when you drive through: the halves flap down to the posts. The next tour shows it whole again.

### Changed

- `2026-12-15 11:35` In **„Sisslerfeld morgen"** bleibt der Text einer Station jetzt so lange stehen, wie man zum **Lesen** braucht: kurze Texte rund 9 Sekunden, der lange Text zur **Rheinbrücke** knapp 18 Sekunden.
  - en: In **„Sisslerfeld morgen"** a station's text now stays up as long as it takes to **read**: short texts about 9 seconds, the long **Rhine bridge** text almost 18 seconds.

### Fixed

- `2026-12-15 12:09` In „Sisslerfeld morgen“ verschwindet die **Zufahrt** zur geplanten **Rheinbrücke Sisseln** nicht mehr im **Feld**: Äcker und Wiesen machen der neuen Strasse auf beiden Ufern Platz.
  - en: In „Sisslerfeld morgen“ the **approach road** to the planned **Rhine bridge Sisseln** no longer sinks into the **field**: crops and meadows give way to the new road on both banks.
- `2026-12-15 11:57` In der **Gondelbahn** verschwindet der Rhein nicht mehr aus den Fenstern der Kabine, wenn Du von weit her auf ihn schaust: das Glas wird jetzt immer nach dem Fluss gezeichnet.
  - en: In the **cable car**, the Rhine no longer disappears from the cabin's windows when you look out at it from far away: the glass is now always drawn after the river.
- `2026-12-14 15:11` Der Text auf dem Startbildschirm springt beim Überfahren der Buttons nicht mehr: das Feld hat eine **feste Höhe**.
  - en: The start screen no longer jumps when you hover the buttons: the text box has a **fixed height**.
- `2026-12-13 23:39` Die neuen **Rheinquerungen** bei Sisseln und Stein stehen in der Zukunft jetzt als **massive Brücken** im Fluss: vom Ufer und von der Seite sieht man Träger, Unterseite und Geländer statt nur der Pfeiler.
  - en: Future mode: the new **Rhine crossings** at Sisseln and Stein now stand in the river as **solid bridges** — from the bank and from the side you see the girder, its underside and the parapets, not just the piers.
- `2026-12-13 23:35` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) ist am Ostrand von Sisseln auch der **Block an der Winkelackerstrasse** verschwunden, und die **Höhen-Beschriftungen** der abgerissenen Häuser schweben nicht mehr in der Luft.
  - en: In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) the **block at the Winkelackerstrasse** at the east end of Sisseln is gone too, and the **height labels** of the houses that are not there no longer float in the air.
- `2026-12-13 23:47` Bei der **Seilbahn** enden die Seile jetzt auch in der **Talstation** an einem **Stahlrad**, und die Kabinen fahren an beiden Stationen **um die Räder herum**, statt von einem Seil aufs andere zu springen.
  - en: The **cable car**'s ropes now start on a **steel wheel** in the **valley station** too, and the cabins travel **round the wheels** at both stations instead of jumping from one rope to the other.
- `2026-12-13 22:43` Die **alten Häuser** (und alle Häuser der **1952-Ansicht**) zeigen keine **halben Fenster** mehr: jedes Stockwerk hat sein ganzes Fenster mit Verputz darüber und darunter, statt eines Fensters, das am Boden oder unter dem Dach abgeschnitten ist.
  - en: The **old houses** (and every house in the **1952 view**) no longer show **half windows**: each storey has its whole window with plaster above and below, instead of one cut off at the ground or under the eaves.
- `2026-12-13 22:38` Der **Rhy Boxer** trägt jetzt eine flache **Lufthutze** auf der Motorhaube statt eines klobigen Kastens.
  - en: The **Rhy Boxer** now wears a low **bonnet scoop** instead of a chunky box.
- `2026-12-13 13:56` In der **Venom** reicht der **Tacho** jetzt bis 1200 km/h, der **Nachbrenner** auf <kbd>N</kbd> ist eine richtige Flamme mit Glut am Düsenrohr, und die Verfolgerkamera bleibt bei Tempo näher am Jet.
  - en: In the **Venom** the **speedometer** now reads to 1200 km/h, the **afterburner** on <kbd>N</kbd> is a real flame with a glow at the jet pipe, and the chase camera stays closer to the jet at speed.
- `2026-12-13 10:16` In der Tour von **Sisslerfeld morgen** erscheint der Stationstext nach der Ankunft nur noch ein paar Sekunden; danach verweist die Zeile wieder auf die **nächste Station**.
  - en: In the **Sisslerfeld tomorrow** tour a station's text now shows for only a few seconds after arrival; after that the line points to the **next station** again.
- `2026-12-12 19:54` Die **Beschriftung J-1648** am Venom in Schupfart steht jetzt auf den **Leitwerksträgern**, statt dahinter in der Luft zu schweben.
  - en: The **J-1648 lettering** on the Venom at Schupfart now sits on the **tail booms** instead of floating in the air behind them.

### Added

- `2026-12-13 15:44` Neues Auto **Rhy Wedge**, ein flacher, kantiger **Keil** ab Werk in Schweizer Rot: ein V12 hinter den Sitzen, 290 km/h, fünf Gänge mit träger Kulissenschaltung, Klappscheinwerfer und das niedrigste Dach im Spiel. Lackierbar in jeder Farbe. 3D-Modell „1989 Lamborghini Countach" von SINNIK (Sketchfab), CC BY 4.0.
  - en: New car **Rhy Wedge**, a flat, angular **wedge** in Swiss red from the factory: a V12 behind the seats, 290 km/h, five gears with a slow gated shifter, pop-up lamps and the lowest roof in the game. Paintable in any colour. 3D model „1989 Lamborghini Countach" by SINNIK (Sketchfab), CC BY 4.0.
- `2026-12-13 12:36` Die Tour von **Sisslerfeld morgen** hält jetzt vor der Seilbahn an der geplanten **Rheinbrücke Sisseln** und erzählt dort auch von der zweiten Querung zwischen **Stein und Bad Säckingen**.
  - en: The **Sisslerfeld tomorrow** tour now stops at the planned **Rhine bridge Sisseln** before the cable car, and tells you about the second crossing between **Stein and Bad Säckingen**.
- `2026-12-13 09:16` Neues Auto **Rhy Boxer**, eine blaue **Rallye-Limousine** auf goldenen Felgen mit hohem **Heckflügel**. Allradantrieb, der an der Strasse klebt, ein Boxermotor, der grummelt, sechs Gänge und 250 km/h. 3D-Modell „2006 Subaru Impreza WRX STI" von iammoney45 (Sketchfab), CC BY 4.0.
  - en: New car **Rhy Boxer**, a blue **rally saloon** on gold wheels with a tall **rear wing**. All-wheel drive that sticks to the road, a boxer engine that rumbles, six gears and 250 km/h. 3D model „2006 Subaru Impreza WRX STI" by iammoney45 (Sketchfab), CC BY 4.0.

- `2026-12-12 23:42` Im Hauptmenü startet **Zeitreise** jetzt beide Reisen: **1952** (freie Fahrt in Sisseln) und **Zukunft**. In 1952 stehen nur noch die Häuser von **Sisseln**; <kbd>Ctrl</kbd>+<kbd>Y</kbd> wechselt weiterhin.
  - en: **Time travel** in the main menu now starts both trips: **1952** (free driving in Sisseln) and the **Future**. In 1952 only **Sisseln**'s houses stand; <kbd>Ctrl</kbd>+<kbd>Y</kbd> still switches.

- `2026-12-12 22:23` Die **Venom J-1648** fliegt: <kbd>E</kbd> beim Denkmal in Schupfart, mit **Düsenlärm** und **Nachbrenner** auf <kbd>N</kbd>.
  - en: The **Venom J-1648** flies: <kbd>E</kbd> by the display at Schupfart, with a **jet roar** and an **afterburner** on <kbd>N</kbd>.

- `2026-12-12 21:00` Die **Venom J-1648** steht jetzt in der **Sprungliste** (<kbd>J</kbd>) unter Schupfart, bei den **Sehenswürdigkeiten** und kommt ab und zu als **Checkpoint** in einer zufälligen Strecke vor. In der 1952-Ansicht fehlt sie, wie der Jet selbst.
  - en: The **Venom J-1648** is now in the **jump list** (<kbd>J</kbd>) under Schupfart, among the **sights**, and now and then turns up as a **checkpoint** on a random course. It is not there in the 1952 view, just like the jet itself.

- `2026-12-12 19:50` Mit <kbd>J</kbd> im **Flugzeug** springst Du jetzt **in die Luft** über das Ziel: die Super Cub erscheint rund 150 m darüber und fliegt gleich weiter.
  - en: <kbd>J</kbd> in the **plane** now beams you **into the air** above the target: the Super Cub appears about 150 m over it and flies on at once.
- `2026-12-12 14:20` Ein Klick auf die **Versionsnummer** zeigt die **Neuigkeiten** der letzten Versionen.
  - en: Click the **version number** to see **what's new** in the latest versions.

### Changed

- `2026-12-13 09:18` Die Tour von **Sisslerfeld morgen** startet jetzt am **Smile-Kreisel** bei Sisseln: auf der Laufenburgerstrasse südwärts und dann auf die **Südspange**.
  - en: The **Sisslerfeld tomorrow** tour now starts at the **Smile-Kreisel** by Sisseln: south on the Laufenburgerstrasse and onto the **Südspange**.

- `2026-12-12 23:01` In der **Fahrzeugwahl** fallen die leeren grauen **Quadrate** unter «Garage» weg; Du wählst ein Fahrzeug mit den Pfeilen oder über **Alle Fahrzeuge**.
  - en: The empty grey **squares** under "Garage" in **Choose car** are gone; pick a vehicle with the arrows or through **All vehicles**.
- `2026-12-12 19:37` Im **Super-Cub-Cockpit** (<kbd>C</kbd>) ist das Flugzeug beim **Umschauen** jetzt ganz: hinter dem Sitz liegen **Heckrumpf**, Seitenleitwerk und Höhenleitwerk, die **Flügelstreben** reichen bis zum Rumpf, der Flügel bis zur Spitze, und <kbd>B</kbd> schaut vom Sitz aus nach hinten.
  - en: In the **Super Cub cockpit** (<kbd>C</kbd>) the plane is now whole when you **look around**: the **rear fuselage**, fin and tailplane lie behind the seat, the **wing struts** run down to the fuselage, the wing out to its tip, and <kbd>B</kbd> looks back from the seat.

- `2026-12-12 19:17` Das **Nitro** der **Super Cub** ist jetzt **unendlich**: <kbd>N</kbd> gedrückt hält, solange es gehalten wird — keine Tankanzeige mehr im Flug, der **Jet** bekommt später einen **Nachbrenner**.
  - en: The **Super Cub's nitro** is now **endless**: holding <kbd>N</kbd> boosts for as long as it is held — no tank row in the HUD while flying; the **jet** gets an **afterburner** later.

- `2026-12-12 19:16` <kbd>Strg</kbd>+<kbd>H</kbd> blendet jetzt auch die **Ortsnamen** mit **Höhe ü. M.** aus (und wieder ein) – genau wie bei der Kamerafahrt.
  - en: <kbd>Ctrl</kbd>+<kbd>H</kbd> now also hides the **place names** with their **altitude** (and brings them back) – just like during camera-path playback.

- `2026-12-12 15:55` Der **Propeller** der Super Cub klingt jetzt wie ein echter: im **Steigflug** wird der Ton tiefer und lauter, im **Sinkflug** höher, mit leisem **Fahrtwind** dazu.
  - en: The Super Cub's **propeller** now sounds like a real one: **climbing**, the tone drops and gets louder; **sinking**, it rises, with a soft **wind rush** on top.

- `2026-12-12 14:21` Im **Super-Cub-Cockpit** (<kbd>C</kbd>) liegt die Anzeige mit Höhe und Gas jetzt auf der **Blendschutzkante**, alle vier **Uhren** bleiben lesbar, und durchs **Dachfenster** sieht man den sonnenbeschienenen **gelben Flügel** mit seinen Rippen statt eines grauen Balkens.
  - en: In the **Super Cub cockpit** (<kbd>C</kbd>) the height and throttle plate now sits on the **glareshield**, so all four **gauges** stay readable, and the **skylight** shows the sun-lit **yellow wing** with its ribs instead of a grey bar.

- `2026-12-11 22:10` The **Super Cub cockpit** (<kbd>C</kbd>) is now a real cabin: a low cream **panel** with four **live gauges** (airspeed, altitude, rpm, compass), the yellow nose and spinner ahead, and a **skylight** with the wing overhead.

- `2026-12-10 21:45` The **About** credits now name the **landmark churches** (Fridolinskapelle Sisseln, the two churches in Stein) as the shipped swissBUILDINGS3D models, instead of the Holzbrücke reference cage.

- `2026-12-10 20:05` The **Super Cub** now sounds like a **propeller plane**: an engine drone and a propeller beat that rise with the throttle, no more helicopter thump.

- `2026-12-10 16:53` Der **Weihnachtsbaum** beim Depot ist jetzt **30 m hoch** und voll geschmückt: fünf Astkränze, grosse Kugeln, eine **Lichterkette** in Spiralen um den Baum und ein grösserer Stern.

### Added

- `2026-12-11 01:23` In the **steam loco**, <kbd>C</kbd> now cycles five views: chase, cab, **chase near**, **high behind** and **drone** (<kbd>Shift</kbd>+<kbd>C</kbd> backwards). Holding <kbd>B</kbd> works in all of them.
- `2026-12-12 13:51` **Zürich PoC**: the **Ulmbergtunnel** can be **driven through**, in both directions — the car follows the real tunnel floor from swissTLM3D instead of the hill above it, and the houses on the Ulmberg no longer stop it down there. Every road and rail tunnel of the city now comes from data, with its **portals** marked.
- `2026-12-12 13:46` Hold <kbd>N</kbd> in the **Super Cub** for a short **nitro boost**: about 1.5x thrust, a blue **flame** at the exhaust and a louder engine, out of the plane's own **tank** that is full when you board and shows in the HUD. The car's tank stays as you left it.
- `2026-12-11 22:52` The **Super Cub** now lands and takes off on **every road**: a motorway carriageway is easy, a narrow lane wants its centreline and your nose straight along it. Buses, bridge rails and lamps **damage** the plane like the car instead of ending the flight, and the damage bar shows it while you fly.
- `2026-12-11 01:41` The **steam loco** now **crashes** into the parked car and Postautos standing on its track and stops dead at the nose, and knocks **Robidogs** and benches flying like the car does.

- `2026-12-10 23:09` In the **cockpit** views of the car and the **Super Cub** you can now **look around**: hold the mouse button and drag (on a phone: swipe) and the view turns left, right, up and down; let go and it glides back to the front. <kbd>F1</kbd> lists it as <kbd>Drag</kbd>: look around.

- `2026-12-10 22:10` Press <kbd>C</kbd> in the **Super Cub** to switch the **camera**: chase, near, **cockpit** (the pilot's seat with the instrument panel and the propeller in front), drone and side. <kbd>Shift</kbd>+<kbd>C</kbd> goes back.

- `2026-12-10 21:47` The old Swiss Air Force jet **Venom J-1648** with its **shark mouth** now stands on its mount beside the restaurant at **Flugplatz Schupfart**.

- `2026-12-10 20:11` Hold <kbd>B</kbd> in the **Super Cub** to **look back**, like in the car and the helicopter.

- `2026-12-10 19:37` A running **Advent gift** now shows as a small **chip** at the top left with its **countdown** (for example 🚀 Turbo 1:12) and the door message says it **works right away**.

- `2026-12-10 14:00` „Sisslerfeld morgen“ hat zwei neue **Rheinquerungen**: eine **Strassenbrücke bei Sisseln** und einen **Übergang Stein–Bad Säckingen**, der nur für **Bus, Velo und Fussgänger** ausgeschildert ist — mit dem Auto geht es trotzdem drüber, wie über die Holzbrücke. Beide stehen nur in der Zukunft; die Tafeln und der Abschnitt „Über das Spiel“ nennen den Plan und sagen, dass die **Lage geschätzt** ist.

### Fixed

- `2026-12-12 20:09` Die **Felder** liegen jetzt auf dem Boden, statt wie beim Staffelweg am **Flugplatz Schupfart** darüber zu schweben.
  - en: **Fields** now lie on the ground instead of floating above it, as they did beside the Staffelweg at **Flugplatz Schupfart**.

- `2026-12-10 20:05` Die **Graspiste** in Schupfart ist jetzt gemähtes **Gras** mit **Mähstreifen** statt einer unnatürlich grünen Fläche — sie passt sich dem Stil und der Jahreszeit an, wie die Wiese drumherum.

- `2026-12-10 16:59` The cable car's two ropes on the German side now end on a **steel wheel** in the top station instead of stopping in mid-air.

- `2026-12-10 16:52` The **Sprungschanze** is a **wooden ramp** now: a 9 m plank deck with side boards on an open timber frame, built-looking from every side (#1728).

- `2026-12-10 10:46` **Change vehicle** from the **steam train**: the preview car now stands at your parked car, no longer at the locomotive, and your car stays where you left it.
- `2026-12-10 14:23` While **riding the cable car** over the Rhine, <kbd>U</kbd> no longer shows a **pontoon bridge** prompt or does anything mid-air; it works again as soon as you arrive.

- `2026-12-10 14:15` In the **cable car** you now see the cabin's **floor**, walls and windows from inside; the view over the Rhine stays clear.

- `2026-12-10 13:53` The cable-car station of the future tour now says how to go on: get out with <kbd>Z</kbd>, walk to the **cabin**, press <kbd>E</kbd>; on touch it names the **buttons**.

- `2026-12-10 10:50` Landing **hard** now hurts: a fall from a high edge (about **9 m** or more) damages the car, while the **Sprungschanze** jump still lands for free.

- `2026-12-10 09:32` Newly generated maps now show **every building**, also houses on footpaths and in the second row, so residential quarters have no more **gaps**. The < 20 m² and `roof`/`carport` rules stay; existing worlds update on the next rebuild.

- `2026-12-10 09:01` In a **generated world** every **railway station and halt** is now in the **J list**, also small S-Bahn stops like Kehrsatz Nord. Worlds already built show them after a rebuild.

### Removed

- `2026-12-06 10:12` **Rhyflitzer FM Cruise** spielt **„The 1980s Soft Rock Groove“** nicht mehr: Als einziger Track hatte er **Gesang**, alle anderen sind instrumental.

### Added

- `2026-12-10 14:43` **Stein** and the **Bad Säckingen** old town now show **every house**, not only the ones along the main road.
- `2026-12-10 14:01` Add `?patrol=1`: the car **patrols** the roads on its own, in loops around where it starts, and lists what looks **wrong** — a floating house, ground showing through the water, a step at a bridge end, grass over the road, a fall, a sunk or a stuck car. The panel keeps the **findings** across a reload, copies them to the clipboard and empties on request. `?pcx=`, `?pcz=` and `?pr=` set the centre and the radius; any driving key hands the car back.
- `2026-12-10 13:46` **About** has a new tab **Data sources**: every geodata source by country, and what it does in the game.
- `2026-12-10 09:11` In **generated worlds** a railway station is now recognisable: **platforms**, platform roofs and a blue **station board** with its name. Existing worlds: after a rebuild.
- `2026-12-09 23:30` In the **helicopter**, <kbd>Q</kbd> and <kbd>E</kbd> slide **sideways** without turning the nose, and holding <kbd>B</kbd> **looks back**.
- `2026-12-09 22:54` The **debug panel** (<kbd>Ctrl</kbd>+<kbd>D</kbd>) now also shows your **screen** (window size, pixel ratio) and **device** (CPU cores, graphics chip), and says **n/a** for memory where the browser does not report it. The <kbd>?</kbd> legend explains all of these lines.
- `2026-12-09 16:37` The **Königsweg** dips under the railway at the southern edge of the map at last; it now runs on into the **farm track** beyond it.

- `2026-12-09 16:24` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) the **car parks** of Sisseln and the other Swiss villages are gone, so no paved lots stand next to the old houses.

- `2026-12-09 15:39` **Nitro** (<kbd>N</kbd>) now comes from a **tank** in time trial and Blitz; in multiplayer the host picks **tank or unlimited**.
- `2026-12-09 15:33` New multiplayer mode **Fahnenklau**: bump the car with the **flag** on its roof to steal it, first to hold it 60 s wins.
- `2026-12-09 12:43` Im **Frachtlift** im Reservoir Hübel beschleunigt gehaltenes <kbd>N</kbd> die **Fahrt** auf das **Dreifache** – loslassen, und es geht normal weiter.
- `2026-12-09 09:40` On a **phone or tablet** the start screen now says the game is **best played on a computer with a keyboard**, with a **Share link** button to send it on or keep it for later. You can still start right away; × hides the note.
- `2026-12-08 21:29` The HUD shows your **altitude** in m ü. M. – in the car, on foot, hovering, in the helicopter and in the steam loco – and every **village sign** shows how high the village lies.

- `2026-12-08 20:50` The **random course** now reaches the whole map: far places like **Mumpf** (under the A3 bridge) and **Flugplatz Schupfart** can be checkpoints, as can the **Fridolinskapelle** and the **Rhine bank** in Sisseln.

- `2026-12-08 20:34` Hold <kbd>N</kbd> in the **steam loco** for **nitro**: it pulls harder and runs up to 108 km/h, then settles back to 80 when you let go.

- `2026-12-08 20:32` Auf dem **Flugplatz Schupfart** wartet ein kleines **Flugzeug**: hinfahren, <kbd>E</kbd> drücken, mit <kbd>W</kbd> Gas geben, über die Graspiste abheben und wieder **landen**. Zu hart aufgesetzt? Dann steht es wieder vor dem Hangar.

- `2026-12-08 20:18` New multiplayer mode **Sumo**: two players, a 40 m ring, push the other car out; best of three, at a place drawn per match.

- `2026-12-08 18:31` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) **Bodenackerstrasse 6** and the **Rhyblick row houses** in Sisseln are gone, stair hall and lift included; whoever is inside steps out onto the road.

- `2026-12-08 18:27` In the **Seilbahn** cabin a phone shows only **look around** and pause, <kbd>J</kbd> no longer drops you mid-air, and the first **mast** now stands on the meadow instead of in the riverside forest.

- `2026-12-08 14:41` **Sun shadows** in the **Original** look: houses, trees and the car now cast soft shadows on roads and meadows.
- `2026-12-06 23:38` Im Dezember steht beim Fahrzeug-Depot ein grosser **Weihnachtsbaum** mit **Adventskalender**: hinfahren, <kbd>E</kbd> drücken und das Türchen des Tages öffnen; dahinter warten Turbo, stärkerer Nitro, Winterreifen und mehr. Verpasste Türchen lassen sich nachholen, kommende nie.
- `2026-12-06 22:09` The **Original** look's ambient light now comes from an **evening sky**: walls facing the sun glow **warm**, walls facing away turn **blue**, clearly visible instead of barely.
- `2026-12-06 21:25` In the **Original** look the ambient light now comes from a real **sky**: walls facing the sun are a touch **warmer**, walls facing away a touch **cooler**. Same overall brightness as before.

- `2026-12-06 12:19` In the **Original** look, houses now sit on the ground: **soft shading** at the wall foot, under the eaves and in inner corners.

- `2026-12-06 11:28` **Sisslerfeld tomorrow** now ends with a ride on the **Seilbahn** over the Rhine: get out at the valley station by the DSM, press <kbd>E</kbd> at the waiting cabin and float across to the German bank. The cable car was studied in 2023 and dropped in 2026 - it runs only in the game, and only during the tour.

- `2026-12-05 21:58` Old **farmhouses** now show a **photo facade** with wooden shutters, taken from a street photo of Hauptstrasse 20 in Sisseln (Mapillary, CC BY-SA 4.0, credited in About).

- `2026-12-05 18:49` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) stehen **Hallenbad Sissila**, **Radaranzeige** und **Straussenfarm** nicht mehr; ihre Sprungziele und Zäune sind weg.
- `2026-12-05 18:06` New on the start screen in Hochrhein: **Sisslerfeld tomorrow**, a guided drive to the finished **Südspange** and the imagined **Bachem halls**, with a closing text and the way back to the main menu. No clock, no score; <kbd>Esc</kbd> → End tour brings today's world back.
- `2026-12-04 16:08` Generated worlds: houses with an OSM **roof shape**, **colour** or **material** now look like it, **hipped roofs** included.
- `2026-12-04 15:32` Im **Region-Editor** legst Du **Sprungziele** fest (Strasse und Hausnummer). Sie reisen im Teilen-Link mit und erscheinen in Deiner Welt mit Namen, wenn Du <kbd>J</kbd> drückst.
- `2026-12-04 14:25` An manchen **Wintertagen** liegt eine dünne **Schneedecke** auf Wiesen, Feldern und Hausdächern; Strassen, Wasser und Kies bleiben frei. Zum Testen `?snow=1` (immer an) bzw. `?snow=0` (immer aus).
- `2026-12-03 21:15` In der **Rangliste** im Rennen steht die **Distanz** zum nächsten Checkpoint jedes Gegners auf einer zweiten Zeile unter dem Namen, mit **Tausendertrennzeichen** (1’250 m) — auch am Handy; in Deiner Zeile steht dort der Abstand nach vorne.
- `2026-12-03 17:12` Im **Region-Editor** sucht das neue Feld oben nach **Ort** oder **PLZ**: <kbd>↓</kbd> und <kbd>Enter</kbd> wählen ein Ergebnis, die Karte springt dorthin und der Rahmen sitzt in der Mitte.
- `2026-12-03 15:49` Im **Editor** setzt ein Tipp oder Klick auf die Karte den Rahmen dorthin, und weit herausgezoomt verschwinden die Eck-Griffe, damit sich der **Rahmen** wieder verschieben lässt. Mit <kbd>Shift</kbd> und den Pfeiltasten änderst Du die Grösse.
- `2026-12-03 14:21` Im Rennen zeigt die Uhr-Tafel oben rechts eine **Rangliste**: Dein Platz gross, darunter eine Zeile pro Spieler mit Checkpoints und Abstand, Deine Zeile hervorgehoben.
- `2026-12-03 14:18` Im Mehrspieler zündet <kbd>3</kbd> eine **Leuchtrakete** über dem Auto: in der eigenen Farbe, mit Rauchspur und einem Ring auf der Karte der anderen (10 s Abklingzeit); ein Hinweis zeigt die Taste. Im Riesenrad-Raum bleibt <kbd>3</kbd> das Feuerwerk.
- `2026-12-02 16:01` The host picks **Strecken der Reihe nach** or **Zufällige Checkpoints** in the multiplayer lobby; guests see the mode.
- `2026-12-02 13:43` Von **Dezember bis Februar** zeigt die Landschaft **Winter**: Laubbäume stehen kahl, Tannen bleiben grün, Wiesen und Felder sind fahl gelbbraun. Zum Testen `?season=winter`.
- `2026-12-01 22:15` Press <kbd>U</kbd> at another Rhine bank to **move the pontoon bridge** there; the old one comes down, in multiplayer too.
- `2026-12-01 09:41` Im **Debug-Panel** (<kbd>Ctrl</kbd> <kbd>D</kbd>) springt die neue Zeile **Kreuzungen** direkt zu den A3-Brücken bei Stein und den anderen vermessenen **Brückenpaaren**.
- `2026-11-30 15:37` In einer **im Editor erstellten Welt** zählt die anonyme Statistik jetzt auch die **Namen ihrer Gemeinden**, nie die Welt-ID oder den Link. So steht unter **Über → Anonyme Statistik**.
- `2026-11-28 20:39` **Bad Säckingen** und der **Hotzenwald**-Hang haben jetzt echtes Gelände aus dem **DGM1** des LGL Baden-Württemberg statt einer flachen Ebene; der Bergsee liegt auf seiner richtigen Höhe.

### Fixed

- `2026-12-10 08:53` Where the **Königsweg** bends into the **farm track** under the railway, a **retaining wall** now holds the bank; no more open earth face.
- `2026-12-10 01:27` At the **Ankengasse** the railway embankment is whole again: a nearby road no longer cuts a **2.6 m dent** into it, and the **rail bridge** sits on the ground.
- `2026-12-09 23:40` Under water, the **riverbed** now runs on under the **Fridolinsbrücke** instead of rising to a 6 m **ridge**, and the stone piers stand in it.
- `2026-12-09 16:31` The **tutorial** now always runs in today's world: <kbd>Ctrl</kbd>+<kbd>Y</kbd> is refused while it runs, and starting it switches **1952** off, so the **Plattform photo** can always be taken.
- `2026-12-09 12:56` Tyre stacks you knock over on the Crash-Platz now **fall for everyone** in a **multiplayer** session, not only on your screen.
- `2026-12-09 12:44` In multiplayer every player can lay their own **pontoon bridge**, up to four at once, and <kbd>U</kbd> moves only your own. Taking a bridge down now lets a car still on its water part fall into the **Rhine** instead of floating on thin air.
- `2026-12-09 11:25` Without the height data, the ground beside the roads no longer rises into the **Bodenackerstrasse row houses**: **road profiles** run only on the real terrain.
- `2026-12-08 19:42` Walking in and out of the rooms below no longer slowly **uses up graphics memory**.
- `2026-12-07 23:25` Behind the **Kapfstrasse** railway underpass the road no longer drops over a **1.5 m step** where the cut ends; it now ramps back up to the ground.
- `2026-12-06 23:56` On the **Holzbrücke** the car no longer **tips towards the river** when it stops against the wall or a **chapel**; it stays level on the deck.
- `2026-12-06 11:21` Die **Sprungschanze** steht nicht mehr im Fahrzeug-Depot: Sie ist auf eine Wiese nordwestlich davon umgezogen, <kbd>J</kbd> bringt Dich weiterhin auf den Anlauf. Das **Depot** ist jetzt **durchgehend geteert**, ohne Feld- und Wiesenstreifen.
- `2026-12-05 22:06` Im **Mehrspieler** hält das **Pausenmenü** das Spiel nicht mehr an: die anderen fahren weiter und das **Rennen** läuft weiter, auch wenn der Host das Menü offen hat. Dein Auto **bremst** bis zum Stillstand und bleibt stehen, bis Du weiterfährst.
- `2026-12-05 21:53` Im Rennen bleibt die **Pause**-Taste auf dem Desktop unter der **Rangliste** sichtbar statt darunter zu verschwinden; das **Navi** rückt mit.
- `2026-12-05 19:18` Im **Mehrspieler** öffnet <kbd>Esc</kbd> nach Deinem **Zieleinlauf** wieder das **Pausenmenü**, auch solange die anderen noch fahren; Einstellungen und Musik sind erreichbar. Neu starten gibt es im Mehrspieler-Rennen weiterhin nicht.
- `2026-12-05 19:04` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) verschwinden die **Bushaltestellen** samt Zickzacklinie, Wartehäuschen und Fahrplan — passend dazu, dass dort keine **Postautos** fahren.
- `2026-12-05 18:27` Sprünge zu einer **Adresse** zählt die **Statistik** nur noch als „Adresse“, nie mit Strasse und Hausnummer, auch wenn Du das Ziel mit <kbd>J</kbd> wählst.
- `2026-12-05 18:16` In einem **Rennen mit vier Spielern** liegt die **Rangliste** nicht mehr über dem **Navi** (<kbd>I</kbd>): das Navi rutscht automatisch unter die Tafel.
- `2026-12-04 20:57` Die **T-Kreuzung** am Schweizer Ende der **Fridolinsbrücke** ist wieder eben: keine unsichtbare **Wand** mehr, das Auto fährt ohne Sprung von der Brücke auf die Schaffhauserstrasse.
- `2026-12-03 17:25` Die zwei **Autobahnbrücken** der A3 über die **Kaistenbergstrasse** haben keine erhöhte graue **Platte** mehr quer über der Fahrbahn: beide Fahrbahnen liegen auf gleicher Höhe, auch bei den drei weiteren Brückenpaaren ohne gemessene Höhen.
- `2026-12-03 16:21` Bei der **A3-Brücke** bei Stein hängen keine **grauen Platten** mehr am Hang: die Strassenscheiben an den **Brückenenden** ragen nicht mehr unter die Fahrbahn.
- `2026-12-03 15:37` Der **Fussgängersteg** unter der **A3** an der Gartenstrasse führt nicht mehr in die Autobahn hinauf: das Auto sinkt dort nicht mehr unter die graue Fahrbahn, der **Weg** bleibt auf Bodenhöhe.
- `2026-12-03 14:02` Die **Karte** bleibt beim **Hineinzoomen** scharf: Strassen, **Beschriftungen** und Grenzen werden auf der grossen Karte (<kbd>Tab</kbd>) und der Minikarte (<kbd>+</kbd> / <kbd>-</kbd>) in Bildschirmauflösung gezeichnet statt vergrössert.
- `2026-12-03 12:20` Die **Kreuzung** am Schweizer Ende der **Fridolinsbrücke** hat keine **Rippen** mehr: wo sich schräge Strassen überlappen, fährt man jetzt glatt drüber.
- `2026-12-02 14:10` The fire engine's **siren** now shows and sounds for the other players: **blue lights** flash on its car and the siren is heard, quieter with distance.
- `2026-12-02 11:12` Die **T-Kreuzung** am Schweizer Ende der **Fridolinsbrücke** ist eben: keine unsichtbare **Mauer** mehr mitten auf der Schaffhauserstrasse und keine **Mulde** am Ende der Rampe.
- `2026-12-02 11:09` Das **Verlassen** einer **Mehrspieler**-Sitzung fragt jetzt «Multiplayer wirklich verlassen?», und nach einem **Rennen** hat der Knopf **Verlassen** nicht mehr den **Fokus**, so dass <kbd>Enter</kbd> oder <kbd>Space</kbd> Dich nicht versehentlich abmeldet.
- `2026-12-01 21:08` Keine **orangen Dreiecke** mehr am Ufer: der Boden entlang von Flüssen und Seen hat keine **Lücken** mehr, durch die der Abendhimmel schien.
- `2026-12-01 13:02` An den vermessenen **A3-Brücken** zeigt der Boden keine **Risse** mehr, durch die der Himmel schien (die orangen Striche neben der Brücke bei −3372/706), der Blumenrainweg liegt nicht mehr unter dem neuen **Damm** begraben, bei 1000/990 wächst kein Gras mehr durch die Fahrbahn, und die Brücke bricht dort nicht mehr über der **Ausfahrt** ab, die unter ihr durchführt.
- `2026-11-30 23:09` Die **A3** führt bei Stein glatt über die **Zürcherstrasse**: Die beiden Brücken liegen auf ihrer gemessenen Höhe, statt an jedem Ende 2–3 m abzusacken, die Fahrbahnen steigen auf einem Damm zu ihnen an, und auf der Brücke laufen **Fahrstreifen** und Mittellinie ohne Überlappung oder Versatz weiter (auch bei den anderen vermessenen A3-Brückenpaaren).
- `2026-11-30 23:08` Die **Zürcherstrasse** bei Stein hat zwischen der Kreuzung und der Unterführung unter der A3 keinen **Knick** mehr: Die Fahrbahn bleibt auf ihrem Höhenprofil, statt bis zu 1,2 m darüber zu laufen.
- `2026-11-29 17:19` In **Unterführungen** stehen am Fuss der **Wände** keine **Grasspitzen** mehr: Zwischen Fahrbahnrand und Wand liegt der Boden flach, etwa an der **Zürcherstrasse** unter der A3 bei **Stein**.
- `2026-11-29 16:08` Der **Musik**-Knopf auf dem Startbildschirm zeigt nach einem **Rennen** (auch in der **Mehrspieler**-Lobby) wieder richtig an, ob das **Autoradio** läuft, und schaltet es sichtbar ein und aus.
- `2026-11-29 14:59` Die **Zürcherstrasse** bei **Stein** hat neben der A3 keinen **Buckel** mehr: Die Fahrbahn Richtung Osten lag bis zu 3 m zu hoch und stand als Stufe über der Gegenfahrbahn.
- `2026-11-29 14:36` **Unterführungen** haben **Betonwände** statt bunter Steinmauern, und moderne **Strassenbrücken** sind aus Beton, etwa die A3 über der **Zürcherstrasse** bei **Stein**; alte Steinbrücken und die Holzbrücke bleiben, wie sie sind.
- `2026-11-27 17:05` Auf der **Laufenburgerstrasse** zwischen **Sisseln** und **Eiken** schaut kein **Gras** mehr durch die Fahrbahn; dasselbe gilt überall, wo eine geglättete Strasse nahe an einer Bahnbrücke oder Unterführung vorbeiführt.
- `2026-11-27 16:28` **Rhyflitzer FM**: **Rock** und **Cruise** werden nach dem letzten Lied nicht mehr stumm, sondern fangen wieder vorne an; mit <kbd>7</kbd> springst Du vom ersten Lied zum letzten zurück.

### Changed

- `2026-12-09 14:34` Das **Flugzeug** in Schupfart ist jetzt gelb mit schwarzem Blitz und hat Rumpf, Leitwerk und Räder, die man erkennt; die **Kamera** sitzt näher dran, <kbd>J</kbd> stellt das Auto schräg hinter die linke Flügelspitze, und die Halle daneben sieht aus wie ein **Hangar**.
- `2026-12-07 23:04` On a phone held upright the **debug panel** (`?debug`) starts **folded** to one line; a tap opens it, and the **?** shows the legend in place of the values.
- `2026-12-04 19:31` Die anonyme **Statistik** zählt jetzt auch, wie viele **Minuten** gespielt werden (nur bei sichtbarem Tab und mit Eingaben in den letzten 5 Minuten); der **Datenschutz**-Text unter «Über» sagt es.
- `2026-12-03 16:12` Die Einstellungen **Ton, Musik, Zufallswiedergabe, Tastenleiste, Hinweise** und der **Sessel auf dem Dach** sind jetzt **Schiebeschalter**: der Knopf zeigt den Zustand, kein «ein/aus» mehr als Text. Auch per <kbd>Tab</kbd> und <kbd>Leertaste</kbd> bedienbar.
- `2026-12-02 14:15` Das **Fahrzeug-Depot** steht jetzt auf einer **ruhigen Wiese** westlich des DSM-Areals, weit weg von der Strasse: Wer vorbeifährt, ruckelt nicht mehr. Mit <kbd>J</kbd> kommst Du trotzdem direkt hin.
- `2026-11-28 17:09` Die **Hochrhein**-Karte **lädt rund 3 Sekunden schneller**: Das Gelände unter Unterführungen und Bahndämmen wird nicht mehr doppelt berechnet. Es sieht genau gleich aus wie vorher.
- `2026-11-27 12:18` **Nitro** wirkt jetzt auch **unter Wasser** voll, und Du siehst dort Deine eigenen Flammen, so wie Deine Mitspieler sie schon sahen.
- `2026-11-27 11:26` Im **Mehrspieler** ist das **Namensschild** über einem anderen Auto aus der Nähe kleiner und durchsichtiger, damit man das Auto darunter noch sieht.
- `2026-11-27 10:47` Die Meldung beim Wechsel ins Jahr **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) verrät jetzt auch den **Schwarzweiss**-Look: <kbd>Ctrl</kbd>+<kbd>B</kbd>.
  - en: The notice when switching to **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) now also mentions the **black and white** look: <kbd>Ctrl</kbd>+<kbd>B</kbd>.
- `2026-11-26 15:34` Im **1952**-Modus (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) ist die **Südspange** samt Radweg und Baustellenschildern verschwunden; nur ihr **Einschnitt** bleibt.
- `2026-11-25 22:09` Gebäude mit **Flachdach** am **Hang** stecken nicht mehr halb im Boden: Die **Schule Sisseln** steht jetzt ganz da, und wo ein Gebäude doch unter dem Boden liegt, gibt es keine **unsichtbare Wand** mehr.
- `2026-11-25 09:46` **Bahnbrücken** und **Unterführungen** haben jetzt ihre echte Höhe aus **swissTLM3D**: Die Brücken liegen höher, die Strasse darunter taucht nicht mehr künstlich ab, zum Beispiel in **Stein** und am **Königsweg**.
- `2026-11-24 16:20` Im **Mehrspieler-Rennen** bietet das **Pausenmenü** kein «Rennen neu starten» mehr an: Ein Neustart würde den gemeinsamen Start verlassen.
- `2026-11-24 14:41` Auf dem Handy sitzen die **Steuerelemente** jetzt in den Ecken unten, die **Geschwindigkeit** steht als Zahl zwischen Deinen Daumen statt als Tacho, und die **Karte** ist klein oben rechts; so bleibt die Mitte frei für die Strasse.
- `2026-11-24 14:11` Die **Handy-Steuerung** ist kleiner und **durchsichtig** und blendet aus, wenn Du sie 4 Sekunden nicht anfasst; **Aussteigen**, **Springen** und **Kamera** findest Du jetzt im Menü ☰.
- `2026-11-23 16:35` Ein angeklickter **Einladungslink** tritt jetzt im schon offenen **Tab** bei; der neue Tab sagt nur «Im anderen Tab beigetreten».

### Added

- `2026-11-28 16:43` Mit <kbd>Shift</kbd>+<kbd>C</kbd> schaltest Du die **Kamera** im Auto **rückwärts** durch; <kbd>C</kbd> geht wie bisher vorwärts.
- `2026-11-27 15:33` Jedes neue **Rennen** fährt eine andere **Strecke**: fünf Strecken im Wechsel, vom **Klassiker** bis zum **Bergsee**, und in den **Einstellungen** auf Wunsch eine **zufällige**. Die Bestzeit zählt pro Strecke, und im Mehrspieler-Rennen fahren alle die Strecke des Gastgebers.
- `2026-11-25 21:11` Im **Mehrspieler** genügt jetzt ein **Raumcode** wie `RHY-4827` für alle: Der Gastgeber nennt ihn, die Freunde tippen ihn ein und sind verbunden. Ist der **Vermittler** nicht erreichbar, geht es wie bisher über **Ohne Server verbinden**.
- `2026-11-25 19:20` Im **Mehrspieler** sehen jetzt alle Spieler die **Pontonbrücke** (<kbd>U</kbd>) und können darüber fahren. Jeder darf sie legen oder wieder entfernen — auch wenn gerade jemand darauf fährt.
- `2026-11-25 15:54` Im **Mehrspieler** fällt ein Objekt, das ein anderer Spieler **umfährt**, jetzt auch bei Dir um und steht später wieder auf.
- `2026-11-24 19:07` Grundlage für echte **Brückenhöhen**: Das Spiel bringt jetzt die Brücken und Unterführungen der ganzen Schweiz aus **swissTLM3D** © swisstopo mit, samt der gemessenen Höhe dessen, was darunter durchführt. Zu sehen ist davon noch nichts — die Bahn- und Strassenbrücken werden erst in einem nächsten Schritt darauf gesetzt.
- `2026-11-23 21:12` Du hörst jetzt die **Hupe** des anderen Spielers und die Objekte, die er **umfährt**, wenn er in der Nähe ist — leiser, je weiter er weg ist.
- `2026-11-23 14:54` Im **Mehrspieler** wechselt der Gastgeber den **Spielmodus**, ohne dass jemand neu verbinden muss: Pause → **Modus wechseln (Lobby)** bringt alle in die Lobby, dort startet er **Gemeinsam losfahren** oder **Rennen starten**.
- `2026-11-23 14:19` Im **Mehrspieler-Rennen** listet das HUD unter der eigenen Position jeden **Gegner** auf: wie viele **Checkpoints** er schon passiert hat und wie viele Meter bis zum nächsten — auch wenn er ausser Sicht fährt.
- `2026-11-23 11:26` Im **Mehrspieler-Rennen** bleiben **Helikopter**, **Lok** und **zu Fuss** gesperrt: Von der Startaufstellung bis zum Rennende zeigt <kbd>F</kbd> oder <kbd>Z</kbd> nur noch "Im Rennen nicht möglich". Beim gemeinsamen Herumfahren geht weiterhin alles.
- `2026-11-23 11:02` **Felbi** steht jetzt unter **Über Rhyflitzer → Leute**, als **Hinweisgeber** für Brücken und Unterführungen, die nicht der Wirklichkeit entsprachen.
- `2026-11-22 21:59` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) stehen in **Sisseln** wieder die Häuser, die es heute nicht mehr gibt: nachgezeichnet nach dem Luftbild von 1946 und der **Siegfriedkarte**.
- `2026-11-20 23:46` Im **Mehrspieler** drehen sich jetzt die **Räder** am Auto des anderen Spielers: Sie rollen, beim Rückwärtsfahren rückwärts, und die Vorderräder lenken mit.
- `2026-11-20 23:28` <kbd>C</kbd> schaltet jetzt auch in eine **Seitenansicht**: Die Kamera schwebt links schräg über dem Fahrzeug und zeigt seine Flanke, ideal, um den **Tanklaster** mit ausschwenkendem Anhänger durch die Kurve zu sehen. Mit gehaltenem <kbd>B</kbd> schaust Du von rechts.
- `2026-11-20 22:10` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) ist das **Sisslerfeld** wieder Ackerland: Feldstreifen statt Fabriken und Parkplätze, ohne **DSM-Kamin** und Wasserturm. Auch das Fahrzeug-Depot und die Aussichtspunkte an der Fridolinsbrücke gibt es dann nicht.
- `2026-11-20 21:55` Im Mehrspieler siehst Du alle **Mitspieler** auf der Karte: ein Pfeil in der Farbe ihres Autos auf der **Minikarte** und der grossen Karte (<kbd>Tab</kbd>), dort zusätzlich mit Namen.
- `2026-11-20 15:38` Neuer Lastwagen **Rhy Tanklaster** (englisch Rhy Tanker): ein weisser **Heizöl-Tanklaster** mit orangeroter Binde und einem Deichselanhänger, der in den Kurven **ausschwenkt**. Drei Achsen, höchstens 80 km/h, zäh beim Anfahren und weit in den Kurven; er steckt fast jeden Rempler weg. 3D-Modell „MAN TGX 2010 V8 – High-Detail Semi-Truck" von DevPoly3D (Sketchfab), CC BY 4.0.
- `2026-11-20 11:10` In the **helicopter** and the **steam loco** the key bar now shows how to fly, climb, sink and **land** (<kbd>F</kbd>), or steam, brake and get out. In the settings, „Hinweise wieder zeigen“ is now **„Gesehene Hinweise zurücksetzen“**.
- `2026-11-19 22:19` Ab und zu zeigt ein **Hinweis** oben in der Mitte, was das Spiel noch kann — ein **Tipp** darauf (oder die genannte Taste) führt es gleich aus, das **×** schliesst ihn, und mit „keine Hinweise mehr" ist Ruhe. Abschalten geht auch unter **Einstellungen › Anzeige**.
- `2026-11-19 16:39` Unter **Über → Das Spiel** ist es aufgeräumter: eine kurze Beschreibung, darunter die **Links** zu Midtown Madness, zum NFZ-Artikel und zum YouTube-Kanal als drei Kacheln, dann die **Anonyme Statistik** und der Kontakt je mit eigener Überschrift.
- `2026-11-19 16:19` Unter **Über → Das Spiel** stehen neu der **NFZ-Artikel** «Mit dem Rhyflitzer wird das Fricktal zur Spielwelt» und der **YouTube-Kanal** freax.games.
- `2026-11-19 15:53` Im Startmenü führt neu ein **YouTube**-Knopf direkt zum **freax.games-Kanal** mit den Videos zum Spiel. Auf dem Handy steht er neben dem Welt-Knopf, die Leiste bleibt gleich hoch.
- `2026-11-18 16:27` **Hinweis fürs iPhone:** Wer Rhyflitzer auf dem **iPhone oder iPad** im Browser öffnet, sieht unten im Startmenü jetzt einen Tipp, wie das Spiel als App auf den Home-Bildschirm kommt: **Teilen ⬆ → Zum Home-Bildschirm**. Mit dem **×** verschwindet der Hinweis für immer; in der installierten App und auf allen anderen Geräten erscheint er nie.
- `2026-11-18 15:40` **Rhyflitzer als App:** auf dem Handy lässt sich rhyflitzer.ch jetzt über das Chrome-Menü **„App installieren"** auf den Home-Bildschirm legen, mit eigenem Icon (das gelbe „R" im Sonnenuntergang) und im **Vollbild** ohne Browserleiste. Weil dort die Adresszeile fehlt, gibt es in der App einen Knopf **„Neu laden"** im Startmenü und im Pausemenü. Offline spielen geht nicht, die Welt wird weiterhin geladen.
- `2026-11-18 13:07` Das **Debug-Panel** (Strg+D oder `?debug`) zeigt jetzt auch **Bildrate**, **Grafik-Zahlen** und – wo der Browser es verrät – den **Speicherverbrauch**.
- `2026-11-18 11:04` Von **September bis November** tragen die **Laubbäume Herbstfarben**: Buchen in Gelb, Orange und Rostrot mit ein paar noch grünen, Birken und Pappeln leuchtend gelb, Obstbäume gelb-orange bis rot. Die **Tannen bleiben grün**, und ab Dezember sind alle Bäume wieder grün wie bisher.
- `2026-11-17 22:27` Mit <kbd>Ctrl</kbd> <kbd>Y</kbd> verschwinden auch die **neuen Strassen**: die Autobahn, die **Fridolinsbrücke**, die Strassen im Industriegebiet Sisslerfeld, und die Quartierstrassen enden nach dem letzten alten Haus. Über den Rhein geht's 1952 über die **Holzbrücke**; stehst Du auf einer Strasse, die es noch nicht gab, landest Du auf der nächsten alten. Postautos fahren 1952 keine.
- `2026-11-17 21:30` Im **zweiten Ring** schwebt jetzt **Deep Space Nine** über dem Boden, mit der **Defiant** am Andockring — die Raumstation im halben Massstab (726 m breit, 494 m hoch), das Auto fährt darunter durch. In diesem Raum steigt der **Helikopter** (<kbd>F</kbd>) bis 570 m, also einmal rund um die Station. 3D-Modelle „Deep Space Nine - Star Trek" von rossrobotics und „U.S.S. Defiant" von Feltman_Langer (Sketchfab), beide CC BY 4.0, vereinfacht und komprimiert.
- `2026-11-17 20:38` Neben dem **Atomium** steht der **Manneken Pis** in seiner **Brunnen-Ecke** — lebensgross mit 61 cm, in der Steinnische über dem Becken, hinter dem schmiedeeisernen Gitter, und sein **Wasserstrahl** läuft.
- `2026-11-17 20:20` In den **Einstellungen** lässt sich jetzt der **Sender** direkt wählen: Rhyflitzer FM Mix, Rock oder Cruise, SRF 3 oder Radio Argovia. <kbd>6</kbd> schaltet weiterhin der Reihe nach.
- `2026-11-17 19:42` **Rhyflitzer FM Rock** hat **drei neue Tracks**: **Stadium Scale**, Stadionrock mit Synth-Arpeggio, **Unison Riff**, Nu-Metal wie live in der Arena, und **Motores Relentless**, eine kurze Rallye-Titelmusik.
- `2026-11-17 14:03` Rechts neben den Flaggen in der **Rallye-Halle** läuft ein zweites **YouTube-Short**: Elfyn Evans bei der **Rallye Schweden 2026**, ebenfalls stumm in Schleife, Ton per Klick.
- `2026-11-17 09:43` In der **Rallye-Halle** läuft links neben den Flaggen das **YouTube-Short** der WRC vom Titeltag von Elfyn Evans und Scott Martin, stumm in Schleife. Ein **Klick** auf das Video schaltet den Ton ein.
- `2026-11-17 09:03` In der **Rallye-Halle** hängen über der Ehrentafel jetzt die Flaggen des Weltmeisters 2026: die **walisische Flagge** für Elfyn Evans und der **Union Jack**.
- `2026-11-17 08:49` Die **Menümusik läuft beim Spielstart weiter**, an derselben Stelle und in Radiolautstärke. Ist das Lied zu Ende, geht es ins übliche **Rhyflitzer FM** über; jede Radiotaste ausser der Lautstärke wechselt sofort. Mit ausgeschaltetem Radio endet sie wie bisher.
- `2026-11-16 21:58` Mehrspieler: Ein **Zusammenstoss**, den nur ein Gerät sieht, registriert sich jetzt auch auf dem **anderen Gerät** — das zweite Auto prallt ab, kracht und nimmt Schaden, auch wenn es die Berührung selbst nicht gemerkt hat.
- `2026-11-16 21:33` **Rhyflitzer FM Rock** hat **zwei neue Tracks**: **Hurricane Bloom**, Electro-Disco mit Psychedelic-Gitarren, und **Celtic Jig of Iron**, Hard Rock mit irischer Doppel-Leadgitarre.
- `2026-11-16 17:00` Mehrspieler-Rennen mit **Ergebnis**: Alle sehen dieselbe Rangliste mit Zeiten und Rückstand. Wer 60 Sekunden nach dem Sieger noch fährt oder die Verbindung verliert, ist *nicht im Ziel*. Danach startet der Host eine **Revanche** oder geht **zurück zur Lobby**.
- `2026-11-16 17:00` Neue **Titel- und Menümusik**: **Pulsing Arpeggio** läuft jetzt im Startbildschirm. «Menu / Running Title» bleibt im Radio auf Rhyflitzer FM Cruise.
- `2026-11-16 11:17` Mehrspieler-Rennen: Oben rechts steht jetzt der **Platz** (z. B. *Platz 2/3*) und der **Abstand** zum Auto davor in Sekunden. Der Host prüft jeden Checkpoint mit.
- `2026-11-16 11:54` **Rhyflitzer FM** sendet jetzt auf drei Kanälen: **Rock**, **Cruise** und **Mix** mit allen Tracks. <kbd>6</kbd> schaltet Mix → Rock → Cruise → SRF 3 → Radio Argovia; das Display zeigt Sender und Track. Die **Zufallswiedergabe** gilt je Sender.
- `2026-11-15 23:00` Mehrspieler: Der Host kann jetzt ein **Rennen starten**. Alle stehen nebeneinander am Start, nach **3-2-1-Los!** fahren alle gleichzeitig los zu den Checkpoints.
- `2026-11-15 21:28` **Autos prallen voneinander ab**: beim gemeinsamen Fahren prallt man vom anderen Auto ab und nimmt Schaden wie an einer Wand; ein schweres Fahrzeug lässt sich weniger schieben.
- `2026-11-15 21:28` <kbd>Ctrl</kbd> <kbd>Y</kbd> zeigt die Dörfer auf der Schweizer Seite wie **1952**: Häuser, die erst später gebaut wurden, verschwinden (laut **Gebäuderegister** des Bundes); nochmals drücken bringt **heute** zurück. Mit <kbd>Ctrl</kbd> <kbd>B</kbd> dazu sieht es aus wie ein altes Foto.
- `2026-11-15 20:35` Im Mehrspieler würfelt der **🎲-Knopf** neben dem Namen einen neuen lustigen Namen, und ein eigener Name wie «p1» lässt sich so wieder loswerden.
- `2026-11-15 21:13` **Rhyflitzer FM** hat **sechs neue Tracks**: **Fuzz Riff Breakdown**, zweimal **Pulsing Arpeggio**, **Rising Tension**, **Open Road** und **Night Drive**, von rauem Rock bis zur nächtlichen Trance-Fahrt.
- `2026-11-15 20:40` Auf der **Presseseite** öffnet ein Klick auf ein Bild es **gross im Browser**; ein Klick oder <kbd>Esc</kbd> schliesst es wieder. Herunterladen geht weiterhin über den Link darunter.
- `2026-11-15 20:38` **Rhyflitzer FM** spielt die Tracks jetzt standardmässig in **zufälliger Reihenfolge** und beginnt mit einem zufälligen Track; <kbd>7</kbd> geht weiterhin zum vorherigen zurück. In den Einstellungen schaltet **Zufallswiedergabe** das ab.
- `2026-11-15 20:28` Mehr **Pressebilder**: die Plattform Sisslerfeld aus der Nähe, ein **Luftbild der Felder** im Sisslerfeld und ein **Mähdrescher** auf dem Acker; die Spielszenen zeigen modernere Autos.
- `2026-11-15 20:22` **Rhyflitzer FM** hat einen siebten Track: **Gritty Riffing**, ein rauer Blues-Rock-Instrumental mit **Gitarrensolo**. <kbd>8</kbd> springt zum nächsten Track.
- `2026-11-15 15:15` <kbd>Ctrl</kbd> <kbd>B</kbd> zeigt die Welt in **Schwarzweiss**, wie ein **altes Foto** mit leichter Körnung und dunkleren Ecken; nochmals drücken bringt die Farbe zurück. Tacho und Karte bleiben farbig, und Fotos, die Du dabei machst, werden grau.
- `2026-11-15 15:09` **Pressematerial** unter **rhyflitzer.ch/presse**: Bilder der Plattform Sisslerfeld und weitere Spielszenen in Druckqualität zum Herunterladen, die YouTube-Playlist und die wichtigsten Angaben zum Spiel.
- `2026-11-15 09:54` Im Mehrspieler ist schon ein **lustiger Name** eingetragen; wer einen eigenen tippt, behält ihn.
- `2026-11-14 21:28` Neu: **Ausliefern**. Auf dem Startbildschirm startet **Ausliefern** eine Schicht mit fünf Bestellungen. Ab der Pizzeria führt das Navi zu einer echten Hausadresse, die Zeit läuft, und wer rasant und sorgsam fährt, bekommt mehr **Trinkgeld**: Mit jedem Crash leidet die Pizza, bei 0 % ist sie hin. Der beste Wert wird gespeichert. Während einer Lieferung gehen <kbd>J</kbd>, <kbd>F</kbd> und <kbd>O</kbd> nicht, und <kbd>R</kbd> kostet 15 Sekunden.
- `2026-11-12 15:35` **Gemeinsam losfahren**: sind in der Lobby alle bereit, schickt der Host alle mit einem Klick auf die Strasse. Ihr startet hintereinander am Start, und jeder sieht die **anderen Autos** in ihrer eigenen Farbe fahren — flüssig, auch über eine zappelige Verbindung. Wer das Spiel verlässt, verschwindet bei den anderen.
- `2026-11-12 13:29` **Kamerafahrten** lassen sich jetzt **Bild für Bild** aufnehmen: `scripts/campath_video.py` spielt einen gespeicherten Pfad in exakten 1/60-s-Schritten ab und rendert daraus ein **ruckelfreies 60-fps-Video** — auch auf einem Rechner, der das Spiel selbst nur mit ein paar Bildern pro Sekunde schafft.
- `2026-11-12 10:51` In der **Rally-Halle** hängt jetzt eine **Ehrentafel** für **Elfyn Evans**, **WRC-Weltmeister 2026** (mit **Scott Martin**): eine dunkle Tafel mit goldener Schrift an der Rückwand hinter dem roten Auto.
- `2026-11-12 11:18` Film your own **camera flight**: press <kbd>ü</kbd> wherever you are looking to drop a **waypoint** (nicest while hovering on foot), <kbd>ö</kbd> takes the last one back, and <kbd>ä</kbd> flies the whole path in one smooth sweep with the HUD out of the way. <kbd>Shift</kbd>+<kbd>ä</kbd> records the flight as a video. The path survives a reload, and the debug panel (<kbd>Ctrl</kbd>+<kbd>D</kbd>) can **save it to a file** and load it back.
- `2026-11-12 10:37` On the **Plattform deck** a plate names the **Verein Plattform Sisslerfeld**; <kbd>E</kbd> opens its website in a new tab.
- `2026-11-11 21:47` A **fenced paddock** with eight **ostriches** at the Straussenfarm in Sisseln: they stand, peck and walk, and run off when the car or the walker comes close. <kbd>J</kbd> lists the farm.
- `2026-11-11 19:22` **Radio Argovia** is a third station on the car radio: press <kbd>6</kbd> to cycle Rhyflitzer FM, SRF 3 and Radio Argovia.

### Fixed

- `2026-11-27 15:36` Die **Zürcherstrasse** an der **A3-Kreuzung bei Stein** wird vor der Kreuzung **allmählich schmaler**, statt schlagartig von 9 auf 4.5 m zu springen; ihre gelben **Radstreifen** laufen sauber mit, statt seitlich zu versetzen. Auch auf getrennten Fahrbahnen bleibt jeder **Radstreifen** auf seiner eigenen Fahrbahn.
- `2026-11-26 14:23` Die beiden **Fahrbahnen der A3** liegen nicht mehr übereinander: Sie treffen sich in der Mitte auf gleicher Höhe, mit zwei **Mittellinien** nebeneinander, statt dass die eine **Fahrbahn** mit ihren Linien über die andere ragt und **Kanten** in die Luft stehen.
- `2026-11-25 21:45` Die **Ankengasse** unter der **A3** liegt in ihrer Unterführung jetzt eben: Die Fahrbahn kippt nicht mehr zur Seite, und ihr Rand steht nicht mehr über dem Boden.
- `2026-11-25 20:33` Unter der **A3** bei der **Zürcherstrasse** (Stein) steht neben der abgesenkten Strasse keine offene **Erdkante** mehr: Wo keine Stützmauer hinpasst, bleibt der Boden auf seiner Höhe.
- `2026-11-25 19:18` **Bahnbrücken** schweben nicht mehr über der Strasse: Sie stehen auf ihrem **Bahndamm** mit **Widerlagern** links und rechts der Durchfahrt, und ihre Enden sacken nicht mehr ab, zum Beispiel in **Stein** und an der **Kapfstrasse**.
- `2026-11-25 14:44` Multiplayer race: when the host **refuses your checkpoint**, it no longer re-triggers with the pass sound over and over while you stand in it; drive out and back in to try again.
- `2026-11-24 16:28` Im **Mehrspieler-Rennen** meldet ein Gast, dessen **Zieleinlauf** der Gastgeber abgelehnt hat, nicht mehr dauernd neu: Erst nach dem Hinausfahren aus dem Ziel zählt die nächste Einfahrt.
- `2026-11-23 15:34` **Strassen** wellen nicht mehr: jede Strasse hat jetzt ein eigenes, **glattes Höhenprofil** aus dem 2-m-Gelände von swisstopo, und das Gelände am Strassenrand ist daran angepasst. Am deutlichsten auf der **A3**.
- `2026-11-23 09:13` Im **Mehrspieler** steht das Auto des anderen Spielers nicht mehr **quer**: Nach mehr als einer halben Drehung kam seine Fahrtrichtung bisher falsch an, auch beim Zusammenstossen.
- `2026-11-21 00:47` Gemeinsam fahren: Im **Hübel** (Lift, Tunnelring, Räume) bleibt das Auto des anderen Spielers jetzt **sichtbar**, statt bis zur Rückkehr an die Oberfläche verschwunden zu sein. Ruckelt das Spiel eines Spielers kurz (etwa beim ersten Mal im Lift), taucht das andere Auto gleich danach wieder auf, statt noch Sekunden **eingefroren** zu bleiben.
- `2026-11-21 00:19` In einem **Mehrspieler-Rennen** verschwinden die **Checkpoints** und der **Pfeil**, sobald Du im Ziel bist.
- `2026-11-20 22:41` Der **Rhy Tanklaster** und der Fahrmischer fahren jetzt wirklich bis 80 km/h (mit Nitro rund 100); die **Nitroflammen** des Tanklasters kommen hinten aus dem Anhänger; schwere Fahrzeuge knicken **Strassenlaternen** schon langsam um (der Tanklaster im Schritttempo), Autos ab 30 km/h.
- `2026-11-20 22:29` Im **Mehrspieler** sieht man jetzt die **Nitroflammen** am Auto des anderen Spielers.
- `2026-11-20 22:22` Im **Mehrspieler** hört man jetzt den **Motor**, auch wenn man vorher keine Einzelfahrt gestartet hat.
- `2026-11-19 16:30` Im Dialog **„Mit Freunden fahren"** ist das **Namensfeld** wieder breit und der **Würfel** daneben klein. Vorher drückte der Würfelknopf das Feld auf eine schmale Lücke zusammen, sodass der gewürfelte Name nicht zu sehen war und der Würfel wirkungslos schien.
- `2026-11-18 13:51` Die **Welt braucht nochmals rund 250 MB weniger Grafikspeicher** — **Strassen, Boden und Schilder** sind kompakter gespeichert (die Strassenscheibe an jeder Kreuzung und der Boden teilen ihre Eckpunkte, Normale und Farben als schmale Bytes), und **gleiche Schilder** (der **P** an jedem Parkplatz, die **Haltestellentafel** in beiden Richtungen) liegen nur noch einmal vor. So bleibt das Spiel auf dem **Handy** geöffnet, statt dass Safari den Tab immer wieder neu lädt und abbricht.
- `2026-11-18 14:07` Auf dem **Handy** startet ein Modus im Startmenü wieder mit dem **ersten Antippen**: das Menü öffnet ganz nach unten gescrollt, sodass die Knöpfe nicht mehr unter dem Finger wegrutschen, und der Beschreibungstext steht sichtbar über den Knöpfen statt dahinter.
- `2026-11-18 12:49` Das Spiel braucht nach dem Laden der Welt rund **700 MB weniger Speicher**, damit es auch auf dem **Handy** geöffnet bleibt — auf einem iPhone hat Safari die Seite bisher immer wieder neu geladen und dann ganz abgebrochen.
- `2026-11-18 09:32` Die **Rütistrasse** in Stein führt wieder eben **unter der A3** durch statt über einen Buckel auf Brückenhöhe; auch an sechs weiteren Stellen (u. a. Zürcherstrasse, Kaistenbergstrasse, Fricktalstrasse) liegt die Strasse unter einer **Strassenbrücke** jetzt in einer Unterführung mit Betonwänden.
- `2026-11-17 22:14` Mehrspieler: Geht die erste Anmeldung eines Gastes unterwegs verloren, versucht er es jede Sekunde erneut, statt ewig auf die Lobby zu warten.
- `2026-11-17 17:22` South of **Stein**, the road into the **railway underpass** no longer has a **stone corner** at its edge where the side road turns off: it is a low grass bank now.
- `2026-11-16 13:53` Die Info zur **Landesgrenze** auf der Holzbrücke bleibt offen, wenn man <kbd>Leertaste</kbd> drückt. Vorher schloss die Taste das Fenster, und das folgende <kbd>Esc</kbd> öffnete die Pause.
- `2026-11-14 20:39` In **?debug** mode the **debug panel** no longer covers the centred **message toast** on wide windows.

### Changed

- `2026-11-21 00:17` Der **Motor** klingt lebendiger: die Verbrennung **rasselt** leicht und ungleichmässig, bergauf und beim Beschleunigen hört man ihn **arbeiten**, und ab 40 km/h rauscht der **Wind** mit — im höchsten Gang dröhnt er nicht mehr monoton vor sich hin.
- `2026-11-20 14:21` Im **Fahrzeug-Depot** warten die hinteren Plätze unter **Autoplanen** statt unter grauen Klötzen: eine übergeworfene Plane mit Dach und Reifen darunter, für Autos und für Busse und Laster.
- `2026-11-20 14:07` The block in Sisseln is now **Bodenackerstrasse 6** everywhere: in the jump list (<kbd>J</kbd>), in its hint and on the floor display inside.
- `2026-11-17 17:25` Auf dem Kiesplatz der **Plattform Sisslerfeld** sind die **weissen Parkplatz-Linien** weg.
- `2026-11-17 12:01` Die **Lieferung** startet in einer Schweizer Pizzeria und beliefert vor allem die Schweizer Seite, mit gelegentlicher Fahrt nach Bad Säckingen. Jede Bestellung nennt **Strasse und Ort**; Schulen, Bahnhöfe, das Hallenbad, der Werkhof und Turnhallen sind häufige Kunden.
- `2026-11-16 16:55` In der **Rallye-Halle** steht jetzt auf allen drei Podesten der **Rhy Rally** statt der Klötzchen-Autos: hellblau für Neuville, **rot** für Evans und **dunkelblau** für McRae.
- `2026-11-13 21:29` Die **Sprungschanze** wirft das Auto jetzt richtig in die Luft: rund **2 m über die Kante** hinaus, statt nur darüber abzukippen.
- `2026-11-12 17:22` On the **Plattform deck** <kbd>E</kbd> now always goes **down**; the **Verein Plattform Sisslerfeld** line sits under that prompt and opens its **website** with <kbd>V</kbd> (or a click / tap).
- `2026-11-12 16:24` **Nitro** is now **one key everywhere**: <kbd>N</kbd> in the car, on foot and in the helicopter. <kbd>Shift</kbd> no longer fires nitro in the car; it still means down on foot and sink in the helicopter, and the key bar, the tutorial and the help list all show N.
- `2026-11-12 16:20` In the **tutorial** the **key bar** at the top is gone: the hint already names the keys of each step. Afterwards, and in every other mode, it works as before, and the **Key bar** switch in Settings keeps your choice. <kbd>F1</kbd> still lists all keys.
- `2026-11-11 20:59` Zu Fuss **laufen**, **drehen** und der **Blick** sind jetzt weich: Anlauf und Auslauf statt Ruckeln. Die Pfeiltasten drehen mit Anlauf, Gehen und **Seitschritt** beschleunigen und bremsen, und die Kamera folgt der Blickrichtung einen Augenblick später — auch bei der **Maus**. Springen und Hover steigen wie gehabt, und Teleporte (Lift, Riesenrad, Plattform-Sprung) setzen dich wie immer sofort ab.
- `2026-11-12 08:38` The **vehicle depot** only parks the nearest cars for real; the far slots wait under **grey covers** until you come close, so weak devices no longer crash there. Drive off and the cars you left behind give their memory back.
- `2026-11-11 20:40` The **Postauto's rear display** is now as wide as the front one and a real **LED dot matrix**: the line number in big pixel digits, and the **smiley** and **thank-you** after you waited behind it in the same pixel font, readable from the car behind.
- `2026-11-11 19:26` **Postautos** cost less per frame in the **OSM world**: standing buses no longer re-measure the ground, and their **LED** and engine sound reuse work already done.
- `2026-11-11 19:03` Driving in the **OSM world** is **smoother**: the **Postauto** fleet and the **touch controls** do less work on every frame.
- `2026-11-11 14:53` The **Mazda hatchback** is now the **start car**. The **Sissle Speedster** has retired: it is gone from **Choose car**, the gallery and the vehicle depot. A saved Speedster choice drives the hatchback.
- `2026-11-11 14:52` The **Rhy Gullwing** now looks like the real thing: a detailed **3D model** in brushed steel with the proper wedge nose, louvres and door handles. The **gull-wing doors** still swing up on the start screen, the lamps still follow <kbd>L</kbd>.

### Added

- `2026-11-11 14:50` Die Taste <kbd>§</kbd> nimmt das **Spielbild mit Ton** als **Video** auf: Motor, Hupe, Crash und Radio sind mit drin. Ein **roter Punkt** mit der Laufzeit zeigt die Aufnahme an (und ist nicht im Video). <kbd>§</kbd> stoppt sie wieder, das **Pause-Menü** hält sie mit — und <kbd>§</kbd> im Pause-Menü stoppt sie auch. Nach **10 Minuten** stoppt die Aufnahme von selbst. Das Video lädt als `mp4` (oder `webm`) mit **Bild und Ton** herunter — ohne Browser-Rand, Mauszeiger und Systemtöne wie bei einer Bildschirmaufnahme des Systems.

- `2026-11-10 22:25` Die **Plattform Sisslerfeld** sieht jetzt aus wie das Original: **weisses Dach**, **Sparren** und **Pfetten** unter dem Dach, **Streben** an den Pfosten, **Lattenwand** mit Lücken und **Brüstung** mit **Handlauf** um den Treppenausstieg, dickere helle Stufen. Das Holz leuchtet jetzt hell wie frische Fichte statt bräunlich, und die Pfosten reichen bis unter die Sparren.

### Fixed

- `2026-11-14 20:37` Gast gibt nach **20 s** nicht mehr auf, während sein Antwort-Code noch zum Host unterwegs ist: die Verbindung bleibt offen, bis der Host ihn übernimmt oder der Code abläuft. Codes gelten **zehn Minuten**, und der Host kann einen **Einladungslink** kopieren, der beim Gast den Code schon eingefüllt öffnet — verbinden tut er erst mit dem Klick auf «Antwort erstellen».
- `2026-11-14 20:26` Starting a **surprise hunt** (or a viewpoint run) now shows its **"Find the presents"** message again: the **radio** display no longer covers it when the run begins.
- `2026-11-13 11:42` **Fahrzeug wechseln zu Fuss**: bist Du ausgestiegen und geschwebt, schwebten die Autos in der Vorschau mit Dir in der Luft. Jetzt steht die Vorschau am geparkten Platz auf dem Boden, und das gewählte Auto wartet dort, bis Du wieder einsteigst.
- `2026-11-13 13:38` **Change vehicle while flying** now shows your **car** on the turntable instead of the helicopter. You are still in the air afterwards, and the helicopter is back as soon as you drive on or go back.
- `2026-11-13 12:12` Kein **Riesensprung** mehr, wenn man **vom Feld her** zur **Plattform Sisslerfeld** fährt: eine Strassenkante hebt das Auto jetzt nur noch auf die Strasse, statt es meterhoch in die Luft zu schleudern. Das gilt auch für andere Kanten, z. B. am Kreisel.
- `2026-11-12 16:05` Beim ersten Einfahren in den **Berg** ruckelt das Bild nicht mehr kurz: auch **nachgeladene Fahrzeuge** und die **Landmarken** werden gleich für das **Höhlenlicht** vorbereitet.
- `2026-11-12 13:55` The **tutorial** no longer shows an **empty little frame** above its hint when the step has nothing to point at.
- `2026-11-12 09:12` The **houses** along the Hauptstrasse now have exactly **one front door** at street level instead of a door in **every storey**, only **whole windows** (none cut in half by the gable, the eaves or a corner — the gable ends are plain wall with at most one attic window), and you can no longer see the **sky through the roof** overhang from below.
- `2026-11-11 20:47` Starting a **video recording** with <kbd>§</kbd> no longer makes the **music** drop out for a moment, neither in the game nor in the video.
- `2026-11-11 20:41` The **key bar** switch works again and has moved from the pause menu to **Settings** (new section **Display**): one click hides or shows the keys at the top of the screen, and the choice is kept. With the keyboard, Enter on the start screen starts the preselected mode again once the start car has loaded.
- `2026-11-11 20:47` **On foot**, looking around with the mouse is now a toggle: a **left click** grabs the mouse, a **second left click** lets it go again without opening the pause menu. A short hint says so when it starts.
- `2026-11-11 20:27` The **Plattform Sisslerfeld**'s roof tip is clean again: the central post no longer pokes out above the apex as a little wooden block.
- `2026-11-11 12:28` The **Hauptstrasse** in Sisseln no longer has a small **step** where it climbs out of the rail underpass, and the **stone walls** at the **Königsweg** rail decks stay below the deck instead of poking up through it.
- `2026-11-11 12:20` The **Sissle** and the other small **streams** are visible again where they run through farmland: the **fields** no longer cover the water in places.
- `2026-11-10 15:35` On **road signs** (Fahrverbot, Baustelle), the **place-name boards**, the **P and Crash-Platz signs** and the **speed display** in Sisseln, the **pole** no longer sticks out above the sign or through its face: it ends behind the panel.

### Added

- `2026-11-10 20:23` **Settings** in the main menu and the pause menu: **Sound** and **Music** each with an on/off switch and a volume slider. <kbd>M</kbd>, 5 and 9 / 0 and the Music button change the same values, and the sound setting now survives a reload. <kbd>M</kbd> mutes the effects only; the radio keeps playing.
- `2026-11-10 20:21` Hold <kbd>Tab</kbd> and turn the **mouse wheel** to **zoom the big map** in and out (1x to 8x) towards the cursor. The big map opens at 1x each time and its zoom is separate from the **minimap**.
- `2026-11-10 20:19` The **menu music** now plays while the world is **loading**: it starts by itself where the browser allows it, otherwise with the first **click** or <kbd>key</kbd> press on the loading screen. Switched off, nothing changes.
- `2026-11-10 20:17` **Eric** is now in the **About** screen's people tab, credited for his **vehicle ideas**.
- `2026-11-10 19:22` A **contact address** in the footer ("Kontakt"/"Contact") and under About → The game: write to the game without a GitHub account.
- `2026-11-10 19:19` **Mit Freunden fahren** (*Race friends*): the new start-screen button connects **up to four** of you, each on their own device, with no server and no login — one of you creates the race and sends a **code** per chat or mail, the others paste it and send their **answer code** back. Everyone then meets in a **lobby** that shows every player's name, car and ready flag on every device; the host sets the **class** (A to D or all) and the car picker only offers cars that fit it. The race itself follows.
- `2026-11-10 11:34` At every **PostAuto stop** press <kbd>E</kbd> at the board — on foot or from the car — to see the next **departures** there, with the minutes until each one. From there, or from the pause menu → *Fahrplan*, each line's whole **timetable** opens: all stops of a direction with the next four runs, <kbd>◀</kbd> <kbd>▶</kbd> for earlier and later ones, and a 🚌 where a bus is on its way right now.
- `2026-11-10 11:19` In the hideout's **ring 2**, the room next to the USS Enterprise now holds the **Space Shuttle Enterprise** in **launch position** on the whole of **Launch Pad 39A**: the orbiter on its orange tank between the two boosters, on the launch platform over the **flame trench** (drive through it, right under the rocket), with the lattice tower, its arms, the swung-back service structure and the water tower, life size.
- `2026-11-10 11:18` **PostAuto lines 134 and 135** now run too, so more Postautos are on the road at once: **134** from **Frick Bahnhof** through Oeschgen, Eiken and Münchwilen to **Stein-Säckingen Bahnhof** and back; **135** from **Frick Bahnhof** out of the map at the eastern edge towards **Aarau** or **Laufenburg**, and back in. The signs at Frick Bahnhof list **133, 134 and 135**.
- `2026-11-10 10:18` **Postautos say thank you**: wait behind a Postauto that is just pulling out of a stop, and its **rear display** shows a **smiley** and "Vielen Dank!" ("Thank you!" in English) for four seconds. The front and side displays keep showing line and destination.
- `2026-11-10 09:49` **Rhyflitzer FM** plays two more tracks in the spirit of 80s West Coast soft rock: **„The 1980s Soft Rock Groove" by Michael-Vault** and **„Melrose Place Soft Rock" by DigiCompo**. <kbd>8</kbd> skips to them after the four tracks so far; About → Credits names them.
- `2026-11-09 19:58` <kbd>J</kbd> now reaches **every village** in the world, from Wallbach and Mumpf to Frick and Murg, with the **Bahnhof Frick**, Mumpf and Murg; the villages are split into a **CH** and a **DE** row, and each entry says which side of the Rhine it is on.
- `2026-11-09 15:37` At the **DSM car park** in Sisseln every vehicle now stands in a **vehicle depot**: drive or walk up to one and press <kbd>E</kbd> to drive on in it. Find it with <kbd>J</kbd> → *Fahrzeug-Depot*.
- `2026-11-09 14:06` **PostAuto line 143** now runs too, about every half hour from early morning until late evening: from **Stein-Säckingen Bahnhof** past Novartis, Syngenta and DSM to **Sisseln Unterdorf** and **Sisseln Breitenacher**, then on towards **Kaisten and Laufenburg** — it leaves the map at the eastern edge and comes back in from there. Unterdorf and Breitenacher get bus stops; the signs at the stops both lines share list **133 and 143**.
- `2026-11-09 11:24` A **shortcut up the Plattform Sisslerfeld**: on foot at the door press <kbd>E</kbd> (on a phone, tap the button that appears) to jump straight up to the **viewing deck**, and press <kbd>E</kbd> again by the stair opening to jump back down to the door. Walking the stair still works. The tutorial mentions it.
- `2026-11-09 10:37` A **car radio**: <kbd>5</kbd> switches it on and off, <kbd>6</kbd> changes between **Rhyflitzer FM** (four freely licensed tracks) and **SRF 3 live**, <kbd>7</kbd> <kbd>8</kbd> skip a track and <kbd>9</kbd> <kbd>0</kbd> set the volume, all while you keep driving; for three seconds a small display shows what is playing. On a phone, the 📻 button next to pause opens the same controls. The start screen plays quiet music, which <kbd>5</kbd> or the Music button switches off; About → Credits names every track.
- `2026-11-09 09:14` The **All vehicles** grid has **type chips** (Everyday, Sport, Utility, Film & TV) and lists the strongest first. The **class letter** A to D now follows top speed and acceleration, so the Model T is class D and the DeLorean class C.
- `2026-11-08 22:41` **All vehicles** at a glance: in **Choose car**, the button next to the garage shows every vehicle as a **picture grid** with name and class; a click picks it.
- `2026-11-08 19:11` At the **Sisseln** village entrance, on the **Hauptstrasse** between the **Smile-Kreisel** and the **Volg**, a **speed display** now shows your speed as you drive in from the roundabout: **amber km/h** and below it a **green smile** at 50 km/h or under, a **red frown** above. Only for cars heading into the village; it does nothing to the game.

### Fixed

- `2026-11-10 18:16` A car with its own 3D model picked by **link** (`?vehicle=…`) or remembered from last time: the **start buttons wait** until the model has loaded, so the race starts in the **real car** instead of the blue stand-in.

- `2026-11-10 16:05` In the **glass porch** and on the **ground floor** of the **Bodenackerstrasse 6c** stair hall the **grass** no longer shows through the floor.

- `2026-11-10 15:52` In the hideout's **freight lift** all **four shaft walls** now slide past during the ride, whichever way the car stands in the cabin, while the **ceiling** and **floor** stay still.

- `2026-11-10 15:39` **Change vehicle** from the pause menu after a **rollover** or a **wreck** now shows the car **upright** with all its **wheels** on the stage, instead of lying on its side with the wheels beside it.

- `2026-11-10 15:36` The **house number** no longer floats in the air in front of the **Fridolinskapelle** in Sisseln: the churches drawn from the real 3D models (the chapel and the Catholic church in Stein) carry no number plate any more.

- `2026-11-10 15:34` The **woods** are **denser inside**: the interior of a forest now carries about five times as many trees as before, so from the helicopter the wood reads as a closed canopy instead of a thin edge around bare ground.

- `2026-11-10 11:25` The **PostAuto stop signs** read correctly now: the **stop name** and the **line rows** were mirrored when you drove past, and the back of the sign is printed the right way round too.

- `2026-11-10 11:25` Visits through an **old /prototype/ link** now show up in the stats under their real **referrer** (e.g. reddit.com) instead of the forwarding page `/prototype/`.

- `2026-11-09 16:13` Getting out of the car at the **Plattform Sisslerfeld** door no longer leaves the "you got out" hint **on top of** the "up to the deck" prompt: the hint disappears as the prompt appears.

- `2026-11-09 14:23` During a **handbrake donut next to a building** the camera no longer **pumps in and out** and up to a high view on every spin: it now glides in smoothly, stays close while the wall is near, and only then eases back out.

- `2026-11-09 12:07` On a **phone**, the footer ("More Games…", "Source", "Feedback", language), the style button and the arrow with the distance no longer lie over the map, the speedometer and the time-trial plate. While driving the footer is hidden and the minimap is a little smaller, so the speedometer keeps its corner; the style switch has moved into the **pause** menu, where it changes the look mid-run just as before.

- `2026-11-09 02:42` At the **Frick** and **Stein-Säckingen** terminus, the Postauto that arrives now **turns** and carries straight on as the line's next trip: the destination display switches, and you no longer see **two buses** standing at the same stop at once.

- `2026-11-08 22:50` The **Bahnhof Frick** stands again, and with it about 90 other **churches, chapels, stations, schools and town halls** that were missing because they are not on a main road.

- `2026-11-08 22:23` The **helicopter** can now fly **low**: holding <kbd>Shift</kbd> it sinks to about **3 m** over the road, the field or a roof instead of stopping 10 m up, so you can skim along a street.
- `2026-11-08 22:21` Looking into the **Regional Bus** or a **Postauto** from the front, through the windscreen, you no longer see the **wheels from inside** the cabin: the **wheel arches** are closed now.
- `2026-11-08 21:19` The **road markings** show again **from far away**, not only just before you drive over them; the same goes for the **parking bay lines**, the **street names** on the road and the **yellow zigzag** at the bus stops. Since the meadow-flicker fix the road surface had been drawn in front of them at range.
- `2026-11-08 18:34` After a **handbrake turn** the camera no longer **shakes left and right**: while the car slides sideways, the steering fades out smoothly instead of flipping back and forth every frame.
- `2026-11-08 12:26` The **Regional Bus** and the **Postautos** are **yellow** again instead of dark grey; the floor stays closed when you look in through the windows.
- `2026-11-07 22:38` **For testers:** <kbd>?patime=</kbd> and <kbd>?pasp=</kbd> in the URL now **combine** — a link like `?patime=07:30&pasp=10` starts the fleet clock at 07:30 *and* runs it at 10×, instead of silently dropping the time-lapse factor.
- `2026-11-07 21:27` The **Postautos** now turn their **wheels** with their speed, you can no longer see through the **bus floor** (the Regional Bus too), and a passing Postauto can be heard: an **engine** that gets louder as it comes closer.

### Changed

- `2026-11-10 15:34` The **Viewpoints** mode no longer shows a **running clock**: the score never depended on time, so the timer is gone from the screen and the result shows only your photos and points. Hunt and Blitz keep their clocks.

- `2026-11-10 08:29` The **smiley speed display** in Sisseln now lags like a real radar sign: it shows your speed from **two seconds ago**, so as you pass it you see how fast you came in, and after you pass it the last reading stays up for a moment.

- `2026-11-09 20:09` The **Rhy Wobbler**, the yellow three-wheeler, now sits under **Film & TV** in the vehicle gallery instead of Everyday: it is the Mr Bean car.

- `2026-11-09 19:57` The **glass shelters** at the Postauto stops are now **solid**: the car bumps into them like into a wall instead of driving through. On foot you can still step in under the roof.

- `2026-11-09 16:22` A **tidier driving HUD**: everything but the speedometer, the clock, the checkpoint arrow and the map now fades to a faint ghost four seconds after it last changed and lights up again for three seconds when it does — the mode plate, gear and trip, the road and water names, the best time. The **damage** plate appears only once the car has taken damage, the blinker glyphs only while a signal is on, and the key bar dims after half a minute and returns when you get out, fly or board. The **compass** has moved into the minimap: the car marker has a needle and the map bar shows the heading in degrees. The style button under the road is gone — switch the style in the **pause** menu or with <kbd>T</kbd> — and the footer links show only on the start screen and in pause.

- `2026-11-08 09:29` The **trees** in the Smooth style have a new look: lumpy broadleaf crowns in several greens, spruces with tiers, slim birches, poplars and the **Hochstamm fruit trees** of the Fricktal, every tree a little different, and the crowns **sway in the wind**. Woods far away stay as light to draw as before, so phones keep their frame rate.

- `2026-11-08 08:59` The **helicopter** flies much more like a real one: it **leans** forward when it speeds up and **banks** into turns, **climbs and sinks** the moment you press <kbd>Space</kbd> or <kbd>Shift</kbd>, **brakes smoothly** when you let go, and the camera now follows **closer and steadier** behind it. The rotor shows as a **disc** and sounds harder while climbing. Flight model after the helicopter in slop-newyork (MIT).

- `2026-11-08 08:54` Rhyflitzer now lives at the short address **rhyflitzer.ch**. The old address rhyflitzer.freaxnx01.ch (including the `/nfz` link) forwards there, and the editor's share links point to the new address.

- `2026-11-08 08:30` Visits on the upcoming short addresses **rhyflitzer.ch** and **freax.games** are counted in the stats too (game and editor), so nothing is lost when the game moves there.

- `2026-11-07 22:19` The **glow at an entrance** (Plattform Sisslerfeld, Bodenackerstrasse 6c) now shows from **60 m** away on foot instead of 15 m, and is clearly bright well before you reach the door. In the tutorial, the Plattform door is already glowing when you get out after the jump.

- `2026-11-07 21:26` The **keys now look like keys**: in the tutorial, the hint shows the movement keys as the **W A S D** cluster the way it sits on the keyboard, "or" the **arrow keys** next to it, and every other key (<kbd>Shift</kbd>, <kbd>Z</kbd>, <kbd>J</kbd>, <kbd>X</kbd>) as its own key cap. The key bar at the bottom shows <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> as four keys instead of one "WASD", which a tester had read as a word to type.

- `2026-11-07 21:24` The **Postauto stops** are now Swiss: a steel-frame sign with the yellow **Haltestellentafel**, the stop's name and a row for each line and direction (with a little bus, no brand), a **timetable frame** at eye height, the glass shelter behind the pole, and the yellow **zigzag** on the road along the kerb. Pole and shelter stand beside the kerb, clear of the standing Postauto and off the road — also at the bends at Industriezone Rütti and the two stations, where the bus used to stand through the shelter.

- `2026-11-07 20:17` The **churches of Stein** now stand where they really are, with their real shape and towers (swisstopo 3D buildings): the **Kirche Bruder Klaus** on the Schulstrasse and the **Reformierte Kirche** on the Gartenstrasse. The made-up church on the field by the Münchwilerstrasse is gone; <kbd>J</kbd> → Stein lists both churches.

- `2026-11-07 19:48` **Postautos** no longer cut bends at sharp angles: like a real 12 m bus they now **swing wide** through corners and junctions on a smooth curve. Stops are unchanged.

### Added

- `2026-11-08 12:37` New car in the garage: the **Rhy Estate** (German **Rhy Kombi**), a family estate of about 2011 with a clattering diesel, 207 km/h and room for the dog, **silver metallic** from the factory or any colour you like; it drives straight past **bus stops**. 3D model „2009 Skoda Octavia Combi" by tonielpro520 (Sketchfab), CC BY 4.0. Silver metallic is a new paint for every paintable car.
- `2026-11-07 22:18` Im F3-Feld **Postauto** lässt sich die Uhrzeit der Postautos setzen, auf **Echtzeit** zurückstellen und im **Zeitraffer** (bis 60-fach) laufen lassen.
- `2026-11-07 21:27` Die **Postautos** der Linie 133 sind jetzt auf der **Minikarte** und auf der grossen Karte (<kbd>Tab</kbd>) als gelbe Pfeile zu sehen; auf der grossen Karte steht die Liniennummer dabei und die Strecke ist schwach eingezeichnet.

- `2026-11-06 23:06` **For testers:** the debug panel (<kbd>Ctrl</kbd> <kbd>D</kbd> or <kbd>F3</kbd>) now has a **Postauto** section: the **fleet clock** with its source (Swiss time, or the <kbd>?patime=</kbd> you gave), and one **row per bus** with line, destination, speed, next stop and distance to you. Click a row and the **camera follows that bus** while your car waits where you left it; <kbd>Esc</kbd> or **Back to car** brings the camera back, and when the bus leaves the map the follow ends by itself.

- `2026-11-06 22:49` **Über** has a new tab **Beim Laden**: all the loading-screen lines to read in peace, with the numbers of houses, roads and Robidogs from the last build.

- `2026-11-06 19:45` In the Ferris wheel room a **sign** by the entrance now lists what you can do, and two new keys work there, in the car or on foot: <kbd>3</kbd> fires a **firework** salvo right away, <kbd>4</kbd> switches the wheel's **light show** to the next pattern.

- `2026-11-06 18:32` **Postautos** now drive **line 133** Frick – Eiken – Sisseln – Stein-Säckingen by the real weekday timetable (Swiss time): they stop at every stop, slow down at junctions, signal, and show line and destination on the display. A Postauto waits if you stand in its way, and you bounce off it if you ram it. Every stop has its sign at the kerb. Timetable data: opentransportdata.swiss.

- `2026-11-06 15:27` You can now **ride the Ferris wheel** in the hideout's star room 6: get out of the car with <kbd>Z</kbd>, walk to the **boarding platform** under the wheel and press <kbd>E</kbd> at the lowest gondola. The wheel carries you **once round** (the view from the top is over 250 m high); at the bottom you get out again, or press <kbd>E</kbd> there to get out early. While you ride the wheel turns faster than usual.

- `2026-11-05 17:41` Short link **rhyflitzer.freaxnx01.ch/nfz** for the article in the Neue Fricktaler Zeitung: easy to type from the paper, it opens the game and the visit counts as coming from the NFZ in the anonymous stats.

- `2026-11-05 00:22` New mode **Tutorial** for newcomers: step by step it shows how to **drive** and **brake**, follow the **arrow** through three checkpoints, use **nitro**, **jump** to the Plattform Sisslerfeld with <kbd>J</kbd>, get out with <kbd>Z</kbd>, walk up onto the deck, take a **photo** of the DSM chimney with <kbd>X</kbd> and get back in. Each step ticks itself off as soon as you have done it, and the line under the arrow always says what to do next (on a phone in touch words). On your first visit the start screen offers the tutorial first; <kbd>Esc</kbd> → **End tutorial** leaves it at any time.

- `2026-11-03 20:57` **Aussichtspunkte**: Am Aussichtspunkt sagt das Spiel jetzt deutlich, dass Du zum **Motiv schauen** und <kbd>X</kbd> drücken sollst, und **erinnert Dich**, wenn Du ohne Foto wegfährst. Die Anzeige oben heisst jetzt „**Foto (X)**: Motiv".

- `2026-11-03 18:26` The **loading screen** now sits in the middle of the start screen and tells you what is being built, with a **progress bar**: roads are paved, houses put up, 83 **Robidogs** set up and their bags refilled, fish released into the Rhine …
- `2026-11-03 17:55` New mode **Viewpoints**: four panorama spots, from the car park above the Rhine with the view to Bad Säckingen to the deck of the Plattform Sisslerfeld (on foot, up the spiral stair). Follow the arrow, stand at the spot, face the sight and press <kbd>X</kbd>: up to 150 points per photo, the better aimed the more. Every scored photo also lands in your **album** (kept in the browser, the best photo per viewpoint), shown when all viewpoints are done.
- `2026-11-03 17:46` <kbd>Ctrl</kbd> <kbd>H</kbd> **hides the whole HUD** (speedometer, map, compass, buttons) for a clean view of the world, and brings it back. A short message still tells you how to get it back.
- `2026-11-03 17:37` **For testers:** the debug panel (<kbd>Ctrl</kbd> <kbd>D</kbd>) has a **Hideout** list with every room in **ring 1** and **ring 2**, by name, and both rings themselves. Pick one and press **Go** to be there at once, even in a ring you have never driven to. The Testhub (`?dev=1`) has the same jumps.
- `2026-11-03 17:28` **Nitro** (<kbd>N</kbd>) now shoots **blue flames** out of the back of every vehicle, the 3D-model cars and trucks too; the **Rhy Tumbler** fires a single jet from the middle of its tail. The flames flicker in place instead of jumping into the body.
- `2026-11-03 14:21` New truck **Rhy Blaze** (German: Rhy Löschi), a red **tanker fire engine** with a crew cab, equipment lockers and twin tyres at the back. Press <kbd>2</kbd> for the **blue lights** and the two-tone **siren**. 100 km/h and heavy. No crest, no lettering. 3D model „Low Poly Fire Truck" by jg-3d (Sketchfab), CC BY 4.0.
- `2026-11-03 13:17` **About**: the **dedication to Juliska** now drives in. A small orange car tows the text in from the left as a banner, brakes and parks beside it; after that the text stands still and readable as before. With „reduce motion" enabled in the system settings the car and the text are simply shown parked.
- `2026-11-03 12:34` The game now counts **anonymously** which car and mode are chosen, how people get around and where they jump to, so we can see where visitors get stuck. No cookies, no personal data, no exact positions, and nothing changes if you block it; details under **About** and in the README.
- `2026-11-02 14:46` New mode **Cruise**: just drive around, with no clock, no checkpoints and no arrow. It is now the first button on the start screen and the one that starts with Enter; the time trial has its own **Time trial** button.

### Changed

- `2026-11-06 19:48` The **Vasa** now stands **turned 45 degrees**, bow forward-right, so you see her three-quarter on as you drive in, and **high on her cradle**: the keel is 5 m up, so you can **drive right under the ship** from stern to bow between the steel props.
- `2026-11-06 17:42` The **Enterprise** now carries its name and registry only on **top of the saucer**. Underneath, the white letters ran into the **windows** and bumps of the hull, so they are gone there.
- `2026-11-06 16:59` The **Fridolinskapelle** in Sisseln now looks like a chapel: a 3D model from swisstopo's swissBUILDINGS3D with its ridge roof and **turret** replaces the flat box.
- `2026-11-04 13:13` **On the phone** you now steer and walk with a **joystick** on the left, with **Gas** and **Brake** on the right (on foot Gas jumps), round buttons to **get out/in**, **jump to a place** and (in the car) switch the **camera**, a yellow button for whatever <kbd>E</kbd> does right here (enter, go out, call the lift), and a **☰ menu** with every other action. On foot, drag a finger across the picture to look around. Helicopter and steam loco are reached through ☰ for now.
- `2026-11-03 17:25` **New controls for newcomers:** a slim **key bar** at the bottom always shows how to drive and the core keys (**Z** get out/in, **J** jump to a place, **F1** all keys, plus **C** camera in the car), and **E** whenever there is something to do right here (enter, go out, call the lift). It can be switched off in the pause menu. **Nitro** is now also on **Shift**, so gas, nitro and look-back (B) can be held together. The **turn signals** moved from Q · E to **Comma · Period**, and **E** (not B) takes you out of a building; B only looks back. In the steam loco Q · E still pick the switches.
- `2026-11-03 15:00` The start screen no longer calls the game a **prototype**: under **Rhyflitzer** it now says **Map Madness · v0.2**, with the version always matching the current release. „Early prototype“ is gone from the About text too.
- `2026-11-02 14:55` When the **Rhy Wobbler** tips over, it now ends up lying **across the road** and **slides on** a good bit further, with a **tyre screech** as it goes over and a **scrape** on the asphalt while it slides.
- `2026-11-02 14:10` **About → How it is built** no longer dates the Claude Opus implementation („until 10 Oct 2026“); it is listed simply as **Implementation**.
- `2026-11-01 15:14` **About → People**: **Kicsi** now comes first, as the **main tester and source of ideas**. Her name was misspelled „Kiscsi“ before.
- `2026-10-31 20:27` The game is now called **Rhyflitzer – Map Madness**: Rhyflitzer is the title on the start screen, in the browser tab and in the About page, Map Madness the subtitle.
- `2026-10-31 19:09` Old links that point **deeper** into `/prototype/` (e.g. `/prototype/index.html?world=…`) now reach the game too, and a missing page shows a link to the game instead of GitHub's error page.
- `2026-10-31 17:51` The game now runs directly at **rhyflitzer.freaxnx01.ch**, without `/prototype/` in the address. Old links and bookmarks still work: they forward to the new address and keep the chosen world, region and car. Best times and the chosen car are kept.

### Fixed

- `2026-11-07 21:21` The **Rhy Coupé's** right wheels have their **tyres** back: they were turned inside out, so from the outside the car seemed to run on bare rims.
- `2026-11-07 21:06` A **Postauto's line and destination** now sit in the bus's own **display** — front, side, and at the rear the line number — instead of floating **in front of the windscreen** on top of the old baked „**811 Sisseln**". The baked text is gone from every Postauto; your own bus keeps its display exactly as it was.
- `2026-11-06 17:51` From the **helicopter** the meadow no longer **flickers through the fields**; roads still lie on top of them.
- `2026-11-06 16:43` The autopilot now drives on the **right-hand side** of the road instead of in the middle; on one-way streets, ramps and roundabouts it keeps to the middle.
- `2026-11-06 15:37` The autopilot now signals **right** when it leaves a roundabout, as in Swiss traffic: no signal on the way in, and on the way out the blinker goes on from the previous exit (for the first exit from the entry) until just after the exit. Before, it signalled left on almost every exit.
- `2026-11-05 17:54` **Tutorial:** Oben auf der Plattform zeigt der Pfeil im letzten Schritt jetzt den Weg zur Treppe statt über das Geländer zum Auto, und der Hinweis erklärt, wie Du Dich umschaust.
- `2026-11-04 22:07` **Hinweise** stehen wieder in der oberen Bildhälfte: Die neue Tastenleiste hatte sie nach unten geschoben, in schmalen Fenstern bis über die Strasse. Auf dem Phone umbrechen sie nicht mehr so früh.
- `2026-11-03 23:28` <kbd>Ctrl</kbd> <kbd>H</kbd> now also hides the **website footer** (version, More Games, Source) at the bottom, so the view is completely clean.
- `2026-11-03 19:57` The **Rhy Harvester's** blue **nitro flames** now come out of the back of the engine, not out of thin air behind the unloading auger.
- `2026-11-03 18:46` The **Sprungschanze** in the Sisslerfeld now stands on **level ground**, about 70 m further east. It used to sit on the slope of a hollow, so you drove uphill into it, it hardly showed and the car **barely jumped**.
- `2026-11-02 15:31` The **Enterprise**'s name on the saucer no longer looks doubled: the blurry **red lettering** painted into the model is gone, so only the crisp white „U.S.S. ENTERPRISE“ and „NCC-1701-D“ remain, and underneath the saucer the letters are no longer **swallowed by the hull** in places.
- `2026-11-02 15:22` No more **towers out of sheds**: buildings under trees no longer carry a roof as tall as the treetops. A garden shed on the Rhine bank at Sisseln had a **20 m pointed roof**; it and 71 other sheds, garages and houses now have a normal roof again. Churches keep their height.
- `2026-11-02 14:53` No more **field colour** on the **Crash-Platz**: the farm field next to it now stops a few metres short of the yard, so the grey ground stays grey.
- `2026-11-01 21:52` The **Black Forest** on the horizon no longer stands there as a flat brown wall: seen from the Plattform Sisslerfeld, the Hotzenwald is a **hazy, forested ridge** whose slopes catch the evening light, its foot sinking into the same pale **valley haze** as the fields in front of it, and the farther hills dissolve into the sky. In both looks, Original and Smooth.
- `2026-10-31 17:35` **Gras** wächst nicht mehr über den **Asphalt**, wenn eine Strasse quer über einen Geländeknick läuft — etwa auf der **Geuerenstrasse** westlich der Plattform Sisslerfeld, wo auf 40 m grüne Streifen auf der Fahrbahn lagen. Die **Fahrbahnmarkierungen** liegen jetzt auf der gezeichneten Strasse statt darunter zu versinken, und unter dem Widerlager der **Fridolinsbrücke** wird keine Mittellinie mehr in den Stein gemalt.
- `2026-10-31 16:41` Walking up **stairs** no longer judders: the view glides over each step.
- `2026-10-30 16:44` The orange and red bands on the **speedometer** now follow the dial in a clean circle; before, they bulged inward and overlapped between 140 and 160 km/h.
- `2026-10-30 15:32` Stepping through the **garage** no longer shows a **low-poly Mini** (or bus) for a moment before the detailed model: the car on stage stays until the model has loaded, like with every other car.
- `2026-10-29 21:16` Die **Hausnummern-Schilder** sitzen jetzt auf der **echten Hauswand** statt davor in der Luft, und bei Häusern mit bekannter Strasse hängen sie auf der Seite der **richtigen Strasse** (z.B. Bodenackerstrasse 6: Ostseite zur Bodenackerstrasse, nicht Westseite zum Badweg).

### Added

- `2026-11-02 17:51` New car **Rhy Knight**, a black eighties sports coupé with a long nose and a red **scanner light** that sweeps back and forth all the time. A burbling V8, 220 km/h, and 330 with the **turbo boost** (<kbd>N</kbd>). 3D model „KITT - Knight Rider" by thenerdybirdy (Sketchfab), CC BY 4.0.
- `2026-11-02 15:01` New vehicle **Rhy Harvester**, a **combine harvester** with a header almost ten metres wide and a **reel that keeps turning**; meadow green from the factory and paintable. 40 km/h at best, but it turns tightly. 3D model „Harvester Near Completion" by webbsketches (Sketchfab), CC BY 4.0.
- `2026-11-02 14:13` New truck **Rhy Fizz**, a big red long-nose **drinks truck** with a box trailer, white trim and **fairy lights** all round that light up with <kbd>L</kbd>. 105 km/h, eight gears, eleven metres long. No brand on it. 3D model „XYZ School - NY marathon - Coca-Cola truck" by leslava (Sketchfab), CC BY 4.0.
- `2026-11-02 14:08` The **Vasa**, the Swedish warship of 1628, now stands in **star room 3**, life size (69 m with the bowsprit, 52 m to the top of the main mast), dry on its **museum cradle** as in Stockholm: two gun decks with **64 open gunports**, the high carved stern, three masts with their rigging. Drive all the way round it and under the overhanging stern and bowsprit; the hull and the cradle's props are solid.
- `2026-11-02 11:46` New truck **Rhy Mixer**, a seventies cab-over **concrete mixer** in orange and cream on a red chassis, with three axles and a **drum that keeps turning**. 80 km/h flat out and slow off the line, but it shrugs off almost any knock. 3D model „Magirus D serie mixer truck" by Randonavt (Sketchfab), CC BY 4.0.
- `2026-11-01 21:45` New car **Rhy Wobbler**, a little seventies **three-wheeler** van with one wheel in front, sunflower yellow and paintable: 137 km/h, light and fragile. Take a corner too fast and it **tips over** onto its side, then gets back on its wheels after a moment (each tip costs 15 % damage). 3D model „Reliant-regal-supervan" by 3DDomino (Sketchfab), CC BY 4.0.
- `2026-11-01 15:32` From the Plattform deck you now see the **Hotzenwald** rising behind Bad Säckingen and Murg, and the **Jura** and the Rhine valley all round: a hazy **horizon** from the Copernicus height model.
- `2026-11-01 14:11` In the **Enterprise room** (ring 2), a **memorial plaque** just inside the entrance remembers **Sir Patrick Stewart** (1940–2026), Captain Jean-Luc Picard: „Make it so.“
- `2026-10-31 20:35` Das **Sisslerfeld** und die ganze Schweizer Seite haben jetzt echte **Äcker und Wiesen**: Winterweizen beige, Mais dunkelgrün, Raps gelb, Wiesen grün — die Parzellen und ihre Furchen folgen den amtlichen Nutzungsflächen des Kantons Aargau, mit Grasstreifen zwischen den Parzellen. Auf der deutschen Seite sind die Felder aus OpenStreetMap.
- `2026-10-31 20:32` New car **Rhy Bulldog**, an eighties full-size sedan built for the **demolition derby**: a **push bar** on the nose, orange-yellow **flames** on black and the number 77. The heaviest car apart from the bus, so it takes the least damage when ramming, but it is slow (190 km/h) and turns lazily. 3D model „Chevrolet Caprice Classic Sedan" by popit228fm (Sketchfab), CC BY 4.0.
- `2026-10-31 19:32` New car **Rhy Papaya**, a P1 look-alike without the badge in **papaya orange**: a hybrid V8 behind the seats, 280 km/h, lighter than the Rhy Hyper and with **the most grip** of all cars, the one for corners. Paintable. 3D model „McLaren P1" by hartwelkisaka (Sketchfab), CC BY 4.0.
- `2026-10-31 19:17` New car **Rhy Hyper**, a Chiron look-alike without the badge and the new **fastest car**: sixteen cylinders behind the seats, **300 km/h** and nitro on top, two-tone blue from the factory. Paint it in any colour, including the new **Racing blue**; the dark side stays. 3D model „Free Bugatti Chiron" by ALIEEEN (Sketchfab), CC BY 4.0.
- `2026-10-30 21:01` The **Ferris wheel** in **star room 6** has grown into a **record wheel**: 250 m tall with 48 gondolas, at **dusk**. Thousands of LEDs on the rim and spokes play a **light show** that changes every few seconds, and **fireworks** burst over the wheel.
- `2026-10-30 14:40` A **Ferris wheel** now stands in **star room 6** (the sixth spoke off the ring): 112 m tall with 32 gondolas that always hang upright while the wheel turns slowly. You can drive under the rim; the four feet are solid.
- `2026-10-30 09:04` The **About** page is now split into **four tabs**: **People**, **The game**, **Credits** and **How it is built**, so everything fits without scrolling through one long page. The dedication to Juliska stays on top and the links to the source code and glossary stay at the bottom. Switch tabs by tapping them or with the <kbd>←</kbd> <kbd>→</kbd> keys. **How it is built** now names every agent and model that works on the game: OpenCode with GLM, and Claude Code with Sonnet, Fable, Opus and Haiku, plus Claude Design for the mockups. **Kicsi**'s ideas are credited in full: the Holzbrücke, the Robidogs, the flying poo piles — and many other ideas …
- `2026-10-29 21:05` New car **Rhy Coupé**, a 2011 1 Series M Coupé look-alike without the badge: a twin-turbo six driving the rear wheels, **250 km/h**, short and wide, and the tail comes round on the handbrake. **Signal orange** from the factory, and it takes any **paint** from the car selection. Pick it there or with `?vehicle=coupe`. 3D model „2012 BMW 1M" by OUTPISTON (Sketchfab), CC BY-NC-SA 4.0.
- `2026-10-29 16:42` The **U.S.S. Enterprise NCC-1701-D** has taken **ring-2 room 0**: the first spoke right of the lift opens into a **holodeck** — a black grid floor with glowing light-blue lines under a dome of stars — where the ship hangs life size (642.5 m long) over the floor, drifting slowly up and down, its windows, deflector and warp grilles aglow, „U.S.S. ENTERPRISE" and „NCC-1701-D" written across the top and underside of the saucer. 3D model „Enterprise D 2 8 Simple Bake Export" by HaughtyGrayAlien (Sketchfab), CC BY 4.0, decimated and compressed.
- `2026-10-29 16:32` **About Map Madness**: a new **About** button on the start screen opens a page with the **dedication** („This game is dedicated to Juliska"), the people who helped (tester **Tschosi "forwardare" Ätti aka L.A. Brace**, and **Kicsi**, whose idea it was to race over the Holzbrücke), what the game is, every **credit** (3D models, OpenStreetMap and swisstopo data, the Verein Plattform Sisslerfeld, libraries, fonts) and **how the game is built** with AI coding agents, with links. The model credits are no longer at the bottom of the command search.
- `2026-10-29 16:18` New car **Rhy Tumbler**, a matt black armoured car in the style of the Dark Knight Tumbler, without the logo: heavy, rear-wheel drive on giant tyres, and on **nitro** the jet burner nearly doubles its speed. Pick it in the car selection or with `?vehicle=tumbler`. 3D model „Batmobile-The Dark Knight Tumbler" by Gravity Jack (Sketchfab), CC BY 4.0.
- `2026-10-29 16:01` The **freight lift** in the **Reservoir Hübel** has a **keypad**: Top, Ring 1, Ring 2 (or <kbd>0</kbd> <kbd>1</kbd> <kbd>2</kbd>). **Ring 2** lies deeper still: a steel-blue tunnel ring like a **space station**, a big "2" ahead as the door opens, and eight spokes to **empty rooms twice as wide** as those of ring 1. Standing still in the cabin still takes you to ring 1. The lift now also takes you **on foot**, and your car comes along.
- `2026-10-29 14:38` New car **Rhy Bubble**, a 1998 New Beetle look-alike: front-wheel drive, friendly handling, about 180 km/h. Sunflower yellow from the factory, and like the Hatchback it takes any **paint** from the car selection. Pick it there or with `?vehicle=newbeetle`. 3D model „1998 Volkswagen New Beetle" by ddiaz-design (Sketchfab), CC BY-NC-SA 4.0.
- `2026-10-29 12:35` New car **Ladybug**, a red drag-strip Beetle look-alike with the engine in the tail and a **nitrous** bottle behind the seat: leisurely on its own, wild on nitro, and the tail steps out easily. Pick it in the car selection or with `?vehicle=beetle`. 3D model „VW Beetle Florida v2" by Libau Media (robinmikart, Sketchfab), CC BY 4.0.
- `2026-10-29 10:27` New car **Rhy Rally**, a 2013 rally-car look-alike in our own **livery** (light blue, navy and red, start number 8): short gears, quick steering, and the handbrake throws the tail out. Pick it in the car selection or with `?vehicle=rally`. 3D model „2013 Hyundai - i20 WRC" by D3NK (3D Warehouse, General Model License).
- `2026-10-27 21:26` **Sisseln** now has **all its buildings** (about 410 more houses, garages and sheds), not only those along the main roads. The **Volg** and the **Neues Schulhaus** are in the J list next to the old Schulhaus.

### Fixed

- `2026-10-30 09:39` The car no longer drives through the **Plattform Sisslerfeld**: it now stops at the slatted core cylinder, from every side. On foot nothing changes, you still walk in through the door and up the spiral stair to the deck.
- `2026-10-29 21:50` **Bodenackerstrasse 6**: the top storey no longer flickers with dark stripes when the camera moves. The white band under the roof edge was drawn 2 m down over the top row of windows, in the same plane.
- `2026-10-29 17:03` In a **handbrake** turn or a donut the wheels no longer sink into the road: the body leans in the slide, the wheels stay on the ground.
- `2026-10-29 16:10` **House numbers** no longer float above the roofs: each number is now a **blue Swiss house-number plate** on the wall that faces the street, at door height and near the right-hand corner, as on real houses.
- `2026-10-29 12:20` The **Plattform Sisslerfeld** now stands where it really is, south of the **Geuerenstrasse** on the open Sisslerfeld, with its entrance to the north and its **gravel yard** with six parking spaces.
- `2026-10-27 20:27` **Restart race** from a room below the **Reservoir Hübel** puts you back on the road at the start again instead of somewhere in the sky.
- `2026-10-27 16:41` In the **steam loco**, holding **B** now shows it from the front, like looking back in the car; in the cab view you look back over the tender.
- `2026-10-26 19:53` The **Regional Bus** has **tinted windows**: through the big windscreen you no longer look straight into the empty bus, and the "811 Sisseln" display still shines through clearly.
- `2026-10-26 16:15` The **lift's keypad** takes a click again: the buttons only reacted to the number keys. Stepping into the cabin also gives you the mouse cursor back.
- `2026-10-26 15:45` When you **get out** with Z the engine is switched off: you no longer hear it humming while you walk. Getting back in starts it again.
- `2026-10-26 13:50` In the **6c stair hall** the walls no longer vanish when you walk close to them: on the narrow stairs you saw straight out into the village.
- `2026-10-26 13:50` The **glow at the 6c entrance** stands in front of the porch door instead of half behind it and the glass, so you see it from the street.
- `2026-10-26 11:10` Behind the **Bodenackerstrasse 6c** porch the block now has a real **doorway**: after opening the door you look and walk into the stair hall instead of onto the façade with its windows.
- `2026-10-24 15:40` **Bodenackerstrasse 6c** is now the right entrance: the house numbers ran the wrong way along the block, so the enterable porch was the one of 6b. 6d is at the north end, as on the map.
- `2026-10-24 11:50` The **roof-top housing over 6c** on the Bodenackerstrasse 6 roof is white like the other three instead of a black box.
- `2026-10-23 23:40` The **6c stair tower** no longer flickers on the Bodenackerstrasse 6 façade when you drive or walk up to the block: from outside it now looks like the rest of the façade.
- `2026-10-23 11:30` **Bodenackerstrasse 6c** touch-ups: the block now stands on the level of its entrance, with a plain concrete **foundation** running down the slope, so the stair hall has the **real storey height** again and every landing window sits level with the façade's windows, with full headroom under the roof. The **stair hall** is easier to read: light walls, dark stone treads with a light edge, a handrail along every flight, and a **light panel** on every landing. The **E · Enter** prompt at the door is now a clear badge, and the on-foot hint no longer sits on top of it.

### Added

- `2026-10-29 10:31` The **Plattform Sisslerfeld** now stands on its real triangular plan, and on foot you can climb the **spiral stair** up to the viewing **deck**.
- `2026-10-28 16:25` New car **Tin Lizzie**, a Ford Model T look-alike: black with a brass radiator, two gears, 72 km/h, a raspy horn. Pick it in the car selection or with `?vehicle=modelt`. 3D model „Ford Model T Downloadable" by Libau Media (robinmikart), CC BY 4.0.
- `2026-10-27 18:57` The **steam loco** can **turn round**: at its start spot in Sisseln it stands on a **turntable**; stop on it and press <kbd>A</kbd> or <kbd>D</kbd>, and the bridge swings the loco round in a few seconds, so <kbd>W</kbd> drives the other way.
- `2026-10-27 11:10` **All aboard!** A black **steam locomotive** with a coal tender now stands at **Bahnhof Sisseln**. On foot, walk up to it and press <kbd>Z</kbd> to climb into the cab: <kbd>W</kbd> gives steam, <kbd>S</kbd> brakes and backs up, <kbd>Q</kbd> and <kbd>E</kbd> pick the way at the next switch (the arrow shows it), <kbd>H</kbd> blows the whistle and <kbd>C</kbd> changes the view. It puffs smoke in time with its wheels and runs the real railway along the Rhine; at the end of a siding it stops by itself. <kbd>Z</kbd> gets you out again, <kbd>R</kbd> brings it back to the station.
- `2026-10-26 22:00` A new **star room** in the Reservoir Hübel hideout: the **Artemis II** rocket stands 98 m tall on its launch pad, and beside it the **Orion capsule** at life size on a stand. Drive round both, or fly over them. Both are built in the game from simple shapes.
- `2026-10-26 19:56` **+ Build your own world…** opens the **region editor** in a **new tab**, so the game stays where you left it.
- `2026-10-26 18:47` The **Regional Bus** now has a detailed **3D model**: a real twelve-metre low-floor city bus with its curved windscreen, doors, mirrors on stalks, roof hatches and twin rear tyres, painted in the same Postauto look (yellow, white roof, black window band, red stripe) with "811 Sisseln" on its displays. Model „Mercedes+CITARO+II+RATP" by moussasy.sy715 (Sketchfab), CC BY 4.0, repainted and without logos or lettering.
- `2026-10-26 17:00` Inside the **6c stair hall**, **B** takes you straight out: from any floor or the roof you stand on the street in front of the entrance.
- `2026-10-26 15:35` New vehicle: the **Regional Bus**, a twelve-metre Swiss **Postauto-look** bus in yellow with a white roof, a black window band and a red stripe, with "Sisseln" on its display. It is slow off the line, wide in the corners and heavy in a crash, and its **whole length** hits walls and knocks over lamps and bins. Choose it in the car selection or start with `?vehicle=bus`.
- `2026-10-25 10:00` **Hundekacki**: knock over a green **Robidog** and a handful of brown poo piles fly out and land on the road. They stay there until the props are set up again.
- `2026-10-25 09:12` The **Little Classic** now looks like the real thing: a detailed **3D model** with the proper rounded body, the chrome grille, round lamps, door handles and hubcaps, still in citron green with the matte black bonnet, and the armchair still straps onto its roof. The plates are blank. Model „Mr Bean Car FBX" by Sxi.Sai (Sketchfab), CC BY 4.0, rescaled and recoloured; the simple version stands in while it loads.
- `2026-10-24 12:13` The Little Classic has one more trick: in **Choose car** you can strap an **empty armchair** to the roof and drive from up there. The **cockpit view** (press <kbd>C</kbd> twice) sits in the chair and sways gently with the steering and the speed — the driving itself does not change, and the chair stays strapped on across reloads and car changes.
- `2026-10-24 11:53` A fourth car: the **Little Classic**! A citron-green 1970s city car with a **matte black bonnet**, round head lamps and chrome bumpers, built after Mr. Bean's Mini and true to its size next to the compact. It keeps up with the compact — a little **quicker off the line** and nimbler — has its own buzzy engine with four gears and a thin high horn, and the paint is fixed: the plate reads AG · 1976.
- `2026-10-23 21:20` Neben dem Atomium im Versteck steht jetzt eine rund 20 m hohe **Pommes-Figur** nach dem Vorbild der Brüsseler Strassenfigur: eine spitze weisse Tüte mit blauem Rautengitter, oben ein dicker Bund gelber Pommes, ein Gesicht mit buschigen Augenbrauen, einem zugekniffenen und einem offenen türkisblauen Auge, grosser Nase und herausgestreckter Zunge, eine Hand hält eine Pommes quer vor den Mund, die andere macht **Daumen hoch**; darunter dünne Beine, gelbe Socken mit rotem Rand und grosse braune Schnürschuhe mit rosa Sohlen auf einem dunklen **Metallsockel**. Sie steht rechts vorne vom Atomium, ausserhalb seiner Füsse; das Auto prallt am Sockel ab, der Helikopter (<kbd>F</kbd>) fliegt darüber.
- `2026-10-23 14:20` A second car: the **Hatchback**! Pick it in **Choose car**: a proper little family car, **red** from the factory and repaintable in every colour, with **see-through windows**. It revs higher than the compact, grips a little harder and has its **own engine sound**. It is loaded the first time you pick it (the compact stays on the stage meanwhile; if it cannot be loaded you simply keep driving the compact). The 3D model is „2020 Mazda 3 Hatchback" by OUTPISTON ([skfb.ly/pAOpM](https://skfb.ly/pAOpM), CC BY-NC-SA 4.0), simplified and without badges.
- `2026-10-23 09:47` **Walk into Bodenackerstrasse 6c!** On foot (**Z**), walk up to the glass entrance of the block at **Bodenackerstrasse 6c** in Sisseln and press **E**: the door swings open. Inside there is a stair hall with a **lift** (the buttons **EG, 1-9 and Dach**, or the keys **0-9** and **D**; **E** calls it on every floor), a **window on every floor** to look out over the real Sisseln, and a door at the top onto the **roof**, where you can walk right up to the edge. The HUD shows where you are ("6c · 5. OG"). Hovering (**F**) is off inside.
- `2026-10-22 15:29` **Buildings you can enter** get their own marker on foot (**Z**): the door glows softly from about 15 m, at the door the bottom line says **E · Enter**, the minimap shows a small door, and the Jump dialog (**J**) has a new **Enterable** filter that lists just these places. Nothing can be entered yet: the first buildings open up in the next updates, and until then the markers stay hidden. In the car, **E** is still the right blinker.
- `2026-10-22 11:47` The block **Bodenackerstrasse 6a–6d** in Sisseln now looks like the real thing from the outside: **ten storeys**, four **glass entrance porches** with a flat roof on the street side, and recessed loggias on the back. The façade is the game's own painted texture (white plaster, dark window bands with roller-shutter boxes).
- `2026-10-22 12:00` The key help is now a **command search**: press **Ctrl+P** (or F1 or ?), type part of what you want, pick a line with **↑ ↓** and press **Enter** (or click it) to run it, for example „camera“ or „photo“. Keys that only work while held, like the brake or looking back, are greyed out with a „hold“ tag and do nothing. Esc, Ctrl+P or F1 close it again.
- `2026-10-21 17:00` The **debug panel** now opens with **Ctrl+D** instead of F3, which is awkward on a Chromebook. The press does not steer right or bookmark the page. **F3** still works too, and the help shows the new key.
- `2026-10-21 18:30` The **Titanic** in its hideout room now **floats**: the ship sits in a **water basin** that fills the floor around the hull, sunk to its real 10.5 m waterline, with the Rhine's glossy water lapping the hull and hiding everything below it. A low stone **kerb** rings the basin and the gravel lane runs round it as the **quay**, so you drive round the ship as before but never into the water; the helicopter (<kbd>F</kbd>) flies over it.
- `2026-10-21 17:10` **Footsteps!** Walking on foot (**Z**) now makes soft step sounds, each a little different. They come with the distance you walk, faster when you run with **N**, and stay silent while you hover, jump or fall. **M** mutes them.
- `2026-10-21 15:01` **Crash yard** touch-ups: the whole yard now stands on a light-grey **concrete** slab like a big car park, without any painted lines. **Clothes** fly up less and are back on the ground after about 2 to 3 seconds, still fluttering. A **knocked-over prop** that lies on the ground is no longer a ghost: the car **shoves** it along, the faster the further, with a soft scrape, and it does not count as a new knock. **Glass containers** now shatter and clink much more, with bottles tinkling as they tumble and land. The glass containers themselves now look like Swiss **Altglas** collection points: a compact row of **three compartments** for **green, brown and clear glass**, each with its own coloured lid, a round throw-in hole on top and a **bottle symbol** on the sides, about 1.2 m tall instead of the old plain green cube.
- `2026-10-20 20:55` The hideout room **front left of the lift** now holds the **RMS Titanic**, life size: 269 m of hull and four funnels standing upright on the meadow as if in a dry dock, seen broadside from the entrance. The hull is solid; a gravel lane leads round the whole ship, and the helicopter (<kbd>F</kbd>) flies round it. The model is „RMS Titanic" by Union ([Sketchfab](https://sketchfab.com/3d-models/rms-titanic-f0a6aa63294f45a2bf330c28502b2b67), CC BY 4.0), loaded when you enter the room.
- `2026-10-20 19:09` **Knock things over!** Benches, bins, the new green **Robidog** dog-waste bins, bike racks and glass and clothes containers now fly off when you hit them, spin, tumble and stay lying (they stand up again after a minute out of sight, or when you restart with **R**). Hit a **lamp** fast (above 40 km/h) and it bends over; hit a **hydrant** and it flies off while a **water fountain** shoots up for about nine seconds; hit a **clothes container** and socks, T-shirts and trousers whirl through the air and flutter down around it. Every kind has its own sound (clatter, wooden knock, metal clang, glass shatter, soft thud, water hiss), louder the faster you hit, and **M** mutes them. A counter shows **knocked over: N** (German: „umgefahren: N“). Try it all at the new **Crash yard** (J, „Crash-Platz“) on the Sisslerfeld, where every kind stands in a row behind a run-up lane; **F3** shows a **Set up props** button that stands everything up again.
- `2026-10-21 17:10` The **Crash-Platz tyre stacks** are bigger: every tyre is **1.5 times larger**, and there are now **six stacks of ten tyres** instead of four stacks of eight, so the red-and-white wall is taller and wider (nearly 4 m high). They still stand perfectly still until you hit them, then tumble and roll as before.
- `2026-10-21 16:30` **Tyre stacks** on the **Crash-Platz**: four stacks of eight tyres, painted **red and white** like a race-track barrier, stand in a row of their own behind the last row of props. Hit them with the car and they tip over, roll away, bump into each other and come to rest wherever they land, with a rubber thud that gets louder the harder the hit. They only slow you down a little, and stacks nobody touches stay perfectly still. **Set up props** (F3), a jump to the Crash-Platz or **R** stands them up again.
- `2026-10-20 14:14` On foot, hold **N** for **nitro**: you walk twice as fast (4.5 to 9 m/s) and, hovering, twice as fast again (11 to 22 m/s). Climbing and sinking while hovering stay as they were.
- `2026-10-20 14:10` Press **Y** to show the **national borders** in the world and on the minimap: the **new** border (the middle of the Rhine) as a **yellow** line and the **old** one (the 1808 Talweg) as a **white** line. They split apart at the **Holzbrücke** and around the **Fridolinsinsel**, where the old border runs through the middle of the island. Off by default; **G** still shows the Gemeinde boundaries. The old line is an approximation from press reports.
- `2026-10-20 11:47` **Double-click** (or double-tap) one of the two **border lines on the Holzbrücke** and a popup tells you what they are: the new yellow line in the middle of the Rhine, 8.2 m closer to Stein, the old white Talweg line from 1808, the Fridolinsinsel now wholly German, and the treaty behind it — with links to the sources. The line you clicked is highlighted; the game waits while you read. Esc, ✕ or a click outside closes it. In German and English.
- `2026-10-20 10:56` The **Holzbrücke** now shows the Swiss/German **border** painted across the deck, twice: the **old** border from 1808 as a **white** line and the **new** one (the middle of the Rhine, 8.2 m further towards Stein) as a **yellow** line. Both are always there, even with the boundaries switched off, and you simply drive over them.

### Fixed

- `2026-10-20 18:23` On foot, hold **B** to **look back**, like in the car: the view turns around at once while you hold it, walking or hovering, and snaps forward when you let go. Your walking direction does not change.
- `2026-10-20 18:09` Phones now lay the game out at the **real screen width**: the page asked for no mobile viewport, so the phone layouts (touch buttons, overlays, start screen) never kicked in on an actual phone.
- `2026-10-20 18:09` On foot, a **double-click** now does what it does in the car: it opens the border popup on the Holzbrücke lines or **beams** you to the spot. Before, the first click already grabbed the mouse for looking around. Mouse-look now starts a moment after a single click.
- `2026-10-20 18:09` The village name (e.g. **SCHUPFART**) no longer floats inside the **hideout tunnel**: it fades out together with the daylight as you drive in, and is gone before the cave begins.
- `2026-10-20 18:09` When the **Blitz clock runs out while you are on foot**, the walk now ends and the mouse is released, so the result screen can be clicked right away. **J**, **F1** and the other pop-ups also let go of the mouse on foot, so you can use them without pressing Esc first.
- `2026-10-20 10:55` The German **Ehrendingen sticker** on the start screen now reads „Der Wanderweg ist für Wanderer. Wissen wir. Wir driften trotzdem drauf.“ instead of „… Haben wir geprüft. Driften trotzdem.“
- `2026-10-20 10:53` The German **Hochrhein sticker** on the start screen now reads „Die Brücke ist für Fussgänger. Wissen wir. Wir fahren trotzdem drüber.“ instead of the stiff „… Haben wir geprüft. Springen trotzdem.“
- `2026-10-19 23:40` Driving through a **spoke** from the hideout ring to a room (and back), the screen no longer goes black for seconds and then jumps to the room. The tunnel now **fades** into a dark haze where the car stays visible, and the room's lit tunnel, the sky and the landmark slowly come up out of it.
- `2026-10-19 23:10` Driving into the **hideout tunnel**, the light now **fades** from day to the warm cave light over the first stretch of tunnel. The lift door at the end is already in view from the gate and no longer pops up, and stopping halfway no longer makes the picture flicker. Driving out, the dark opening slowly turns back into sunlight and trees.
- `2026-10-19 22:40` Riding the **lift up** from the ring, the car now stays on the lift's dark deck the whole way. Halfway up, the floor used to turn into blotchy hill ground until the lift arrived. The shaft walls now fade in as the door shuts and out as it opens, so they no longer pop.
- `2026-10-19 19:44` The **lift door** in the hideout now opens in time even when you race into the hall at full speed, instead of the car crashing into the half-open door.

### Changed

- `2026-10-29 21:50` The game has its own address: **https://rhyflitzer.freaxnx01.ch**. The old one forwards there, and the editor's share links point to the new address. On the new address the browser starts with empty storage, so best times and the chosen car are not carried over.

- `2026-10-29 19:15` The **Ladybug** can now be **painted** like the Hatchback: red from the factory, any colour from the car selection.
- `2026-10-26 19:10` The **Regional Bus** is faster: it now reaches **100 km/h** (before 79 km/h), about 120 km/h with nitro. It is still slow off the line and wide in the corners.
- `2026-10-19 22:30` The woods and the single trees are no longer all the same cone: there are now **four tree species** in the retro low-poly look — slim dark **spruces**, round-crowned **beeches**, **birches** with white trunks (more of them along the forest edges) and tall narrow **poplars** (mostly standing alone). Every tree keeps its species, so a place always looks the same.
- `2026-10-19 21:02` The spokes in the hideout ring carry **no name signs** for now: which landmark waits behind which coloured spoke is a surprise until you drive in.
- `2026-10-19 19:50` Der **Tunnelring unter dem Lift** ist nicht mehr nackt grau: Wände, Boden und Decke sind jetzt **Schalungsbeton** mit Fugen, Ankerlöchern und Flecken, gelbe Randlinien führen durch den Ring, und jede der **acht Speichen hat ihre eigene Farbe** – ein farbiger Rahmen um die Einfahrt und ein Band an den Tunnelwänden, wie bei einer Metrolinie, bis es im dunklen Stück ausläuft. Namensschilder bleiben den Räumen mit einem Wahrzeichen vorbehalten.
- `2026-10-19 18:00` The **second room of the hideout** now has its landmark: the **Atomium** from Brussels stands on the meadow of the spoke signed **Atomium**, life size — 102 m of nine shining spheres on three bipod legs and a central column. Drive between the legs and around it; the column and the feet are solid, the helicopter (<kbd>F</kbd>) flies round it. The model is „Atomium" by Sebastian S. ([SketchUp 3D Warehouse](https://3dwarehouse.sketchup.com/model/68a2be51efafd7a5b3132afb1c62c517/Atomium)), loaded when you enter the room. Five rooms are still waiting for their landmark.
- `2026-10-18 22:18` The **hideout in the Hübel** is rebuilt: the tunnel now leads straight to a big round hall with a **freight lift** whose doors open as you drive up — even a bus fits. Down below a **tunnel ring** leads to **eight rooms**; the one signed **La Tour Eiffel** is the Eiffel Tower's, the other seven are still waiting for their landmark. The way back is the same in reverse, no U-turn. <kbd>R</kbd> brings you back to the lift exit in the ring, or to the portal of the room you are in; the helicopter (<kbd>F</kbd>) still flies in the rooms, but not in the ring, the tunnels or the lift.
- `2026-10-18 17:46` The **start screen** has a new look: a big **Map Madness** sign over the sunset, the edition plate under it, and a steel bar with **Start · Blitz · Surprise hunt · Choose car**. The line above the bar tells you what the button under your mouse (or keyboard focus) does — and when you come back it shows the mode you last played. <kbd>Tab</kbd> walks the buttons, <kbd>Enter</kbd> starts.
- `2026-10-18 17:46` **Worlds** have their own screen now, behind the **World** button: pick a region or a world someone built, read its description, best time and where its data comes from, then press **Drive here**. Loading a terrain file or a world **.zip** moved there too, under **Files**; removing a saved world asks before it does it.
- `2026-10-18 17:46` After a race the button of the mode you just played reads **Again**.
- `2026-10-17 12:00` **Eigene Welten** zeigen jetzt auch die Häuser an Wohnstrassen, nicht nur an den Hauptstrassen. Die Welten sind dadurch dichter bebaut.
- `2026-10-15 19:18` **Start screen** is tidier: the list of keys is gone from it. Press <kbd>F1</kbd> (or <kbd>?</kbd>) any time to see all keys.

### Added

- `2026-10-17 18:55` **Get out of the car** with <kbd>Z</kbd> and walk around in first person: <kbd>W</kbd>/<kbd>S</kbd> walk, <kbd>A</kbd>/<kbd>D</kbd> sidestep, the arrow keys or the mouse (click the landscape) turn, <kbd>Space</kbd> jumps. <kbd>F</kbd> switches to **hovering** like in Minecraft — <kbd>Space</kbd> up, <kbd>Shift</kbd> down — so you can float up beside the Eiffel Tower in the hideout. Walls, trees and the tower's legs stop you. Stand next to the car and press <kbd>Z</kbd> to get back in. Getting out during a race is allowed, but that run does not count, and checkpoints only count with the car.
- `2026-10-16 12:16` The start screen's **Worlds** row now ends with **+ Build your own world…**, which opens the **region editor**. The row stays even when no gallery worlds load, so the way to the editor is always there.
- `2026-10-14 11:31` The **region editor** now counts anonymously which **places** people frame and build: Gemeinde names, the frame size and a position rounded to about 5 km, never the exact frame. No cookies, no IP address stored, and nothing changes if you block it. The **Privacy** note sits under the map.

### Changed

- `2026-10-15 20:28` You can now **drive into the woods** and **between the trees**: the invisible wall at the forest edge is gone, every trunk stops the car like a post, and the **forest floor** is slower than the road.

### Fixed

- `2026-10-16 19:45` The car no longer takes off at the end of the **Sägeweg bridge over the Sissle**. Small bridges now meet the road on the bank at its height, instead of ending half a metre to a metre and a half lower with a ramp behind them.
- `2026-10-15 19:19` Der Hinweis "U · Pontonbrücke abbauen" erscheint nur noch in der Nähe der gebauten Brücke, nicht mehr irgendwo auf der Karte (zum Beispiel im Hübel-Tunnel). U baut die Brücke ebenfalls nur noch dort ab.
- `2026-10-14 11:16` In some **generated worlds** a **stream** lost its first metres of water and the browser console showed an error; streams now draw in full.
- `2026-10-14 09:19` In the **region editor**, "**Connection lost**, retrying…" now goes away as soon as the connection is back, instead of staying while your world is still building.
- `2026-10-14 06:55` The **region editor** keeps the right **place name**, takes the right **corner** when a frame is pulled inside out, says when a **world has expired**, sizes follow the **language region**, and **Space** downloads the world.
- `2026-10-13 21:02` The **autopilot** now blinks when it **leaves a roundabout**, not when it drives in; going round the ring it stays dark.
- `2026-10-12 21:40` In the **Eiffel room** the helicopter now really climbs: hold **Space** and it rises steadily (about 15 m per second) to the top of the tower in under 20 seconds, up to the ceiling; **Shift** brings it back down. Before, it crept up only about half a metre per second.

### Added

- `2026-10-13 23:01` A **Worlds** row on the start screen lists hand-picked worlds built with the region editor: hover one for its description, click it and you drive there. Without any picked worlds, or offline, the row is not shown.
- `2026-10-13 21:05` The minimap names the motorway now: the **A3** is drawn red and "A3" sits on it, the way it already did in the hand-drawn map.
- `2026-10-13 20:43` The **brake lights** glow brighter red when you brake, with the lights on or off.
- `2026-10-13 20:22` The **F1** key list has a search field now: it is focused as soon as the help opens, and typing filters the keys by their label or their description, ignoring capitals and umlauts — type „ton" to find **Ton aus**, or „F3" to find the debug row. No game key fires while the help is open. <kbd>Esc</kbd> closes the help.
- `2026-10-13 20:09` A **region editor** at `/editor/`: a map of Switzerland from swisstopo with a yellow frame you drag anywhere and pull to any size from 1 × 1 to 4 × 4 km. It shows the name of the place and warns you when there are too few roads for a race. **Build** first runs a quick check on your device that you are not a bot (no cookies, no puzzle), then sends the frame to the server, you watch the queue and the build steps, and about two minutes later **Drive!** takes you there; a link lets friends drive the same world, and **Download world** keeps it. In German and English, also on the phone.
- `2026-10-13 20:04` Press <kbd>1</kbd> for the **hazard lights**: both turn signals flash together, with the lights on or off, until you press <kbd>1</kbd> again.
- `2026-10-12 20:11` The minimap names every village now: **Münchwilen**, **Mumpf**, **Murg**, **Wallbach**, **Eiken**, **Obermumpf**, **Oeschgen**, **Hellikon**, **Frick** and the rest sit where the village is, not just Bad Säckingen, Stein and Sisseln. **Zuzgen**, **Kaisten**, **Wegenstetten** and **Gipf-Oberfrick** are new on the map and in the sky.
- `2026-10-12 20:10` Press <kbd>L</kbd> to switch the **car lights** on and off: the headlights and the tail lights glow, in daylight too. Works for the compact and the DeLorean.
- `2026-10-12 21:05` In the **Eiffel room** you can now take off with **F** and fly around and under the tower. The room has its own sky, so the helicopter stays inside the ring of trees and below a ceiling above the tower top; **F** again sets the car down on the meadow, and the lift still takes you home. In the tunnel and the lift lobby there is still no sky to take off into.
- `2026-10-12 18:08` Worlds built with the region editor open in the game from their link (`?world=…`). **Download world** on the start screen saves the world as a zip file, and **Load world file** opens such a file again, even offline or after the link has expired. An expired link says so and offers to build the same world again.
- `2026-10-12 17:10` The **Reservoir Hübel** has a secret lift now. Drive through the gate and the tunnel to the end, stop on the big yellow-edged **freight lift** and wait a second: the gate shuts, the shaft slides past with the floors counting down, and the doors open on a **meadow under a blue sky with clouds**, ringed by trees, with the whole **Eiffel Tower** standing in it — all 330 m. Drive around it and right under it; **F** still says there is no sky to take off into, and **R** puts you back at the lift. The same lift takes you home. The dark cavern with the cut-off tower is gone. A race run through the lift is not counted, like a jump.
- `2026-10-11 23:19` Looking up from the bottom of the Rhine you now see lit water overhead instead of a dark board: the surface glows a soft teal as long as you are under it.
- `2026-10-11 23:20` A fifth camera view: press **C** past the bumper cam and a **drone** follows you from high up behind the car. It hangs back when you accelerate, swings wide in bends and hovers a little, like a camera drone keeping station. **B** still looks back from up there too.
- `2026-10-11 22:28` **Crashes now hurt for real:** the harder you hit a wall, a house or a lamp post, the more damage the new percentage in the corner shows, and bumping along at walking pace is free. At 100 % the wheels fly off, the engine smokes and the car is dead; three seconds later a new car stands on the last road. The clock keeps running.
- `2026-10-11 22:01` There are many more **fish** in the Rhine now: a school every 120 metres or so along the river bed instead of 14 for the whole river, and one circles the capsized rowing boat and another the rusty car.
- `2026-10-11 17:50` You can drive out of the Rhine onto the **Fridolinsinsel** in Bad Säckingen now: the island is a meadow without its trees and the invisible wall around it, so the car can climb out of the river bed and drive around on it. **R** puts you back on the road.
- `2026-10-11 16:18` **For testers only:** open the game with `?dev=1` (and `?dev=0` to switch it off again) and it connects to the new **Testhub**, a playtest list in its own window with one-click jumps to the places a change is about, including the sunken wrecks and the hideout. Players see and load nothing of it.
- `2026-10-11 15:45` The <kbd>J</kbd> list has a new place, the **Rhein-Wracks** below Bad Säckingen: it drops the car on the bed of the Rhine a few metres from the capsized rowing boat, with the rusty car further down the river. Type "wrack" to find it; **R** puts you back on the road.
- `2026-10-11 12:24` The map reaches further south now, up onto the **Tafeljura**: **Schupfart** with its airfield, Frick, Oeschgen, Obermumpf and Hellikon are there to drive to, with their village names. <kbd>J</kbd> → `flugplatz` (or the new Schupfart chip) takes you to **Flugplatz Schupfart**.
- `2026-10-11 10:33` Hover over the **version number** at the bottom of the screen and it tells you when the game was **last updated**, in your own time zone, and how long ago that was — „Build: 11.10.2026, 08:59 (vor 1 Stunde 35 Minuten)". A click still opens the changelog. Works in German and English.
- `2026-10-11 09:27` Im **Pausenmenü** kann das **Fahrzeug** mitten im Rennen gewechselt werden; so ein Rennen zählt nicht für die Bestzeit.
- `2026-10-11 08:58` **Doppelklick in die Landschaft** beamt das Auto dorthin; im Rennen zählt das wie ein Sprung nicht.
- `2026-10-10 22:32` Drive to the bank of the Rhine where there is no bridge and the HUD offers „U · Pontonbrücke bauen". Press <kbd>U</kbd> and the pontoniers lay a **floating bridge** straight across to the other bank in three seconds, bay by bay, ending on the nearest road over there. Drive over it; press <kbd>U</kbd> again and it is taken back from the far end — if you are still on it, you go for a swim. One pontoon bridge at a time, Rhine only. A race driven over it is not counted, like a jump. (The key is <kbd>U</kbd> for „Übergang", not <kbd>P</kbd>: <kbd>P</kbd> already pauses the game.) Note for now: on the wooded Auen banks the invisible wall along the edge of the wood still stands between the road and your new bridge, so you cannot always drive onto it yet.
- `2026-10-10 21:21` The new **Südspange** through the Sisslerfeld is open in the game, even though it is still being built: from the new junction on the Laufenburgerstrasse it drops into a cutting, passes under the DSM tracks and climbs onto the Sisslerfeld, then runs past the DSM plant to the Geuerenstrasse in Münchwilen. A bike path runs beside it on the first stretch, and the branch to the new **SBB Freiverlad** is there too. Baustelle signs mark both ends, and the stretch for buses and bikes only has its Fahrverbot signs — you can still drive it. <kbd>J</kbd> → `südspange` now puts you on the new road itself, looking down into the cutting.
- `2026-10-10 15:42` The hidden reservoir gate in the Hübel (Münchwilen) is now in the <kbd>J</kbd> list from the start, as **Reservoir Hübel**: it drops the car on the Hübel looking at the gate, so you no longer have to find the way there first. What is inside stays a surprise.
- `2026-10-10 11:49` A **food truck selling Güggeli** now stands on the car park by **Bahnhof Eiken**: a cream van with a red cab, a serving hatch under an awning and a hand-painted yellow sign on the roof. <kbd>J</kbd> → `gugg` takes you there; it is listed under Eiken. You cannot drive through it. The spot is a first guess and may move.
- `2026-10-10 09:28` Somewhere on a quiet road at the foot of a hill south of the A3, a plain **stone gate** marked „Reservoir" sits in a cutting in the hillside. It is on no map. Drive in: a tunnel leads deep into the hill and opens into a cavern — with the **Eiffel Tower** in it, floodlit, big enough to drive between its legs. The first time you get there the game tells you, and <kbd>J</kbd> → `reservoir` takes you back to the gate. No helicopter down there, though: there is no sky to take off into.
- `2026-10-10 08:22` A **navigation system**: press <kbd>I</kbd> and pick a place or any street (the same list as <kbd>J</kbd> and <kbd>O</kbd>). The route shows as a blue line on the map, and a panel on the right points the way with an arrow, the distance to the next turn and what to do there — „In 200 m turn right“, „Turn left now“. Drive off the route and it works out a new one by itself; when you get there it says „Arrived“. <kbd>I</kbd> again switches it off. <kbd>O</kbd> for the **autopilot** switches the Navi on along with it, so you can watch the directions while the car drives. Jumping somewhere else (<kbd>R</kbd>, <kbd>J</kbd>, a double-click on the map) or going back to the start screen ends the guidance. Works in German and English.
- `2026-10-10 07:56` In the cockpit view a **rear-view mirror** at the top of the screen shows what is behind you, so you can see who is chasing you without holding <kbd>B</kbd>. It disappears while you look back, fly the helicopter or hold <kbd>Tab</kbd>, and it is switched off on phones and tablets.
- `2026-10-10 07:25` The **woods** are there: the Sisslerwald between Sisseln and Eiken, the forested slopes of the Tafeljura south of the Rhine and the Schwarzwald foothills north of it, and in Ehrendingen the woods on the Lägern slope, all from OpenStreetMap — tens of thousands of **low-poly trees**. The trees along the edge of a wood stop the car, so you drive *through* the woods on the roads, not into them.
- `2026-10-10 05:54` The **Rhine** has a bottom now. Drive into it and the car no longer pops back onto the road after a splash (the 2.8 s auto-reset is gone): it sinks onto a shelving **riverbed** and creeps along it at walking pace, through blue-green murk with the surface shimmering overhead and bubbles trailing from the back, between boulders and waterweed and past schools of fish. Somewhere in the deep below Bad Säckingen lie a capsized rowing boat and a rusty old car. Drive up the bank to get out, or press <kbd>R</kbd> for the road — a hint tells you so after a few seconds. „Sleep with the fishes!" still greets you on the way down.
- `2026-10-10 05:00` **Choose car** on the start screen opens the **garage**: your car turns on a turntable in the real scene, four bars show its top speed, acceleration, handling and mass, and **eleven paints**, now with purple and pink, recolour the compact on the spot — the familiar navy stays the default. The DeLorean look-alike is in the garage too, in its fixed brushed steel. Vehicle and paint are remembered, "Race!" starts the mode you were on, and new vehicles show up here as soon as they exist. Works with the keyboard (<kbd>←</kbd> <kbd>→</kbd> spin, <kbd>Esc</kbd> back), the mouse and on the phone.
- `2026-10-10 00:09` A second place to race: **Ehrendingen**, near Baden. Pick it on the start screen (or add `?region=ehrendingen` to the address). The race starts at the post office in Oberdorf, runs through five checkpoints and ends Im Böndlern by the Surb. The **Wanderweg** (Hofrain, then Steinbuckweg, up to the woods) is gravel you can drive — it is meant for hikers, but nobody told the timer. <kbd>J</kbd> takes you to Im Böndlern, the Wanderweg, both churches, Kapelle St. Anna and more. Each place keeps its own best time; the Hochrhein stays the default.
- `2026-10-09 22:04` The <kbd>F3</kbd> **debug panel** now has three buttons — OSM, Maps and **Street View** — that open the spot where your car stands in OpenStreetMap, Google Maps or Google Street View in a new tab. Street View looks the way the car is pointing, so you can compare the game with the real street.
- `2026-10-09 21:42` A new game mode for younger drivers: **Surprise hunt**. Five glowing **gift boxes** hide on the roads around the start, in different places every time. Follow the arrow, drive into a box, and it bursts into confetti with a surprise: a super jump, six seconds of turbo, ten seconds of moon gravity, or a free repair. Find all five to see your time; the best one is kept. In German the mode is called „Überraschungsjagd".
- `2026-10-09 21:02` The <kbd>J</kbd> list has a new place, the **Bergsee** above Bad Säckingen: it drops the car on the road Am Bergsee at the shore, looking out across the water. Type "bergsee" to find it.
- `2026-10-09 20:11` **Blitz** — a second way to run the course: press Blitz on the start screen and the clock counts *down* from 90 seconds; every checkpoint adds 60. Reach the Münsterplatz with time left and you get a **rank** — S, A, B or C, the more seconds the better — and your best time left is remembered. Run out of time and it's over: "Time's up", with the checkpoints you made. The time trial is still there under Start.
- `2026-10-09 19:20` Press <kbd>X</kbd> to take a **photo**: the current view of the game is saved as a PNG picture on your computer, without the speedometer and map. It works in every camera, in the helicopter and while paused.
- `2026-10-09 16:41` The <kbd>J</kbd> list has a new place, the **Südspange Sisslerfeld** in Eiken: it drops the car at the junction with the Laufenburgerstrasse where the new road is planned to start. Type "südspange" to find it.
- `2026-10-09 15:23` Crashes now **sound like crashes**: a bump is a soft tick, a hard hit a loud bang with a deep thump, and landing hard after a jump thuds. Scraping along a wall stays quiet, and pressing against a wall does not rattle. The DeLorean's steel body sounds a little brighter and harder than the compact's.
- `2026-10-09 14:28` The <kbd>F3</kbd> **debug panel** now explains itself: every line has a short label (car, Swiss, GPS, nearest, car body, world), and the <kbd>?</kbd> in its corner opens a **legend** — what x, z, y and the heading mean, LV95 and WGS84, and how to read a building's `22.8 m +3.9 dsm` (wall height to the eaves, roof on top, and whether it was measured from swisstopo's digital surface model or comes from OpenStreetMap). Works with a tap on phones, in German and English.
- `2026-10-09 09:51` The <kbd>F3</kbd> **debug panel** now shows the **size of your car** (length × width × height in metres) and of the map (length × width in km, and its area in km²), so you can check the car against roads and parking bays.
- `2026-10-09 08:55` A second car: a **DeLorean look-alike** in brushed stainless steel, with the flat wedge nose, the louvred rear window and **gull-wing doors** that swing open while the car waits on the start screen and shut when you start. It is slower off the line than the compact and its tail steps out a little sooner. Add `?vehicle=delorean` to the address to drive it; a proper car-select screen comes later.
- `2026-10-08 18:24` The **front wheels turn** with the steering now: they swing into the curve when you press <kbd>A</kbd>/<kbd>D</kbd> (less far the faster you drive), and all four wheels roll as the car moves.
- `2026-10-08 11:01` **Railway bridges** are real now: where the train crosses a road on a bridge — Laufenburgerstrasse in Sisseln, Hauptstrasse in Stein, Ankengasse in Mumpf and more — the tracks run over a stone deck and the road dips underneath between stone walls, with room for a lorry. Drive under it, or follow the tracks over it. Side streets that turn off right next to the bridge dip down into the underpass with it, between their own walls. Level crossings stay level.
- `2026-10-05 22:47` Press <kbd>O</kbd> for the **autopilot**: pick a place from the <kbd>J</kbd> list or any street, and the car drives there by itself — it finds the way through the road network, slows down for bends and bridges, sets the turn signals before it turns and stops when it arrives. The way ahead shows as a blue line on the map. Steer, accelerate or brake (or press <kbd>O</kbd> again) and you drive yourself. A race run with the autopilot does not count.
- `2026-10-03 18:02` Press <kbd>Esc</kbd> or <kbd>P</kbd> (or tap the <kbd>II</kbd> button) to **pause**. The car, the clock and the engine stop, and a menu lets you carry on, restart the race or go back to the start screen. If the clock is already running, going back asks „Abandon this run?" first, so a stray tap does not throw a good run away. Switching to another tab pauses the game too.
- `2026-10-03 17:45` The **LANDI silo tower** by Bahnhof Sisseln now stands in the world at its real 56 m, a grey concrete tower you can see from across the Sisslerfeld. <kbd>J</kbd> → `landi` takes you there; it is listed under Eiken, where it actually stands.
- `2026-10-03 16:52` Press <kbd>F</kbd> to take off in a **helicopter** and look at the whole region from above: <kbd>W</kbd>/<kbd>S</kbd> fly forwards and back, <kbd>A</kbd>/<kbd>D</kbd> turn, <kbd>Space</kbd> climbs, <kbd>Shift</kbd> sinks. It flies over houses and hills on its own. <kbd>F</kbd> again lands and puts your car on the nearest road below — if there is none close by, you keep flying. In a race the clock keeps running, checkpoints don't count from the air, and the run is not recorded. Flying is keyboard-only for now.
- `2026-10-03 14:33` Hold <kbd>B</kbd> to **look back**. Behind the car, the camera swings round in front of it and looks back past it, so you see who is chasing you. In the cockpit you turn your head, and the bumper camera becomes a rear camera. Let go of <kbd>B</kbd> and you look ahead again.
- `2026-10-03 14:20` The **row houses on the Bodenackerstrasse** in Sisseln now look like the real ones: white walls with a yellow panel between every two houses, yellow-framed windows and grey roller shutters, instead of the generic plaster.
- `2026-10-03 08:08` Press <kbd>G</kbd> to show the **Gemeinde boundaries**: a magenta line on the ground and a dashed one on the minimap show where Sisseln ends and Eiken begins, and every other village border on the map, the one in the middle of the Rhine included. Press <kbd>G</kbd> again to hide them.
- `2026-10-03 07:56` **Nine more places** in the <kbd>J</kbd> list: Schloss Schönau (the Trompeterschloss), Gallusturm, Diebsturm, Bahnhof Bad Säckingen, the Kursaal and the Aqualon Therme in Bad Säckingen, Bahnhof Eiken, and the Gemeindehaus and Schulhaus in Sisseln. Their buildings now stand in the world too, even away from the main roads.
- `2026-10-03 07:45` Press <kbd>F3</kbd> for a **debug view** for playtesting: the car's position (game metres, LV95 and WGS84) and the **height of every building** around you, floating above its roof — measured eaves and ridge, and where the number comes from. Click the panel to copy it all into a bug report. Adding `?debug` to the address opens the game with it on.
- `2026-10-03 07:35` **Village names** now float big over the villages, Midtown Madness style: drive towards Bad Säckingen, Stein, Sisseln, Sisslerfeld, Münchwilen, Mumpf, Murg or Wallbach and you see the name hanging in the sky from kilometres away. It fades as you drive into the village. Names on the other side of the Rhine stay hidden until you are on the river or a bridge, and inside a village no name hangs over the houses.
- `2026-10-03 07:27` The game speaks **German and English**. Switch with <kbd>EN</kbd>/<kbd>DE</kbd> at the bottom of the screen — the start screen, the HUD, the messages, the <kbd>F1</kbd> help and the <kbd>J</kbd> menu change at once, and the choice is remembered (in the other games on this site too). Without a choice, the browser language decides. Landmark, place and street names stay as they are.
- `2026-10-03 00:23` **Car parks** now look like car parks: grey asphalt with white parking bays, taken from OpenStreetMap for every open-air and roadside car park in the region — and a blue "P" sign with the name where the car park has one, like the Hallenbad-Parkplatz in Sisseln.
- `2026-10-02 20:51` The HUD now **names the street** you are driving on, **house numbers** from OpenStreetMap float above the houses around you, and both **railway stations** carry their blue "Bahnhof Sisseln" and "Bahnhof Stein-Säckingen" boards.
- `2026-10-02 20:29` The **minimap zooms**: turn the mouse wheel over it or press <kbd>+</kbd>/<kbd>-</kbd> to step through 1×, 2×, 4× and 8× — zoomed in, it follows your car. **Double-click** (or double-tap) the minimap to put the car on the nearest road there; during a race that counts as a jump, like <kbd>J</kbd>.
- `2026-10-02 14:37` The <kbd>J</kbd> menu has a new entry **0 · Random spot**: it drops the car on a random road somewhere on the map (during a race that counts as a jump).
- `2026-10-02 14:34` Houses on the Swiss side now have their **real height**, measured from swisstopo's surface model — Bodenackerstrasse 6 stands its eight storeys tall, bungalows stay low.
- `2026-10-02 08:01` <kbd>F1</kbd> shows every key. A **compass rose** turns with the car, a **trip odometer** counts your kilometres (<kbd>K</kbd> resets it), <kbd>Q</kbd>/<kbd>E</kbd> set the **turn signals**, <kbd>V</kbd> hides the car, and the HUD names the water you are at — Rhein, Sissle and friends. Hold <kbd>Tab</kbd> to see the whole map big in the middle of the screen.
- `2026-10-02 02:03` **Street lamps**, red **hydrants**, benches, bins, bike racks and recycling containers now stand where they really are along the roads (from OpenStreetMap). Lamps and hydrants are solid — watch the corners.
- `2026-10-01 22:42` The **Plattform Sisslerfeld** now stands at its new spot by the Breitenloh field road in Münchwilen: four spruce posts, the round stair core with its X braces, the closed parapet box and the big pyramid roof — a stand-in until the detailed model. Only the posts and the stair core are solid, so you can drive right up to it.
- `2026-10-01 22:29` Hold <kbd>N</kbd> for **nitro** — blue flames, much harder acceleration, a higher top speed, and it never runs out.
- `2026-10-01 22:29` Press <kbd>J</kbd> to **jump straight** to a village or railway station (1–9 or click). A jump during a race still lets you finish, but the time doesn't count as a record.
- `2026-10-01 22:06` The online version now drives the **real Hochrhein**: OpenStreetMap roads, the Rhine, houses, the DSM chimney and water tower, and the measured swisstopo terrain load by themselves — no file to upload anymore.
- `2026-10-01 10:19` Drive into the Rhine (or any deep water) and the game wishes you well, Midtown Madness style: "**Sleep with the fishes!**" — or "Grüss mir die Fische!" when the game is set to German. The car now lies in the water a moment longer before it is put back on the road.
- `2026-10-01 07:54` Press <kbd>C</kbd> to switch the **camera**: chase, closer chase, cockpit (driver's eye) and bumper cam.
- `2026-10-01 02:27` The whole **Hochrhein map** now comes from **OpenStreetMap** when the world file is present: real roads, the Rhine, bridges, and about two thousand houses along the main roads and big halls in Sisslerfeld.
- `2026-10-01 02:27` The **Sisseln Hauptstrasse** finally climbs the way it really does: a left bend up from the Sissle bridge, then a right bend into the village.
- `2026-10-01 02:27` New landmarks at DSM-Firmenich: the 140 m **chimney** with red and white bands, and the **water tower**.
- `2026-10-01 02:27` Swiss **road markings**: yellow cycle lanes in the villages, a white centre line where the road has one.

### Changed

- `2026-10-11 23:14` The hint under the <kbd>I</kbd>, <kbd>J</kbd> and <kbd>O</kbd> search now says what to press: **Enter** confirms the highlighted place, Esc closes. (Enter always did; the old hint only mentioned the opening key.)
- `2026-10-11 23:15` In the **surprise hunt** the text about what you just won stays on screen twice as long, so everyone can finish reading it.
- `2026-10-11 13:40` The **Güggeli food truck** has moved to its real spot on the **Hauptstrasse in Eiken** (it used to stand on the car park by the station). <kbd>J</kbd> → „gugg" still takes you there.
- `2026-10-11 11:51` The **hall under the Hübel** is no longer a black void: the **floodlights** now reach all the way up the Eiffel Tower, two more lamps light its summit and the rock above it, the cave walls show as grey rock around you, and the haze is thinner, so the tower stands out brightly from the tunnel door to the spire.
- `2026-10-11 11:37` The **Holzbrücke** now looks like the real one: it runs in a gentle S across the Rhine instead of dead straight, stands on six stone piers, and carries its **three little chapels** — two on the second pier from Bad Säckingen and the one with the lean-to roof on the fourth. Drive through it and you see the timber frame overhead: a tie beam, a king post and rafters every few metres, with a boarded parapet and diagonal braces along the sides. It is still the forbidden shortcut, and the rails still hold the car.
- `2026-10-11 10:07` The Reservoir Hübel is a **cave system** now: the old cavern behind the gate is a hub with two bricked-up passages („KEIN ZUTRITT"), a tunnel bends west and then south, and opens into a hall 340 m across with a **life-size Eiffel Tower** — 330 m tall, floodlit in the dark, big enough to drive between its legs. From the gate you no longer see it coming. The find is announced in the hall, not in the first cavern. The tower is the Sketchfab model „Eiffel Tower" ([skfb.ly/AIU9](https://skfb.ly/AIU9)) by Johnson Martin, CC BY 4.0, loaded when you get near the Hübel (until then, or offline, a simple stand-in stands there). Outside, the hill looks exactly as before — the woods still stand on it — and the helicopter still finds no sky down there.
- `2026-10-10 16:38` The compact looks like a **real hatchback** now: a rounded body that narrows towards the roof, door and bonnet seams, black wheel arches with five-spoke alloy wheels on proper tyres, a bumper at each end, and glossy paint, windows and lamps that catch the sky. The **DeLorean**'s stainless steel really shines now and rolls on the same new wheels.
- `2026-10-09 14:15` The car sounds like a car: the **engine** idles low, revs up with speed and drops at every gear change, growls under throttle and hums off it, howls when the wheels leave the ground, and hisses with nitro (<kbd>N</kbd>). The **horn** (<kbd>H</kbd>) is louder and holds its two-tone chord for almost a second. In the helicopter you hear the rotor instead of the engine. Switching to another tab, or pausing, silences the game.
- `2026-10-08 12:52` The car's **windows** are dark, tinted glass now — the same on the helicopter — instead of a murky, half see-through blue.
- `2026-10-08 11:01` The car is back to its **real size**, so it fits the parking bays and the narrow village streets. The **chase cameras** sit closer instead, so it still fills the picture and no longer looks like a toy car.
- `2026-10-03 23:30` **Messages** like "Grüss mir die Fische!" or "Gemeindegrenzen an" now pop up in the middle, right under the checkpoint arrow, and **stay longer** — 4 seconds, 5 for things that happen to you on the road — so you can read them while driving.
- `2026-10-03 00:06` <kbd>J</kbd> now opens a **list of the landmarks** — Fridolinsmünster, Holzbrücke, the DSM chimney, the Smile-Kreisel, Bodenackerstrasse 6c and more. Type part of a name (umlauts optional: "munster" finds the Münster) or pick a Gemeinde — Bad Säckingen, Stein, Münchwilen, Eiken, Sisseln — then press <kbd>Enter</kbd> or click. Keys typed into the search don't steer the car. The number keys are gone; "Random spot" is the last row.
- `2026-10-02 23:32` The **Hallenbad Sissila** now shows its name on all four sides, so you can read it from whichever way you drive up.
- `2026-10-01 00:17` <kbd>Enter</kbd> **honks the horn** too, next to <kbd>H</kbd> (only while driving, so <kbd>Enter</kbd> still starts the race from the menu).
- `2026-09-30 20:32` Roads in the Original style now show **real asphalt**, photographed on the Sisseln Hauptstrasse, instead of generated grey noise.

### Fixed

- `2026-10-12 21:24` The **Reservoir Hübel** is never dark outside any more: looking out of the gate from inside the tunnel you see daylight, and driving out the trees no longer pop up at the gate. The tunnel itself gets darker around you the deeper you drive, and the dark cave light, the forest, the shadows and the cave interior only switch 36 to 42 metres in, where the gate is far behind you.
- `2026-10-12 20:19` In the Eiffel room under the Hübel the orange checkpoint arrow, the distance and the "CHECKPOINT …" label are gone; back on the surface they show again.
- `2026-10-12 20:43` Driving into the **Reservoir Hübel** the light no longer snaps from daylight to cave dark at the gate: it dims smoothly over the first 30 metres of the tunnel, and brightens again the same way on the way out.
- `2026-10-12 20:43` In the **freight lift** the shaft wall now slides the right way: riding down, the wall rises past the car, and riding up it sinks, so the ride no longer looks like going up when you go down.
- `2026-10-11 23:16` Die Rückfrage „Diesen Lauf abbrechen?" passt jetzt in ihr Fenster, und die Knöpfe heissen „Weiterspielen" und „Lauf verwerfen", damit klar ist, was sie tun.
- `2026-10-12 01:39` The car no longer **sinks into the road** at the motorway junction by **Sisseln** and at other junctions: the wheels now sit on the drawn asphalt where a slip road meets the main road, and on the bends and joints of roads all over the map instead of dipping up to 70 cm into them for a moment.
- `2026-10-11 23:00` The **village names** no longer shine through the rock inside the **Hübel cave**: in the tunnel and the hall you see no Mumpf or Stein floating in the wall any more, and they are back as soon as you drive out.
- `2026-10-11 22:30` The light in the **Hübel cave** no longer flares and drops out: the lamps in the first cavern and in the hall hang high now instead of just over the road, so the floor and the car glow softly while you drive past instead of blazing bright for a second and going dark again.
- `2026-10-11 17:46` The **woods in the south are full again**: since the map grew, the tree budget was eaten up by the trees along the forest edges, so the inside of the woods stood hollow — only a thin row of trees at the rim. The budget is raised, and the woods have their trees inside again.
- `2026-10-11 14:35` No more water on the **Hauptstrasse**: brooks and canals that ran beside a road were drawn as wide as a river and lay over the road edge. They now stop where they would touch a road.
- `2026-10-11 13:36` The three **chapels on the Holzbrücke** are part of the bridge now instead of boxes stuck to its side: each stands on a stone head of its pier, opens onto the deck as a niche with a floor, has closed half-timbered walls and a roof tucked under the bridge's eave. Under water, every pier of the **Holzbrücke** and of the **Fridolinsbrücke** now reaches down into the riverbed — the mid-river ones used to hang above it.
- `2026-10-11 12:22` The roads at both ends of the **Fridolinsbrücke** run smoothly onto the bridge now. The ground on the two banks follows the measured terrain, so the car no longer jolts over small ridges where the road meets the bridge in Bad Säckingen and in Stein.
- On the start screen of a normal-sized window the Ehrendingen and Hochrhein buttons were half hidden under the links at the bottom of the screen and could not be clicked. The links now sit lower while the start screen is open, so both buttons work.
- `2026-10-11 09:41` The **Smile-Kreisel** in Sisseln no longer floats: its cobbled apron and the flower island now reach down to the slope on the downhill side instead of hanging in the air with a dark rim under them.
- `2026-10-11 09:38` **Choose car** shows your car again after you gave up a run: it used to stay where the run ended and the stage showed only an empty road with the car's shadow.
- `2026-10-10 20:43` Place and street names with **special characters** (such as & or quotes) now show exactly as written in the list, the chips and the messages.
- `2026-10-10 09:35` The car's **shadow** looks like a shadow now: a soft, dark patch the size of the car instead of a hard oval that was longer than the car. It lies on the road and tilts with it on the ramp and on slopes, sits a little off to the side the way the sun shines, fades as you jump, and is gone in the helicopter and in the cockpit and bumper views. The DeLorean gets its own, shorter shadow.
- `2026-10-10 05:10` **Bodenackerstrasse 6** in Sisseln stands at its **real height** again (about 25 m to the roof instead of 22.8 m), and about 70 other houses whose outline took in a bit of courtyard or pavement no longer come out too low.
- `2026-10-09 21:02` <kbd>J</kbd> → **Plattform Sisslerfeld** no longer drops you inside the lookout tower. The tower stands right on the Breitenloh, so the car now starts a good 25 m down the road from it, with the tower in front of you.
- `2026-10-08 23:00` Scraping the side of the **Holzbrücke** no longer drops you into the Rhine. Since the car is back to its real size, it could slip off the deck between the rails where the old bridge bends. Now everything between the railings is solid planks.
- `2026-10-08 15:44` **Bahnhof Sisseln** and **Bahnhof Stein-Säckingen** now stand beside the tracks, where the real stations are, instead of up to 90 m away in a field. The two station checkpoints and the <kbd>J</kbd> entries moved with them: the Sisseln checkpoint is on the road in front of the station, the Stein one on the Bahnhofstrasse.
- `2026-10-08 15:38` **Trees are solid** now: the car no longer drives straight through them. Hit a trunk and you stop, lose speed and take damage, just like with a lamp post — but you can still brush past the leaves. Trees never stand close enough to a road to get in the way.
- `2026-10-08 15:33` Holding <kbd>Tab</kbd> now shows only the **big map**. The browser no longer jumps through the buttons on the page while you hold the key.
- `2026-10-05 21:32` The **Fridolinsbrücke** no longer throws the car into the air. The deck now runs level from the road in Bad Säckingen up to the road in Stein, high above the Rhine instead of sagging to the water, and the whole bridge is the stone bridge with parapets — you can no longer drive off its side into the river.
- `2026-10-05 21:25` The car no longer gets **stuck next to a building** it isn't touching. Buildings with an L-shaped or slanted outline used to block a whole invisible rectangle around them — on the grass beside a long low building near Sisseln, or in a narrow lane between two houses in Bad Säckingen. Now the car stops at the wall you see.
- `2026-10-03 23:42` In the <kbd>F3</kbd> debug view, the **height of a tall building** right in front of you no longer floats off the top of the screen — up close, the label slides down onto the façade, and it shows through other buildings.
- `2026-10-03 23:33` <kbd>J</kbd> → **Sprungschanze** now really takes you to the ramp: the car stands on a run-up facing the gravel ramp, up the slope ahead — step on the gas, climb and fly. The ramp's surface now follows the ground under it. Before, the jump dropped you on a road 175 m away and the ramp was invisible (you could only feel a bump in the field).
- `2026-10-03 23:23` Holding <kbd>J</kbd> a moment too long no longer opens the **jump menu** and shuts it again straight away — it stays open, ready for you to type.
- `2026-10-03 23:04` <kbd>J</kbd> → **Fridolinsbrücke** now puts you on the Swiss side in Stein, on the road and facing the bridge — no longer somewhere on the German bank.
- `2026-10-03 22:51` No more **trees on the car parks** — the one in the middle of the Hallenbad bays is gone, and so are the others standing on asphalt and parking lines across the region.
- `2026-10-03 14:15` **Roofs** on the Swiss side now follow the measured ridge: the Bodenackerstrasse row houses 10, 12, 14, 18, 19, 20 and 21 in Sisseln have their **pitched roofs**, 3, 4, 7, 8, 11, 13, 15, 16 and 17 stay flat — and the same rule fixes every other measured house that was drawn with the wrong roof.
- `2026-10-03 00:06` **Clicking an entry** in the <kbd>J</kbd> menu works now. The menu said "or click" from the start, but the click never arrived — only the number keys did anything.
- `2026-10-02 23:32` <kbd>V</kbd> now hides the car's **shadow** too — no more dark disc left on the road.
- `2026-10-02 04:52` The **Sissle** and the other **streams** are visible along their whole course now — from the bridge by the Smile-Kreisel too — and on the minimap. Drive in and you get wet.
- `2026-10-01 23:54` The **Hallenbad Sissila** is back where it belongs, at the Bodenackerstrasse, in its real size.
- `2026-10-01 23:41` The **Smile-Kreisel** is drivable again and sits inside the real roundabout; its island is round and stops you at the flower bed.
- `2026-10-01 23:41` No more **trees on the railway**, and **level crossings** lay the track over the road.
- `2026-10-01 23:25` The **wheels no longer sink** into the asphalt — at the Smile-Kreisel, at junctions and on bumpy roads the car now drives on the road you see.
- `2026-10-01 22:55` **Grass and fields** no longer creep over the road, and the car no longer sinks into the Smile-Kreisel.
- `2026-10-01 22:55` The **railway** now looks like one: rails run along the track, sleepers across.
- `2026-10-01 22:12` **Scraping along a wall** or the Holzbrücke rails no longer stops the car dead; only a real hit costs you speed.
- `2026-09-30 23:51` The **stone piers** of the Holzbrücke no longer poke up through the wooden deck.
- `2026-09-30 23:51` **Fields** no longer spill across roads; they now also follow the ground instead of floating as flat plates.
- `2026-09-30 23:49` The **time and checkpoint panels** no longer spread into a big dark box over the whole screen; the game is as bright as intended again.
- `2026-09-30 20:32` **Umlauts and symbols** (Säckingen, ·, →) show correctly on the start screen, in the HUD and on the map.

## [0.2.0] - 2026-09-30

### Added

- `2026-09-30 10:46` **Initial versioned release** of game-rhyflitzer (Map Madness): playable three.js prototype of the Hochrhein region. Starts at 0.2.0 to match the prototype's own "Prototype v0.2" label.
- `2026-09-30 10:46` Published on **GitHub Pages**; the site root redirects to `prototype/`.
- `2026-09-30 10:46` **Hub navigation** with version badge (from `version.js`), fullscreen toggle, More Games, Source, Feedback and GitHub star.
