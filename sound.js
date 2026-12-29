// #14: engine, rotor and horn sound. The pure part (gear, rpm, mix, preset check) is unit-tested with `node --test`;
// the graph builders take any BaseAudioContext (AudioContext in the game, OfflineAudioContext in tests) and touch no DOM.

export const RPM_RATE = { up: 12000, down: 20000 };   // rpm per second the heard rpm may move: revs up fast, drops faster on a shift
export const ROTOR = { rate: 5.5, ratePerKmh: 0.012, gain: 1.2, cutoff: 260, hoverLoad: 0.45, ratePerLoad: 1.5, gainPerLoad: 0.5 };   // #10 helicopter: blade thump (Hz), lowpassed noise. #731: the thump follows the engine load (slop-newyork js/audio-sources.js): 0.45 = hover
// #1678 propeller: the Super Cub's flat-four drone (Hz) and the blade beat (Hz), both rising with the throttle
// #1867: while the nitro boost runs, the drone is louder (x boostGain) and higher (+ boostF0 Hz)
// #1889: like a real fixed-pitch prop, the climb moves the voice too -- labouring lower and louder uphill, winding up higher
// with a wind rush downhill. climbDead..climbFull (m/s) is the vertical-speed ramp, vyTau the smoothing of the speed itself.
export const PROP = { f0Idle: 70, f0PerThrottle: 40, beatIdle: 18, beatPerThrottle: 16, gainIdle: 0.05, gainPerThrottle: 0.07, cutoff: 900, wash: 0.02, boostGain: 1.6, boostF0: 12,
  climbDead: 0.5, climbFull: 8, climbPitch: 0.12, climbGain: 0.25, sinkPitch: 0.18, sinkWash: 0.06, washCut: 500, sinkWashCut: 1400, vyTau: 0.4 };
// #1946: the Venom's jet voice -- a turbine whine (two detuned oscillators through a band-pass), a roar (noise through a
// low-pass) and an afterburner rumble (noise low-passed hard). The whine and the roar follow the throttle with the
// spool-up lag, the rumble lights within rumbleSpool. The burner multiplies the roar's gain and opens its filter.
export const JET_SOUND = { whineIdle: 900, whinePerThrottle: 1500, whineGain: 0.015, whineGainPerThrottle: 0.03,
  roarCut: 350, roarCutPerThrottle: 1100, roarGain: 0.05, roarGainPerThrottle: 0.12, burnGain: 1.8, burnCut: 500,
  rumbleGain: 0.12, rumbleCut: 140, spool: 1.2, rumbleSpool: 0.15 };
// #462: the steam loco's whistle, two bright tones through playHorn
export const WHISTLE = { notes: [622, 740], dur: 1.4, gain: 0.2, band: 1600, wave: 'sawtooth' };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// gear index (0 = 1st) from the speed bands; the last band is open-ended
export function gearAt(kmh, gears) { let gi = 0; while (gi < gears.length - 2 && kmh > gears[gi + 1]) gi++; return gi; }
// the HUD's gear plate: N at a standstill, R while the car rolls backwards (forward speed vf in m/s), else the gear number
export function gearLabel(kmh, vf, gears) { if (kmh < 2) return 'N'; if (vf < 0) return 'R'; return String(gearAt(kmh, gears) + 1); }

// the rpm the engine heads for: tied to road speed in the current gear (the top gear runs up to engine.topKmh), free-revving in the air
export function targetRpm(input, gears, engine) {
  if (input.air) return input.gas ? engine.limitRpm * 0.92 : engine.idleRpm;
  const gi = gearAt(input.kmh, gears), hi = gi === gears.length - 2 ? engine.topKmh : gears[gi + 1];
  return clamp(engine.shiftRpm * input.kmh / hi, engine.idleRpm, engine.limitRpm);
}

// #1130: how hard the engine is working, 0..1 -- cruising on the flat sits at LOAD.cruise, pulling away or climbing goes to 1
export const LOAD = { cruise: 0.5, perAccel: 0.3, perClimb: 0.18, tau: 0.3 };   // perAccel: ~1.7 m/s^2 is flat out; perClimb: so is 3 m/s of climb
export function engineLoad(input, engine) {
  if (!input.gas) return 0;
  if (input.air) return 1;   // free-revving: the throttle is the whole story
  const cruise = engine.cruise ?? LOAD.cruise;
  return clamp(cruise + LOAD.perAccel * Math.max(0, input.accel ?? 0) + LOAD.perClimb * Math.max(0, input.climb ?? 0), 0, 1);
}

// #1130: the slow life of a running engine -- a bounded random walk on the rpm, pulled back to 0, about 1 Hz
export const DRIFT = { max: 0.015, kick: 8, pull: 1 };
function driftStep(drift, input, engine, dt, rng) {
  if (input.air || input.kmh <= 1) return 0;   // a standing or airborne engine holds its note
  const max = engine.drift ?? DRIFT.max;
  return clamp(drift + ((rng() * 2 - 1) * DRIFT.kick * max - drift * DRIFT.pull) * dt, -max, max);
}

// one audio tick: smoothed rpm, current gear, the remaining throttle-lift time after an upshift, the smoothed load and the drift
export function engineStep(s, input, sound, dt, rng = Math.random) {
  const gear = gearAt(input.kmh, sound.gears), up = gear > s.gear && !input.air;
  const target = targetRpm(input, sound.gears, sound.engine), rate = target > s.rpm ? RPM_RATE.up : RPM_RATE.down;
  const load = s.load ?? 0, toward = engineLoad(input, sound.engine) - load;
  return { rpm: s.rpm + clamp(target - s.rpm, -rate * dt, rate * dt), gear, shift: up ? sound.engine.shiftTime : Math.max(0, s.shift - dt),
    load: load + toward * (1 - Math.exp(-dt / LOAD.tau)), drift: driftStep(s.drift ?? 0, input, sound.engine, dt, rng) };
}

// #1130: the wind rushing past -- nothing below WIND.from, then roughly with speed^2 until it is at full at WIND.full.
// The reference is a road speed, not engine.topKmh: that is the top gear's shift speed (330 km/h for the compact), so
// measuring against it would leave every speed anyone actually drives at the very bottom of the curve, barely audible.
export const WIND = { from: 40, full: 200, gain: 0.18, band: 900, q: 0.4, gusts: [[0.11, 0.2], [0.29, 0.12]] };   // gusts: [Hz, depth], slow swells so the wind does not hiss evenly
// the tyre roll: a dull rumble that grows with the speed until it is at full at ROLL.full km/h
export const ROLL = { gain: 0.14, full: 100, band: 170, q: 0.5 };
function windLevel(kmh, engine) {
  if (kmh <= WIND.from) return 0;
  const floor = WIND.from * WIND.from;
  return (engine.wind ?? WIND.gain) * clamp((kmh * kmh - floor) / (WIND.full * WIND.full - floor), 0, 1);
}

// #1130: the combustion rasp -- band-limited noise at twice the firing rate, growing with load and rpm. `mix` is the
// preset's 0..1 share (engine.rough overrides it), `voice` how loud the band itself plays at full roughness: a narrow
// band passes little of the noise through, so it takes a gain above 1 to sit a dozen dB under the harmonics
export const ROUGH = { mix: 0.9, voice: 4, base: 0.25, perLoad: 0.55, perRev: 0.2 };

// what the synth plays for an engine state: firing frequency, load-dependent lowpass, level, road and wind noise, combustion rasp and nitro hiss
export function engineMix(s, input, engine) {
  const n = clamp((s.rpm - engine.idleRpm) / (engine.limitRpm - engine.idleRpm), 0, 1), load = clamp(s.load ?? 0, 0, 1), F = engine.filter, G = engine.gain;
  const drift = s.drift ?? 0;   // #1130: the same wander moves the pitch a little, the level twice as much and the tyre roll four times
  const cutoff = (F.idle + (F.open - F.idle) * n) * (F.offLoad + (1 - F.offLoad) * load) * (input.nitro ? 1.25 : 1);
  const level = (G.idle + G.rev * n + G.load * load) * (s.shift > 0 ? 1 - engine.shiftDip : 1) * (1 + drift * 2);
  const silent = input.fly || input.dead || input.off;   // #475 off: the driver got out and switched the engine off
  return { f0: s.rpm / 60 * engine.cylinders / 2 * (1 + drift), cutoff, q: F.q * (0.6 + 0.4 * load), gain: silent ? 0 : level, load,
    road: input.fly || input.air || input.off ? 0 : ROLL.gain * Math.min(1, input.kmh / ROLL.full) * (1 + drift * 4), hiss: input.nitro && !silent ? engine.nitroHiss : 0,
    wind: silent ? 0 : windLevel(input.kmh, engine),
    rough: silent ? 0 : (engine.rough ?? ROUGH.mix) * clamp(ROUGH.base + ROUGH.perLoad * load + ROUGH.perRev * n, 0, 1) };
}

// #709: the same mix heard from another vehicle `gain` far away (a Postauto across the field). The distance factor goes
// on the bands that hang straight off the master -- the tyre roll and #1130's wind; the nitro hiss is not another
// vehicle's sound at all. mix.rough is deliberately left alone: the rasp feeds the engine's own lowpass, behind
// out.gain, so `gain` already fades it there and scaling it here would fade it twice over.
export function distantMix(mix, gain) {
  return { ...mix, gain: mix.gain * gain, road: mix.road * gain, wind: mix.wind * gain, hiss: 0 };
}

export function rotorMix(input) {
  if (!input.fly || input.plane) return { rate: ROTOR.rate, gain: 0, cutoff: ROTOR.cutoff };   // #1678: the plane plays the prop voice, not the heli's thump
  const dl = (input.load ?? ROTOR.hoverLoad) - ROTOR.hoverLoad;
  return { rate: ROTOR.rate + ROTOR.ratePerKmh * input.kmh + ROTOR.ratePerLoad * dl, gain: ROTOR.gain * (1 + ROTOR.gainPerLoad * dl), cutoff: ROTOR.cutoff };
}

// #1678: what the prop voice plays for a plane state: droning f0 (Hz), the propeller beat (Hz) and the level, all rising with the throttle
export function propMix(input) {
  if (!input.plane || input.jet || input.dead) return { f0: PROP.f0Idle, beat: PROP.beatIdle, gain: 0, cutoff: PROP.cutoff, wash: PROP.wash, washCut: PROP.washCut };   // #1946: the Venom has no propeller
  const th = clamp(input.throttle ?? 0, 0, 1), boost = !!input.boost;   // #1867: the nitro boost on top of the throttle curve
  const v = climbVoice(input.planeVy ?? 0), sink = (v.wash - PROP.wash) / PROP.sinkWash;   // #1889: the climb bends the throttle curve, it does not replace it
  return { f0: (PROP.f0Idle + PROP.f0PerThrottle * th + (boost ? PROP.boostF0 : 0)) * v.pitch, beat: PROP.beatIdle + PROP.beatPerThrottle * th,
    gain: (PROP.gainIdle + PROP.gainPerThrottle * th) * (boost ? PROP.boostGain : 1) * v.gain, cutoff: PROP.cutoff,
    wash: v.wash, washCut: PROP.washCut + (PROP.sinkWashCut - PROP.washCut) * sink };
}

// #1946: what the jet voice plays for a plane state: the turbine's pitch and level, the roar's filter and level, and the
// afterburner rumble, which is there only while the burner runs
export function jetMix(input) {
  if (!input.jet || input.dead) return { whineF: JET_SOUND.whineIdle, whineGain: 0, roarCut: JET_SOUND.roarCut, roarGain: 0, rumbleGain: 0 };
  const th = clamp(input.throttle ?? 0, 0, 1), burn = !!input.boost;
  return {
    whineF: JET_SOUND.whineIdle + JET_SOUND.whinePerThrottle * th,
    whineGain: JET_SOUND.whineGain + JET_SOUND.whineGainPerThrottle * th,
    roarCut: JET_SOUND.roarCut + JET_SOUND.roarCutPerThrottle * th + (burn ? JET_SOUND.burnCut : 0),
    roarGain: (JET_SOUND.roarGain + JET_SOUND.roarGainPerThrottle * th) * (burn ? JET_SOUND.burnGain : 1),
    rumbleGain: burn ? JET_SOUND.rumbleGain : 0,
  };
}

// #1889: the heard vertical speed, eased toward the plane's own vy over PROP.vyTau so the tone does not jitter frame to frame
export function smoothVy(prev, vy, dt) {
  if (!(dt > 0)) return prev;
  return prev + (vy - prev) * (1 - Math.exp(-dt / PROP.vyTau));
}

// #1889: what the climb does to the prop voice -- a climb drops the pitch and lifts the level, a sink raises the pitch and opens the wash
export function climbVoice(vy) {
  const span = PROP.climbFull - PROP.climbDead;
  const climb = clamp((vy - PROP.climbDead) / span, 0, 1), sink = clamp((-vy - PROP.climbDead) / span, 0, 1);
  return { pitch: 1 - PROP.climbPitch * climb + PROP.sinkPitch * sink, gain: 1 + PROP.climbGain * climb, wash: PROP.wash + PROP.sinkWash * sink };
}

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
// throws an Error naming the first bad field of a vehicle's sound preset
export function checkSound(sound) {
  const bad = (what) => { throw new Error(`Vehicle sound preset: ${what}`); };
  if (!sound) bad('missing');
  const g = sound.gears;
  if (!Array.isArray(g) || g.length < 2 || g[0] !== 0 || g.some((v, i) => !num(v, 0, 1e4) || (i && v <= g[i - 1]))) bad('gears must start at 0 and rise strictly');
  const e = sound.engine;
  if (!e) bad('engine missing');
  if (!Number.isInteger(e.cylinders) || e.cylinders < 1 || e.cylinders > 16) bad('engine.cylinders must be 1-16');
  if (!num(e.idleRpm, 200, 3000) || !num(e.shiftRpm, e.idleRpm + 1, 2e4) || !num(e.limitRpm, e.shiftRpm, 2e4)) bad('engine rpm must be idleRpm < shiftRpm <= limitRpm');
  if (!num(e.topKmh, 1, 1000)) bad('engine.topKmh (shiftRpm speed in the top gear) must be 1-1000');
  if (!Array.isArray(e.harmonics) || !e.harmonics.length || e.harmonics.some(h => !num(h.mul, 0.1, 16) || !num(h.gain, 0, 2) || !num(h.detune, -100, 100))) bad('engine.harmonics needs { mul, gain, detune } entries');
  if (!e.filter || !num(e.filter.idle, 50, 2e4) || !num(e.filter.open, e.filter.idle, 2e4) || !num(e.filter.offLoad, 0.1, 1) || !num(e.filter.q, 0.1, 20)) bad('engine.filter needs idle <= open Hz, offLoad 0.1-1, q');
  if (!e.gain || !num(e.gain.idle, 0, 1) || !num(e.gain.rev, 0, 1) || !num(e.gain.load, 0, 1)) bad('engine.gain needs idle, rev, load in 0-1');
  if (!num(e.shiftTime, 0, 1) || !num(e.shiftDip, 0, 1) || !num(e.nitroHiss, 0, 1)) bad('engine.shiftTime, shiftDip, nitroHiss must be 0-1');
  // #1130: optional, defaults in LOAD / DRIFT / WIND / ROUGH -- an existing preset that leaves them out keeps sounding as it did
  for (const [field, hi] of [['cruise', 1], ['drift', 0.05], ['wind', 0.5], ['rough', 1]])
    if (e[field] !== undefined && !num(e[field], 0, hi)) bad(`engine.${field} must be 0-${hi}`);
  const h = sound.horn;
  if (!h || !Array.isArray(h.notes) || h.notes.length < 1 || h.notes.length > 4 || h.notes.some(f => !num(f, 100, 2000))) bad('horn.notes needs 1-4 frequencies in 100-2000 Hz');
  if (!num(h.dur, 0.2, 3) || !num(h.gain, 0.01, 0.6) || !num(h.band, 200, 8000) || !['square', 'sawtooth', 'triangle'].includes(h.wave)) bad('horn needs dur 0.2-3 s, gain 0.01-0.6, band 200-8000 Hz, wave square|sawtooth|triangle');
}

// ---------- graph builders (WebAudio, no DOM) ----------
export function noiseBuffer(ac, secs) { const b = ac.createBuffer(1, Math.round(ac.sampleRate * secs), ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }

export function buildEngine(ac, dest, engine) {
  const out = ac.createGain(); out.gain.value = 0; const filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.connect(out); out.connect(dest);
  const oscs = engine.harmonics.map(h => { const o = ac.createOscillator(), g = ac.createGain(); o.type = h.mul === 1 ? 'sawtooth' : 'triangle'; o.detune.value = h.detune; g.gain.value = h.gain; o.connect(g); g.connect(filter); o.start(); return { o, mul: h.mul }; });
  const noise = noiseBuffer(ac, 2), sources = oscs.map(h => h.o);
  const source = () => { const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; sources.push(s); s.start(); return s; };
  const band = (from, type, freq, q, to) => { const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ac.createGain(); g.gain.value = 0; from.connect(f); f.connect(g); g.connect(to); return { f, g }; };
  const low = source(), high = source();
  // #1130: the wind and the rasp hang off the two noise sources the tyre roll and the hiss already run, so a livelier engine
  // costs four nodes, not six (the wind's gusts add five more). Their bands barely overlap the band they share a source with, so the shared noise is inaudible as such.
  const gust = ac.createGain(); gust.gain.value = 1; gust.connect(dest);
  for (const [hz, depth] of WIND.gusts) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g); g.connect(gust.gain); o.start(); sources.push(o); }
  const road = band(low, 'bandpass', ROLL.band, ROLL.q, dest).g, wind = band(low, 'bandpass', WIND.band, WIND.q, gust).g;
  const hiss = band(high, 'bandpass', 2600, 0.9, dest).g, rough = band(high, 'bandpass', 400, 1.2, filter);
  return { oscs, filter, out, sources, road, hiss, wind, gust, rough: rough.g, roughBand: rough.f };
}

// a vehicle swap with another preset: silence and drop the old voices
export function stopEngine(n) { for (const s of n.sources) s.stop(); n.out.disconnect(); n.road.disconnect(); n.hiss.disconnect(); n.wind.disconnect(); n.gust.disconnect(); n.rough.disconnect(); }

export function applyEngine(n, mix, t) {
  for (const { o, mul } of n.oscs) o.frequency.setTargetAtTime(mix.f0 * mul, t, 0.03);
  n.filter.frequency.setTargetAtTime(mix.cutoff, t, 0.06); n.filter.Q.setTargetAtTime(mix.q, t, 0.06);
  n.out.gain.setTargetAtTime(mix.gain, t, 0.05); n.road.gain.setTargetAtTime(mix.road, t, 0.1); n.hiss.gain.setTargetAtTime(mix.hiss, t, 0.08);
  n.roughBand.frequency.setTargetAtTime(Math.max(40, mix.f0 * 2), t, 0.04); n.rough.gain.setTargetAtTime(mix.rough * ROUGH.voice, t, 0.06);   // #1130: the rasp rides on twice the firing rate
  n.wind.gain.setTargetAtTime(mix.wind, t, 0.15);
}

// #10 rotor: lowpassed noise, its level pulsed by a sine at the blade rate
export function buildRotor(ac, dest) {
  const s = ac.createBufferSource(); s.buffer = noiseBuffer(ac, 2); s.loop = true; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = ROTOR.cutoff;
  const pulse = ac.createGain(); pulse.gain.value = 0.5; const lfo = ac.createOscillator(), depth = ac.createGain(); lfo.frequency.value = ROTOR.rate; depth.gain.value = 0.5; lfo.connect(depth); depth.connect(pulse.gain);
  const out = ac.createGain(); out.gain.value = 0; s.connect(f); f.connect(pulse); pulse.connect(out); out.connect(dest); s.start(); lfo.start();
  return { lfo, f, out };
}

export function applyRotor(n, mix, t) { n.lfo.frequency.setTargetAtTime(mix.rate, t, 0.2); n.f.frequency.setTargetAtTime(mix.cutoff, t, 0.2); n.out.gain.setTargetAtTime(mix.gain, t, 0.3); }

// #1678 propeller voice: a sawtooth drone and a detuned octave through a lowpass, the level beaten by a sine at the blade rate, plus a little prop wash
export function buildProp(ac, dest) {
  const low = ac.createOscillator(), high = ac.createOscillator(); low.type = 'sawtooth'; high.type = 'triangle'; high.detune.value = 7;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = PROP.cutoff;
  const pulse = ac.createGain(); pulse.gain.value = 0.6; const lfo = ac.createOscillator(), depth = ac.createGain(); lfo.frequency.value = PROP.beatIdle; depth.gain.value = 0.4; lfo.connect(depth); depth.connect(pulse.gain);
  const wash = ac.createBufferSource(); wash.buffer = noiseBuffer(ac, 2); wash.loop = true; const wf = ac.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = PROP.washCut; const wg = ac.createGain(); wg.gain.value = PROP.wash; wash.connect(wf); wf.connect(wg);
  const out = ac.createGain(); out.gain.value = 0; low.connect(f); high.connect(f); f.connect(pulse); pulse.connect(out); wg.connect(out); out.connect(dest);
  low.start(); high.start(); lfo.start(); wash.start();
  return { low, high, lfo, f, out, wash: wg, washFilter: wf };
}

export function applyProp(n, mix, t) {
  n.low.frequency.setTargetAtTime(mix.f0, t, 0.25); n.high.frequency.setTargetAtTime(mix.f0 * 2, t, 0.25);
  n.lfo.frequency.setTargetAtTime(mix.beat, t, 0.25); n.f.frequency.setTargetAtTime(mix.cutoff, t, 0.2); n.out.gain.setTargetAtTime(mix.gain, t, 0.3);
  n.wash.gain.setTargetAtTime(mix.wash, t, 0.3); n.washFilter.frequency.setTargetAtTime(mix.washCut, t, 0.3);   // #1889: the wind rush of a dive
}

// #1946 jet voice: the whine as a sawtooth and a slightly detuned triangle through a narrow band-pass, the roar and the
// afterburner rumble each as their own looped noise through a low-pass. Three layers, each with its own gain into out.
export function buildJet(ac, dest) {
  const out = ac.createGain(); out.gain.value = 1; out.connect(dest);
  const noise = noiseBuffer(ac, 2);
  const layer = (filterType, cutoff) => {
    const source = ac.createBufferSource(); source.buffer = noise; source.loop = true;
    const filter = ac.createBiquadFilter(); filter.type = filterType; filter.frequency.value = cutoff;
    const gain = ac.createGain(); gain.gain.value = 0;
    source.connect(filter); filter.connect(gain); gain.connect(out); source.start();
    return { filter, gain };
  };
  const low = ac.createOscillator(), high = ac.createOscillator();
  low.type = 'sawtooth'; high.type = 'triangle'; high.detune.value = 9;
  const band = ac.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = JET_SOUND.whineIdle; band.Q.value = 2;
  const whine = ac.createGain(); whine.gain.value = 0;
  low.connect(band); high.connect(band); band.connect(whine); whine.connect(out);
  low.start(); high.start();
  const roar = layer('lowpass', JET_SOUND.roarCut), rumble = layer('lowpass', JET_SOUND.rumbleCut);
  return { low, high, band, whine, roarFilter: roar.filter, roar: roar.gain, rumble: rumble.gain, out };
}

export function applyJet(n, mix, t) {
  for (const osc of [n.low, n.high]) osc.frequency.setTargetAtTime(mix.whineF, t, JET_SOUND.spool);
  n.band.frequency.setTargetAtTime(mix.whineF, t, JET_SOUND.spool); n.whine.gain.setTargetAtTime(mix.whineGain, t, JET_SOUND.spool);
  n.roarFilter.frequency.setTargetAtTime(mix.roarCut, t, JET_SOUND.spool); n.roar.gain.setTargetAtTime(mix.roarGain, t, JET_SOUND.spool);
  n.rumble.gain.setTargetAtTime(mix.rumbleGain, t, JET_SOUND.rumbleSpool);   // the burner lights far faster than the turbine spools
}

// the horn: each note a detuned pair through one bandpass, held at full level for dur (no decay), short attack and release
export function playHorn(ac, dest, horn, when) {
  const band = ac.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = horn.band; band.Q.value = 0.7;
  const env = ac.createGain(), end = when + horn.dur; env.gain.setValueAtTime(0, when); env.gain.linearRampToValueAtTime(horn.gain, when + 0.015); env.gain.setValueAtTime(horn.gain, end - 0.06); env.gain.linearRampToValueAtTime(0, end);
  band.connect(env); env.connect(dest);
  for (const f of horn.notes) for (const cents of [-6, 6]) { const o = ac.createOscillator(); o.type = horn.wave; o.frequency.value = f; o.detune.value = cents; o.connect(band); o.start(when); o.stop(end + 0.02); }
  return end;
}

// a voice that holds a tone until stopped (the Rhy Blaze's siren, siren.js): two slightly detuned oscillators through a band-pass;
// to(freq, when) glides to the next tone, stop() fades it out. siren: { notes, gain, band, wave }
export function startSiren(ac, dest, siren) {
  const band = ac.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = siren.band; band.Q.value = 0.7;
  const env = ac.createGain(), t0 = ac.currentTime; env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(siren.gain, t0 + 0.05);
  band.connect(env); env.connect(dest);
  const oscs = [-5, 5].map(cents => { const o = ac.createOscillator(); o.type = siren.wave; o.frequency.value = siren.notes[0]; o.detune.value = cents; o.connect(band); o.start(t0); return o; });
  const voice = {
    freq: siren.notes[0],
    to(freq, when) { for (const o of oscs) o.frequency.setTargetAtTime(freq, when, 0.012); voice.freq = freq; },
    level(g) { env.gain.setTargetAtTime(siren.gain * Math.max(0, Math.min(1, g)), ac.currentTime, 0.05); },   // #1279: a remote siren's volume follows the distance falloff
    stop() { const t = ac.currentTime; env.gain.setTargetAtTime(0, t, 0.03); for (const o of oscs) o.stop(t + 0.25); },
  };
  return voice;
}

// a footstep: a soft low thud plus a short lowpassed scuff, pitch and level varied a little by r1, r2 in [0, 1)
export function stepVoice(r1, r2) { return { freq: 85 * (0.85 + 0.3 * r1), cutoff: 500 + 400 * r2, gain: 0.16 * (0.85 + 0.3 * r2) }; }
