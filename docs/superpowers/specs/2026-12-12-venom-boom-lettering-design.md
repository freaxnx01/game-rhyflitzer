# Venom tail-boom lettering sits on the booms (#1942)

Issue #1942: at the Venom J-1648 (Flugplatz Schupfart, #1419 / PR#1761) the "J-1648" lettering floats in the air behind the jet
instead of sitting on the tail booms. Seen from above in the heli on 2026-12-12.

## Cause (measured)

`venommesh.js:221` places the registration decal at

    side * (boomRadius(B.reg.x, cfg) + PROUD)   // z = ±(0.195 + 0.01) = ±0.205

but the boom's axis is at `side * B.z` = ±1.5 (`venom.js:20`, `boom.z`). The `B.z` term is missing, so the decal sits next to
the jet's centreline (z = ±0.205), 1.3 m inboard of the boom axis. At x = -2.9 the pod is long gone (`pod.x1` is 4.85 at the
nose; the airframe aft of x = -0.6 is only the booms), so nothing is behind the decal: it hangs in the air between the
booms. The boom surface there is z = 1.305 .. 1.695, so the nearest surface is 1.1 m away (1.305 - 0.205).

Reproduced on the GPU browser (CDP, `buildVenom(VENOM)` evaluated in the page): the 12 vertices of the two `reg` quads span
z = -0.205 .. +0.205 at x -3.55 .. -2.25, y 2.5 .. 2.9; boom axis z = 1.5, boom radius there 0.195. The fin flash in the same
loop is right (`B.z + FN.t / 2 + PROUD`, `venommesh.js:220`), which is why only the lettering floats.

Second, smaller fault: the `reg` tile is a flat 1.3 x 0.3 m quad. Even at the right z it touches a 0.195 m radius tube only on
its centre line; at the glyph edges (y ± 0.13) the surface is 0.145 m off the axis against 0.205 m for the quad, a 0.06 m gap.

## Design

- Move `boomRadius` into `venom.js` (pure, exported) so it can be unit-tested; `venommesh.js` imports it.
- Add pure `boomSurfacePoint(x, a, side, cfg)` in `venom.js`: the point on the boom's outer surface at x, angle `a` above the
  outward horizontal, standing 0.01 off it: `[x, B.y + R sin a, side * (B.z + R cos a)]`, `R = boomRadius(x) + 0.01`.
- Replace the flat `reg` quad by `boomShell(cfg, side)` in `venommesh.js`, shaped like `sharkShell`: an NX x NA grid over
  `reg.x ± reg.w / 2`, `a` from -(h/2)/R to +(h/2)/R (arc length h), uv from the `reg` tile. u runs along +x on the starboard
  side and along -x on the port side, so the text reads left to right from outside on both (what the old `turn` did).
- Tris budget (<= 4000) holds: two shells of 8 x 4 x 2 = 64 tris each replace 4.

Out of scope (a discovery, not fixed here): the `48` quad on the pod (`venommesh.js:222`) is also flat on a curved surface.

## Assumptions

- **A1** [high] The lettering stays where the old code meant it: on the outer side of each boom at x = `boom.reg.x`.
  Rejected: the inner side. `venom.js:20` gives reg.x/w/h and `venommesh.js:221` uses `side` outward.
- **A2** [med] A curved shell instead of only adding `B.z`. Rejected: the one-term fix, which leaves a 0.06 m float at the
  glyph edges (numbers above). Costs about 25 lines modelled on `sharkShell` (`venommesh.js:195-210`).
- **A3** [med] "J-1648" in the issue means the `reg` tile on the booms; the plaque text and the pod `48` are not meant.
  `venommesh.js:154-156` draws the only boom lettering on the `reg` tile.

## Consequences

- The pod-side `48` still floats slightly at its edges (not part of this issue).
- The text moves 1.3 m outward and is seen on the outer boom faces, not between the booms.

## Acceptance Criteria

- Every registration vertex lies 0.005-0.02 m off the boom surface (distance from the boom axis in `[r, r + 0.02]`).
- Both sides sit outward of their boom (|z| > 1.5) and read left to right from outside.
- `node --test tests/venom.test.mjs` and the Venom Playwright test pass; tris <= 4000, 2 draw calls.
