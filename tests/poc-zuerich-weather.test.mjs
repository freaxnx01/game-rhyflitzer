// #2769: the pure half of the Zürich rain -- the Shift+R steps, the overcast presets, the streak slant, the shelter grid
// that keeps rain out of tunnels and from under bridge decks, and the wheel-spray pool.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEATHER_ORDER, WEATHER_LABELS, nextWeather, weatherOf, lookOfWeather, roadWetness } from '../poc/webgpu-zuerich/js/poc-look.js';
import {
  overcastPreset, mixHex, luminance, rainStreak, RAIN, stepAmount, roofAt, createShelterGrid, SHELTER,
  sprayRate, createSprayPool, wrapOffset, tramFronts
} from '../poc/webgpu-zuerich/js/zuerich-weather.js';

const MIDDAY = {
  id: 'midday', sunDir: { x: -0.34, y: 0.82, z: -0.46 }, sunColor: 0xfff5e8, sunIntensity: 6.6, hemiSky: 0xaad2ff, hemiGround: 0xb89678,
  hemiIntensity: 1.58, skyTop: 0x225ea8, skyHorizon: 0xc8dff5, fogColor: 0xc6dcf2, fogDensity: 0.0003, interiorGlow: 0.24,
  roadWetness: 0.08, envIntensity: 0.58, canyonBounce: 0.58, turbidity: 6.5, rayleigh: 2.4, mieCoefficient: 0.006,
  mieDirectionalG: 0.86, cloudCoverage: 0.32, cloudDensity: 0.35, skyExposure: 0.142, nightFactor: 0.0
};
const chroma = (hex) => {
  const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  return Math.max(...c) - Math.min(...c);
};

test('nextWeather_stepsDryWetRainAndBack', () => {
  assert.deepEqual(WEATHER_ORDER, ['dry', 'wet', 'rain']);
  assert.equal(nextWeather('dry'), 'wet');
  assert.equal(nextWeather('wet'), 'rain');
  assert.equal(nextWeather('rain'), 'dry');
  assert.equal(nextWeather('snow'), 'dry');
});

test('weatherOf_andLookOfWeather_roundTrip_rainImpliesWet', () => {
  for (const id of WEATHER_ORDER) assert.equal(weatherOf(lookOfWeather(id)), id);
  assert.deepEqual(lookOfWeather('rain'), { wet: true, rain: true });
  assert.deepEqual(lookOfWeather('wet'), { wet: true, rain: false });
  assert.deepEqual(lookOfWeather('dry'), { wet: false, rain: false });
  assert.equal(weatherOf({ wet: false, rain: true }), 'rain');
});

test('weatherLabels_nameTheHudState', () => {
  assert.deepEqual(WEATHER_LABELS, { dry: 'trocken', wet: 'nass', rain: 'Regen' });
});

test('roadWetness_rain_isAsWetAsWet', () => {
  for (const preset of [0.28, 0.08, 0.55, 0.62]) assert.equal(roadWetness(preset, lookOfWeather('rain').wet), 0.9);
});

test('mixHex_endsAndMiddle', () => {
  assert.equal(mixHex(0x000000, 0xffffff, 0), 0x000000);
  assert.equal(mixHex(0x000000, 0xffffff, 1), 0xffffff);
  assert.equal(mixHex(0x204060, 0x406080, 0.5), 0x305070);
});

test('overcastPreset_leavesThePresetUntouched_andKeepsItsIdAndSun', () => {
  const before = JSON.stringify(MIDDAY);
  const grey = overcastPreset(MIDDAY);
  assert.equal(JSON.stringify(MIDDAY), before);
  assert.notEqual(grey, MIDDAY);
  assert.equal(grey.id, 'midday');
  assert.equal(grey.sunDir, MIDDAY.sunDir);
  assert.equal(grey.nightFactor, MIDDAY.nightFactor);
  assert.equal(grey.roadWetness, MIDDAY.roadWetness);
});

test('overcastPreset_dimmerGreyerSun_moreCloud_denserHaze', () => {
  const grey = overcastPreset(MIDDAY);
  assert.ok(grey.sunIntensity < MIDDAY.sunIntensity * 0.4, 'the sun is much dimmer');
  assert.ok(grey.sunIntensity > 0, 'but not out');
  assert.ok(chroma(grey.sunColor) < chroma(MIDDAY.sunColor) + 1);
  assert.ok(chroma(grey.skyTop) < chroma(MIDDAY.skyTop) * 0.5, 'the blue sky turns grey');
  assert.ok(chroma(grey.fogColor) < chroma(MIDDAY.fogColor));
  assert.ok(grey.cloudCoverage > 0.8 && grey.cloudCoverage <= 1);
  assert.ok(grey.cloudDensity > MIDDAY.cloudDensity);
  assert.ok(grey.fogDensity > MIDDAY.fogDensity && grey.fogDensity < MIDDAY.fogDensity * 4, 'slightly denser haze, no wall');
  assert.ok(grey.canyonBounce < MIDDAY.canyonBounce);
  assert.ok(luminance(grey.skyHorizon) < luminance(MIDDAY.skyHorizon));
});

test('rainStreak_atRest_fallsDownWithTheWind', () => {
  const streak = rainStreak({ x: 0, y: 0, z: 0 });
  assert.ok(streak.y < 0);
  assert.ok(Math.abs(streak.x) < Math.abs(streak.y) * 0.4 && Math.abs(streak.z) < Math.abs(streak.y) * 0.4, 'nearly vertical');
  assert.ok(Math.hypot(streak.x, streak.y, streak.z) >= RAIN.minStreak);
});

test('rainStreak_driving_leansAgainstTheMotion_andGrows', () => {
  const rest = rainStreak({ x: 0, y: 0, z: 0 });
  const driving = rainStreak({ x: 14, y: 0, z: 0 });
  assert.ok(driving.x < rest.x - 0.2, 'the drops come at a car driving along +x');
  assert.ok(driving.y < 0);
  assert.ok(Math.abs(driving.x) > Math.abs(driving.y), 'at 50 km/h the streak is flatter than 45 degrees');
  assert.ok(Math.hypot(driving.x, driving.y, driving.z) > Math.hypot(rest.x, rest.y, rest.z));
});

test('rainStreak_aTeleport_doesNotStretchItPastTheCap', () => {
  const streak = rainStreak({ x: 4000, y: 0, z: -3000 });
  assert.ok(Math.hypot(streak.x, streak.y, streak.z) <= RAIN.maxStreak + 1e-9);
});

test('stepAmount_fadesTowardsTheTarget_andStopsThere', () => {
  assert.equal(stepAmount(0, 1, 0.1), 0.1 / RAIN.fadeSeconds);
  assert.equal(stepAmount(0.99, 1, 1), 1);
  assert.equal(stepAmount(0.05, 0, 1), 0);
  assert.equal(stepAmount(1, 1, 0.5), 1);
});

test('wrapOffset_staysInsideTheBox', () => {
  assert.equal(wrapOffset(5, 3, 4), 0);
  assert.equal(wrapOffset(1, -3, 4), 2);
  assert.ok(wrapOffset(3.9, 0.2, 4) < 4);
});

test('roofAt_openSky_isNull', () => {
  assert.equal(roofAt({ deckAt: () => null, tubeFloorAt: () => null, heightAt: () => 400 }, 0, 0), null);
});

test('roofAt_underADeck_isTheDeck', () => {
  assert.equal(roofAt({ deckAt: () => 412, tubeFloorAt: () => null, heightAt: () => 400 }, 0, 0), 412);
});

test('roofAt_inATube_isTheHillOverIt_butNotInAnOpenCut', () => {
  const lookups = (terrain) => ({ deckAt: () => null, tubeFloorAt: () => 400, heightAt: () => terrain });
  assert.equal(roofAt(lookups(420), 0, 0), 420);
  assert.equal(roofAt(lookups(401), 0, 0), null, 'no hill over the floor: the tube is open to the sky there');
});

test('roofAt_aDeckOverATunnelMouth_takesTheHigher', () => {
  assert.equal(roofAt({ deckAt: () => 430, tubeFloorAt: () => 400, heightAt: () => 420 }, 0, 0), 430);
});

test('shelterGrid_fillsInSlices_andSwapsOnlyWhenComplete', () => {
  const calls = [];
  const grid = createShelterGrid((x, z) => { calls.push([x, z]); return x > 0 ? 410 : null; });
  grid.aim(0, 400, 0);
  assert.equal(grid.pending, true);
  const first = grid.step(SHELTER.size);          // one row's worth
  assert.equal(first, false);
  assert.equal(calls.length, SHELTER.size);
  assert.ok(grid.data.every((v) => v === 0), 'the front buffer is untouched until the pass is complete');
  let swapped = false;
  for (let i = 0; i < SHELTER.size && !swapped; i++) swapped = grid.step(SHELTER.size);
  assert.equal(swapped, true);
  assert.equal(grid.pending, false);
  assert.equal(calls.length, SHELTER.size * SHELTER.size);
  assert.ok(grid.data.some((v) => v > 0) && grid.data.some((v) => v === 0));
});

test('shelterGrid_decodesTheRoofWithinHalfAStep_andOpenSkyAsNone', () => {
  const grid = createShelterGrid((x) => (x > 0 ? 412.3 : null));
  grid.aim(0, 400, 0);
  while (grid.pending) grid.step(4096);
  assert.equal(grid.roofAt(-10, 0), null);
  assert.ok(Math.abs(grid.roofAt(10, 0) - 412.3) <= SHELTER.step / 2 + 1e-9);
  assert.equal(grid.roofAt(10_000, 0), null, 'outside the grid nothing is known: open sky');
});

test('shelterGrid_aRoofFarBelowOrAboveTheRange_clamps', () => {
  const low = createShelterGrid(() => 100);
  low.aim(0, 400, 0);
  while (low.pending) low.step(4096);
  assert.equal(low.roofAt(0, 0), null, 'a roof far under the viewer shelters nothing up here');
  const high = createShelterGrid(() => 2000);
  high.aim(0, 400, 0);
  while (high.pending) high.step(4096);
  assert.ok(high.roofAt(0, 0) > 400 + 50, 'a roof far above still shelters');
});

test('shelterGrid_aim_snapsToCells_andOnlyMovesPastTheMargin', () => {
  const grid = createShelterGrid(() => null);
  grid.aim(0.7, 400, 0.2);
  while (grid.pending) grid.step(4096);
  const origin = { ...grid.origin };
  assert.equal(Math.abs(origin.x % SHELTER.cell), 0);
  grid.aim(3, 400, 1);
  assert.equal(grid.pending, false, 'a few metres on, the grid still covers the rain');
  grid.aim(SHELTER.margin + 2, 400, 0);
  assert.equal(grid.pending, true);
  while (grid.pending) grid.step(4096);
  assert.notDeepEqual({ ...grid.origin }, origin);
});

test('shelterGrid_refresh_rebuildsInPlace', () => {
  let roof = null;
  const grid = createShelterGrid(() => roof);
  grid.aim(0, 400, 0);
  while (grid.pending) grid.step(4096);
  roof = 410;
  grid.refresh();
  assert.equal(grid.pending, true);
  while (grid.pending) grid.step(4096);
  assert.ok(grid.roofAt(0, 0) > 409);
});

test('sprayRate_noneWhenSlow_growsWithSpeed_capped', () => {
  assert.equal(sprayRate(0), 0);
  assert.equal(sprayRate(4), 0);
  assert.ok(sprayRate(10) > 0);
  assert.ok(sprayRate(20) > sprayRate(10));
  assert.equal(sprayRate(80), sprayRate(200));
  assert.equal(sprayRate(-20), sprayRate(20), 'reversing fast sprays too');
});

test('sprayPool_emitsUpToItsSize_andReusesDeadSlots', () => {
  const pool = createSprayPool(4);
  for (let i = 0; i < 6; i++) pool.emit({ x: i, y: 0, z: 0, vx: 0, vy: 1, vz: 0, life: 1, size: 0.3 });
  assert.equal(pool.live, 4);
  pool.step(1.1);
  assert.equal(pool.live, 0);
  pool.emit({ x: 9, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 0.3 });
  assert.equal(pool.live, 1);
});

test('sprayPool_step_movesAgesAndSlowsTheParticles', () => {
  const pool = createSprayPool(2);
  pool.emit({ x: 0, y: 0.2, z: 0, vx: 4, vy: 1, vz: 0, life: 2, size: 0.3 });
  pool.step(0.5);
  const [p] = pool.particles.filter((one) => one.age < one.life);
  assert.ok(p.x > 0 && p.x < 2, 'it moved, slowed by the air');
  assert.ok(p.y > 0.2);
  assert.equal(p.age, 0.5);
  assert.ok(Math.abs(p.vx) < 4);
});

test('sprayPool_write_packsCentreAgeAndSizeForFourCorners_andHidesTheDead', () => {
  const pool = createSprayPool(2);
  pool.emit({ x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, life: 2, size: 0.5 });
  const centre = new Float32Array(2 * 4 * 3);
  const fade = new Float32Array(2 * 4 * 2);
  pool.write(centre, fade);
  assert.deepEqual([...centre.slice(0, 12)], [1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3]);
  assert.deepEqual([...fade.slice(0, 2)], [0, 0.5]);
  assert.equal(fade[8], 1, 'the dead slot is fully aged: drawn with no opacity');
});

test('sprayPool_clear_killsEveryParticle', () => {
  const pool = createSprayPool(3);
  pool.emit({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 5, size: 0.3 });
  pool.clear();
  assert.equal(pool.live, 0);
});

test('overcastPreset_horizonFadesWithTheSceneFog_onlyInTheRain', () => {
  assert.equal(overcastPreset(MIDDAY).horizonFog, 1);
  assert.equal(MIDDAY.horizonFog, undefined);
});

test('overcastPreset_cityGlow_onlyAtNight', () => {
  assert.equal(overcastPreset(MIDDAY).cityGlow, 0x000000);
  assert.ok(luminance(overcastPreset({ ...MIDDAY, nightFactor: 0.86 }).cityGlow) > 0);
});

test('tramFronts_oneNosePerTram_aheadOfItsFirstModule', () => {
  const modules = [
    { tram: 'a', x: 0, y: 400, z: 0, th: 0, length: 10 }, { tram: 'a', x: -10, y: 400, z: 0, th: 0, length: 10 },
    { tram: 'b', x: 50, y: 401, z: 50, th: Math.PI / 2, length: 8 }
  ];
  const fronts = tramFronts(modules);
  assert.equal(fronts.length, 2);
  assert.ok(fronts[0].x > 5 && Math.abs(fronts[0].z) < 1e-9 && fronts[0].y > 400);
  assert.ok(fronts[1].z > 54 && Math.abs(fronts[1].x - 50) < 1e-9);
  assert.deepEqual(tramFronts([]), []);
});

test('shelterGrid_aRoofAlsoCoversTheCellsBesideIt_butNotTwoCellsOn', () => {
  // a tube 4 m wide along z: the cell centres at x = -1 and x = 1 are inside
  const grid = createShelterGrid((x) => (Math.abs(x) < 2 ? 410 : null));
  grid.aim(0, 400, 0);
  while (grid.pending) grid.step(4096);
  assert.ok(grid.roofAt(1, 0) > 409);
  assert.ok(grid.roofAt(3, 0) > 409, 'the cell beside the tube is sheltered too: the tube edge runs through it');
  assert.equal(grid.roofAt(5, 0), null);
});
