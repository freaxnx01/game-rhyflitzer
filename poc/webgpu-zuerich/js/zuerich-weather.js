// #2769: the pure half of the Zürich rain. What the overcast sky does to a time-of-day preset, how long and how slanted a
// streak is for a moving camera, where rain cannot fall (under a bridge deck, inside a tunnel) as a small grid around the
// viewer, and the pool of spray particles behind the wheels. No three.js and no DOM, so `node --test` can load it; the
// drawing lives in zuerich-rain.js, the road's rings in zuerich-materials.js.

const channels = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const fromChannels = (rgb) => rgb.reduce((hex, c) => (hex << 8) | Math.max(0, Math.min(255, Math.round(c))), 0);

/** `a` to `b` by `t` (0 ... 1), per 8-bit channel. */
export function mixHex(a, b, t) {
  const ca = channels(a);
  const cb = channels(b);
  return fromChannels(ca.map((c, i) => c + (cb[i] - c) * t));
}

/** The brightness of a hex colour, 0 ... 1 (Rec. 709 weights on the stored values). */
export function luminance(hex) {
  const [r, g, b] = channels(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// A rain cloud's grey leans a touch blue; `gain` darkens or lifts it against the colour it replaces.
const CLOUD_TINT = [0.95, 1.0, 1.06];
const cloudGrey = (hex, gain = 1) => fromChannels(CLOUD_TINT.map((tint) => luminance(hex) * 255 * tint * gain));

// The city's own light on the cloud base at night: sodium-warm, dim.
const CITY_GLOW = 0x3a2b20;

/**
 * The time-of-day preset `preset` under a closed rain sky, as a new object (the preset itself is never written, so
 * leaving the rain gives back exactly what was there): a dim, grey sun whose shadows nearly vanish, a grey sky dome
 * and ambient light, little warm bounce off the fronts, the cloud deck closed and the haze somewhat denser.
 */
export function overcastPreset(preset) {
  const horizon = cloudGrey(preset.skyHorizon, 0.8);
  return {
    ...preset,
    sunColor: mixHex(preset.sunColor, cloudGrey(preset.sunColor), 0.8),
    sunIntensity: preset.sunIntensity * 0.2,
    hemiSky: mixHex(preset.hemiSky, cloudGrey(preset.hemiSky), 0.85),
    hemiGround: mixHex(preset.hemiGround, cloudGrey(preset.hemiGround), 0.6),
    hemiIntensity: preset.hemiIntensity * 0.85,
    skyTop: mixHex(horizon, 0x000000, 0.15),
    skyHorizon: horizon,
    fogColor: mixHex(preset.fogColor, cloudGrey(preset.fogColor, 0.85), 0.85),
    fogDensity: preset.fogDensity * 2.4,
    horizonFog: 1,
    interiorGlow: Math.max(preset.interiorGlow, 0.55),
    canyonBounce: preset.canyonBounce * 0.35,
    turbidity: 14,
    rayleigh: preset.rayleigh * 0.4,
    mieCoefficient: 0.02,
    mieDirectionalG: 0.7,
    cloudCoverage: 0.96,
    cloudDensity: 0.9,
    skyExposure: preset.skyExposure * 0.55,
    nightSky: 0x10141d,
    cloudDeck: horizon,
    cityGlow: mixHex(0x000000, CITY_GLOW, preset.nightFactor)
  };
}

// The rain itself: drops fall at `fall` m/s and drift with a light wind; a streak is the path a drop makes across the
// picture during `shutter` seconds, seen from the moving camera.
export const RAIN = Object.freeze({
  fall: 9,
  wind: Object.freeze({ x: 1.4, z: 0.6 }),
  shutter: 0.04,
  minStreak: 0.3,
  maxStreak: 1.6,
  maxCameraSpeed: 45,
  fadeSeconds: 1.5
});

/** The drops' velocity in the world (m/s): down, with the wind. */
export function rainVelocity() {
  return { x: RAIN.wind.x, y: -RAIN.fall, z: RAIN.wind.z };
}

/**
 * The streak of one drop for a camera moving at `velocity` (m/s): the drop's path relative to the camera over the
 * shutter time, so the rain leans against the direction of travel and gets longer with speed. A camera that jumps
 * (a teleport) is capped, the streak's length kept between RAIN.minStreak and RAIN.maxStreak.
 */
export function rainStreak(velocity) {
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  const cap = speed > RAIN.maxCameraSpeed ? RAIN.maxCameraSpeed / speed : 1;
  const drop = rainVelocity();
  const rel = { x: drop.x - velocity.x * cap, y: drop.y - velocity.y * cap, z: drop.z - velocity.z * cap };
  const length = Math.hypot(rel.x, rel.y, rel.z) * RAIN.shutter;
  const wanted = Math.min(RAIN.maxStreak, Math.max(RAIN.minStreak, length));
  const scale = (wanted / length) * RAIN.shutter;
  return { x: rel.x * scale, y: rel.y * scale, z: rel.z * scale };
}

/** The rain's strength one frame on: towards `target` (0 or 1) over RAIN.fadeSeconds. */
export function stepAmount(amount, target, dt) {
  const step = dt / RAIN.fadeSeconds;
  return amount < target ? Math.min(target, amount + step) : Math.max(target, amount - step);
}

/** `value + delta`, wrapped into [0, size): the fall offset stays small however long it rains. */
export function wrapOffset(value, delta, size) {
  return (((value + delta) % size) + size) % size;
}

const TUBE_COVER = 2.5;   // m of hill over a tube's floor before it counts as a roof (less: the tube is an open cut there)

/**
 * The height under which no rain falls at (x, z), or null under the open sky. `lookups`: deckAt (the highest bridge
 * deck there or null), tubeFloorAt (a tunnel's floor or null) and heightAt (the terrain).
 */
export function roofAt(lookups, x, z) {
  const deck = lookups.deckAt(x, z);
  const floor = lookups.tubeFloorAt(x, z);
  const hill = floor === null ? null : lookups.heightAt(x, z);
  const tube = hill !== null && hill - floor >= TUBE_COVER ? hill : null;
  if (deck === null) return tube;
  return tube === null ? deck : Math.max(deck, tube);
}

// The shelter grid: `size` x `size` cells of `cell` metres around the viewer, one byte each -- 0 for the open sky,
// else the roof in `step` metres above `low` under the viewer's height.
export const SHELTER = Object.freeze({ size: 48, cell: 2, step: 0.5, low: -40, margin: 12, heightMargin: 20 });

const encodeRoof = (roof, base) => {
  if (roof === null) return 0;
  const steps = Math.round((roof - base - SHELTER.low) / SHELTER.step);
  if (steps < 0) return 0;
  return Math.min(255, steps + 1);
};
const decodeRoof = (byte, base) => (byte === 0 ? null : base + SHELTER.low + (byte - 1) * SHELTER.step);

// A roof also covers the cells around it: a cell is looked up at its centre only, and the edge of a tube or a deck runs
// through cells whose centre lies outside it. Open cells take the highest roof among their eight neighbours.
function spreadRoofs(from, to, size) {
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let roof = from[j * size + i];
      for (let dj = -1; dj <= 1 && roof === 0; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ni = i + di;
          const nj = j + dj;
          if (ni >= 0 && nj >= 0 && ni < size && nj < size) roof = Math.max(roof, from[nj * size + ni]);
        }
      }
      to[j * size + i] = roof;
    }
  }
}

/**
 * The roofs around the viewer as bytes for a texture: `aim(x, y, z)` asks for the grid to be centred there (it moves
 * only once the viewer left the middle by SHELTER.margin), `step(cells)` fills that many cells of the pass and answers
 * true in the call that completed it -- only then `data`, `origin` and `base` change, all at once, so a half-filled
 * grid is never drawn. `refresh()` fills it again where it is (new tiles bring new decks).
 */
export function createShelterGrid(roofOf) {
  const { size, cell } = SHELTER;
  const data = new Uint8Array(size * size);
  const back = new Uint8Array(size * size);
  const origin = { x: 0, z: 0 };
  let base = 0;
  let filled = false;
  let pass = null;   // { x, z, base, next } while a pass runs

  const begin = (x, z, y) => { pass = { x, z, base: y, next: 0 }; };
  const snap = (v) => Math.round(v / cell) * cell - (size * cell) / 2;

  return {
    data,
    origin,
    get base() { return base; },
    get pending() { return pass !== null; },
    aim(x, y, z) {
      if (pass) return;
      const centreX = origin.x + (size * cell) / 2;
      const centreZ = origin.z + (size * cell) / 2;
      const near = Math.abs(x - centreX) <= SHELTER.margin && Math.abs(z - centreZ) <= SHELTER.margin
        && Math.abs(y - base) <= SHELTER.heightMargin;
      if (filled && near) return;
      begin(snap(x), snap(z), Math.round(y));
    },
    refresh() {
      if (!pass && filled) begin(origin.x, origin.z, base);
    },
    step(cells) {
      if (!pass) return false;
      const end = Math.min(size * size, pass.next + cells);
      for (let k = pass.next; k < end; k++) {
        const x = pass.x + ((k % size) + 0.5) * cell;
        const z = pass.z + (Math.floor(k / size) + 0.5) * cell;
        back[k] = encodeRoof(roofOf(x, z), pass.base);
      }
      pass.next = end;
      if (end < size * size) return false;
      spreadRoofs(back, data, size);
      origin.x = pass.x;
      origin.z = pass.z;
      base = pass.base;
      filled = true;
      pass = null;
      return true;
    },
    roofAt(x, z) {
      const i = Math.floor((x - origin.x) / cell);
      const j = Math.floor((z - origin.z) / cell);
      if (!filled || i < 0 || j < 0 || i >= size || j >= size) return null;
      return decodeRoof(data[j * size + i], base);
    }
  };
}

/**
 * Where the drawn trams' noses are ({ x, y, z }, `lift` m over the rail): the first module of each tram, half its
 * length on along its heading. The rain glows there at night, as it does around a street lamp.
 */
export function tramFronts(modules, lift = 1.1) {
  const seen = new Set();
  const fronts = [];
  for (const module of modules) {
    if (seen.has(module.tram)) continue;
    seen.add(module.tram);
    const reach = module.length / 2 + 0.5;
    fronts.push({ x: module.x + Math.cos(module.th) * reach, y: module.y + lift, z: module.z + Math.sin(module.th) * reach });
  }
  return fronts;
}

// Spray: the mist the rear wheels throw up on a wet road, from SPRAY.minSpeed m/s on.
export const SPRAY = Object.freeze({ minSpeed: 5, fullSpeed: 20, rate: 70, drag: 2.5, gravity: 1.5 });

/** Particles a second for a car at `speed` m/s (either direction). */
export function sprayRate(speed) {
  const fast = Math.abs(speed) - SPRAY.minSpeed;
  if (fast <= 0) return 0;
  return Math.min(1, fast / (SPRAY.fullSpeed - SPRAY.minSpeed)) * SPRAY.rate;
}

/**
 * A fixed pool of `size` spray particles ({ x, y, z, vx, vy, vz, age, life, size }; dead once age >= life). `emit`
 * takes a dead slot or drops the particle, `step(dt)` moves and ages the live ones, `write(centre, fade)` packs
 * them for the mesh's four corners each (centre xyz; age / life and size), a dead slot fully aged.
 */
export function createSprayPool(size) {
  const particles = Array.from({ length: size }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 1, size: 0 }));
  const alive = (p) => p.age < p.life;
  let cursor = 0;
  return {
    particles,
    get live() { return particles.filter(alive).length; },
    emit(seed) {
      for (let tries = 0; tries < size; tries++) {
        const p = particles[(cursor + tries) % size];
        if (alive(p)) continue;
        Object.assign(p, seed, { age: 0 });
        cursor = (cursor + tries + 1) % size;
        return;
      }
    },
    step(dt) {
      const keep = Math.exp(-SPRAY.drag * dt);
      for (const p of particles) {
        if (!alive(p)) continue;
        p.vx *= keep;
        p.vy = p.vy * keep - SPRAY.gravity * dt * keep;
        p.vz *= keep;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.age += dt;
      }
    },
    write(centre, fade) {
      particles.forEach((p, i) => {
        for (let corner = 0; corner < 4; corner++) {
          const k = i * 4 + corner;
          centre[k * 3] = p.x;
          centre[k * 3 + 1] = p.y;
          centre[k * 3 + 2] = p.z;
          fade[k * 2] = alive(p) ? p.age / p.life : 1;
          fade[k * 2 + 1] = p.size;
        }
      });
    },
    clear() {
      for (const p of particles) p.age = p.life;
    }
  };
}
