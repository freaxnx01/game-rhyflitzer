// #169: the region editor's UI texts, en and de. Pure, same shape as strings.js. Proper names are arguments.
const en = {
  title: 'Region editor', tagline: 'Drag a frame anywhere in Switzerland — drive there in two minutes.',
  frame: 'Frame', sizeKm: (w, h) => `${w} × ${h} km`, nameLoading: '…', nameNone: '—',
  hint: 'Drag the frame, pull a corner to resize, or tap the map to put the frame there. Arrow keys move it, Shift + arrows resize it.',
  frameLabel: 'World frame on the map', mapLabel: 'Map of Switzerland', docTitle: 'Region editor · Map Madness',
  navLabel: 'Game navigation', navMore: 'More Games…', navSource: 'Source', navFeedback: 'Feedback', handle: (c) => `Resize corner ${c}`,
  outsideCh: 'The frame must lie entirely inside Switzerland.', outlineLoading: 'Loading the map of Switzerland…',
  freeDriving: 'Few roads here: this world will be free driving only, no race.',
  build: 'Build', building: 'Building', ready: 'Ready', sorry: 'Sorry', about: 'about 1–2 minutes',
  stepQueued: 'Queued', queuedAt: (n) => `Queued (#${n})`, stepCutting: 'Cutting the map', stepTerrain: 'Terrain', stepWorld: 'Roads and buildings',
  stepRace: 'Race and places', stepDone: 'Done', connectionLost: 'Connection lost, retrying…',
  drive: 'Drive!', share: 'Share link', copy: 'Copy', copied: 'Copied', download: 'Download world', newFrame: 'New frame', changeFrame: 'Change the frame',
  licence: 'Map data © OpenStreetMap contributors (ODbL) · Terrain, heights and map © swisstopo',
  privacy: 'Anonymous visit statistics (Umami, self-hosted in Germany): no cookies, no IP address stored. We count the place names of the frames people look at and build, the frame size and a rough position (about 5 km), never anything more precise.', privacyLink: 'Privacy',
  errOutsideCh: 'The frame must lie entirely inside Switzerland.', errBadFrame: 'That frame is not allowed: 1 × 1 to 4 × 4 km.',
  errRateLimit: 'You have built enough worlds for today — try again tomorrow, or drive one you built.',
  errOneAtATime: 'You already have a world being built. Wait until it is done, then build the next one.',
  errServerDaily: 'The server has built all the worlds it can for today. Try again tomorrow.',
  dlError: 'The download did not work. Try again.',
  errBusy: 'The server is busy right now. Try again in a few minutes.', errTooComplex: 'Too many buildings or roads in this frame. Try a smaller one.',
  errSource: 'A data source is not reachable right now. Try again later.', errBuildFailed: 'The build failed. Try a different frame.',
  errExpired: 'This world has expired. Build it again.',
  errServer: 'The server is not reachable. Check your connection and try again.',
  verifying: "Checking you're human…", humanNote: 'Pressing Build runs a short check on your device that you are not a bot (ALTCHA): no cookies, no third party, no puzzle. A world that already exists skips it.',
  errHuman: 'The human check did not work. Please try again.',
  searchLabel: 'Search for a place or postcode', searchPlaceholder: 'Place or postcode', searchNone: 'No place found.',
  searchError: 'The search is not available right now. Try again later.',
  targetsTitle: 'Jump targets', targetsHint: 'Addresses you can jump to with J in the game. The share and drive links carry them, so whoever opens the link sees these addresses.',
  targetAdd: 'Add', targetRemove: (label) => `Remove ${label}`, targetInvalid: 'Enter a street and a house number, for example Bahnhofstrasse 12.',
  targetsFull: 'At most 10 targets.', targetsPlaceholder: 'Street and number',
  myHouse: 'My house', myHouseHint: 'Pick your house on the map and give it your colours. They travel in the link, not to the server.',
  myHousePick: 'Pick my house', myHouseClick: 'Click your house on the map.', myHouseSelected: 'Building selected',
  myHouseNone: 'This world has no buildings to pick.',
  mhFacade: 'Facade', mhShutters: 'Shutters', mhFrames: 'Window frames', mhGarage: 'Garage door',
  mhPhoto: 'Pick a colour from a photo (stays on this device)', mhClear: 'Clear',
};
const de = {
  title: 'Region-Editor', tagline: 'Zieh einen Rahmen irgendwo in der Schweiz auf — in zwei Minuten fährst Du dort.',
  frame: 'Rahmen', sizeKm: (w, h) => `${w} × ${h} km`, nameLoading: '…', nameNone: '—',
  hint: 'Verschiebe den Rahmen, zieh an einer Ecke, um die Grösse zu ändern, oder tippe auf die Karte, um den Rahmen dorthin zu setzen. Pfeiltasten verschieben, Shift + Pfeile ändern die Grösse.',
  frameLabel: 'Welt-Rahmen auf der Karte', mapLabel: 'Karte der Schweiz', docTitle: 'Region-Editor · Map Madness',
  navLabel: 'Spielnavigation', navMore: 'Weitere Spiele…', navSource: 'Quellcode', navFeedback: 'Feedback', handle: (c) => `Ecke ${c} ziehen`,
  outsideCh: 'Der Rahmen muss ganz in der Schweiz liegen.', outlineLoading: 'Die Schweizer Karte wird geladen…',
  freeDriving: 'Wenige Strassen hier: diese Welt wird nur freies Fahren haben, kein Rennen.',
  build: 'Bauen', building: 'Wird gebaut', ready: 'Fertig', sorry: 'Schade', about: 'etwa 1–2 Minuten',
  stepQueued: 'In der Warteschlange', queuedAt: (n) => `In der Warteschlange (Nr. ${n})`, stepCutting: 'Karte ausschneiden', stepTerrain: 'Gelände',
  stepWorld: 'Strassen und Häuser', stepRace: 'Rennen und Orte', stepDone: 'Fertig', connectionLost: 'Verbindung verloren, neuer Versuch…',
  drive: 'Losfahren!', share: 'Link zum Teilen', copy: 'Kopieren', copied: 'Kopiert', download: 'Welt herunterladen', newFrame: 'Neuer Rahmen', changeFrame: 'Rahmen ändern',
  licence: 'Kartendaten © OpenStreetMap-Mitwirkende (ODbL) · Gelände, Höhen und Karte © swisstopo',
  privacy: 'Anonyme Besuchsstatistik (Umami, selbst gehostet in Deutschland): keine Cookies, keine IP-Adresse gespeichert. Gezählt werden die Ortsnamen der Rahmen, die angeschaut und gebaut werden, die Grösse des Rahmens und eine grobe Lage (etwa 5 km), nie etwas Genaueres.', privacyLink: 'Datenschutz',
  errOutsideCh: 'Der Rahmen muss ganz in der Schweiz liegen.', errBadFrame: 'Dieser Rahmen geht nicht: 1 × 1 bis 4 × 4 km.',
  errRateLimit: 'Du hast für heute genug Welten gebaut — versuch es morgen wieder oder fahr in einer, die Du schon gebaut hast.',
  errOneAtATime: 'Es wird schon eine Welt für Dich gebaut. Warte, bis sie fertig ist, und bau dann die nächste.',
  errServerDaily: 'Der Server hat für heute alle Welten gebaut, die er schafft. Versuch es morgen wieder.',
  dlError: 'Der Download hat nicht geklappt. Versuch es noch einmal.',
  errBusy: 'Der Server ist gerade ausgelastet. Versuch es in ein paar Minuten noch einmal.', errTooComplex: 'Zu viele Häuser oder Strassen in diesem Rahmen. Nimm einen kleineren.',
  errSource: 'Eine Datenquelle ist gerade nicht erreichbar. Versuch es später noch einmal.', errBuildFailed: 'Der Bau ist fehlgeschlagen. Versuch einen anderen Rahmen.',
  errExpired: 'Diese Welt ist abgelaufen. Bau sie noch einmal.',
  errServer: 'Der Server ist nicht erreichbar. Prüf Deine Verbindung und versuch es noch einmal.',
  verifying: 'Wir prüfen, ob Du ein Mensch bist…', humanNote: 'Beim Bauen läuft kurz eine Prüfung auf Deinem Gerät, dass Du kein Bot bist (ALTCHA): ohne Cookies, ohne Dritte, ohne Rätsel. Bei einer Welt, die es schon gibt, entfällt sie.',
  errHuman: 'Die Prüfung, ob Du ein Mensch bist, hat nicht geklappt. Versuch es noch einmal.',
  searchLabel: 'Ort oder Postleitzahl suchen', searchPlaceholder: 'Ort oder PLZ', searchNone: 'Kein Ort gefunden.',
  searchError: 'Die Suche ist gerade nicht verfügbar. Versuch es später noch einmal.',
  targetsTitle: 'Sprungziele', targetsHint: 'Adressen, zu denen Du im Spiel mit J springen kannst. Der Teilen- und der Losfahren-Link enthalten sie, wer den Link öffnet, sieht also diese Adressen.',
  targetAdd: 'Hinzufügen', targetRemove: (label) => `${label} entfernen`, targetInvalid: 'Gib eine Strasse und eine Hausnummer ein, zum Beispiel Bahnhofstrasse 12.',
  targetsFull: 'Höchstens 10 Ziele.', targetsPlaceholder: 'Strasse und Nummer',
  myHouse: 'Mein Haus', myHouseHint: 'Wähle Dein Haus auf der Karte und gib ihm Deine Farben. Sie reisen im Link mit, nicht zum Server.',
  myHousePick: 'Mein Haus wählen', myHouseClick: 'Klicke auf der Karte auf Dein Haus.', myHouseSelected: 'Gebäude gewählt',
  myHouseNone: 'Diese Welt hat keine Gebäude zum Wählen.',
  mhFacade: 'Fassade', mhShutters: 'Fensterläden', mhFrames: 'Fensterrahmen', mhGarage: 'Garagentor',
  mhPhoto: 'Farbe aus einem Foto wählen (bleibt auf diesem Gerät)', mhClear: 'Zurücksetzen',
};

export const STRINGS = { en, de };

export function numberLocale(lang, navLang = '') {   // regional formatting follows the OS region, not the UI language; de without a region is de-CH
  const tag = String(navLang || '');
  return tag.toLowerCase().startsWith(lang) && tag.includes('-') ? tag : lang === 'de' ? 'de-CH' : 'en';
}

export function formatKm(value, lang, navLang) {
  const options = { maximumFractionDigits: 2 };
  try { return new Intl.NumberFormat(numberLocale(lang, navLang), options).format(value); }
  catch (e) { return new Intl.NumberFormat(lang === 'de' ? 'de-CH' : 'en', options).format(value); }
}

export function translate(lang, key, ...args) {
  const table = STRINGS[lang] || en;
  const value = key in table ? table[key] : key in en ? en[key] : key;
  return typeof value === 'function' ? value(...args) : value;
}
