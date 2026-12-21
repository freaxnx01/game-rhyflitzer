// earlyfetch.js (#2200): the world's data files are all requested at once, before the map stage starts. game.js used to
// ask for them one after the other -- the world file in the map stage, the terrain and the bakes only once the world
// file was parsed -- so each waited for the one before it. game.js takes each response with earlyFetch(url); a file it
// was not handed is a plain fetch, so a list that guessed wrong costs only the bytes, never the world.
// Pure: no DOM, no three.js (node --test imports it).

// the bundled Hochrhein files; regions.js names the same two (a node test keeps them equal)
export const HOCHRHEIN_FILES = Object.freeze({ world: './data/world_hochrhein.json', terrain: './data/terrain_hochrhein.mmh' });
export const bakeUrl = (profile, part) => `./data/bake_hochrhein_${part === 'fields' || part === 'fine' || part === 'ground' ? 'light' : profile}_${part}.bin`;

// the files the coming load will ask for, as far as the query tells: none for a generated world (?world=) or another
// region, no bakes under ?nobake=1
export function earlyUrls({ search, profile }) {
  const q = new URLSearchParams(search);
  if (q.get('world')) return [];
  const region = (q.get('region') || 'hochrhein').toLowerCase();
  if (region !== 'hochrhein') return [];
  const files = [HOCHRHEIN_FILES.world, HOCHRHEIN_FILES.terrain];
  if (q.get('nobake') === '1') return files;
  const bakes = profile === 'light' ? ['terrain', 'fields', ...(q.get('groundbake') === '0' ? [] : ['ground']), 'fine', 'roads'] : ['terrain', 'roads'];
  return [...files, ...bakes.map((part) => bakeUrl(profile, part))];
}

const EARLY = new Map();

// the world file is parsed first (the map stage), the rest a stage later: on a line that cannot carry them all at once,
// it goes first where the server honours the priority hint
export function startEarly(urls, fetchFn = (u, o) => fetch(u, o)) {
  for (const [i, url] of urls.entries()) {
    const got = fetchFn(url, i === 0 ? undefined : { priority: 'low' });
    got.catch(() => {});   // handled here, so an offline start logs no stray rejection; the taker still sees it reject
    EARLY.set(url, got);
  }
}

// a response started early is handed out once; anything else (or a second ask) is a fresh fetch
export function earlyFetch(url, fetchFn = (u) => fetch(u)) {
  const got = EARLY.get(url);
  if (!got) return fetchFn(url);
  EARLY.delete(url);
  return got;
}

// the responses nobody took (an uploaded terrain from IndexedDB): their bodies are dropped
export function dropEarly() {
  for (const got of EARLY.values()) got.then((r) => r.body?.cancel()).catch(() => {});
  EARLY.clear();
}
