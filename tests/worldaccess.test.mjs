// #1804: source guards on game.js for the world refactor (#1802) -- what the game may ask the world directly, and
// that the imports the move brings in do not collide with a name game.js already declares at its top level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const GAME = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const BEGIN = '// #1802 world build: begin';
const END = '// #1802 world build: end';

const IDENT = /^[A-Za-z_$][\w$]*/;

/* The Hochrhein world's own query names. Outside the build region the game asks WV instead, so a hit on one of these
   is a direct world query -- #1802. Not a member (`deps.terrainH`) and not an object key (`terrainH: …`), both of which
   are how the root modules take the query as a dependency. */
const DIRECT_QUERY = /(?<![.\w])(terrainH|groundH|surfaceGroundH|meshH|waterLevelAt|openWaterAt|onBridge|skyGroundH|lidGround|heliGround|roofedAt|ceilingH|roadTopH|roadSurfH|riverDist|nearestRoadPoint)\b(?!\s*:)/;
const DIRECT_WORLD = [DIRECT_QUERY, /grid(?:Query|Items)\(\s*(?:ROAD_GRID|OBB_GRID)/, /(?<![.\w])LEVELS\./, /(?<![.\w])TGRID\./];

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

const blanked = (text) => text.replace(/[^\n]/g, ' ');

/* The source with every comment blanked out, newlines and therefore line numbers kept. The guard matches names, and
   the names also appear in prose ("groundH's layers are not all built yet"); a comment is not an access. */
function withoutComments(source) {
  let out = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      out += blanked(source.slice(i, nl < 0 ? source.length : nl));
      if (nl < 0) break;
      i = nl - 1;
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i), stop = end < 0 ? source.length : end + 2;
      out += blanked(source.slice(i, stop));
      i = stop - 1;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const end = stringEnd(source, i);
      out += source.slice(i, end + 1);
      i = end;
      continue;
    }
    out += c;
  }
  return out;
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

test('withoutComments: prose goes, code stays, line numbers hold', () => {
  assert.equal(withoutComments('a = groundH(1);   // groundH is the ground').trimEnd(), 'a = groundH(1);');
  assert.equal(withoutComments('a = 1; /* meshH */ b = 2;'), `a = 1;${' '.repeat(13)}b = 2;`);
  assert.equal(withoutComments("const u = 'https://x/y'; // riverDist").trimEnd(), "const u = 'https://x/y';");
  assert.equal(withoutComments('/* LEVELS.\n   TGRID. */\nb = 2;'), `${' '.repeat(10)}\n${' '.repeat(12)}\nb = 2;`);
});

/* #1813, Review Focus 1: one world per page load, created before anything asks it a question. A second creation would
   be a second world, and a query above the creation is the TDZ error that stops the page at the loading screen. */
test('game.js: the world is created once, before the first query', () => {
  const code = withoutComments(GAME);
  assert.equal(code.split('createHochrheinWorld(').length - 1, 1, 'createHochrheinWorld is called once');
  const assigned = [...code.matchAll(/(?<![.\w])WV\s*=(?!=)/g)];
  assert.equal(assigned.length, 1, `WV is assigned ${assigned.length} times, it is the world of this page load`);
  const query = code.search(/(?<![.\w])(?:terrainH|groundH)\s*\(/);
  assert.ok(query >= 0, 'game.js asks the world for a height somewhere');
  assert.ok(assigned[0].index < query, `WV is assigned at ${assigned[0].index}, the first query is above it at ${query}`);
});

/* #1802, Review Focus 5: a feature PR that queries the world directly outside the build region is caught here, not in
   a browser test. The build region may use the Hochrhein's own functions -- it is the code that builds them. */
test('game systems outside the world build ask WV only', () => {
  const raw = GAME.split('\n'), code = withoutComments(GAME).split('\n');
  const begin = raw.findIndex((line) => line.includes(BEGIN)), end = raw.findIndex((line) => line.includes(END));
  const offenders = [];
  for (let i = 0; i < code.length; i++) {
    if (i >= begin && i <= end) continue;                      // the world build: these functions are its own
    if (raw[i].includes('window.__mm.')) continue;             // a debug hook, deliberately on the internals
    if (DIRECT_WORLD.some((pattern) => pattern.test(code[i]))) offenders.push(`${i + 1}: ${raw[i].trim()}`);
  }
  assert.deepEqual(offenders, [], `game.js queries the world directly instead of through WV:\n${offenders.join('\n')}`);
});
