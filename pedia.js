// pedia.js — #2448: the in-game encyclopedia's entries, their numbers and the HUD figure's marks. Pure (no
// DOM, no three.js), so `node --test tests/pedia.test.mjs` runs it. Every flight, nitro and gauge number is
// read from the code's own configs here, never typed into a string; speeds become km/h rounded up to the
// next 5, which is what the boarding toasts show. game.js renders the entries and draws the figure with the
// game's own drawJetHud.
import { PLANE } from './plane.js';
import { JET } from './jet.js';
import { PLANE_NITRO } from './planenitro.js';
import { NITRO } from './nitro.js';
import { GAUGE } from './cubshape.js';
import { JET_GAUGE } from './jetcockpit.js';
import { hudLayout } from './hudtape.js';
import { modeTextKey } from './startscreen.js';

// m/s to km/h, rounded up to the next 5 (the epsilon keeps an exact multiple from jumping to the next one)
export const kmh5 = (ms) => Math.ceil(ms * 3.6 / 5 - 1e-9) * 5;

const speeds = (k) => [kmh5(PLANE[k]), kmh5(JET[k])];
// num formats the one value with a decimal; every other argument is a whole number
const FLY = [
  { id: 'venomhud', title: 'pediaHudTitle', fig: true, paras: () => [['pediaHud1'], ['pediaHud2']] },
  { id: 'takeoff', title: 'pediaTakeoffTitle', paras: () => [['pediaTakeoff1', ...speeds('vRotate')], ['pediaTakeoff2'], ['pediaTakeoff3', PLANE.crashSink, JET.crashSink], ['pediaTakeoff4']] },
  { id: 'stunts', title: 'pediaStuntsTitle', paras: (num) => [['pediaStunts1', num(PLANE.loopHoldS), ...speeds('vLoop')], ['pediaStunts2', ...speeds('vRoll')], ['pediaStunts3'], ['pediaStunts4']] },
  { id: 'stall', title: 'pediaStallTitle', paras: () => [['pediaStall1', ...speeds('vStall')], ['pediaStall2']] },
  { id: 'gauges', title: 'pediaGaugesTitle', paras: () => [['pediaGauges1'], ['pediaGauges2', GAUGE.vMax, JET_GAUGE.vMax], ['pediaGauges3', GAUGE.altPerTurn], ['pediaGauges4'], ['pediaGauges5']] },
  { id: 'boost', title: 'pediaBoostTitle', paras: () => [['pediaBoost1', Math.round((PLANE_NITRO.thrustMul - 1) * 100)], ['pediaBoost2', Math.round(1 / NITRO.drain), Math.round(1 / NITRO.refill)], ['pediaBoost3', Math.round(NITRO.knockBonus * 100), Math.round(NITRO.rearm * 100)]] },
];

// the modes in the start screen's button order; each gets one paragraph: its existing intro text
const MODE_ORDER = ['cruise', 'trial', 'blitz', 'hunt', 'view', 'tutorial', 'era', 'future', 'delivery'];
// mode -> the string key of its name, as the start screen's button shows it
const MODE_TITLES = { cruise: 'cruise', trial: 'trial', blitz: 'blitz', hunt: 'hunt', view: 'view', tutorial: 'tutorial', era: 'era1952', future: 'future', delivery: 'startDelivery' };
const modePara = (mode, regionStrings) => (mode === 'delivery' ? 'deliveryIntro' : modeTextKey(mode, regionStrings));

// the entry list: the flying entries first, then one per mode this world offers
export function pediaEntries({ offered, regionStrings, num }) {
  const entries = FLY.map(e => ({ id: e.id, cat: 'fly', title: e.title, fig: !!e.fig, paras: e.paras(num) }));
  for (const mode of MODE_ORDER) {
    if (!offered(mode)) continue;
    entries.push({ id: mode, cat: 'modes', title: MODE_TITLES[mode], fig: false, paras: [[modePara(mode, regionStrings)]] });
  }
  return entries;
}

// where the dialog opens: the flown aircraft's own entry, else the one read last, else the first
export function pediaStart({ kind, last, ids }) {
  if (kind === 'venom' || kind === 'hunter' || kind === 'mirage') return 'venomhud';   // #2691, #2695: the Hunter and the Mirage read the Venom's HUD entry
  if (kind === 'cub') return 'takeoff';
  return ids.includes(last) ? last : ids[0];
}

// the HUD figure: the band hudLayout keeps its parts in (fractions of the height), and the sample values it is drawn with
export const HUD_FIG = Object.freeze({ size: 480, top: 0.23, bottom: 0.68 });
export const HUD_SAMPLE = Object.freeze({ on: true, speed: 432, alt: 780, agl: 390, hdg: 75, vs: 4, g: 1.4, thr: 80 });

// the eight explained parts, in mark order; term and text are string keys
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const HUD_MARKS = Object.freeze(['speed', 'alt', 'radar', 'heading', 'symbol', 'g', 'vs', 'thr'].map((id, i) => ({
  n: i + 1, id, term: `pediaMark${cap(id)}`, text: `pediaMark${cap(id)}Text`,
})));

// a badge centre beside its part, as percent of the visible band (hudLayout fractions of a 1×1 screen)
export function markPos(id) {
  const L = hudLayout(1, 1);
  const mid = (r) => r.y + r.h / 2;
  const spot = {
    speed: () => ({ x: L.speed.x - 0.025, y: L.speed.y + 0.3 * L.speed.h }),
    alt: () => ({ x: L.alt.x + L.alt.w + 0.025, y: L.alt.y + 0.3 * L.alt.h }),
    radar: () => ({ x: L.alt.x + L.alt.w + 0.025, y: L.alt.y + 0.65 * L.alt.h }),
    heading: () => ({ x: L.heading.x - 0.025, y: mid(L.heading) }),
    symbol: () => ({ x: L.symbol.x + L.symbol.w + 0.03, y: mid(L.symbol) }),
    g: () => ({ x: L.g.x - 0.025, y: mid(L.g) }),
    vs: () => ({ x: L.vs.x + L.vs.w + 0.025, y: mid(L.vs) }),
    thr: () => ({ x: L.thr.x + L.thr.w + 0.025, y: mid(L.thr) }),
  }[id];
  const { x, y } = spot();
  return { left: x * 100, top: (y - HUD_FIG.top) / (HUD_FIG.bottom - HUD_FIG.top) * 100 };
}
