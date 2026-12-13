# The Venom retracts its gear in flight (#1994, phase 3 of #1946)

> **Scope cut 2026-12-13:** the first version of this spec also took the display Venom off its mount while the jet
> flies. The user dropped that part ("Abheben vom Sockel muss nicht unbedingt sein"). What is left is the gear: it
> retracts in the air and comes down again for landing. The display Venom on its mount is unchanged.

## Goal

Today, the flying Venom twin (boarded with E by the display Venom J-1648 at Flugplatz Schupfart) keeps its gear down
for the whole flight. Phase 3 makes the **gear retract** in the air and come down again for landing.

## How it works today

- `buildVenomJet()` (venommesh.js:300-321) builds the flying twin from `airframe(cfg)` + `decals(cfg)` only, lazily on
  the first boarding (game.js:8931). The gear is section 6 of `airframe()` (venommesh.js:110-118), merged into the body.
- `buildVenom()` (venommesh.js:263-273) builds the display Venom from `airframe(cfg)` and `displayParts(cfg)` into one
  vertex-coloured mesh, plus a decal mesh: two children, two draw calls (tests/test_venom.py:45 asserts
  `drawCalls == 2`).
- `showCockpit(group, on)` (planemesh.js:234-238) sets `visible` on every mesh in `userData.aroundEye`, so anything else
  that hides a twin mesh must not use that same `visible` flag.
- The world fingerprint (tests/test_world_fingerprint.py) digests every scene mesh's position attribute by label path
  (game.js:6347-6357, worldprobe.js:69). The display Venom is in the real world, so changing its vertices or vertex
  order changes the baselines.

## Design

### 1. The gear becomes its own part list; the display Venom stays byte-identical

The gear moves out of `airframe()` into its own `gearParts(cfg)`. It was the last section of `airframe()`, and
`buildVenom` merges `[...airframe(cfg), ...gearParts(cfg), ...displayParts(cfg)]`, which is the same vertex order as
before. The display Venom therefore keeps its two meshes, its vertices and its draw calls; the fingerprint baselines do
not change.

### 2. The flying twin's gear is its own mesh

`buildVenomJet` builds `venomjet-body` from `airframe(cfg)` (no gear now) and a new `venomjet-gear` mesh from
`gearParts(cfg)`, both with the same body material. The gear mesh sits inside a `venomjet-gearbay` group. Retraction
toggles the **bay group's** `visible`; the cockpit view toggles the **mesh's** `visible` through `aroundEye`
(`[body, gear, paint]`). The two flags never fight, and `drawnMeshes` (game.js:9020) respects both.
`group.userData.gear` is the bay group.

The twin is still built lazily, so a fresh world is unchanged. In the chase view on the ground the twin now draws
3 meshes (body, gear, paint), and 2 in the air with the gear up. tests/test_venom_flight.py:134 changes from `== 2` to
`== 3` for the on-ground chase and drone views, because this behaviour change is intended.

### 3. Gear logic (pure, jet.js)

```js
export const GEAR = { up: 15, down: 10 };   // m AGL: retract above `up` once airborne, extend below `down`
export function gearDown(wasDown, ground, agl, cfg = GEAR) {
  if (ground) return true;
  if (wasDown) return agl <= cfg.up;
  return agl < cfg.down;
}
```

It has hysteresis, so the gear does not flicker around a single height. The switch is instant (show or hide), not an
animated fold. game.js calls it from `syncPlaneP()` for any group that has `userData.gear`. The Cub has no gear group,
so for the Cub this does nothing. `planeToStand()` already goes through `syncPlaneP()` with `ground: true`, so after a
crash the jet's gear is down again. `__mm.plane()` gains `gear: boolean | null` (null for the Cub).

## Acceptance criteria

- E by the display Venom boards the jet on the strip's east end with the gear down (`__mm.plane().gear === true`).
- In the air, more than 15 m over the ground, the jet's gear is up (`__mm.plane().gear === false`). Below 10 m it is down
  again, and it is always down on the ground and on the runway stand. Between 10 and 15 m it keeps its state.
- The cockpit view in the air and back to chase does not bring a retracted gear back.
- A crash in the jet puts it back on its runway stand with the gear down.
- A second boarding after getting out starts with the gear down.
- The display Venom is unchanged: `__mm.venom().drawCalls == 2`, and it stays on its mount the whole time.
- The Cub is unchanged (`__mm.plane().gear === null` in the Cub).
- `node --test tests/*.test.mjs` passes, and the world fingerprint baselines are unchanged.

## Assumptions

- **A1** [high] The display Venom stays on its mount while the jet flies (two Venoms in sight, as in phase 1). Decided
  by the user on 2026-12-13. Rejected: hiding its airframe while flying.
- **A2** [low] The gear retracts and extends instantly (it is shown or hidden), with hysteresis at 15 m and 10 m AGL.
  Rejected: an animated fold into the wing and the nose. The gear's struts and wheels are merged geometry
  (venommesh.js:110-118) with no hinges to rotate about. An animation can come later.
- **A3** [med] The gear comes down by itself below 10 m. There is no gear key and no belly landing. Rejected: a key, which
  would add a control the Cub does not have and a new way to crash.
- **A4** [med] The twin's gear is its own mesh inside a bay group. Retraction toggles the group, and the cockpit view
  toggles the mesh (planemesh.js:237). Rejected: a geometry group on the twin's body, which would need a third material
  per twin and would not show in `drawnMeshes` for the test hook.
- **A5** [high] The display Venom's merged vertex order stays `[...airframe, ...gear, ...display]`, so no fingerprint
  baseline is re-recorded.

## Consequences

- In the chase view on the ground the twin is 3 meshes instead of 2. Phase 1's flight test assertion moves with it.
- In the side and chase views close to the ground the gear flicks up at 15 m. On a low pass under 15 m it stays down.
- Two Venoms are still in sight while flying near Schupfart (the display one on its mount and the flying twin).
