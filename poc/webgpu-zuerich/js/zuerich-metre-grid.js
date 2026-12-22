const GRID_KEY = 'KeyK';
const GRID_PERIODS = [1, 10];

const STRINGS = {
  de: {
    hint: 'Raster',
    label: 'Raster 1 m / 10 m (K)',
    on: 'Raster an',
    off: 'Raster aus',
  },
  en: {
    hint: 'Grid',
    label: 'Grid 1 m / 10 m (K)',
    on: 'Grid on',
    off: 'Grid off',
  },
};

function isGridKey(event) {
  return event.code === GRID_KEY && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
}

function gridStrings(lang) {
  return lang === 'de' ? STRINGS.de : STRINGS.en;
}

export { GRID_KEY, GRID_PERIODS, isGridKey, gridStrings };
