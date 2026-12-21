// #1375: three.js is pinned in exactly one place — the importmap in index.html —
// (game.js since #631 holds the code, so the "nowhere else" checks read both files)
// and the Draco decoder path is derived from it with import.meta.resolve, so a
// bump touches one URL pair and one glossary line, nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAGE_SOURCE } from './source.mjs';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const GLOSSARY = readFileSync(new URL('../docs/05-glossary.md', import.meta.url), 'utf8');

test('the importmap pins three.js 0.187.0 (one version, jsDelivr, no range)', () => {
  const map = HTML.match(/<script type="importmap">(.+?)<\/script>/s);
  assert.ok(map, 'an importmap must be present');
  const pins = [...map[1].matchAll(/three@([\d.]+)/g)].map(m => m[1]);
  assert.equal(pins.length, 2, 'exactly two three@ URLs in the importmap (three + three/addons/)');
  assert.deepEqual(pins, ['0.187.0', '0.187.0']);
  assert.ok(!map[1].includes('@latest') && !map[1].includes('@>'), 'no range or @latest');
});

// #2200: the two modulepreload links repeat the importmap's three.module.js and its three.core.js; the next test keeps
// them on the importmap's version
test('three@ appears only in the importmap and its two modulepreload links, nowhere else in index.html or game.js', () => {
  const lines = PAGE_SOURCE.split('\n');
  const hits = lines.filter(l => l.includes('three@') && !l.startsWith('<link rel="modulepreload" href="https://cdn.jsdelivr.net/npm/three@'));
  // the importmap is one line; the Draco path now uses import.meta.resolve, so it must not appear here
  assert.equal(hits.length, 1, `expected only the importmap line to mention three@, found: ${hits.map(l => l.slice(0, 80))}`);
});

test('the modulepreload links are the importmap three.module.js and the three.core.js next to it', () => {
  const three = JSON.parse(HTML.match(/<script type="importmap">(.+?)<\/script>/s)[1]).imports.three;
  const hrefs = [...HTML.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, [three, three.replace(/three\.module\.js$/, 'three.core.js')]);
});

test('the Draco decoder path is derived from the importmap via import.meta.resolve', () => {
  assert.ok(
    PAGE_SOURCE.includes("setDecoderPath(import.meta.resolve('three/addons/libs/draco/gltf/'))"),
    "DRACOLoader.setDecoderPath must use import.meta.resolve('three/addons/libs/draco/gltf/')",
  );
  assert.ok(
    !PAGE_SOURCE.includes('setDRACOLoader(new DRACOLoader().setDecoderPath(\'https://'),
    'no hardcoded https Draco decoder URL may remain',
  );
});

test('the glossary names three.js 0.187.0', () => {
  assert.match(GLOSSARY, /three\.js 0\.187\.0/);
  assert.ok(!GLOSSARY.includes('three.js 0.170.0'), 'the old 0.170.0 mention must be gone');
});
