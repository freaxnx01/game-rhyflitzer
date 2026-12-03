// flare.js — #1280: the multiplayer signal flare ("Leuchtrakete"). Pure module: no DOM, no three.js, so node --test
// imports it; index.html builds the sprite, the smoke cloud and the map ring from these numbers.
// A rocket rises from the car, a bright ball in the player's paint colour hangs and sinks, a grey trail stays behind.

export const FLARE = {
  cooldown: 10,    // s: the sender may fire again only after this long (a toast counts it down)
  hostGap: 9,      // s: the host's per-slot gate -- one second under the cooldown, so link jitter is not read as spam
  rise: 1.2,       // s the rocket climbs
  height: 80,      // m above the car the ball hangs
  hang: 5,         // s the ball burns at full glow
  fade: 1,         // s it fades out over
  sink: 3,         // m/s the burning ball sinks
  smoke: 24,       // puffs of the trail
  ping: 10,        // s the ring on the other players' map lives
  size: 6,         // m: the additive sprite's scale, so the ball reads from far away
};

const life = () => FLARE.rise + FLARE.hang + FLARE.fade;

// flareReady(lastAt, now) — seconds the sender still has to wait (0 = ready). lastAt/now in seconds, lastAt null = never fired.
export function flareReady(lastAt, now) {
  if (lastAt == null) return 0;
  return Math.max(0, FLARE.cooldown - (now - lastAt));
}

// flareAllowed(seen, slot, now) — the host's gate, modelled on pontoonAllowed: true (and records now, in ms) when this
// slot's last accepted flare is at least hostGap ago. `seen` is the caller's plain object; a refused flare is not recorded.
export function flareAllowed(seen, slot, now) {
  if (!Number.isFinite(now)) return false;
  if (now - (seen[slot] ?? -Infinity) < FLARE.hostGap * 1000) return false;
  seen[slot] = now;
  return true;
}

// flareAt(age) — where the ball is and how bright, or null once it is over. age in seconds since the launch.
export function flareAt(age) {
  if (!Number.isFinite(age) || age < 0 || age >= life()) return null;
  const alpha = Math.min(1, (life() - age) / FLARE.fade);
  if (age < FLARE.rise) {
    const u = age / FLARE.rise;
    return { phase: 'rise', dy: FLARE.height * (1 - (1 - u) * (1 - u)), glow: 0.3, alpha };
  }
  const dy = FLARE.height - FLARE.sink * (age - FLARE.rise);
  return { phase: age < FLARE.rise + FLARE.hang ? 'hang' : 'fade', dy, glow: 1, alpha };
}

// smokeAt(age, k) — puff k of the trail: it is born where the rocket was, then grows and fades. A puff the rocket has
// not reached yet is invisible (alpha 0), so the trail draws itself along the rise.
export function smokeAt(age, k) {
  const u = (k + 0.5) / FLARE.smoke;
  const born = FLARE.rise * u, old = age - born;
  return {
    dy: FLARE.height * u,
    size: Math.max(0, 1.5 + 2 * old),
    alpha: old < 0 ? 0 : Math.max(0, 0.6 * (1 - old / life())),
  };
}

// pingAt(age) — the expanding ring on the other players' map: radius in pixels, fading out, null once it is over.
export function pingAt(age) {
  if (!Number.isFinite(age) || age < 0 || age >= FLARE.ping) return null;
  return { r: 6 + 16 * (age / FLARE.ping), alpha: 1 - age / FLARE.ping };
}
