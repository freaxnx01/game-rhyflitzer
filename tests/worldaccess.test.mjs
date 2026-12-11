// #1804: source guards on game.js for the world refactor (#1802) -- what the game may ask the world directly, and
// that the imports the move brings in do not collide with a name game.js already declares at its top level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const GAME = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const BEGIN = '// #1802 world build: begin';
const END = '// #1802 world build: end';

const IDENT = /^[A-Za-z_$][\w$]*/;

// the names an `import { a, b as c } from '…'` statement binds (`c`, not `b`)
function importedNames(source) {
  const names = new Set();
  for (const m of source.matchAll(/^import\s+(?:[\w$*]+\s*,\s*)?\{([^}]*)\}\s*from/gm)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) names.add(name);
    }
  }
  return names;
}

// the index of the closing quote of the string that starts at `i`
function stringEnd(source, i) {
  const quote = source[i];
  for (i++; i < source.length; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === quote) return i;
  }
  return source.length - 1;
}

// the index of the bracket that closes the one at `i`
function balancedEnd(source, i) {
  const open = source[i], close = { '(': ')', '[': ']', '{': '}' }[open];
  let depth = 0;
  for (; i < source.length; i++) {
    if (source[i] === open) depth++;
    else if (source[i] === close && --depth === 0) return i;
  }
  return source.length - 1;
}

// the names a binding pattern binds: `{ decks: DECK_TWINS, ground: DECK_BESIDE }` binds the two capitals, `[a, b]` both
function patternNames(pattern) {
  return [...pattern.matchAll(/([A-Za-z_$][\w$]*)\s*(?=[,}\]])/g)].map((m) => m[1]);
}

/* Every name the declarator list that starts at `i` binds: the first declarator and each one after a comma at the
   statement's own depth, so a one-line `const a = f(1, 2), b = 3;` reports both a and b. Strings and comments are
   skipped so a comma or a quote inside one does not end a declarator. */
function declaratorNames(source, i) {
  const names = [];
  let depth = 0, next = true;
  for (; i < source.length; i++) {
    const c = source[i];
    if (next && /\s/.test(c)) continue;
    if (next) {
      next = false;
      const id = IDENT.exec(source.slice(i, i + 64));
      if (id) { names.push(id[0]); i += id[0].length - 1; continue; }
      if (c === '{' || c === '[') { const end = balancedEnd(source, i); names.push(...patternNames(source.slice(i, end + 1))); i = end; continue; }
    }
    if (c === '/' && source[i + 1] === '/') { const nl = source.indexOf('\n', i); if (nl < 0) break; i = nl; continue; }
    if (c === '/' && source[i + 1] === '*') { const end = source.indexOf('*/', i); if (end < 0) break; i = end + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { i = stringEnd(source, i); continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; continue; }
    if (c === ')' || c === ']' || c === '}') { depth--; continue; }
    if (depth === 0 && c === ',') { next = true; continue; }
    if (depth !== 0 || c !== ';') continue;
    const chained = /^;\s*(?:const|let|var)\s+/.exec(source.slice(i, i + 24));   // `let A = 1; const B = 2;` on one line
    if (!chained) break;
    i += chained[0].length - 1;
    next = true;
  }
  return names;
}

// every name game.js declares at column 0 -- a function, a const/let/var declarator, a destructured binding
function topLevelNames(source) {
  const names = new Set();
  for (const m of source.matchAll(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of source.matchAll(/^(?:const|let|var)\s+/gm)) for (const n of declaratorNames(source, m.index + m[0].length)) names.add(n);
  return names;
}

test('declaratorNames: the whole comma list, past commas inside the initialisers', () => {
  const read = (line) => declaratorNames(line, /^(?:const|let|var)\s+/.exec(line)[0].length);
  assert.deepEqual(read('const a = f(1, 2), b = [3, 4], c = 5;'), ['a', 'b', 'c']);
  assert.deepEqual(read("const a = 'x, y', b = 2;   // and, more"), ['a', 'b']);
  assert.deepEqual(read('let a = 1; const b = 2;'), ['a', 'b']);
  assert.deepEqual(read('const { decks: A, ground: B } = f(), c = 1;'), ['A', 'B', 'c']);
  assert.deepEqual(read('const a = (x, y) => x + y;'), ['a']);
  assert.deepEqual(read('const RE = /^[A-Z]{3}-\\d{4}$/;'), ['RE']);
});

test('game.js: no import binds a name game.js also declares at its top level', () => {
  const declared = topLevelNames(GAME);
  const clashes = [...importedNames(GAME)].filter((name) => declared.has(name));
  assert.deepEqual(clashes, [], `imported and declared in game.js (the module would not load): ${clashes.join(', ')}`);
});

test('game.js: the world build region is marked once, begin before end', () => {
  const begins = GAME.split(BEGIN).length - 1, ends = GAME.split(END).length - 1;
  assert.equal(begins, 1, `${BEGIN} appears ${begins} times`);
  assert.equal(ends, 1, `${END} appears ${ends} times`);
  assert.ok(GAME.indexOf(BEGIN) < GAME.indexOf(END), 'the begin marker comes first');
});
