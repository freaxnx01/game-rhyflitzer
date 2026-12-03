// #1312: the editor's swisstopo SearchServer contract (place or postcode search). Pure functions, node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEARCH_MIN, SEARCH_LIMIT, searchUrl, parseSearch, stripLabel } from '../editor/api.js';

const row = (o) => ({ attrs: { label: '<b>Sisseln (AG)</b>', origin: 'gg25', x: 1266924.5, y: 2641072.5, ...o } });

test('searchUrl asks for locations in LV95, only Gemeinden, PLZ and places', () => {
  const u = new URL(searchUrl('  Sisseln ', 'de')), p = u.searchParams;
  assert.equal(u.origin + u.pathname, 'https://api3.geo.admin.ch/rest/services/api/SearchServer');
  assert.equal(p.get('searchText'), 'Sisseln'); assert.equal(p.get('type'), 'locations'); assert.equal(p.get('sr'), '2056');
  assert.equal(p.get('origins'), 'zipcode,gg25,gazetteer'); assert.equal(p.get('lang'), 'de'); assert.equal(p.get('limit'), '8');
  assert.equal(new URL(searchUrl('x', 'fr')).searchParams.get('lang'), 'en');
  assert.equal(SEARCH_MIN, 2); assert.equal(SEARCH_LIMIT, 8);
});

test('stripLabel drops tags and whitespace', () => assert.equal(stripLabel('<b>Basel\n</b> (BL)'), 'Basel (BL)'));

test('parseSearch maps y to E and x to N and strips the label', () =>
  assert.deepEqual(parseSearch({ results: [row()] }), [{ label: 'Sisseln (AG)', E: 2641072.5, N: 1266924.5, origin: 'gg25' }]));

test('parseSearch drops duplicates, out-of-range points, other origins, garbage', () => {
  const rows = [row(), row(), row({ label: 'Far', x: 2641072, y: 1266924 }), row({ label: 'P', origin: 'parcel' }), null, {}];
  assert.equal(parseSearch({ results: rows }).length, 1);
  for (const bad of [null, {}, { results: 'x' }, 'x']) assert.deepEqual(parseSearch(bad), [], JSON.stringify(bad));
});