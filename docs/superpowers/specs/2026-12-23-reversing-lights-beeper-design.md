# Reversing lights and a reversing beeper (#2437)

## Intent

Backing up should look and sound like backing up: white lamps at the tail of every vehicle, and "piep piep" from the
heavy ones. It is a small realism detail, for the player and for the others in a shared drive.

## Goals

- Every drivable road vehicle shows two white rear lamps while it drives backwards.
- The six large vehicles (bus, tanker, drinks truck, mixer, fire engine, harvester) also beep while they do.
- Players in a shared drive see the lamps of the other cars and hear the beeper of the large ones, quieter with distance.

## Non-goals

- No key, setting, HUD element or translated text. The Sound switch and volume apply as they do to the horn.
- No light cast on the road, no lamps on the loco, the aircraft or the scheduled Postautos (they never reverse).
- No change to the multiplayer wire format, the drive physics or the vehicle models.

## How it works today

- `lights.js` `lampState()` turns the light flags into lamp levels. `applyLamps()` in `game.js` applies them every frame.
- The blinkers are boxes in the persistent groups `BLINK.left/right`, refilled by `buildCar()` and shown or hidden.
- `stepCar()` resets `LIGHTS.braking` every step and sets it from the forward speed `vf` and the brake input.
- `SFX.hornAt(preset, gain)` plays a level tone and already respects mute and every sound hold.
- The pose record of a shared drive has one flags byte and all eight bits are used. A remote car's signed forward speed
  comes from `forwardSpeed(vx, vz, ry)` (`steering.js:24`), already used for its wheels.

## Design

**When.** The own vehicle is reversing when it is on the ground, moves backwards faster than 0.5 m/s, no gas is given, and
it is neither wrecked nor tipped over. 0.5 m/s is the brake light's threshold. The gas condition keeps a car that bounces
back off a wall under full throttle from flashing and beeping. Rolling backwards downhill counts, like the R on the gear
plate. A remote car uses the speed alone, because its gas is not on the wire.

**Lamps.** Two boxes, 0.08 x 0.10 x 0.18 m, warm white `0xfff8ec`, in one persistent group shown only while reversing.
Their places are a table in the new module `reversing.js`, one `[x, y, z]` per model file, mirrored to ±z. The x values
are measured: a ray from behind onto each `assets/*.glb`, 0.24 m inboard of the rear blinker. Without that the lamp would sit inside
the body on several cars (the E-Type's tail is 0.15 m behind its blinker) or float (0.2 m on the Rumble). A vehicle drawn
from primitives has no entry and uses its rear blinker's place, 0.24 m inboard. The tanker's lamps sit at the back of its
trailer and swing with it, like its nitro flames (#1122).

**Beeper.** 1150 Hz square tone, 0.4 s on and 0.5 s off, at gain 0.1 (the horns use about 0.2). The first beep comes at once. Each beep is a
one-shot, so nothing can keep sounding after a vehicle swap, a pause or getting out. A vehicle has one when its `mass` is 5
or more; that is exactly the six above (the next heaviest, the Bulldog, has 3).

**Shared drive.** Lamps and beeper of a remote car follow its sampled speed while it is visible. Loudness follows the
existing distance falloff.

## Approaches

1. **Persistent lamp group and one position table (chosen).** Same shape as the blinkers, no model edits, testable in Node.
2. A `reverseLamps` field in each vehicle module. Follows `blinkers`, but touches about 25 files for one number each.
3. A raycast at every build. Needs no table, but costs up to 13 ms per build and depends on the world pose.
4. Lamp materials in the `.glb` files. The best look, but every model would need re-exporting.

For the sound, a held voice like the siren was rejected: it needs explicit stopping on every exit path.

## Limits

- The Harvester's ray hits nothing at its blinker's height, so its lamps sit beside the blinkers.
- On the Model T the ray at 0.36 m from the centre hits a tyre, so its lamps sit further in, at 0.26 m, on the body.
- Final placement needs a look at rendered pictures. The numbers come from geometry, not from a picture.

## Left to the builder

Local names, and how the test hooks are laid out beyond the fields the plan names.
