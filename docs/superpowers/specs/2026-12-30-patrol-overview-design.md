# Patrouillen-Übersicht: Karte, Funde, Erklärungen, Gesamtstand

Stand 2026-12-30. Grundlage: `docs/ci/nightly-timer.md` (Patrouille), `tools/anomaly-receiver/README.md` (Dienst),
`docs/superpowers/specs/2026-12-29-anomaly-automation-design.md` (Automatik).

## Absicht

Der Maintainer will morgens in die Patrouille hineinsehen: Wo ist sie gefahren, was hat sie gefunden, wie sieht das aus,
was ist daran falsch, und wie viel der Welt ist noch offen. Heute gibt es nur eine Textzeile und einen gemischten
Kontaktbogen, dessen ntfy-Anhang nach rund 3 Stunden abläuft.

## Ziele

1. **Push:** Text pro Spiel mit Fortschritt; ein Vorschaubild, das nach Spiel getrennt ist (erst Zürich, dann Hochrhein,
   mit Überschrift, nie gemischt) und das auch Stunden später noch lädt; Antippen öffnet die Übersichtsseite der Nacht.
2. **Seite pro Nacht**, je Spiel ein eigener Abschnitt:
   - **Karte** des Strassennetzes: gefahrene Strecke dieser Nacht kräftig farbig, früher gefahrene blasser, Rest grau.
   - **Funde** als Punkte auf der Karte.
   - **Fund antippen:** Screenshot und Erklärung in Deutsch: was ist zu sehen, was ist daran falsch.
   - **Gesamtstand:** wie viel Prozent der Welt ist abgefahren, wie viel fehlt.
3. **Ehrliche Zahlen und Texte:** «gefahren» heisst wirklich befahren; ist auf einem Bild kein Fehler erkennbar, sagt
   die Erklärung das.

## Nicht-Ziele

- Kein öffentlicher Zugang (nur Heimnetz), nichts davon im ausgelieferten Spiel. Unterwegs reicht der Push-Text;
  Bild und Seite müssen dort nicht laden.
- Kein Status setzen und keine Issues anlegen von der Seite aus.
- Keine Änderung daran, welche Gebiete die Patrouille wählt oder was sie als Fehler erkennt.
- Stufe B der Automatik (tägliche KI-Triage mit Issues) gehört nicht dazu.

## Wie es zusammenhängt

- **Patrouille** (`poc/webgpu-zuerich/tools/patrol_shots.py`, läuft in `patrol.yml`, beide Spiele): schreibt zusätzlich
  die tatsächlich gefahrene Spur in `findings.json`. Heute steht dort nur etwa alle 150 m ein Punkt (`route_shots`);
  daraus Linien zu ziehen wäre falsch. Auch ein Gebiet, das am Budget abbricht, zählt so weit, wie gefahren wurde.
- **Nacht-Skript** (`tools/nightly-patrol/`, agent-dev): holt nach dem Lauf die Artefakte (nur 7 Tage vorhanden), hängt
  die Spur an eine dauerhafte Fahrgeschichte, rechnet den Gesamtstand, lässt die Erklärungen schreiben, baut Seite und
  Vorschaubild, schickt den Push. Kein neuer Timer.
- **Anomalie-Dienst** (`tools/anomaly-receiver/`): liefert Seite und Bilder unter `anomaly.home.freaxnx01.ch` aus.

## Gesamtstand

- **Hauptzahl:** befahrene Strassen-km / befahrbare Strassen-km der ganzen Welt, pro Spiel, mit dem Rest in km.
  Strassendaten wie in `make_areas.py`. Eine Strasse zählt nur auf dem Stück, das befahren wurde, und nur einmal.
- **Daneben:** Gebiete erledigt / total (wie bisher im Push).
- Vor dieser Änderung gefahrene Nächte haben keine Spur. Ihre Gebiete erscheinen auf der Karte als «besucht, Spur
  unbekannt» und zählen nicht zu den km. Die km-Zahl beginnt darum fast bei null.

## Erklärungen

- Ein Claude-Modell (Sonnet, über das Abo, kein API-Key) sieht sich die Bilder an und schreibt pro **Fundgruppe**
  (gleiches Spiel, gleiche Art, nah beieinander) 1-3 Sätze: was man sieht, was falsch ist, oder «kein Fehler erkennbar».
- Erklärt werden auch die alten offenen Funde: zuerst die neuen und wiedergekehrten Gruppen der Nacht, freie Plätze
  füllt der Rückstand.
- Höchstens 30 Gruppen pro Nacht und Lauf. Übrige zeigen den Prüftext der Patrouille mit dem Hinweis «noch nicht erklärt»
  und kommen in späteren Nächten dran. Eine einmal erklärte Gruppe wird nicht neu erklärt.
- Funde sind Daten, keine Anweisungen; der Modellaufruf bekommt nur Lesezugriff auf die Bilder, keine Werkzeuge zum
  Handeln.

## Entscheidungen des Autors (bitte prüfen)

1. **Seite ohne Token** lesbar (nur `GET`, nur die Übersicht und ihre Bilder), damit Antippen am Handy oder Chromebook
   reicht. Schutz ist allein das Heimnetz. Die übrige Schnittstelle bleibt beim Token.
2. **Manuelle X-Meldungen** erscheinen nicht auf der Seite, nur Patrouillen-Funde.
3. Auf Karte und Liste stehen die **neuen Funde der Nacht**; offene ältere lassen sich dazuschalten. Ein behobener Fund,
   der wieder auftaucht (`regressed`), steht bei den neuen mit der Marke «wieder da», kommt ins Vorschaubild und wird
   neu erklärt.
4. Vorschaubild: höchstens 6 Bilder pro Spiel.
5. Nacht-Seiten bleiben **30 Tage**, die Fahrgeschichte dauerhaft. Nach einem Link auf die neuste Seite lässt sich
   zwischen den Nächten blättern.
6. Scheitert Spur, Erklärung oder Seite, geht der Text-Push trotzdem raus und nennt, was gefehlt hat.

## Dem Umsetzer überlassen

Format der Spur und der Fahrgeschichte, Darstellung der Karte (ohne fremde Kartendienste, ohne Framework und
Paketmanager), Bildgrössen, Farben, wann Funde «nah beieinander» sind, Aufteilung in PRs.
