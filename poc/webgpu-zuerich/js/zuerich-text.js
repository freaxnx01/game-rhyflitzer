// #1569: text folding shared by the jump directory and the district filter. Pure.

/** Lower case, umlauts as ae/oe/ue ('ae') or as the bare vowel ('plain'), ß as ss, other accents dropped. */
export function foldText(text, mode = 'ae') {
  let s = String(text ?? '').toLowerCase().replace(/ß/g, 'ss');
  if (mode === 'ae') s = s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export const wordsOf = (folded) => folded.split(/[^a-z0-9]+/).filter(Boolean);

/** Word lists of a text in both foldings: [ae, plain]. */
export const keysOf = (text) => ['ae', 'plain'].map((mode) => wordsOf(foldText(text, mode)));
