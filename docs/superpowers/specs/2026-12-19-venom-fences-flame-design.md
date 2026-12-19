# Venom: wing fences in airframe colour, afterburner ends before the tailplane (#2145)

## Goal
Two look fixes on the Venom J-1648, for the jet on its mount (`buildVenom`) and the flying twin (`buildVenomJet`): the upper-wing fences take the airframe colour, and the nitro flame no longer reaches the tailplane.

## Design
1. **Fences.** `venommesh.js:83` paints the fence box with `C.yellow`; change it to `C.body` (`#4b4f47`). The under-wing stubs (`:84`), the boom band (`:102`) and everything else stay yellow.
2. **Flame.** The flame sizes move from `FLAME` in `venommesh.js:288` into `VENOM.flame` in `venom.js` (pure, node-testable): `outer: { len: 2.6 }`, `core: { len: 1.5 }`; radii and colours unchanged. `jetFlame` reads them. The flame starts at x -0.6 (`pod.x0`) and runs aft; `showPlaneFlame` (`game.js:9049`) scales the group by up to 1.2 in y, so the worst-case tip is at x = -0.6 - 2.6 * 1.2 = -3.72, forward of the tailplane (x -4.3, `venom.js:17`) with a margin of 0.28 m past the -4.0 bound in the issue. Core scales by the same ratio (2.8 * 2.6 / 5.0 = 1.46, rounded to 1.5). Glow sprite (`GLOW`) and flicker code are untouched.
3. **Comment.** The comment at `venommesh.js:283-287` says the plume runs past the booms and the tailplane; rewrite it to say it ends ahead of the tailplane.

## Assumptions
- **A1** [confirmed] Fences on top: grey, the airframe colour `C.body` `#4b4f47`; the under-wing pylon stubs stay yellow. Answer: "Leisten grau". Rejected: keeping yellow (`venommesh.js:83`).
- **A2** [confirmed] Afterburner: keep the nitro flame and shorten it so its tip ends forward of the tailplane with a visible margin. Answer: "Flamme kürzer". Rejected: removing it (`showPlaneFlame` and the nitro effect rely on it, `game.js:9049-9054`).
- **A3** [high] Flame lengths live in `VENOM.flame` so a node test can assert the geometry. Rejected: exporting `FLAME` from `venommesh.js`, which imports three.js and cannot load in `node --test` (`venommesh.js:9`).
- **A4** [med] Outer length 2.6 m (issue says "e.g. <= 3.0"), because the flicker scale reaches 1.2 (`game.js:9052`): 3.0 would put the flickering tip at -4.2, behind the tailplane's leading edge. Rejected: 3.0.
- **A5** [high] The fence test is a browser test in `tests/test_venom.py` reading vertex colours, like the lettering test (`tests/test_venom.py:74-87`). Rejected: node test, since building the mesh needs three.js.

## Consequences
- The flame is visibly stubbier from the side and the drone view; from astern the glow looks the same.
- The grey fences are hard to tell from the wing top, so the wing reads plainer from above.
