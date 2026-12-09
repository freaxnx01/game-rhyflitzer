// nitro.js — #657: the limited nitro tank. It empties while the boost runs and refills with time and per
// knocked-over prop; empty, it locks until a small re-arm level, so the boost does not flicker at zero.
// Pure: no DOM, no three.js, so node --test can import it. game.js wires it up.

export const NITRO = { drain: 0.25, refill: 0.04, rearm: 0.2, knockBonus: 0.2 };   // per second / per knock: a full tank is 4 s of boost, empty refills in 25 s, the boost returns at 0.2, one prop adds 0.2
export const LIMITED_MODES = ['trial', 'blitz', 'track'];   // the single-player modes the tank applies in (#515's track is listed before it is built)
export const NITRO_MODES = ['tank', 'endless'];              // the host's multiplayer choice
export const NITRO_STORE = 'mm.mpNitro';                    // the localStorage key that choice persists under

// nitroModeFrom(v) — 'tank' or 'endless'; anything else (absent, wrong type) is the default 'tank'
export const nitroModeFrom = (v) => (NITRO_MODES.includes(v) ? v : 'tank');

// nitroLimited(mode, mpNitro) — does the tank apply here? In multiplayer (mpNitro not null) the host's choice
// governs the whole session, whatever the mode; single player goes by the mode list.
export const nitroLimited = (mode, mpNitro = null) => (mpNitro !== null ? mpNitro === 'tank' : LIMITED_MODES.includes(mode));

export const fullTank = () => ({ level: 1, locked: false });

// stepTank(tank, held, dt) -> { tank, boost } — one fixed step: boosting drains, anything else refills. The tank
// is a value: a new one comes back, the input is never touched. Empty locks the boost until level >= rearm.
export function stepTank(tank, held, dt) {
  if (held && !tank.locked && tank.level > 0) {
    const level = Math.max(0, tank.level - NITRO.drain * dt);
    return { tank: { level, locked: level <= 0 }, boost: true };
  }
  const level = Math.min(1, tank.level + NITRO.refill * dt);
  return { tank: { level, locked: tank.locked && level < NITRO.rearm }, boost: false };
}

// addKnockBonus(tank, knocks) — knocks props the local car toppled since the last look top the tank up; the
// bonus also clears the lock, exactly like the time refill does.
export function addKnockBonus(tank, knocks) {
  const level = Math.min(1, tank.level + knocks * NITRO.knockBonus);
  return { level, locked: tank.locked && level < NITRO.rearm };
}

// knockDelta(prev, now) — how many props are newly knocked: a reset (now below prev) is never a bonus.
export function knockDelta(prev, now) { return Math.max(0, now - prev); }
