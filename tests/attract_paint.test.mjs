// #2252: the tour Mazda, E-Type and harvester always wear their factory paint, never the player's choice.
// Source-level checks only (game.js is not importable standalone) -- see the design doc for why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAINTS, DEFAULT_CHOICE } from '../carselect.js';

const GAME = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const ETYPE = readFileSync(new URL('../etype.js', import.meta.url), 'utf8');
const HARVESTER = readFileSync(new URL('../harvester.js', import.meta.url), 'utf8');
const COUPE = readFileSync(new URL('../coupe.js', import.meta.url), 'utf8');

test('attractPaint_FactoryPaint_IsNavy', () => {
  assert.equal(DEFAULT_CHOICE.paint, 'navy');
  const navy = PAINTS.find((p) => p.id === 'navy');
  assert.equal(navy?.hex, '#1b2d5e');
});

test('attractPaint_ETypeFactoryPaint_IsBrg', () => {
  const line = GAME.split('\n').find((l) => l.includes('ATTRACT_PAINTS') && l.includes('sportscar'));
  assert.ok(line, 'no ATTRACT_PAINTS line with a sportscar entry');
  assert.match(line, /sportscar:\s*VEHICLES\[ATTRACT_CARS\.sportscar\]\.defaultPaint/);
  assert.match(ETYPE, /defaultPaint:\s*'brg'/);
  assert.ok(PAINTS.some((p) => p.id === 'brg'));
});

test('attractPaint_HarvesterFactoryPaint_IsMeadow', () => {
  const line = GAME.split('\n').find((l) => l.includes('ATTRACT_PAINTS') && l.includes('harvester'));
  assert.ok(line, 'no ATTRACT_PAINTS line with a harvester entry');
  assert.match(line, /harvester:\s*VEHICLES\[ATTRACT_CARS\.harvester\]\.defaultPaint/);
  assert.match(HARVESTER, /defaultPaint:\s*'meadow'/);
  assert.ok(PAINTS.some((p) => p.id === 'meadow'));
  assert.match(GAME, /ATTRACT_CARS\s*=\s*\{[^}]*harvester:\s*'harvester'/);
});

test('buildTourCar_MazdaScene_RepaintsItsOwnCopies', () => {
  assert.match(GAME, /\bATTRACT_PAINTS\b/);
  const paintTourClone = GAME.match(/function paintTourClone\([^)]*\)\s*\{[\s\S]*?\n\}/);
  assert.ok(paintTourClone, 'no paintTourClone function found');
  assert.match(paintTourClone[0], /paintMaterial\(/);
  assert.match(paintTourClone[0], /\.clone\(\)/);
  assert.match(GAME, /buildTourVehicles[\s\S]*?ATTRACT_PAINTS\[/);
});

test('freeAttractVehicles_TourOwnMaterials_LeaveTheEnvList', () => {
  const freeAttractVehicles = GAME.match(/function freeAttractVehicles\(\)\s*\{[\s\S]*?\n\}/);
  assert.ok(freeAttractVehicles, 'no freeAttractVehicles function found');
  assert.match(freeAttractVehicles[0], /tourOwn/);
  assert.match(freeAttractVehicles[0], /CAR_ENV_MATS/);
  const disposePostautoMesh = GAME.match(/function disposePostautoMesh\([^)]*\)\s*\{[\s\S]*?\n\}/);
  assert.ok(disposePostautoMesh, 'no disposePostautoMesh function found');
  assert.match(disposePostautoMesh[0], /tourOwn[\s\S]*?map\?\.dispose/);
});

// #2318 (A8): the tour tanker's drawbar trailer rides the player's trailer rig, so its trailer_wheel_* nodes roll too --
// standing wheels would show from the side-on camera. yawRate 0 on the straight track: the trailer stays in line.
test('buildTourCar_TrailerVehicle_RigsAndSwingsTheTourTrailer', () => {
  const build = GAME.match(/function buildTourCar[\s\S]*?\nfunction /);
  assert.ok(build, 'no buildTourCar function found');
  assert.match(build[0], /g\.userData\.trailer = rigTrailer\(root, VEHICLES\[id\]\)/);
  const draw = GAME.match(/function drawAttractScene[\s\S]*?\nfunction /);
  assert.ok(draw, 'no drawAttractScene function found');
  assert.match(draw[0], /swingTrailer\(v\.node\.userData\.trailer/);
  assert.match(GAME, /trailerWheel: ATTRACT\.vehicles\[0\]\?\.node\.userData\.trailer/, 'the attract hook reads the tour trailer wheel, as locoWheel does for the loco');
});

// #2318: the tanker scene maps to the tanker model (wantTourModels then fetches assets/tanker.glb), and it keeps its
// fixed livery -- no ATTRACT_PAINTS entry, so paintTourClone leaves the clone's own materials alone.
test('attractCars_TankerScene_MapsToTheTankerModel_KeepsTheFixedLivery', () => {
  const line = GAME.split('\n').find((l) => l.includes('ATTRACT_CARS') && l.includes('tanker'));
  assert.ok(line, 'no ATTRACT_CARS line with a tanker entry');
  assert.match(line, /tanker:\s*'tanker'/);
  const paints = GAME.split('\n').find((l) => l.includes('ATTRACT_PAINTS'));
  assert.ok(paints, 'no ATTRACT_PAINTS line');
  assert.ok(!paints.includes('tanker'), 'the tanker has a fixed livery, no ATTRACT_PAINTS entry');
});

// #2393: the drift scene drives the Rhy Coupé in its factory orange -- the signal paint, never the player's choice.
test('attractCars_CoupeDriftScene_MapsToTheCoupeModelInFactoryOrange', () => {
  const line = GAME.split('\n').find((l) => l.includes('ATTRACT_CARS') && l.includes('coupe'));
  assert.ok(line, 'no ATTRACT_CARS line with a coupe entry');
  assert.match(line, /coupe:\s*'coupe'/);
  const paints = GAME.split('\n').find((l) => l.includes('ATTRACT_PAINTS'));
  assert.ok(paints, 'no ATTRACT_PAINTS line');
  assert.match(paints, /coupe:\s*VEHICLES\[ATTRACT_CARS\.coupe\]\.defaultPaint/);
  assert.match(COUPE, /defaultPaint:\s*'signal'/);
  const signal = PAINTS.find((p) => p.id === 'signal');
  assert.equal(signal?.hex, '#ff7a1a');
});
