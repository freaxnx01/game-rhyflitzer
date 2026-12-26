// #9: the UI string table. Pure module, so node --test can import it without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, translate } from '../strings.js';
import { pickSaying } from '../sayings.js';

const render = (v) => (typeof v === 'function' ? v(...Array(v.length).fill('x')) : v);

test('English and German have exactly the same keys', () => {
  assert.deepEqual(Object.keys(STRINGS.de).sort(), Object.keys(STRINGS.en).sort());
});

test('every value is a string or a function in both languages, and functions agree on arity', () => {
  for (const key of Object.keys(STRINGS.en)) {
    const en = STRINGS.en[key], de = STRINGS.de[key];
    assert.ok(['string', 'function'].includes(typeof en), key);
    assert.equal(typeof de, typeof en, key);
    if (typeof en === 'function') assert.equal(de.length, en.length, key);
  }
});

test('the Eiffel Tower model is credited in both languages (#201)', () => {
  assert.match(translate('en', 'creditEiffel'), /Johnson Martin.*CC BY 4\.0/);
  assert.match(translate('de', 'creditEiffel'), /Johnson Martin.*CC BY 4\.0/);
});

test('the Titanic model is credited in both languages (#422)', () => {
  assert.match(translate('en', 'creditTitanic'), /RMS Titanic.*Union.*CC BY 4\.0/);
  assert.match(translate('de', 'creditTitanic'), /RMS Titanic.*Union.*CC BY 4\.0/);
});

test('the Plattform Sisslerfeld credits its measurements in both languages (#413)', () => {
  assert.match(translate('en', 'creditPlattform'), /Verein Plattform Sisslerfeld.*Häring AG/);
  assert.match(translate('de', 'creditPlattform'), /Verein Plattform Sisslerfeld.*Häring AG/);
});

test('German strings use Swiss spelling (no sharp s)', () => {
  for (const [key, value] of Object.entries(STRINGS.de)) assert.ok(!render(value).includes('ß'), key);
});

test('translate falls back to English, then to the key; the water saying moved to sayings.js (#2139)', () => {
  assert.equal(pickSaying('water', 'de', () => 0, -1).text, 'Grüss mir die Fische!');
  assert.equal(pickSaying('water', 'en', () => 0, -1).text, 'Sleep with the fishes!');
  assert.equal(pickSaying('water', 'fr', () => 0, -1).text, 'Sleep with the fishes!');
  assert.equal(pickSaying('water', undefined, () => 0, -1).text, 'Sleep with the fishes!');
  assert.equal(translate('de', 'no-such-key'), 'no-such-key');
});

test('function values interpolate their arguments; names pass through untouched', () => {
  assert.equal(translate('de', 'cpTarget', 2, 'Bahnhof Sisseln'), 'Checkpoint 2 · Bahnhof Sisseln');
  assert.equal(translate('en', 'finishTarget', 'Münsterplatz'), 'Finish · Münsterplatz');
  assert.equal(translate('de', 'finishTarget', 'Münsterplatz'), 'Ziel · Münsterplatz');
  assert.equal(translate('en', 'camera', translate('en', 'camNear')), 'Camera: Chase near');
  assert.equal(translate('de', 'camera', translate('de', 'camNear')), 'Kamera: Verfolger nah');
  assert.equal(translate('en', 'best', null), 'Best —');
  assert.equal(translate('de', 'best', '01:02.3'), 'Bestzeit 01:02.3');
  assert.equal(translate('de', 'cpToast', 3, 'Smile-Kreisel'), 'Checkpoint 3/5<br><span style="font-size:17px">Smile-Kreisel</span>');
  assert.equal(translate('de', 'cpToastBlitz', 2, 'Sisslerfeld', 60).startsWith('Checkpoint 2/5 · +60 s'), true);
});

test('English texts stay exactly as the existing tests expect', () => {
  assert.ok(translate('en', 'terrainMeasured', false, 100, 50, 10, 'swisstopo').startsWith('Terrain: measured ·'));
  assert.ok(translate('en', 'terrainMeasured', true, 100, 50, 10, 'swisstopo').includes('(your file)'));
  assert.ok(translate('en', 'worldHand').includes('traced by hand'));
  assert.equal(translate('en', 'randomSpot'), 'Random spot');
  assert.equal(translate('en', 'chipAll'), 'All');
  assert.ok(translate('en', 'keyZoom').includes('zoom the map') && translate('en', 'keyZoom').includes('double-click'));
  assert.equal(translate('en', 'keySignals'), 'Turn signals left · right');
  assert.equal(translate('en', 'keyNitro'), 'Nitro (hold)');
  assert.ok(translate('en', 'worldOsm', 7, 9, 'OSM').startsWith('World: OpenStreetMap · 7 roads · 9 buildings ·'));
});

test('#18 autopilot strings exist in both languages', () => {
  assert.equal(translate('en', 'driveTitle'), 'Drive to');
  assert.equal(translate('de', 'driveTitle'), 'Fahren nach');
  assert.equal(translate('en', 'autoLine', 'Smile-Kreisel', '0.7'), 'AUTOPILOT → Smile-Kreisel · 0.7 km');
  assert.equal(translate('de', 'autoArrived', 'Smile-Kreisel'), 'Angekommen: Smile-Kreisel');
  assert.equal(translate('en', 'streetIn', 'Sisseln'), 'street · Sisseln');
  assert.equal(translate('en', 'notCountedAuto'), 'with the autopilot, not counted · ');
});

test('the Navi texts read as instructions in both languages (#106)', () => {
  assert.equal(translate('en', 'naviIn', '200 m', translate('en', 'dirTurnRight')), 'In 200 m turn right');
  assert.equal(translate('de', 'naviIn', '200 m', translate('de', 'dirTurnRight')), 'In 200 m rechts');
  assert.equal(translate('en', 'naviNow', translate('en', 'dirTurnRight')), 'Turn right now');
  assert.equal(translate('de', 'naviNow', translate('de', 'dirTurnRight')), 'Jetzt rechts');
  assert.equal(translate('en', 'naviDestIn', '300 m'), 'Destination in 300 m');
  assert.equal(translate('de', 'naviDestIn', '300 m'), 'Ziel in 300 m');
  assert.equal(translate('en', 'naviArrived', 'Hallenbad'), 'Arrived: Hallenbad');
  assert.equal(translate('de', 'naviArrived', 'Hallenbad'), 'Angekommen: Hallenbad');
  assert.equal(translate('en', 'naviTitle'), 'Navigate to');
  assert.equal(translate('de', 'naviTitle'), 'Navigieren nach');
  assert.equal(translate('en', 'naviNoWorld'), 'The Navi needs the OSM world');
  assert.equal(translate('de', 'naviNoWorld'), 'Das Navi braucht die OSM-Welt');
  for (const k of ['naviHint', 'naviOn', 'naviOff', 'naviReroute', 'naviNoRoute', 'naviDest', 'keyNavi',
    'dirSlightLeft', 'dirTurnLeft', 'dirSharpLeft', 'dirSlightRight', 'dirSharpRight', 'dirUturn']) {
    for (const lang of ['en', 'de']) assert.notEqual(translate(lang, k), k, `${lang}.${k}`);
  }
});

test('jumpHints_AllModes_NameEnterAsConfirm', () => {
  for (const k of ['jumpHint', 'driveHint', 'naviHint']) {
    assert.match(translate('en', k), /Enter confirms/, k);
    assert.match(translate('de', k), /Enter bestätigt/, k);
    assert.doesNotMatch(translate('en', k), /\b[JOI] \/ Esc/, k);
  }
});

test('pause menu texts exist in both languages (#83)', () => {
  assert.equal(translate('en', 'pauseTitle'), 'Paused');
  assert.equal(translate('en', 'pauseResume'), 'Resume');
  assert.equal(translate('en', 'pauseRestart'), 'Restart race');
  assert.equal(translate('en', 'pauseMenu'), 'Main menu');
  assert.equal(translate('de', 'pauseTitle'), 'Pause');
  assert.equal(translate('de', 'pauseResume'), 'Weiter');
  assert.equal(translate('de', 'pauseRestart'), 'Rennen neu starten');
  assert.equal(translate('de', 'pauseMenu'), 'Hauptmenü');
  assert.equal(translate('en', 'abandonTitle'), 'Abandon this run?');
  assert.equal(translate('en', 'abandonCancel'), 'Keep driving');
  assert.equal(translate('en', 'abandonOk'), 'Abandon run');
  assert.equal(translate('en', 'abandonHint'), 'Esc: keep driving');
  assert.equal(translate('de', 'abandonTitle'), 'Diesen Lauf abbrechen?');
  assert.equal(translate('de', 'abandonCancel'), 'Weiterspielen');
  assert.equal(translate('de', 'abandonOk'), 'Lauf verwerfen');
  assert.equal(translate('de', 'abandonHint'), 'Esc: weiterspielen');
  for (const k of ['pauseHint', 'pauseAria', 'keyPause', 'abandonHint']) assert.notEqual(translate('de', k), k, k);
});

test('F1 help search and no-match hint exist in both languages (#249)', () => {
  assert.equal(translate('en', 'helpSearch'), 'Search commands');
  assert.equal(translate('de', 'helpSearch'), 'Befehle suchen');
  assert.equal(translate('en', 'helpNone'), 'No command matches');
  assert.equal(translate('de', 'helpNone'), 'Kein Befehl passt');
  for (const k of ['helpSearch', 'helpNone', 'helpHold', 'keyCmdSearch']) {
    assert.notEqual(translate('en', k), k, k);
    assert.notEqual(translate('de', k), k, k);
  }
});

test('#108: the surprise hunt has its texts in both languages', () => {
  for (const key of ['hunt', 'modeHunt', 'presentsLabel', 'presentTarget', 'huntStart', 'presentToast', 'surpriseHop', 'surpriseTurbo', 'surpriseMoon', 'surpriseRepair', 'huntAllFound', 'huntFinishedText']) {
    assert.ok(key in STRINGS.en, key); assert.ok(key in STRINGS.de, key);
  }
  assert.equal(translate('en', 'surpriseTurbo', 6), 'Turbo for 6 seconds!');
  assert.equal(translate('de', 'surpriseMoon', 10), 'Mondschwerkraft für 10 Sekunden!');
  assert.match(translate('de', 'presentToast', 2, 5, 'x'), /^Geschenk 2\/5/);
});

test('start menu tile texts exist in both languages (#2492)', () => {
  assert.equal(translate('en', 'tileDrive'), 'Drive');
  assert.equal(translate('de', 'tileDrive'), 'Losfahren');
  assert.equal(translate('en', 'tileChallenges'), 'Challenges');
  assert.equal(translate('de', 'tileChallenges'), 'Herausforderungen');
  assert.equal(translate('en', 'tileTime'), 'Time travel');
  assert.equal(translate('de', 'tileTime'), 'Zeitreise');
  assert.equal(translate('en', 'tileFriends'), 'With friends');
  assert.equal(translate('de', 'tileFriends'), 'Mit Freunden');
  assert.equal(translate('en', 'firstSteps'), 'First steps');
  assert.equal(translate('de', 'firstSteps'), 'Erste Schritte');
  assert.equal(translate('en', 'creditLine'), '© OpenStreetMap contributors · swisstopo');
  assert.equal(translate('de', 'creditLine'), '© OpenStreetMap-Mitwirkende · swisstopo');
  assert.equal(translate('en', 'editionPick'), 'Choose world');
  assert.equal(translate('de', 'editionPick'), 'Welt wählen');
  for (const k of ['tileChallengesText', 'tileTimeText', 'tileFriendsText'])
    assert.ok(translate('en', k) && translate('de', k), k);
  for (const gone of ['chooseCar', 'worldBtn', 'mpBtn', 'ytChannel', 'sourcesLink', 'timeTravel', 'carTag'])
    assert.equal(translate('en', gone), gone, `${gone} is gone`);   // removed with the menu tiles (#2492)
});

test('car selection texts exist in both languages (#7)', () => {
  assert.equal(translate('en', 'carselCount', 2, 3), 'Car 2 of 3');
  assert.equal(translate('en', 'garageLabel', 1), 'Garage · 1 vehicle');
  assert.equal(translate('en', 'garageLabel', 3), 'Garage · 3 vehicles');
  assert.equal(translate('en', 'veh_compact_name'), 'Sissle Speedster');
  assert.equal(translate('de', 'carselCount', 2, 3), 'Auto 2 von 3');
  assert.equal(translate('de', 'garageLabel', 1), 'Garage · 1 Fahrzeug');
  assert.equal(translate('de', 'garageLabel', 3), 'Garage · 3 Fahrzeuge');
  assert.equal(translate('de', 'veh_compact_class'), 'Kompakt');   // #493: the class letter is computed, see powerClass
  assert.equal(translate('de', 'powerClass', 'B'), 'Klasse B');
  for (const t of ['all', 'everyday', 'sport', 'utility', 'screen']) for (const l of ['en', 'de']) assert.notEqual(translate(l, `type_${t}`), `type_${t}`, `${l} ${t}`);
  assert.equal(translate('de', 'carselRace'), 'Los! ›');
  assert.equal(translate('en', 'veh_delorean_name'), 'Rhy Gullwing');
  assert.equal(translate('de', 'veh_delorean_class'), 'Edelstahl-Coupé');
  for (const k of ['veh_delorean_class', 'veh_delorean_desc']) for (const l of ['en', 'de']) assert.notEqual(translate(l, k), k, `${l} ${k}`);
  for (const k of ['carselTitle', 'carselPrev', 'carselNext', 'carselRotate', 'statTop', 'statAccel', 'statHandling', 'statMass', 'paintLabel', 'paintFixed', 'paintNavy', 'paintSunflower', 'paintSignal', 'paintSwiss', 'paintFlamingo', 'paintPlum', 'paintRhine', 'paintIce', 'paintMeadow', 'paintCream', 'paintCharcoal', 'carselBack', 'veh_compact_desc']) assert.notEqual(translate('de', k), k, k);
});

test('the Rhy Cat names itself unbranded, its model is credited in both languages (#867)', () => {
  assert.equal(translate('en', 'veh_etype_name'), 'Rhy Cat');
  assert.equal(translate('de', 'veh_etype_name'), 'Rhy Katz');
  for (const k of ['veh_etype_class', 'veh_etype_desc']) for (const l of ['en', 'de']) assert.notEqual(translate(l, k), k, `${l} ${k}`);
  for (const l of ['en', 'de']) assert.match(translate(l, 'creditEtype'), /1962 Jaguar XKE Coupe.*tonielpro520.*CC BY 4\.0/);
});

test('hideout strings exist in both languages (#102)', () => {
  assert.match(translate('en', 'hideoutFound'), /Hideout found/);
  assert.match(translate('de', 'hideoutFound'), /Versteck gefunden/);
  assert.match(translate('en', 'hideoutNoSky'), /drive out/);
  assert.match(translate('de', 'hideoutNoSky'), /fahr zuerst raus/);
});

test('pontoon bridge texts exist in both languages (#100)', () => {
  assert.equal(translate('en', 'pontoonBuild'), 'U · build a pontoon bridge');
  assert.equal(translate('de', 'pontoonBuild'), 'U · Pontonbrücke bauen');
  assert.equal(translate('en', 'pontoonRemove'), 'U · remove the pontoon bridge');
  assert.equal(translate('de', 'pontoonRemove'), 'U · Pontonbrücke abbauen');
  assert.equal(translate('de', 'pontoonNoBank'), 'Hier ist kein Rheinufer');
  assert.equal(translate('de', 'pontoonHasBridge'), 'Hier gibt es schon eine Brücke');
  assert.equal(translate('de', 'notCountedPontoon'), 'mit Pontonbrücke, zählt nicht · ');
  for (const k of ['pontoonBuilding', 'pontoonRemoving', 'pontoonNoFarBank', 'keyPontoon', 'pontoonMove', 'pontoonMoved']) { assert.notEqual(translate('de', k), k, k); assert.notEqual(translate('en', k), k, k); }
});

test('keyLeave_BothLanguages_NamesTheBKey', () => {   // #474
  for (const lang of ['en', 'de']) assert.notEqual(translate(lang, 'keyLeave'), 'keyLeave', lang);
  assert.notEqual(translate('de', 'keyLeave'), translate('en', 'keyLeave'));
});

test('hop strings exist in both languages (#701)', () => {
  for (const key of ['hopUpPrompt', 'hopDownPrompt', 'keyHop', 'tutStepClimbTouch']) {
    for (const lang of ['en', 'de']) assert.notEqual(translate(lang, key, '@'), key, `${lang} ${key}`);
    assert.notEqual(translate('de', key, '@'), translate('en', key, '@'), key);
  }
});

test('lift strings exist in both languages (#411)', () => {
  for (const key of ['liftCall', 'liftPadTitle', 'keyLift']) {
    assert.ok(translate('en', key), `en ${key}`); assert.ok(translate('de', key), `de ${key}`);
    assert.notEqual(translate('en', key), key, `en ${key} is a real text`);
  }
  assert.match(translate('de', 'liftCall'), /^E · Lift rufen$/);
  assert.match(translate('en', 'liftCall'), /^E · call the lift$/);
});

test('About (#564): Kicsi is the main tester and source of ideas: the bridge, Robidogs and flying poo piles, then "and many more"', () => {
  assert.match(translate('en', 'aboutRoleKicsi'), /^Main tester and source of ideas: .*Holzbrücke.*Robidogs.*poo piles.*many other ideas …$/);
  assert.match(translate('de', 'aboutRoleKicsi'), /^Haupttesterin und Ideengeberin: .*Holzbrücke.*Robidogs.*Häufchen.*viele andere Ideen mehr …$/);
});

test('About: Eric is credited for his vehicle ideas (#851), in both languages', () => {
  assert.match(translate('en', 'aboutRoleEric'), /^Ideas for vehicles: .*motorcycle.*$/);
  assert.match(translate('de', 'aboutRoleEric'), /^Ideengeber für Fahrzeuge: .*Motorrad.*$/);
});

test('About: Felbi is credited for the tip-off on bridges and underpasses, in both languages', () => {
  assert.match(translate('en', 'aboutRoleFelbi'), /^Tip-off on bridges and underpasses/);
  assert.match(translate('de', 'aboutRoleFelbi'), /^Hinweisgeber für Brücken und Unterführungen/);
});

test('About (#564): every agent and LLM of the pipeline is listed in both languages', () => {
  const rows = ['Impl', 'Review', 'Design', 'Local', 'Early', 'Helper', 'Mockup'];
  for (const lang of ['en', 'de']) {
    for (const r of rows) {
      assert.ok(translate(lang, `aboutAg${r}Role`).length > 0, `${lang} ${r}Role`);
      assert.ok(translate(lang, `aboutAg${r}`).length > 0, `${lang} ${r}`);
    }
    const all = rows.map((r) => translate(lang, `aboutAg${r}`)).join(' | ');
    for (const needle of ['OpenCode', 'GLM 5.3', 'Claude Code', 'Sonnet', 'Fable', 'Opus', 'Haiku', 'Claude Design']) assert.ok(all.includes(needle), `${lang}: ${needle}`);
  }
});

test('About (#564): the tab labels exist in both languages', () => {
  assert.equal(translate('en', 'aboutTabPeople'), 'People');
  assert.equal(translate('de', 'aboutTabPeople'), 'Leute');
  assert.equal(translate('de', 'aboutBuiltTitle'), 'So ist es gebaut');
});

test('#1716: aboutSwisstopo names the landmark churches, not the Holzbrücke', () => {
  assert.match(STRINGS.en.aboutSwisstopo, /landmark churches swissBUILDINGS3D/);
  assert.doesNotMatch(STRINGS.en.aboutSwisstopo, /Holzbrücke reference/);
  assert.match(STRINGS.de.aboutSwisstopo, /Wahrzeichen-Kirchen swissBUILDINGS3D/);
  assert.doesNotMatch(STRINGS.de.aboutSwisstopo, /Massstab Holzbrücke/);
});

test('aboutAgis names the canton and the attribution duty in both languages (#506)', () => {
  assert.match(STRINGS.en.aboutAgis, /Kanton Aargau/); assert.match(STRINGS.en.aboutAgis, /geodienste\.ch/); assert.match(STRINGS.en.aboutAgis, /attribution/i);
  assert.match(STRINGS.de.aboutAgis, /Kanton Aargau/); assert.match(STRINGS.de.aboutAgis, /Quellenangabe/);
});

test('tutorial texts exist in both languages, name the input and address the player as Du (#534)', () => {
  assert.equal(translate('en', 'tutStepDrive', 'WASD'), 'Drive off with WASD: speed up to 20 km/h and steer a little');
  assert.equal(translate('de', 'tutStepDrive', 'WASD'), 'Fahr los mit WASD: gib Gas bis 20 km/h und lenk ein wenig');
  assert.equal(translate('de', 'tutStepCheckpoints', '', 2, 3), 'Folge dem gelben Pfeil durch Checkpoint 2 von 3');
  assert.match(translate('de', 'tutStepGetIn', 'Z'), /Deinem Auto.*Z$/);
  assert.equal(translate('de', 'tutButton', 'aussteigen'), '[aussteigen]');
  assert.equal(translate('en', 'tutMenu', 'Photo'), '☰ → Photo');
  assert.equal(translate('en', 'tutOr'), 'or');   // #700: between the WASD and the arrow-key cross
  assert.equal(translate('de', 'tutOr'), 'oder');
  assert.ok(!('tutKey' in STRINGS.en) && !('tutKey' in STRINGS.de), 'tutKey has no caller since #700');
  assert.equal(translate('de', 'tutPause'), 'Tutorial beenden');
  assert.equal(translate('en', 'tutorial'), 'Tutorial');
  assert.equal(translate('de', 'modeTutorial', 'Hochrhein'), 'Tutorial · Hochrhein');
});

test('the music is credited in both languages, Rob Bery as the author asks (#735)', () => {
  for (const lang of ['en', 'de']) {
    assert.match(translate(lang, 'creditMusicMenu'), /Menu \/ Running Title.*Rob Bery.*Rob Bery Art.*CC0/);
    assert.match(translate(lang, 'creditMusicCoolRider'), /Cool Rider.*Emmraan.*Pixabay/);
    assert.match(translate(lang, 'creditMusicNeonAfterglow'), /Neon Afterglow.*MemoryArcade.*Pixabay/);
    assert.match(translate(lang, 'creditMusicCalifornia'), /California Snares and Synths.*Eliza_music.*Pixabay/);
    assert.match(translate(lang, 'creditMusicMelrose'), /Melrose Place Soft Rock.*DigiCompo.*Pixabay/);
    assert.match(translate(lang, 'creditSrf3'), /SRF 3/);
    assert.match(translate(lang, 'creditArgovia'), /Radio Argovia/);
  }
});

test('the radio display strings render in both languages (#735)', () => {
  assert.equal(translate('en', 'radioFmTrack', 'Rhyflitzer FM Rock', 'Cool Rider', 'Emmraan'), 'Rhyflitzer FM Rock: Cool Rider · Emmraan');
  assert.equal(translate('de', 'radioVolume', 60), 'Lautstärke 60 %');
  assert.equal(translate('en', 'radioStationSrf'), 'SRF 3 live');
  assert.match(translate('de', 'radioSrfFail'), /SRF 3.*Rhyflitzer FM/);
  assert.equal(translate('en', 'radioStationArgovia'), 'Radio Argovia');
  assert.equal(translate('de', 'radioStationArgovia'), 'Radio Argovia');
  assert.match(translate('de', 'radioArgoviaFail'), /Argovia.*Rhyflitzer FM/);
  assert.match(translate('en', 'keyRadioStation'), /Argovia/);
});

test('the settings dialog has its texts in both languages (#842)', () => {
  assert.equal(translate('en', 'settingsBtn'), 'Settings');
  assert.equal(translate('de', 'settingsBtn'), 'Einstellungen');
  assert.equal(translate('en', 'setTitle'), 'Settings');
  assert.equal(translate('de', 'setTitle'), 'Einstellungen');
  assert.equal(translate('en', 'setSub'), 'Sound, music and display');
  assert.equal(translate('de', 'setSub'), 'Ton, Musik und Anzeige');
  assert.equal(translate('en', 'setKeybar'), 'Key bar');   // the key bar's switch, moved here from the pause menu
  assert.equal(translate('de', 'setKeybar'), 'Tastenleiste');
  assert.equal(translate('de', 'setDisplay'), 'Anzeige');
  assert.equal(translate('en', 'setAudio'), 'Audio');
  assert.equal(translate('de', 'setAudio'), 'Audio');
  assert.equal(translate('en', 'setSound'), 'Sound');
  assert.equal(translate('de', 'setSound'), 'Ton');
  assert.match(translate('en', 'setSoundCap'), /engine, horn, crashes/);
  assert.match(translate('de', 'setSoundCap'), /Motor, Hupe, Crashs/);
  assert.equal(translate('en', 'setMusic'), 'Music');
  assert.equal(translate('de', 'setMusic'), 'Musik');
  assert.equal(translate('en', 'setMusicMenu'), 'Menu music');
  assert.equal(translate('de', 'setMusicMenu'), 'Menümusik');
  assert.equal(translate('en', 'setMusicRadio'), 'Car radio');
  assert.equal(translate('de', 'setMusicRadio'), 'Autoradio');
  assert.equal(translate('en', 'setShuffle'), 'Shuffle');
  assert.equal(translate('de', 'setShuffle'), 'Zufallswiedergabe');
  for (const k of ['setOn', 'setOff', 'chairOn', 'chairOff']) {   // #1061: switches show aria-checked, no on/off text
    assert.equal(k in STRINGS.en, false, k);
    assert.equal(k in STRINGS.de, false, k);
  }
  assert.equal(translate('en', 'setHint'), 'Esc: back');
  assert.equal(translate('de', 'setHint'), 'Esc: zurück');
  assert.equal(translate('en', 'keyMute'), 'sound off · on (effects)');
  assert.equal(translate('de', 'keyMute'), 'Ton aus · an (Effekte)');
});

test('the delivery mode names the order, the tip and the refusals in both languages (#107)', () => {
  for (const lang of ['en', 'de']) {
    assert.match(translate(lang, 'startDelivery'), /Delivery|Ausliefern/);
    assert.match(translate(lang, 'delivOrder', 2, 5, 'Hauptstrasse 7'), /2.*5.*Hauptstrasse 7/);
    assert.match(translate(lang, 'delivCargo', 60), /60/);
    assert.match(translate(lang, 'delivScore', 210), /210/);
    assert.match(translate(lang, 'delivPickup', 'Pizza Fridolin'), /Pizza Fridolin/);
    assert.match(translate(lang, 'delivHandOver', 'Hauptstrasse 7', 210), /Hauptstrasse 7.*210/);
    assert.match(translate(lang, 'delivResult', 4, 5), /4.*5/);
    assert.match(translate(lang, 'modeDelivery', 'Hochrhein'), /Hochrhein/);
    assert.match(translate(lang, 'delivBest', 340), /340/);
    assert.match(translate(lang, 'delivBest', null), /—/);
    for (const k of ['deliveryNeedsWorld', 'keyDelivery', 'delivLate', 'delivRuined', 'delivNoCheat', 'delivNoOrder', 'delivShiftDone', 'delivNewBest', 'delivAnother']) {
      assert.ok(translate(lang, k) && translate(lang, k) !== k, `${lang} ${k}`);
    }
  }
});

test('the race course strings exist in both languages (#1117)', () => {
  for (const lang of ['en', 'de']) {
    for (const k of ['setRace', 'setCourse', 'setCourseTurn', 'setCourseRandom', 'setCourseCap', 'courseClassic', 'courseEiken', 'courseTwoBridges', 'courseMumpf', 'courseBergsee', 'courseRandom', 'introCourseRandom', 'courseNextRandom', 'courseNoBest']) assert.equal(typeof STRINGS[lang][k], 'string', `${lang} ${k}`);
    assert.match(translate(lang, 'introCourse', 'Eiken', 'Gallusturm'), /Eiken.*Gallusturm/s);
    assert.match(translate(lang, 'courseToast', 'Eiken', 'Gallusturm'), /Eiken.*Gallusturm/s);
    assert.match(translate(lang, 'finishedCourse', 'Gallusturm'), /Gallusturm/);
    assert.match(translate(lang, 'courseNext', 'Mumpf'), /Mumpf/);
  }
  assert.equal(translate('de', 'setCourseTurn'), 'Im Wechsel');
  assert.equal(translate('de', 'setCourseRandom'), 'Zufällig');
  assert.equal(translate('de', 'setCourse'), 'Strecke');
});

// #1281: the standings panel's own-place text and the finished marker
test('mpPlace_ordinals', () => {
  assert.equal(STRINGS.en.mpPlace(2, 3), '2nd/3');
  assert.equal(STRINGS.en.mpPlace(1, 4), '1st/4');
  assert.equal(STRINGS.en.mpPlace(4, 4), '4th/4');
  // Out of reach with four players, but the suffix follows the last digit, with 11th–13th as the exceptions.
  assert.equal(STRINGS.en.mpPlace(11, 21), '11th/21');
  assert.equal(STRINGS.en.mpPlace(21, 22), '21st/22');
  assert.equal(STRINGS.de.mpPlace(2, 3), '2./3');
  for (const lang of ['en', 'de']) assert.equal(typeof STRINGS[lang].mpFinish, 'string', lang);
});

test('the Advent calendar and its gifts read in both languages (#1422)', () => {
  for (const l of ['en', 'de']) {
    for (const k of ['adventTitle', 'adventLocked', 'adventFoot', 'barAdvent', 'hintAdvent', 'giftRepair']) assert.notEqual(translate(l, k), k, `${l} ${k}`);
    for (const k of ['adventDoor', 'giftTurbo', 'giftNitro', 'giftGrip', 'giftMoon', 'giftSparkle', 'giftFinale']) assert.equal(typeof STRINGS[l][k], 'function', `${l} ${k}`);
  }
  assert.equal(translate('de', 'adventDoor', 7), 'Türchen 7');
  assert.match(translate('de', 'giftTurbo', 90), /90 Sekunden/);
  assert.match(translate('de', 'giftGrip', 180), /3 Minuten/);
  assert.match(translate('en', 'giftGrip', 180), /3 minutes/);
  assert.match(translate('en', 'giftTurbo', 90), /90 seconds/);
});

test('notCountedGift_BothLanguages_NamesTheAdventGift', () => {   // #1422: a boosted run says why it does not count
  assert.equal(translate('en', 'notCountedGift'), 'with an Advent gift active, not counted · ');
  assert.equal(translate('de', 'notCountedGift'), 'mit Adventsgeschenk, zählt nicht · ');
});

test('#1682: the cable-car tour hint names the get-out and board keys; touch names the button', () => {
  for (const lang of ['en', 'de']) {
    assert.equal(typeof STRINGS[lang].tourHintSeilbahn, 'function', `${lang} is a template`);
    const text = STRINGS[lang].tourHintSeilbahn('Z', 'E');
    assert.match(text, /Z/, `${lang} names the get-out key`);
    assert.match(text, /E/, `${lang} names the board key`);
    assert.ok(typeof STRINGS[lang].tourBoardTouch === 'string' && STRINGS[lang].tourBoardTouch.length > 0, `${lang} has a touch board label`);
    assert.equal(STRINGS.en.tourHintSeilbahn.length, 2, 'EN arity');
    assert.equal(STRINGS.de.tourHintSeilbahn.length, 2, 'DE arity');
  }
});

test('#2195: the way-to-the-car hint names the Murger Weg and the get-in key, capitalised Du in German', () => {
  for (const lang of ['en', 'de']) {
    assert.equal(typeof STRINGS[lang].tourToCar, 'function', `${lang} is a template`);
    const text = STRINGS[lang].tourToCar('Z');
    assert.match(text, /Z/, `${lang} names the get-in key`);
    assert.match(text, /Murger Weg/, `${lang} names the Murger Weg`);
    assert.equal(STRINGS.en.tourToCar.length, 1, 'EN arity');
    assert.equal(STRINGS.de.tourToCar.length, 1, 'DE arity');
  }
  assert.match(STRINGS.de.tourToCar('Z'), /\bDu\b/);
  assert.match(STRINGS.de.tourToCar('Z'), /\bDein/);
});

test('the leg-after-the-ride hint names the Murger Weg and Sisseln, capitalised Du in German (#2112)', () => {
  assert.equal(typeof STRINGS.en.tourHintDrueben, 'string');
  assert.equal(typeof STRINGS.de.tourHintDrueben, 'string');
  assert.match(STRINGS.en.tourHintDrueben, /Murger Weg/);
  assert.match(STRINGS.en.tourHintDrueben, /Sisseln/);
  assert.match(STRINGS.de.tourHintDrueben, /Murger Weg/);
  assert.match(STRINGS.de.tourHintDrueben, /\bDu\b/);
  assert.match(STRINGS.de.tourHintDrueben, /über/);
  assert.doesNotMatch(STRINGS.de.tourHintDrueben, /ueber/);
});

test('plane strings exist in both languages (#1430)', () => {
  for (const key of ['planePrompt', 'planeIn', 'planeGround', 'planeLanded', 'planeHard', 'planeCrash', 'planeStall', 'planeEdge',
    'planeLblHdg', 'planeLblAgl', 'planeLblVs', 'planeLblG', 'planeLblThr',
    'notCountedPlane', 'barThrottleUp', 'barThrottleDown', 'barBank', 'barPullUp', 'barPushDown']) {
    for (const l of ['en', 'de']) assert.ok(STRINGS[l][key] !== undefined, `${l} ${key}`);
  }
  assert.equal(translate('en', 'planeLblHdg'), 'HDG');
  assert.equal(translate('de', 'planeLblHdg'), 'Kurs');
  assert.equal(translate('de', 'planeLblAgl'), 'ü. Grund');
  assert.doesNotMatch(translate('de', 'planeLblAgl'), /ue\./, 'a real umlaut, no substitute (#2133)');
  assert.equal(translate('en', 'planeLblVs'), 'VS');
  assert.equal(translate('de', 'planeLblVs'), 'Steigen');
  assert.equal(translate('de', 'planeLblG'), 'G');
  assert.equal(translate('en', 'planeLblThr'), 'throttle');
  assert.equal(translate('de', 'planeLblThr'), 'Gas');
  assert.match(translate('de', 'planePrompt'), /^E: /);
});

test('plane hints name the flight-sim keys (#1955)', () => {
  for (const l of ['en', 'de']) {
    assert.ok(STRINGS[l].keyPlane.includes('Alt'), `${l} keyPlane`);
    for (const k of ['planeIn', 'jetIn', 'hunterIn', 'mirageIn']) assert.ok(STRINGS[l][k].includes('Space') || STRINGS[l][k].includes('Leertaste'), `${l} ${k}`);
    for (const k of ['planeIn', 'jetIn', 'hunterIn', 'mirageIn']) assert.ok(STRINGS[l][k].includes('↓'), `${l} ${k}`);
  }
});

test('#1700: the look-around help row exists in both languages and index.html carries it', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(translate('en', 'keyLookAroundKbd'), 'Drag');
  assert.equal(translate('en', 'keyLookAround'), 'look around');
  assert.equal(translate('de', 'keyLookAroundKbd'), 'Ziehen');
  assert.equal(translate('de', 'keyLookAround'), 'umsehen');
  assert.ok(html.includes('data-i18n="keyLookAroundKbd"'), 'index.html has the kbd half of the row');
  assert.ok(html.includes('data-i18n="keyLookAround"'), 'index.html has the span half of the row');
});

test('holzToast_TheMenuStickersJoke_CarriesTheBridgeToastInBothLanguages', () => {
  // the Hochrhein sticker left the main menu: its line now greets the player on the Holzbrücke itself
  assert.match(STRINGS.de.holzToast, /Die Brücke ist für Fussgänger\. Wissen wir\. Wir fahren trotzdem drüber\./);
  assert.match(STRINGS.en.holzToast, /The bridge is for pedestrians\. We know\. We drive over it anyway\./);
  assert.equal(STRINGS.de.stickerHochrhein, undefined);
  assert.equal(STRINGS.en.stickerHochrhein, undefined);
});

test('#1068: delivery kinds name churches and chapels', () => {
  assert.equal(translate('en', 'delivKind', 'church'), 'Church');
  assert.equal(translate('en', 'delivKind', 'chapel'), 'Chapel');
  assert.equal(translate('de', 'delivKind', 'church'), 'Kirche');
  assert.equal(translate('de', 'delivKind', 'chapel'), 'Kapelle');
});
