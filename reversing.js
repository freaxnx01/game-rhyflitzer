// reversing.js — the pure rules of the reversing lights and the reversing beeper (#2437).
// Reversing: the car drives backwards faster than REVERSING.from (the brake light's threshold) and no gas is given —
// a car that bounces back off a wall under full throttle is a bounce, not reversing; rolling backwards downhill counts.
// lampState (lights.js) turns LIGHTS.reversing into the `reverse` lamp state; the wire needs no new bit (all eight are
// taken), a remote car's reversing is derived from its sampled speed (forwardSpeed), its gas is not on the wire.
// Pure module: no DOM, no three.js, so node --test can import it. game.js keeps the glue.

// when the car counts as reversing: from = the speed threshold (m/s, the brake light's), inboard = how far a
// primitives car's lamps sit inboard of its rear blinker (m, sideways)
export const REVERSING = { from: 0.5, inboard: 0.24 };

export function isReversing(vf, gas = 0) { return !gas && vf < -REVERSING.from; }

// the lamps' place per model file (assets/<id>.glb), [x, y, z] in model metres, mirrored to ±z by the caller.
// The x values are measured: a ray from behind onto each model, at the rear blinker's height, 0.24 m inboard of it
// — right at the tail, not inside the body (the E-Type's tail is 0.15 m behind its blinker) and not floating.
// The tanker's sit at the back of its trailer, in its `trailer` node's metres, so they swing with it (#1122 shape).
// A vehicle drawn from primitives (the compact) has no entry: reverseLampSpot falls back to its rear blinker.
export const REVERSE_LAMPS = {
  beetle: [-1.73, 0.6, 0.36], blaze: [-3.79, 1.35, 0.96], boxer: [-2.04, 0.88, 0.54], bulldog: [-2.88, 0.7, 0.64],
  bus: [-5.98, 1.2, 0.92], coupe: [-2.16, 0.78, 0.34], delorean: [-2.15, 0.5, 0.56], duck: [-1.85, 0.62, 0.42],
  estate: [-2.26, 0.92, 0.42], etype: [-2.30, 0.5, 0.31], fizz: [-5.46, 0.75, 0.76], harvester: [-3.9, 2.8, 1.26],
  hatchback: [-2.11, 0.7, 0.5], hyper: [-2.15, 0.69, 0.51], knight: [-2.20, 0.75, 0.56], mclaren: [-1.94, 0.6, 0.56],
  mini: [-1.48, 0.53, 0.23], mixer: [-3.59, 0.52, 0.86], modelt: [-1.46, 0.78, 0.26], newbeetle: [-1.75, 0.72, 0.41],
  pony: [-2.42, 0.6, 0.44], rally: [-1.83, 0.86, 0.5], rumble: [-1.56, 0.77, 0.53], tanker: [-8.45, 0.6, 0.71],
  tourer: [-2.39, 0.61, 0.42], tumbler: [-2.23, 0.9, 0.46], wedge: [-1.99, 0.68, 0.46], wobbler: [-1.59, 0.55, 0.38],
};

// the lamp place of the built car: the model file's measured spot, or the rear blinker's place 0.24 m inboard
// when the model has no entry (id null = drawn from primitives). rearBlinker is [x, y, z] with z > 0.
export function reverseLampSpot(id, rearBlinker) {
  const spot = id && REVERSE_LAMPS[id];
  if (spot) return spot;
  return [rearBlinker[0], rearBlinker[1], rearBlinker[2] - REVERSING.inboard];
}

// the reversing beeper of the large vehicles: 1150 Hz square, 0.4 s on every 0.9 s, at about half a horn's level.
// A vehicle has one when its mass is 5 or more — exactly the bus, tanker, drinks truck, mixer, fire engine and
// harvester; the next heaviest, the Bulldog, has 3. tone is a playHorn preset (sound.js), so it follows mute and
// every sound hold like the horn does.
export const BEEPER = { minMass: 5, period: 0.9, tone: { notes: [1150], dur: 0.4, gain: 0.1, band: 1150, wave: 'square' } };

export function hasBeeper(def) { return (def?.mass ?? 0) >= BEEPER.minMass; }

// one beat of the beeper: t is the time (s) since the last beep, null while silent. The first beep comes at once,
// then one per period; the remainder over a period carries over, so the beat does not drift with the frame time.
// A beep is a one-shot (nothing to stop), so off needs no voice handling — it just goes quiet.
export function beeperStep(t, dt, on) {
  if (!on) return { t: null, beep: false };
  if (t === null) return { t: 0, beep: true };
  t += dt;
  if (t < BEEPER.period) return { t, beep: false };
  return { t: t - BEEPER.period, beep: true };
}