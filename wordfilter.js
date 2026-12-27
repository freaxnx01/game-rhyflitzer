// #2129: the word filter behind the SisselnOS "Infotafel" app -- a child may write onto the Sisseln info boards,
// so blocklisted swear and insult stems (de, Swiss German, en) are masked as ***. Pure: no DOM, no three.js,
// so node --test can import it. Spec: docs/superpowers/specs/2026-12-22-info-board-computer-design.md

import { stripUnknown } from './infoboardemoji.js';   // #2753: an emoji outside the board's set is removed on Send

export const MAX_LINES = 3;    // the LED screen's own line budget
export const MAX_CHARS = 20;   // code points per line, as the app's inputs cap them

// Stems are matched against the normalised start of a word (the whole word or its beginning), never inside it, so
// short stems do not hit harmless words that merely contain them -- "Klasse" keeps its "ass" (the Scunthorpe
// problem). Umlauts, leetspeak and doubling are normalised away before matching, so write the stems plainly.
export const BLOCKLIST = [
  // German and Swiss German
  'arsch', 'arschloch', 'arschgesicht', 'hure', 'hurensohn', 'huso', 'huere', 'nutte', 'schlampe', 'fotze',
  'pimmel', 'wichser', 'wix', 'wixer', 'schwanz', 'fick', 'ficken', 'verfickt', 'scheisse', 'kack',
  'miststueck', 'miststück', 'saupack', 'trottel', 'depp', 'idiot', 'kretin', 'kanacke', 'krüppel', 'spast',
  'mongo', 'mongoloid', 'missgeburt', 'opfer', 'verdammt', 'porno', 'pissen', 'dödel', 'schwuchtel', 'muschi',
  'titten', 'xiech', 'siech', 'blödmann', 'vollpfosten',
  // English
  'ass', 'asshole', 'dickhead', 'bastard', 'bitch', 'bollocks', 'cocksucker', 'cunt', 'fuck', 'fucked', 'fucker',
  'fucking', 'motherfucker', 'moron', 'loser', 'retard', 'spastic', 'wanker', 'whore', 'slut', 'twat', 'prick',
  'shit', 'bullshit', 'jackass', 'dumbass', 'faggot', 'fag', 'nigger', 'nigga',
];

const SEPARATORS = new Set([' ', '.', '-', '_']);   // dropped between letters, and they end a word
const LEET = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };
const UMLAUTS = [   // two spellings of every umlaut word are checked, so "krüppel", "krueppel" and "kruppel" match
  { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss' },
  { 'ä': 'a', 'ö': 'o', 'ü': 'u', 'ß': 'ss' },
];
const ONES = [{ '1': 'i' }, { '1': 'l' }];   // leetspeak 1 is an i or an l -- both forms are checked

const isBoundary = (ch) => !/[a-z0-9äöüß]/i.test(ch);   // anything that is not a letter or a digit ends a word

/**
 * One normalised form of `text`: lower case, separators dropped, leetspeak and umlauts mapped, runs of a letter
 * collapsed to one. `first`/`last` give each normalised character's span in the original text (a stem's match is
 * replaced there), `start` flags the normalised characters that begin a word -- only those are matched.
 */
function form(text, umlaut, one) {
  const norm = [], first = [], last = [], start = [];
  for (let i = 0; i < text.length; i++) {
    if (SEPARATORS.has(text[i])) continue;
    const l = text[i].toLowerCase();
    const mapped = umlaut[l] ?? one[l] ?? LEET[l] ?? l;
    for (const ch of mapped) {
      if (norm.length && norm[norm.length - 1] === ch) { last[last.length - 1] = i; continue; }
      norm.push(ch); first.push(i); last.push(i);
      start.push(i === 0 || isBoundary(text[i - 1]));
    }
  }
  return { norm: norm.join(''), first, last, start };
}

// every stem in every normalised form, longest first: at a word start the longest match wins, so "Hurensohn" is
// masked as a whole and not left as "***nsohn"
const STEMS = [...new Set(BLOCKLIST.flatMap((w) => UMLAUTS.flatMap((u) => ONES.map((o) => form(w, u, o).norm))))]
  .sort((a, b) => b.length - a.length);

/**
 * `text` with every blocklisted word masked as ***. A stem matches at the start of a word only (never inside it),
 * after lower case, umlauts, leetspeak, separators between letters and repeated letters were normalised away.
 */
export function filterText(text) {
  const t = String(text ?? '');
  const spans = [];
  for (const u of UMLAUTS) for (const o of ONES) {
    const f = form(t, u, o);
    for (let j = 0; j < f.norm.length; j++) {
      if (!f.start[j]) continue;
      const stem = STEMS.find((s) => f.norm.startsWith(s, j));
      if (stem) spans.push([f.first[j], f.last[j + stem.length - 1] + 1]);
    }
  }
  return mask(t, spans);
}

// the matched spans, overlappings merged, replaced by ***
function mask(text, spans) {
  if (!spans.length) return text;
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [spans[0]];
  for (const [s, e] of spans.slice(1)) {
    const m = merged[merged.length - 1];
    if (s <= m[1]) m[1] = Math.max(m[1], e);
    else merged.push([s, e]);
  }
  let out = '', at = 0;
  for (const [s, e] of merged) { out += text.slice(at, s) + '***'; at = e; }
  return out + text.slice(at);
}

/**
 * What a child typed into the app, as the board shows it: every line trimmed and capped at MAX_CHARS code points
 * (an emoji at the cap is never cut in half), blocklisted words masked, unknown emoji removed, at most MAX_LINES
 * lines, trailing empty lines dropped -- an all-empty send reads as a reset.
 */
export function cleanLines(rawLines) {
  const lines = (Array.isArray(rawLines) ? rawLines : [])
    .map((l) => filterText(String(l ?? '')))
    .map((l) => stripUnknown(l).trim())
    .map((l) => Array.from(l).slice(0, MAX_CHARS).join('').trimEnd())
    .slice(0, MAX_LINES);
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines;
}
