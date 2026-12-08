// #539: the altitude plate in the HUD. node --test tests/altitude-hud.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_SOURCE } from './source.mjs';

function divBlock(source, startTag) {
  const start = source.indexOf(startTag);
  if (start < 0) return null;
  const re = /<\/?div\b/g; re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(source))) {
    depth += m[0] === '</div' ? -1 : 1;
    if (depth === 0) return source.substring(start, re.lastIndex);
  }
  return null;
}

test('altitudeHud_PlateAndTouchLine_ExistInMarkup', () => {
  assert.match(PAGE_SOURCE, /id="altplate"/);
  assert.match(PAGE_SOURCE, /id="alt"/);
  assert.match(PAGE_SOURCE, /id="altline"/);
  assert.match(PAGE_SOURCE, /data-i18n="altitudeLabel"/);
  assert.match(PAGE_SOURCE, /from '\.\/altitude\.js'/);
});

test('altitudeHud_PlateNotInsideGear_SurvivesThe900pxRule', () => {
  const gear = divBlock(PAGE_SOURCE, '<div id="gear">');
  assert.ok(gear && gear.includes('id="gearplate"'), 'the #gear block was not found');
  assert.doesNotMatch(gear, /altplate/);   // #gear hides at 900px, the plate must not go with it
  const narrow = PAGE_SOURCE.split('\n').find((l) => l.includes('#gear{display:none}'));   // the whole 900px rule is one line
  assert.ok(narrow && narrow.includes('@media (max-width:900px)'), 'the 900px rule was not found');
  assert.doesNotMatch(narrow, /altplate/);
});
