// about.js (#509): the About dialog's links and keyboard rules. Pure: no DOM, so node --test imports it.

export const ABOUT_LINKS = Object.freeze({
  midtown: 'https://en.wikipedia.org/wiki/Midtown_Madness',   // the article only: its screenshot is not free, never copy it
  nfz: 'https://www.nfz.ch/mit-dem-rhyflitzer-wird-das-fricktal-zur-spielwelt',   // the NFZ article of 19.11.2026
  nfzFuture: 'https://www.nfz.ch/keine-seilbahn-ber-den-rhein',   // #582: „Keine Seilbahn über den Rhein", 18.06.2026 -- the Sisslerfeld transport plan
  youtube: 'https://www.youtube.com/@freax-games',
  osm: 'https://www.openstreetmap.org/copyright',
  otd: 'https://opentransportdata.swiss/',   // #500: Postauto timetable (terms 5.1: cite as source)
  swisstopo: 'https://www.swisstopo.admin.ch/',
  lgl: 'https://www.lgl-bw.de/Produkte/Open-Data/',   // #1161: DGM1 terrain of the German bank
  gwr: 'https://www.housing-stat.ch/',   // #530: building ages
  mapillary: 'https://www.mapillary.com/app/?pKey=201062741860926',   // #1368: farm facade tile, CC BY-SA 4.0
  hist: 'https://map.geo.admin.ch/',   // #530: the 1952 houses, traced from the SWISSIMAGE HIST 1946 aerial and the Siegfriedkarte
  alti: 'https://www.swisstopo.admin.ch/en/height-model-swissalti3d',   // #1723
  surface: 'https://www.swisstopo.admin.ch/en/height-model-swisssurface3d',   // #1723
  tlm: 'https://www.swisstopo.admin.ch/en/landscape-model-swisstlm3d',   // #1723
  buildings: 'https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta',   // #1723
  boundaries: 'https://www.swisstopo.admin.ch/en/landscape-model-swissboundaries3d',   // #1723
  pixelkarte: 'https://www.swisstopo.admin.ch/en/national-map-swissmapraster',   // #1723
  swissimage: 'https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10',   // #1338: the aerial photo on the ground and the roof colours of a generated world
  geofabrik: 'https://download.geofabrik.de/europe/switzerland.html',   // #1723
  srf3: 'https://www.srf.ch/radio-srf-3',   // #1723
  argovia: 'https://www.argovia.ch/',   // #1723
  agis: 'https://geodienste.ch/services/lwb_nutzungsflaechen',   // #506: the Aargau farm parcels
  copernicus: 'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM',   // #593: the horizon backdrop
  plattform: 'https://www.plattform-sisslerfeld.com/',
  privacy: 'https://github.com/freaxnx01/game-rhyflitzer#datenschutz--privacy',   // #538
  threejs: 'https://threejs.org/',
  crashcat: 'https://github.com/isaac-mason/crashcat',
  leaflet: 'https://leafletjs.com/',
  altcha: 'https://altcha.org/',
  fonts: 'https://fonts.google.com/',
  aiInstructions: 'https://github.com/freaxnx01/ai-instructions',
  agentWorkflow: 'https://github.com/freaxnx01/agent-workflow',
  source: 'https://github.com/freaxnx01/game-rhyflitzer',
  glossary: 'https://github.com/freaxnx01/game-rhyflitzer/blob/main/docs/12-project-glossary.md',
});

const PASS = new Set(['Tab', 'Enter', 'NumpadEnter', 'Space']);
const TAB_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

// #564: the tabs under the fixed dedication; ids match #abouttab-<id> / #aboutpanel-<id> in index.html. #695: 'loading' = the loading screen's lines, to read in peace
// #1723: 'sources' = the geodata sources by country, after 'credits'
export const ABOUT_TABS = Object.freeze(['people', 'game', 'credits', 'sources', 'built', 'loading']);

// the tab a navigation key leads to from `current` (arrows wrap, Home/End jump), null for any other key
export function aboutTabIndex(code, current) {
  const n = ABOUT_TABS.length;
  if (code === 'ArrowRight') return (current + 1) % n;
  if (code === 'ArrowLeft') return (current - 1 + n) % n;
  if (code === 'Home') return 0;
  if (code === 'End') return n - 1;
  return null;
}

// like worldsKeyAction (startscreen.js): the dialog owns the keyboard while it is open
export function aboutKeyAction(e) {
  if (e.code === 'Escape') return 'back';
  if (TAB_KEYS.has(e.code)) return 'tab';
  return PASS.has(e.code) ? 'pass' : 'ignore';
}

// #853: the contact address per language, in parts: only JS joins them, so the shipped HTML holds no address for crawlers
const CONTACT = Object.freeze({ de: ['kontakt', 'rhyflitzer.ch'], en: ['hello', 'freax.games'] });

export function contactAddress(lang) {
  const [user, host] = CONTACT[lang] ?? CONTACT.en;
  return [user, host].join('@');
}

export function contactHref(lang) {
  return ['mailto', contactAddress(lang)].join(':');
}

// where Back leads: in a run the dialog sits over the paused game, otherwise over the start screen
export const aboutReturn = (inRun) => (inRun ? 'pause' : 'start');