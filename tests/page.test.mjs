// #631: index.html stays markup + importmap + one module tag, so a second page (#1376) can load the same game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('page_moduleScripts_onlyGameJsAndNoInlineModule', () => {
  assert.deepEqual(html.match(/<script type="module"[^>]*>/g), ['<script type="module" src="./game.js">']);
  assert.match(html, /<script type="importmap">[^\n]*<\/script>\n<script type="module" src="\.\/game\.js"><\/script>/);
});
