import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debugAtStart, debugFromQuery, gameToLv95, lv95ToWgs84, debugPosition, heightText, yearText, heightLabels, eraLabels, positionLines, buildingLines, copyText, DEBUG_LABEL_NDC_MAX, labelNdcY, clampLabelY, sizeLine, mapLines, lineLabelKey, osmUrl, googleMapsUrl, streetViewUrl, mapUrls, isDebugKey, isHudKey, fpsLine, frameSplitLine, gpuLine, memLine, screenLine, deviceLine, glRendererName, gfxLine, loadLine, buildLine } from '../debug.js';
import { translate } from '../strings.js';

const ORIGIN = { lat: 47.5506, lon: 7.9671, E: 2639781.3458206826, N: 1266787.080520644, crs: 'EPSG:2056' };   // data/world_hochrhein.json

test('debugFromQuery: ?debug and ?debug=1 switch on, 0/false/off/no and no flag leave it off', () => {
  for (const q of ['?debug', '?debug=1', '?debug=on', '?x=1&debug', '?debug=TRUE']) assert.equal(debugFromQuery(q), true, q);
  for (const q of ['', '?', '?debug=0', '?debug=false', '?debug=Off', '?debug=no', '?debugx=1']) assert.equal(debugFromQuery(q), false, q);
});

test('gameToLv95: exact shift by the origin, z points south; null without an origin', () => {
  assert.deepEqual(gameToLv95({ E: 2600000, N: 1200000 }, 10.5, -20), { E: 2600010.5, N: 1200020 });
  assert.equal(gameToLv95(null, 1, 2), null);
  assert.equal(gameToLv95({ lat: 47, lon: 8 }, 1, 2), null);
});

test('lv95ToWgs84: the world origin comes back within 1e-5 degrees', () => {
  const { lat, lon } = lv95ToWgs84(ORIGIN.E, ORIGIN.N);
  assert.ok(Math.abs(lat - ORIGIN.lat) < 1e-5, String(lat));
  assert.ok(Math.abs(lon - ORIGIN.lon) < 1e-5, String(lon));
});

test('debugPosition: game, LV95 and WGS84 together; nulls without an origin', () => {
  const p = debugPosition(ORIGIN, 0, 0);
  assert.equal(p.E, ORIGIN.E); assert.equal(p.N, ORIGIN.N);
  assert.ok(Math.abs(p.lat - ORIGIN.lat) < 1e-5 && Math.abs(p.lon - ORIGIN.lon) < 1e-5);
  assert.deepEqual(debugPosition(null, 3, 4), { x: 3, z: 4, E: null, N: null, lat: null, lon: null });
});

test('heightText: eaves, measured ridge, source; osm when unmeasured', () => {
  assert.equal(heightText({ h: 22.8, rh: 1.2, hsrc: 'dsm' }), '22.8 m +1.2 dsm');
  assert.equal(heightText({ h: 5, rh: 0, hsrc: 'dsm' }), '5.0 m +0.0 dsm');
  assert.equal(heightText({ h: 12 }), '12.0 m osm');
});

test('yearText: GWR year, year range, period text, empty without data', () => {
  assert.equal(yearText({ gy: 1967 }), '1967');
  assert.equal(yearText({ gy: 1905, gyMax: 1967 }), '1905-1967');
  assert.equal(yearText({ gp: 'vor 1919' }), 'vor 1919');
  assert.equal(yearText({ h: 5 }), '');
});

test('heightText: GWR year appended after the source', () => {
  assert.equal(heightText({ h: 12.3, rh: 4.1, hsrc: 'dsm', gy: 1967 }), '12.3 m +4.1 dsm · 1967');
  assert.equal(heightText({ h: 9, gp: 'vor 1919' }), '9.0 m osm · vor 1919');
  assert.equal(heightText({ h: 6, gy: 1905, gyMax: 1967 }), '6.0 m osm · 1905-1967');
});

test('heightLabels: one per building at the rect centre, roof-top height, id kept', () => {
  const B = [{ id: 7, h: 20, rh: 1.5, hsrc: 'dsm', roof: 'flat', rect: [10, 20, 60, 22, 0] }, { id: 8, h: 6, roof: 'gable', rect: [1, 2, 12, 8, 0] }];
  assert.deepEqual(heightLabels(B), [{ t: '20.0 m +1.5 dsm', x: 10, z: 20, top: 21.5, id: 7 }, { t: '6.0 m osm', x: 1, z: 2, top: 6 + 0.4 * 8, id: 8 }]);
  assert.deepEqual(heightLabels([]), []);
});

test('eraLabels: in 1952 the labels of modern buildings drop out, today all stay', () => {
  const items = [{ id: 1, t: 'a' }, { id: 2, t: 'b' }, { id: 3, t: 'c' }];
  const modern = new Set([2, 3]);
  assert.deepEqual(eraLabels(items, modern, true), [{ id: 1, t: 'a' }]);
  assert.equal(eraLabels(items, modern, false), items);
  assert.deepEqual(eraLabels(items, new Set(), true), items);
  assert.deepEqual(eraLabels([], modern, true), []);
});

test('positionLines: game x/z/y and heading, then LV95 and WGS84; LV95 — without an origin', () => {
  const p = { x: 1234.54, z: -253.26, E: 2641015.9, N: 1267040.3, lat: 47.552843, lon: 7.983451 };
  assert.deepEqual(positionLines(p, 312.44, 86.6), ['x 1234.5  z -253.3  y 312.4  87°', 'LV95 2641016 / 1267040', 'WGS84 47.552843, 7.983451']);
  assert.deepEqual(positionLines({ x: 1, z: 2, E: null, N: null, lat: null, lon: null }, 0, 0), ['x 1.0  z 2.0  y 0.0  0°', 'LV95 —']);
});

test('buildingLines and copyText', () => {
  assert.deepEqual(buildingLines({ id: 171822634, t: '22.8 m +1.2 dsm' }), ['bldg 171822634 · 22.8 m +1.2 dsm']);
  assert.deepEqual(buildingLines(undefined), ['bldg —']);
  assert.equal(copyText(['a', 'b c']), 'a | b c');
});

test('sizeLine: length x width x height in metres, two decimals', () => {
  assert.equal(sizeLine({ l: 4.66, w: 2.18, h: 1.55 }), 'size 4.66 × 2.18 × 1.55 m');
  assert.equal(sizeLine({ l: 4.6612, w: 2.1849, h: 1.5 }), 'size 4.66 × 2.18 × 1.50 m');
});

test('mapLines: extent in km and the area in km2 from the metre values', () => {
  assert.deepEqual(mapLines(9440, 4392), ['map 9.44 × 4.39 km · 41.5 km²']);
  assert.deepEqual(mapLines(6400, 3800), ['map 6.40 × 3.80 km · 24.3 km²']);
});

// #70: camera view matrices as camera.matrixWorldInverse.elements (column-major); FOV 62° like the game camera
const TAN = Math.tan(31 * Math.PI / 180);
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const pitched = (a, ty, tz) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, ty, tz, 1]; };

test('labelNdcY: projects like a three.js PerspectiveCamera; NaN behind the camera', () => {
  assert.ok(Math.abs(labelNdcY(IDENTITY, TAN, 0, 10 * TAN, -10) - 1) < 1e-12);
  assert.equal(labelNdcY(IDENTITY, TAN, 5, 0, -10), 0);
  assert.ok(Number.isNaN(labelNdcY(IDENTITY, TAN, 0, 1, 5)));
});

test('clampLabelY: a label above the limit comes down to exactly ndcMax', () => {
  const y = clampLabelY(IDENTITY, TAN, 0, 10, -10, 0.8, -1e9);
  assert.ok(Math.abs(y - 8 * TAN) < 1e-9, String(y));
  const view = pitched(0.3, -2, -1), y2 = clampLabelY(view, TAN, 3, 30, -20, 0.8, -1e9);
  assert.ok(y2 < 30, String(y2));
  assert.ok(Math.abs(labelNdcY(view, TAN, 3, y2, -20) - 0.8) < 1e-9);
});

test('clampLabelY: a camera moved up by 5 m clamps 5 m higher', () => {
  const lifted = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -5, 0, 1];
  assert.ok(Math.abs(clampLabelY(lifted, TAN, 0, 30, -10, 0.8, -1e9) - (5 + 8 * TAN)) < 1e-9);
});

test('clampLabelY: labels that fit, labels behind the camera and the floor', () => {
  assert.equal(clampLabelY(IDENTITY, TAN, 0, 1, -10, 0.8, -1e9), 1);          // fits: unchanged, never raised
  assert.equal(clampLabelY(IDENTITY, TAN, 0, 10, 5, 0.8, -1e9), 10);          // behind the camera: unchanged
  assert.equal(clampLabelY(IDENTITY, TAN, 0, 10, -10, 0.8, 6), 6);            // never below the floor
});

test('DEBUG_LABEL_NDC_MAX: 0.8 leaves a tenth of the screen above the label centre', () => {
  assert.equal(DEBUG_LABEL_NDC_MAX, 0.8);
});

// #74: the panel explains itself — a short label per line and a legend behind the ? button
test('lineLabelKey: one label key per panel line, by prefix; null for anything else', () => {
  const p = { x: 1234.54, z: -253.26, E: 2641015.9, N: 1267040.3, lat: 47.552843, lon: 7.983451 };
  const lines = [...positionLines(p, 312.44, 86.6), ...buildingLines({ id: 171822634, t: '22.8 m +1.2 dsm' }), sizeLine({ l: 4.66, w: 2.18, h: 1.55 }), ...mapLines(9440, 4392),
    fpsLine(59.6, 16.78), gpuLine({ render: { calls: 470, triangles: 2940000 }, memory: { geometries: 812, textures: 41 } }), ...memLine({ usedJSHeapSize: 894 * 2 ** 20, jsHeapSizeLimit: 4096 * 2 ** 20 }),
    screenLine(1280, 720, 2, 1.5), deviceLine(8, 'Apple GPU'), gfxLine('light', 'crash', 4, 1), loadLine(43217), buildLine('0.48.2', null)];
  assert.deepEqual(lines.map(lineLabelKey), ['dbgLabCar', 'dbgLabLv95', 'dbgLabWgs84', 'dbgLabBldg', 'dbgLabSize', 'dbgLabMap', 'dbgLabFps', 'dbgLabGpu', 'dbgLabMem', 'dbgLabScreen', 'dbgLabDevice', 'dbgLabGfx', 'dbgLabLoad', 'dbgLabBuild']);
  const bare = [...positionLines({ x: 1, z: 2, E: null, N: null, lat: null, lon: null }, 0, 0), ...buildingLines(undefined)];
  assert.deepEqual(bare.map(lineLabelKey), ['dbgLabCar', 'dbgLabLv95', 'dbgLabBldg']);
  for (const other of ['', 'xyz', 'LV9', 'something else', 'building 1']) assert.equal(lineLabelKey(other), null, other);
});

test('debug labels and legend exist in English and German and explain every value', () => {
  const keys = ['dbgLabCar', 'dbgLabLv95', 'dbgLabWgs84', 'dbgLabBldg', 'dbgLabSize', 'dbgLabMap'];
  for (const k of [...keys, 'dbgLegendBtn', 'dbgLegend']) {
    for (const lang of ['en', 'de']) assert.notEqual(translate(lang, k), k, `${lang}.${k}`);
  }
  assert.deepEqual(keys.map(k => translate('en', k)), ['car', 'Swiss', 'GPS', 'nearest', 'car body', 'world']);
  assert.deepEqual(keys.map(k => translate('de', k)), ['Auto', 'Schweiz', 'GPS', 'nächstes', 'Karosserie', 'Welt']);
  const en = translate('en', 'dbgLegend'), de = translate('de', 'dbgLegend');
  for (const term of ['east', 'south', 'height', 'heading', 'north', 'LV95', 'WGS84', 'eaves', 'roof', 'dsm', 'digital surface model (swissSURFACE3D) minus the terrain model', 'osm', '2.5 m', 'copy']) assert.ok(en.includes(term), `en: ${term}`);
  for (const term of ['Osten', 'Süden', 'Höhe', 'Kurs', 'Norden', 'LV95', 'WGS84', 'Traufe', 'Dach', 'dsm', 'digitales Oberflächenmodell (DSM)', 'swissSURFACE3D', 'Geländemodell', 'osm', '2.5 m', 'kopiert']) assert.ok(de.includes(term), `de: ${term}`);
  for (const [lang, text] of [['en', en], ['de', de]]) {                     // #124's two lines are explained too
    for (const label of keys.map(k => translate(lang, k))) assert.ok(text.includes(`<b>${label}</b>`), `${lang}: ${label}`);
  }
});

test('osmUrl: marker and map view at zoom 18, 6 decimals', () => {
  assert.equal(osmUrl(47.5506, 7.9671), 'https://www.openstreetmap.org/?mlat=47.550600&mlon=7.967100#map=18/47.550600/7.967100');
  assert.equal(osmUrl(47.12345678, 7.98765432), 'https://www.openstreetmap.org/?mlat=47.123457&mlon=7.987654#map=18/47.123457/7.987654');
});

test('googleMapsUrl: Maps URLs API map action, centre and zoom 18', () => {
  assert.equal(googleMapsUrl(47.5506, 7.9671), 'https://www.google.com/maps/@?api=1&map_action=map&center=47.550600,7.967100&zoom=18');
});

test('streetViewUrl: pano at the spot, heading rounded and folded into 0..359', () => {
  assert.equal(streetViewUrl(47.5506, 7.9671, 86.6), 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=47.550600,7.967100&heading=87&pitch=0&fov=90');
  for (const [h, want] of [[0, 0], [90.5, 91], [359.6, 0], [-0.4, 0], [-90, 270], [720, 0]]) {
    assert.ok(streetViewUrl(1, 2, h).includes(`&heading=${want}&`), `${h} -> ${want}`);
  }
});

test('mapUrls: all three links for a WGS84 position, null without one', () => {
  const pos = { x: 0, z: 0, E: 2639781.3, N: 1266787.1, lat: 47.5506, lon: 7.9671 };
  assert.deepEqual(mapUrls(pos, 86.6), { osm: osmUrl(47.5506, 7.9671), maps: googleMapsUrl(47.5506, 7.9671), street: streetViewUrl(47.5506, 7.9671, 86.6) });
  assert.equal(mapUrls({ x: 1, z: 2, E: null, N: null, lat: null, lon: null }, 0), null);
});

test('isDebugKey: Ctrl+D opens the panel, F3 stays as an alias, a bare D (steering) and Ctrl+other keys do not', () => {
  assert.equal(isDebugKey({ code: 'KeyD', ctrlKey: true }), true);
  assert.equal(isDebugKey({ code: 'F3' }), true);
  assert.equal(isDebugKey({ code: 'KeyD', ctrlKey: false }), false);
  assert.equal(isDebugKey({ code: 'KeyD' }), false);
  assert.equal(isDebugKey({ code: 'KeyA', ctrlKey: true }), false);
  assert.equal(isDebugKey({ code: 'ControlLeft', ctrlKey: true }), false);
});

test('isHudKey: Ctrl+H hides and shows the HUD, a bare H (the horn) and Ctrl+D do not', () => {
  assert.equal(isHudKey({ code: 'KeyH', ctrlKey: true }), true);
  assert.equal(isHudKey({ code: 'KeyH', ctrlKey: false }), false);
  assert.equal(isHudKey({ code: 'KeyH' }), false);
  assert.equal(isHudKey({ code: 'KeyD', ctrlKey: true }), false);
});

test('fpsLine: rounded fps and mean frame time', () => {
  assert.equal(fpsLine(59.6, 16.78), 'fps 60 · 16.8 ms');
  assert.equal(fpsLine(0, 0), 'fps 0 · 0.0 ms');
});
test('gpuLine: renderer.info counts, thousands with apostrophe-free compact k/M', () => {
  assert.equal(gpuLine({ render: { calls: 470, triangles: 2940000 }, memory: { geometries: 812, textures: 41 } }), 'gpu 470 calls · 2.94 M tris · 812 geo · 41 tex');
  assert.equal(gpuLine({ render: { calls: 3, triangles: 1200 }, memory: { geometries: 2, textures: 0 } }), 'gpu 3 calls · 1.2 k tris · 2 geo · 0 tex');
});
test('memLine: MB of used / limit; n/a without performance.memory', () => {
  assert.deepEqual(memLine({ usedJSHeapSize: 894 * 2 ** 20, jsHeapSizeLimit: 4096 * 2 ** 20 }), ['mem 894 / 4096 MB']);
  assert.deepEqual(memLine(undefined), ['mem n/a']);
});
test('screenLine: window size, device and render pixel ratio, trailing zeros dropped', () => {
  assert.equal(screenLine(1280, 720, 2, 1.5), 'screen 1280 × 720 · ratio 2 · render 1.5');
  assert.equal(screenLine(412, 915, 2.625, 2.625), 'screen 412 × 915 · ratio 2.63 · render 2.63');
  assert.equal(screenLine(1536, 864, 1.25, 1), 'screen 1536 × 864 · ratio 1.25 · render 1');
});
test('deviceLine: CPU cores and GPU name, n/a when unknown, long names cut', () => {
  assert.equal(deviceLine(8, 'Apple GPU'), 'device 8 cores · Apple GPU');
  assert.equal(deviceLine(undefined, null), 'device n/a cores · n/a');
  assert.equal(deviceLine(0, ''), 'device n/a cores · n/a');
  const long = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)';
  const line = deviceLine(4, long);
  assert.equal(line, `device 4 cores · ${long.slice(0, 59)}…`);
});
// #2146: the active graphics profile, its reason, device RAM (unknown where the browser reports none) and pixel ratio
test('gfxLine: profile, reason, RAM and pixel ratio; RAM unknown where the browser reports none', () => {
  assert.equal(gfxLine('light', 'crash', 4, 1), 'gfx: light (crash) · RAM ≈ 4 GB · px 1');
  assert.equal(gfxLine('full', 'default', undefined, 2), 'gfx: full (default) · RAM unknown · px 2');
});
// the world's load time since the page was opened, so a tablet run needs no stopwatch
test('loadLine: seconds with one decimal, a dash while the world is still loading', () => {
  assert.equal(loadLine(43217), 'load 43.2 s');
  assert.equal(loadLine(980), 'load 1.0 s');
  assert.equal(loadLine(null), 'load –');
});
test('loadLine: the four slowest stages follow the total, slowest first, in seconds', () => {
  const stages = { start: 2100, map: 400, terrain: 3800, ground: 9120, markings: 1600, paint: 31040 };
  assert.equal(loadLine(70200, stages), 'load 70.2 s · paint 31.0 · ground 9.1 · terrain 3.8 · start 2.1');
  assert.equal(loadLine(980, {}), 'load 1.0 s');
});
// #2200 B3: on light the far houses build after the menu; their finish time after it, so a tablet run needs no stopwatch there either
test('loadLine: the far houses follow the total as +seconds after the menu, a dots while they still build', () => {
  assert.equal(loadLine(48800, { ground: 9700 }, 72300), 'load 48.8 s · far +23.5 · ground 9.7');
  assert.equal(loadLine(48800, { ground: 9700 }, null), 'load 48.8 s · far … · ground 9.7');
  assert.equal(loadLine(48800, { ground: 9700 }), 'load 48.8 s · ground 9.7');
  assert.equal(loadLine(null, {}, null), 'load –');
});
test('glRendererName: unmasked name first, then RENDERER, null when nothing usable', () => {
  const ext = { UNMASKED_RENDERER_WEBGL: 0x9246 };
  const gl = (extension, values) => ({ RENDERER: 0x1F01, getExtension: n => n === 'WEBGL_debug_renderer_info' ? extension : null, getParameter: p => values[p] });
  assert.equal(glRendererName(gl(ext, { 0x9246: 'Mali-G78', 0x1F01: 'WebKit WebGL' })), 'Mali-G78');
  assert.equal(glRendererName(gl(null, { 0x1F01: 'WebKit WebGL' })), 'WebKit WebGL');
  assert.equal(glRendererName(gl(null, { 0x1F01: '' })), null);
  assert.equal(glRendererName({ RENDERER: 1, getExtension: () => { throw new Error('lost'); }, getParameter: () => 'x' }), null);
  assert.equal(glRendererName(null), null);
});

test('dbgFoldBtn_bothLanguages_translated', () => {
  assert.equal(translate('en', 'dbgFoldBtn'), 'Show or hide the debug values');
  assert.equal(translate('de', 'dbgFoldBtn'), 'Debug-Werte ein- oder ausblenden');
});

// the panel remembers the player's last choice (Settings switch, Ctrl+D / F3); ?debug / ?debug=0 still win for one load
test('debugAtStart: the query wins, otherwise the remembered choice', () => {
  assert.equal(debugAtStart('', '1'), true);
  assert.equal(debugAtStart('', '0'), false);
  assert.equal(debugAtStart('', null), false);
  assert.equal(debugAtStart('?debug', '0'), true);
  assert.equal(debugAtStart('?debug=0', '1'), false);
  assert.equal(debugAtStart('?gfx=light', '1'), true);
});

// which deploy is running: the version and the time Pages served version.js from (its Last-Modified), in local time
test('buildLine: version and deploy time in local time, a dash while unknown', () => {
  const at = new Date(2026, 11, 19, 18, 10, 24);
  assert.equal(buildLine('0.48.2', at.toUTCString()), 'build v0.48.2 · 2026-12-19 18:10');
  assert.equal(buildLine('0.48.2', null), 'build v0.48.2 · –');
  assert.equal(buildLine('0.48.2', 'not a date'), 'build v0.48.2 · –');
});

test('frameSplitLine_theFrameLineWithItsMsSplitIntoSimDrawAndRest', () => {
  assert.equal(frameSplitLine(15.2, 31.4, 18.2, 66.7), 'fps 15 · 31+18+17 ms');
});
test('frameSplitLine_restNeverNegative', () => {
  assert.equal(frameSplitLine(66, 10, 10, 15), 'fps 66 · 10+10+0 ms');
});
test('frameSplitLine_onTheFrameLine_keepsTheFrameLabel', () => {
  assert.equal(lineLabelKey(frameSplitLine(15, 31, 18, 66.7)), 'dbgLabFps');
  assert.ok(frameSplitLine(15, 31.4, 18.2, 66.7).length <= fpsLine(15, 166.7).length + 3);   // about as long as the line it replaces
});
