// #2753: the pixel emoji set of the Sisseln info boards -- 16 hand-drawn 9x9 one-bit sprites (`#` lit, `.` dark),
// chosen for the village and the game. Drawn as LED dots, never fillText: the boards letter with the webfont
// "Barlow Condensed", which has no emoji glyphs, so the OS emoji font would decide the look (spec
// docs/superpowers/specs/2026-12-27-sisseln-board-emoji-art-scroll-design.md). Pure: no DOM, no three.js.

export const EMOJI = [
  { id: 'heart', chars: ['❤'], rows: [
    '.##...##.', '#########', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....', '.........',
  ] },
  { id: 'smile', chars: ['😀'], rows: [
    '.........', '.#######.', '##.....##', '#..#.#..#', '#.......#', '#.......#', '#.#...#.#', '#.#####.#', '.#######.',
  ] },
  { id: 'wink', chars: ['😉'], rows: [
    '.........', '.#######.', '##.....##', '#..#.##.#', '#.......#', '#.......#', '#.#...#.#', '#.#####.#', '.#######.',
  ] },
  { id: 'star', chars: ['⭐'], rows: [
    '....#....', '...###...', '..#####..', '#########', '.#######.', '..#####..', '..##.##..', '.##...##.', '.........',
  ] },
  { id: 'sun', chars: ['☀'], rows: [
    '....#....', '.#.#.#.#.', '..#####..', '.#######.', '.#######.', '.#######.', '..#####..', '.#.#.#.#.', '....#....',
  ] },
  { id: 'flower', chars: ['🌸'], rows: [
    '....#....', '...###...', '..#.#.#..', '.##...##.', '#...#...#', '.##...##.', '..#.#.#..', '...###...', '....#....',
  ] },
  { id: 'tree', chars: ['🌲'], rows: [
    '....#....', '...###...', '...###...', '..#####..', '..#####..', '.#######.', '.#######.', '....#....', '....#....',
  ] },
  { id: 'car', chars: ['🚗'], rows: [
    '.........', '.........', '..#####..', '.#######.', '#########', '#########', '.##...##.', '.##...##.', '.........',
  ] },
  { id: 'train', chars: ['🚆'], rows: [
    '.........', '.#######.', '.##...##.', '.#######.', '#########', '#########', '.##...##.', '.##...##.', '.........',
  ] },
  { id: 'fish', chars: ['🐟'], rows: [
    '.........', '..#####..', '.#.####..', '#######.#', '#########', '#######.#', '.######..', '..#####..', '.........',
  ] },
  { id: 'ball', chars: ['⚽'], rows: [
    '.........', '..#####..', '.#######.', '.##...##.', '.##...##.', '.##...##.', '.#######.', '..#####..', '.........',
  ] },
  { id: 'thumbsup', chars: ['👍'], rows: [
    '...##....', '...##....', '...##....', '.#######.', '.#######.', '.#######.', '.#######.', '.#######.', '.........',
  ] },
  { id: 'rocket', chars: ['🚀'], rows: [
    '....#....', '...###...', '...###...', '...###...', '..#####..', '.#######.', '.#######.', '...###...', '....#....',
  ] },
  { id: 'cat', chars: ['🐱'], rows: [
    '.#.....#.', '##.....##', '#########', '##.###.##', '#########', '####.####', '##.###.##', '.#######.', '.........',
  ] },
  { id: 'snowflake', chars: ['❄'], rows: [
    '....#....', '....#....', '.#.#.#.#.', '..#.#.#..', '#########', '..#.#.#..', '.#.#.#.#.', '....#....', '....#....',
  ] },
  { id: 'musicnote', chars: ['🎵'], rows: [
    '...###...', '....##...', '....#....', '....#....', '....#....', '....#....', '..###....', '.#####...', '..###....',
  ] },
];

const BY_CHAR = new Map(EMOJI.flatMap((e) => e.chars.map((ch) => [ch, e.id])));

export const spriteFor = (id) => EMOJI.find((e) => e.id === id)?.rows ?? null;

// from here up a character is a symbol or a pictograph: outside the set it is dropped, not rendered as tofu
const PICTO_FROM = 0x2190;
const FE0F = '\uFE0F';    // variation selector: ❤ with or without it is the same heart

/**
 * One line of board text as segments: `{ text }` runs of plain letters and `{ emoji: id }` sprites. The variation
 * selector is skipped, an emoji outside the set is dropped (the text around it joins up again), all else is kept.
 */
export function parseLine(text) {
  const chars = Array.from(String(text ?? ''));
  const segments = [];
  let buf = '';
  for (const ch of chars) {
    if (ch === FE0F) continue;
    const emoji = BY_CHAR.get(ch);
    if (emoji) { if (buf) { segments.push({ text: buf }); buf = ''; } segments.push({ emoji }); continue; }
    if (ch.codePointAt(0) > PICTO_FROM) continue;
    buf += ch;
  }
  if (buf) segments.push({ text: buf });
  return segments;
}

// #2753: Senden removes an emoji outside the set, so nothing unknown reaches the boards or the inputs. The set's
// own emoji (with its variation selector) passes through untouched.
export function stripUnknown(text) {
  let out = '', prevKnown = false;
  for (const ch of Array.from(String(text ?? ''))) {
    if (ch === FE0F) { if (prevKnown) out += ch; continue; }
    if (BY_CHAR.has(ch)) { out += ch; prevKnown = true; continue; }
    prevKnown = false;
    if (ch.codePointAt(0) > PICTO_FROM) continue;
    out += ch;
  }
  return out;
}
