// #1802: source guards on game.js -- an imported name must not collide with a top-level declaration (a collision
// kills the module and every browser test then times out at 240 s, see AGENT-NOTES), and the world build must be
// bracketed by its two markers exactly once, begin before end. Reads game.js the way tests/source.mjs does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const GAME = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const BUILD_BEGIN = '// #1802 world build: begin';
const BUILD_END = '// #1802 world build: end';

// every name a game.js import binds: `import { a, b as c }` binds a and c, `import * as d` binds d
function importedNames(source) {
  const names = new Set();
  for (const m of source.matchAll(/^import\s+([^;]+?)\s*from\s*['"][^'"]+['"]/gm)) {
    for (const part of m[1].split(',')) {
      const p = part.replace(/[{}]/g, '').trim();
      if (p) names.add(p.split(/\s+as\s+/).pop().trim());
    }
  }
  return names;
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0, start = 0;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { parts.push(text.slice(start, k)); start = k + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}

// index of the next character that ends a declarator's initializer (`,` or `;` at depth 0, outside strings), -1
function initializerEnd(text, k) {
  let depth = 0;
  while (k < text.length) {
    const c = text[k];
    if (c === '\'' || c === '"' || c === '`') {
      const quote = c;
      for (k++; k < text.length && text[k] !== quote; k++) if (text[k] === '\\') k++;
      k++;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (--depth < 0) return -1; }
    else if (depth === 0 && (c === ',' || c === ';')) return k;
    k++;
  }
  return -1;
}

function destructuredNames(pattern) {
  const names = [];
  for (const part of splitTopLevel(pattern.slice(1, -1))) {
    const p = part.trim().replace(/^\.\.\./, '');
    if (!p) continue;
    const m = p.match(/^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)$/);   // key: alias
    if (m) names.push(m[2]);
    else if (/^[A-Za-z_$][\w$]*$/.test(p)) names.push(p);
    else if (p.startsWith('{') || p.startsWith('[')) names.push(...destructuredNames(p));
  }
  return names;
}

// names declared at column 0: `function X(`, `async function X(`, and every declarator of a top-level
// `const a = …, X = …` list (initializers may span lines and hold strings, brackets and template literals)
function topLevelDeclaredNames(source) {
  const names = new Set();
  const lines = source.split('\n');
  const offsets = [];
  let at = 0;
  for (const line of lines) { offsets.push(at); at += line.length + 1; }
  for (let i = 0; i < lines.length; i++) {
    const fn = lines[i].match(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/);
    if (fn) { names.add(fn[1]); continue; }
    const kw = lines[i].match(/^(?:const|let|var)\s+/);
    if (!kw) continue;
    let pos = offsets[i] + kw[0].length;   // scan the source, not the line: lists span lines
    for (;;) {
      while (/\s/.test(source[pos])) pos++;
      const name = /^[A-Za-z_$][\w$]*/.exec(source.slice(pos));
      if (name) { names.add(name[0]); pos += name[0].length; }
      else if (source[pos] === '{' || source[pos] === '[') {
        let depth = 0, end = pos;
        for (; end < source.length; end++) {
          if (source[end] === '{' || source[end] === '[') depth++;
          else if (source[end] === '}' || source[end] === ']') if (--depth === 0) break;
        }
        for (const n of destructuredNames(source.slice(pos, end + 1))) names.add(n);
        pos = end + 1;
      } else break;   // not a declarator (a `for (const …` is never at column 0): next line
      pos = initializerEnd(source, pos);
      if (pos < 0 || source[pos] === ';') break;
      pos++;
    }
  }
  return names;
}

test('gameImports_doNotCollideWithATopLevelDeclaration', () => {
  const declared = topLevelDeclaredNames(GAME);
  const collisions = [...importedNames(GAME)].filter((name) => declared.has(name));
  assert.deepEqual(collisions, [], `game.js imports a name it also declares at the top level: ${collisions.join(', ')}`);
});

test('gameJs_bracketsTheWorldBuildWithBothMarkersOnceInOrder', () => {
  const beginCount = GAME.split(BUILD_BEGIN).length - 1;
  const endCount = GAME.split(BUILD_END).length - 1;
  assert.equal(beginCount, 1, BUILD_BEGIN);
  assert.equal(endCount, 1, BUILD_END);
  assert.ok(GAME.indexOf(BUILD_BEGIN) < GAME.indexOf(BUILD_END), 'the begin marker must come before the end marker');
});
