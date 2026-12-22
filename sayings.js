// #2139: sayings shown as a toast on take-off and departure. Pure: no DOM, no window, so node --test can import it.
// Adding a saying is one line in SAYINGS; a new occasion needs an entry in SAYING_RULES too and a say('<occasion>') call.

export const SAYINGS = {
  cubTakeoff: [
    { de: 'Nur Fliegen ist schöner.', en: 'Only flying is finer.' },
    { de: 'Guten Flug!', en: 'Have a good flight!' },
    { de: 'Immer eine Handbreit Luft unterm Fahrwerk!', en: "Always a hand's breadth of air under the wheels!" },
  ],
  cubLanding: [
    { de: 'Happy Landing!', en: 'Happy landings!' },
  ],
  venomTakeoff: [
    { de: 'Ich spür die Gier nach Geschwindigkeit in mir!', en: 'I feel the need … the need for speed!' },
    { de: 'Ab in die Gefahrenzone!', en: 'Highway to the danger zone!' },
  ],
  venomBurner: [
    { de: 'Sprich mit mir, Goose!', en: 'Talk to me, Goose!' },
  ],
  heliTakeoff: [
    { de: 'Rotor frei!', en: 'Rotor clear!' },
  ],
  locoDeparture: [
    { de: 'Einsteigen bitte, die Türen schliessen …', en: 'All aboard!' },
  ],
  water: [
    { de: 'Grüss mir die Fische!', en: 'Sleep with the fishes!' },
  ],
};

// coolS: the minimum gap between two sayings of one occasion. solo: not in a multiplayer session or a video-studio run.
// perFlight: at most once per flight -- from the stand or a touchdown to the next touchdown (game.js keeps the said set).
export const SAYING_RULES = {
  water: { coolS: 0, solo: false },
  cubLanding: { coolS: 0, solo: true },
  cubTakeoff: { coolS: 45, solo: true, perFlight: true },
  venomTakeoff: { coolS: 45, solo: true, perFlight: true },
  venomBurner: { coolS: 45, solo: true, perFlight: true },
  heliTakeoff: { coolS: 45, solo: true },
  locoDeparture: { coolS: 45, solo: true },
};

export function pickSaying(occasion, lang, rand, avoid) {
  const list = SAYINGS[occasion];
  if (!list) return null;
  let i = Math.min(list.length - 1, Math.floor(rand() * list.length));
  if (list.length > 1 && i === avoid) i = (i + 1) % list.length;
  return { index: i, text: lang === 'de' ? list[i].de : list[i].en };
}

export const sayingDue = (rules, lastAtMs, nowMs) => lastAtMs === null || nowMs - lastAtMs >= rules.coolS * 1000;

// a perFlight occasion already said in this flight stays quiet, whatever its cooldown says
export const sayingOpen = (occasion, rules, said) => !rules.perFlight || !said.has(occasion);
