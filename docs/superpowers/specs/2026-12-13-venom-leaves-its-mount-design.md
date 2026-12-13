# The Venom leaves its mount when you fly it (#1994, phase 3 of #1946)

## Goal

Today, E by the display Venom J-1648 at Flugplatz Schupfart boards a **flying twin** on the strip's east end while the
display Venom stays on its mount beside the restaurant, so two Venoms are in sight at once (spec
`2026-12-12-venom-jet-flight-design.md`, A2 and its Consequences). Phase 3 makes it read as one aircraft:

- the mount is split from the airframe in `venommesh.js`;
- while the jet flies, the display airframe is hidden and the **empty mount** (three posts on their stone piles, the
  plaque) stays;
- the jet's **gear retracts** in the air and comes down again for landing;
- after landing and getting out (and on every other way out of the plane), the jet is **back on its mount**.

## How it works today

- `buildVenom()` (venommesh.js:263-273) merges `airframe(cfg)` and `displayParts(cfg)` into one vertex-coloured mesh and
  every decal plus the plaque's plate into a second; two children, two draw calls (tests/test_venom.py:45 asserts
  `drawCalls == 2`).
- `buildVenomJet()` (venommesh.js:300-321) builds the flying twin from `airframe(cfg)` + `decals(cfg)` only, lazily on the
  first boarding (game.js:8931). The gear is section 6 of `airframe()` (venommesh.js:110-118), merged into the body.
- `boardPlane('venom')` (game.js:8927-8936) shows the twin on `JET_STAND`; `endPlane()` (game.js:8938-8947) hides it.
  Crashes go through `planeToStand()` (game.js:8924), which keeps the plane mode on.
- `showCockpit(group, on)` (planemesh.js:234-238) sets `visible` on every mesh in `userData.aroundEye`, so anything else
  that hides a twin mesh must not use that same `visible` flag.
- The world fingerprint (tests/test_world_fingerprint.py) digests every scene mesh's position attribute by label path
  (game.js:6347-6357, worldprobe.js:69). The display Venom is in the real world, so adding, removing or reordering its
  meshes or vertices changes the baselines.

## Design

### 1. Display Venom: one mesh each, two draw groups each

Keep the display Venom's two meshes and their vertex order exactly as they are, and give each geometry two
`addGroup` ranges with a two-material array:

| mesh | group 0 (the airframe, hidden while flying) | group 1 (the mount, always shown) |
|---|---|---|
| body | `airframe(cfg)` + `gearParts(cfg)` | `displayParts(cfg)` |
| paint | `decals(cfg)` | `plaqueDecal(cfg)` |

Hiding the airframe is `material.visible = false` on the two group-0 materials. Positions, counts and mesh count do not
change, so the fingerprint baselines and `__mm.venom().drawCalls == 2` stay as they are. The gear moves out of
`airframe()` into its own `gearParts(cfg)`; it was the last section of `airframe()` and `displayParts()` follows it, so
`[...airframe, ...gearParts, ...displayParts]` is the same vertex order as before.

`buildVenom` puts the two group-0 materials on `group.userData.airframe` (an array). `venomBuild()` (game.js:1973) keeps
the group on `VENOM_S.group`. game.js gets `showVenomAirframe(on)`, which sets `visible` on those materials.
`__mm.venom()` gains `airframe: boolean`.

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

### 4. Leaving and returning to the mount

- `boardPlane('venom')`: after the twin is shown, call `showVenomAirframe(false)`. The empty mount and its colliders
  stay.
- `endPlane()`: where the twin is hidden (`PLANE.kind !== 'cub'`), call `showVenomAirframe(true)`. Every way out of
  the plane ends here: E on the ground, R, J, the map, the beam, Start, Ctrl+Y. So the jet is back on its mount
  whichever path ends the flight. Nothing is animated: the airframe reappears on the mount the moment the twin
  disappears.
- The twin still starts on `JET_STAND` on the strip's east end (unchanged from phase 1).

## Acceptance criteria

- E by the display Venom boards the jet on the strip's east end. `__mm.venom().airframe` is then `false`, and the
  mount's colliders are still on (`solidsOff == 0`).
- In the air, more than 15 m over the ground, the jet's gear is up (`__mm.plane().gear === false`). Below 10 m it is down
  again, and it is always down on the ground and on the runway stand.
- E stopped on the ground gets out. The twin is hidden, and `__mm.venom().airframe` is `true` again. R, the other
  `endPlane` paths and Ctrl+Y also bring the airframe back.
- A crash in the jet puts it back on its runway stand with the gear down, and the display airframe stays hidden.
- The Cub is unchanged (`__mm.plane().gear === null` in the Cub).
- `node --test tests/*.test.mjs` passes, and the world fingerprint baselines are unchanged. `test_venom.py` still sees
  2 draw calls on the display Venom.

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [med] The display Venom hides its airframe through per-group materials on its existing two meshes, not through
  new meshes. Rejected: splitting it into separate airframe and mount meshes. That would change
  `__mm.venom().drawCalls` (tests/test_venom.py:45) and the geometryDigest keys and vertex sums of the world fingerprint
  (game.js:6352, worldprobe.js:69), so every real-world baseline would need re-recording.
- **A2** [med] The jet still starts on the runway stand on the strip's east end, and the display airframe simply
  disappears from the mount. Rejected: starting the flight on the mount, or taxiing off it across the lawn. The mount's
  posts are colliders (game.js:1976, venom.js:51), and the lawn by the restaurant is about 145 m from the strip with no
  taxiway.
- **A3** [low] The gear retracts and extends instantly (it is shown or hidden), with hysteresis at 15 m and 10 m AGL.
  Rejected: an animated fold into the wing and the nose. The gear's struts and wheels are merged geometry
  (venommesh.js:110-118) with no hinges to rotate about. An animation can come later.
- **A4** [med] The gear comes down by itself below 10 m. There is no gear key and no belly landing. Rejected: a key, which
  would add a control the Cub does not have and a new way to crash.
- **A5** [med] The return to the mount is instant at `endPlane`, with no animation of the jet flying or rolling back.
- **A6** [high] Getting out by every `endPlane` path (R, J, the map, the beam, Start, Ctrl+Y, E on the ground) brings
  the airframe back, because they all end in `endPlane()` (game.js:8937 comment).
- **A7** [med] The twin's gear is its own mesh inside a bay group. Retraction toggles the group, and the cockpit view
  toggles the mesh (planemesh.js:237). Rejected: a geometry group on the twin's body, which would need a third material
  per twin and would not show in `drawnMeshes` for the test hook.
- **A8** [high] The mount's two colliders stay on while the jet flies. The posts are still there.

## Consequences

- Only one Venom is ever in sight. While you fly, the mount by the restaurant stands empty: three posts on their stone
  piles and the plaque.
- The display Venom draws through 4 GPU draw calls instead of 2 (two material groups per mesh), though it is still 2
  meshes. This is negligible.
- In the chase view on the ground the twin is 3 meshes instead of 2. Phase 1's flight test assertion moves with it.
- In the side and chase views close to the ground the gear flicks up at 15 m. On a low pass under 15 m it stays down.
- A teleport (J) to somewhere else ends the flight through `endPlane`, and the Venom is back on its mount even though
  nobody flew it there.

## Approaches considered

1. **Material groups on the display meshes + a separate gear mesh on the twin (chosen):** keeps the fingerprint and the
   display draw-call count, and is small.
2. **Separate airframe and mount meshes:** this is the cleanest scene graph, but it re-records five fingerprint
   baselines and changes test_venom's draw-call count. It buys nothing the player can see.
3. **Move the display group itself into flight (no twin):** this needs the display group re-parented and re-sunk by
   `JET_LIFT` and its mount meshes separated anyway, so it is approach 2 plus re-parenting.
