// #631: index.html stays markup + importmap + one module tag, so a second page (#1376) can load the same game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('page_moduleScripts_onlyGameJsAndNoInlineModule', () => {
  assert.deepEqual(html.match(/<script type="module"[^>]*>/g), ['<script type="module" src="./game.js">']);
});
// a module request (script or modulepreload) before the importmap would void the map: 'three' would not resolve
test('page_importmap_comesBeforeEveryModuleRequest', () => {
  const map = html.indexOf('<script type="importmap">');
  assert.ok(map > 0);
  for (const tag of ['<script type="module"', '<link rel="modulepreload"']) assert.ok(html.indexOf(tag) > map, `${tag} before the importmap`);
});
