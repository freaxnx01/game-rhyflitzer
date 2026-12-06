// #1375 Task 2: r187 changed `vColor` from `vec3` (USE_COLOR) / `vec4` (USE_COLOR_ALPHA) to
// always `vec4` (color_pars_fragment/vertex). The game's onBeforeCompile patches must use
// `vColor.rgb` / `vec4(color, 1.0)` so the GLSL types match. These tests pin the fix; they
// are static (the actual compile is checked by Playwright in tests/test_trees.py and
// tests/test_tyres.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAGE_SOURCE } from './source.mjs';

const HTML = PAGE_SOURCE;   // #631: the game code is in game.js
const TYRES = readFileSync(new URL('../tyres.js', import.meta.url), 'utf8');

test('seasonBillboardShader: the trunk/leaf mix swizzles vColor to vec3 (r187 vColor is vec4)', () => {
  // The patched fragment line: diffuseColor.rgb *= mix(vTrunkTint, vColor.rgb, step(...));
  assert.match(
    HTML,
    /diffuseColor\.rgb \*= mix\(vTrunkTint, vColor\.rgb, step\(diffuseColor\.r, diffuseColor\.g\)\)/,
    'mix must use vColor.rgb, not bare vColor (r187 made vColor a vec4)',
  );
  assert.doesNotMatch(
    HTML,
    /mix\(vTrunkTint, vColor,[\s\S]*?step/,
    'no bare-vec4 mix call may remain in the billboard patch',
  );
});

test('tyres buildTyreMaterial: vColor is assigned as vec4 and multiplied as vec3 (r187 vColor is vec4)', () => {
  // The patched vertex line assigns vColor = vec4(color, 1.0) and multiplies vColor.rgb.
  assert.match(
    TYRES,
    /vColor = vec4\(color, 1\.0\);/,
    'vColor must be assigned as vec4(color, 1.0) in r187 (vColor is vec4)',
  );
  assert.match(
    TYRES,
    /vColor\.rgb \*= mix\(vec3\(1\.0\), instanceColor\.[xyz]+, paint\)/,
    'the instanceColor mix must target vColor.rgb',
  );
  // No bare `vColor = color;` (vec4 = vec3 is a type error in r187)
  assert.doesNotMatch(TYRES, /vColor = color;/, 'no bare vColor = color assignment may remain');
  // No bare `vColor *=` (vec4 *= vec3 is a type error in r187)
  assert.doesNotMatch(TYRES, /vColor \*= mix\(vec3/, 'no bare vColor *= vec3 may remain');
});
