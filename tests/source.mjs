// #631: the game's own text: the page plus the module it loads (inline in index.html until the split).
// Tests that grep the game read this, so a negative check still covers every line of game code.
import { readFileSync } from 'node:fs';
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
export const PAGE_SOURCE = `${read('index.html')}\n${read('game.js')}`;
