// #2787: the traffic switch: link parameter, remembered choice, defaults per profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trafficWanted, saveTraffic, trafficProfile, trafficCount, trafficParam, trafficStrings, TRAFFIC_COUNTS, TRAFFIC_STORE_KEY } from '../poc/webgpu-zuerich/js/zuerich-car-traffic-settings.js';
import { KINDS, PALETTE, pickKind } from '../poc/webgpu-zuerich/js/zuerich-car-kinds.js';

const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }; };

test('trafficWanted_nothingSaid_onForPeopleOffForScriptedBrowsers', () => {
  assert.equal(trafficWanted({}), true);
  assert.equal(trafficWanted({ webdriver: true }), false);
});

test('trafficWanted_linkParameterBeatsEverything', () => {
  const storage = memory();
  saveTraffic(storage, false);
  assert.equal(trafficWanted({ search: '?traffic=1', storage }), true);
  assert.equal(trafficWanted({ search: '?traffic=0', storage: memory() }), false);
  assert.equal(trafficWanted({ search: '?traffic=1', webdriver: true }), true);
  assert.equal(trafficParam('?traffic=maybe'), null);
});

test('saveTraffic_remembersTheChoiceUnderTheKey', () => {
  const storage = memory();
  saveTraffic(storage, false);
  assert.equal(storage.getItem(TRAFFIC_STORE_KEY), '0');
  assert.equal(trafficWanted({ storage }), false);
  saveTraffic(storage, true);
  assert.equal(trafficWanted({ storage }), true);
});

test('trafficProfile_phonesAndSmallMachines_getTheLightProfile', () => {
  assert.equal(trafficProfile({}), 'normal');
  assert.equal(trafficProfile({ coarsePointer: true }), 'light');
  assert.equal(trafficProfile({ cores: 4 }), 'light');
  assert.equal(trafficProfile({ search: '?light=1' }), 'light');
  assert.equal(trafficProfile({ search: '?light=0', coarsePointer: true }), 'normal');
});

test('trafficCount_lightHasFewerCars_linkParameterOverrides', () => {
  assert.ok(TRAFFIC_COUNTS.light < TRAFFIC_COUNTS.normal);
  assert.equal(trafficCount({ profile: 'light' }), TRAFFIC_COUNTS.light);
  assert.equal(trafficCount({ search: '?cars=12' }), 12);
  assert.equal(trafficCount({ search: '?cars=9999' }), 200);
});

test('trafficStrings_germanAndEnglish_bothHaveTheSameKeys', () => {
  assert.deepEqual(Object.keys(trafficStrings('de')).sort(), Object.keys(trafficStrings('en')).sort());
});

test('carKinds_europeanMix_mutedColoursNoUsTaxis', () => {
  const ids = KINDS.map((k) => k.id);
  for (const forbidden of ['taxi', 'police', 'cab', 'pickup']) assert.ok(!ids.includes(forbidden));
  assert.ok(ids.length >= 5);
  for (let u = 0; u < 1; u += 0.05) assert.ok(pickKind(u) >= 0 && pickKind(u) < KINDS.length);
  for (const { rgb: colour } of PALETTE) {
    const [r, g, b] = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 130, `muted: ${colour.toString(16)}`);
  }
});
