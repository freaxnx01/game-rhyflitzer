// #1503: the German names of the GWR eras and categories for the debug panel, in one table each -- pure, no three.js, no DOM.
// The keys are the ones zuerich-facade-rules.js produces (ERAS, categoryOf).
export const ERA_NAMES = {
  pre1850: 'vor 1850',
  gruenderzeit: 'Gründerzeit',
  interwar: 'Zwischenkriegszeit',
  postwar: 'Nachkriegszeit',
  modern: 'nach 1990 / modern',
  unknown: 'unbekannt'
};

export const CATEGORY_NAMES = {
  residential: 'Wohnhaus',
  mixed: 'Wohn-/Geschäftshaus',
  public: 'öffentliches Gebäude',
  other: 'anderes',
  unknown: 'unbekannt'
};

/** `Baujahr 1924 · Zwischenkriegszeit · Wohn-/Geschäftshaus (GWR)`, or `Baujahr unbekannt (kein GWR)` without a match. */
export function gwrLine({ year, era, category }) {
  if (year === null && era === 'unknown') {
    return category === 'unknown' ? 'Baujahr unbekannt (kein GWR)' : `Baujahr unbekannt · ${CATEGORY_NAMES[category]} (GWR)`;
  }
  return `Baujahr ${year ?? 'unbekannt'} · ${ERA_NAMES[era]} · ${CATEGORY_NAMES[category]} (GWR)`;
}
