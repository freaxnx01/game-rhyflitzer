// #1493: the Zürich PoC's one spot table: key code -> street key (as in the world's road names) -> display name.
// `hint` is the short form for the key bar. Pure: no three.js, no DOM.
export const SPOTS = [
  { code: 'Digit1', street: 'Limmatquai', name: 'Limmatquai', hint: 'Limmatquai' },
  { code: 'Digit2', street: 'Niederdorfstrasse', name: 'Niederdorfstrasse', hint: 'Niederdorf' },
  { code: 'Digit3', street: 'Bahnhofstrasse', name: 'Bahnhofstrasse', hint: 'Bahnhofstrasse' },
  { code: 'Digit4', street: 'Bahnhofplatz', name: 'Zürich HB', hint: 'HB' }
];

export const spotForCode = (code) => SPOTS.find((spot) => spot.code === code);
export const spotForStreet = (street) => SPOTS.find((spot) => spot.street === street);

/** The key bar's entries: [{ key: '1', text: 'Limmatquai' }, ...]. */
export const spotHints = () => SPOTS.map((spot) => ({ key: spot.code.replace('Digit', ''), text: spot.hint }));
