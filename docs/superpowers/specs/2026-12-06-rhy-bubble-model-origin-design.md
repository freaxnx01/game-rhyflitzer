# Replace the Rhy Bubble's model (#601)

The Rhy Bubble (PR#533) uses "1998 Volkswagen New Beetle" by ddiaz-design (Sketchfab, CC BY-NC-SA 4.0). That account uploads
game rips (more than a dozen `csr2` models, plus Need for Speed, Asphalt, Real Racing). Issue #601: check the origin, and if it is
not clean, replace the model. Name "Rhy Bubble", colour and driving values stay.

## The check (2026-12-06, Sketchfab API, no download needed)

- The model carries **no game tag** (tags: beetle, volkswagen, 1998, new-beetle ...), 151 809 faces, 9 053 views.
- Its description says **"Based on a Volkswagen 3d model"** with credits to a **SketchUp 3D Warehouse** user (Fer-F). So it is a
  conversion of someone else's model, republished under CC BY-NC-SA. 3D Warehouse is not CC-licensed; the licence claim on
  Sketchfab cannot be trusted, and the `Mesh40_...`/`Snow_1` material names in `tools/prepare-newbeetle.mjs:35-41` fit a conversion.
- A re-upload exists (tangwang920, 151 773 faces), which shows the model circulates beyond its first uploader.
- It is therefore **not provably a CSR2 rip, but not clean either**. The confirmed answer applies.

## Intent

Ship a model whose author made it and whose licence is clear, credited, unbranded, and swap it in with the same file name
(`assets/newbeetle.glb`), the same vehicle id (`newbeetle`) and the same output contract as today. The old model stays in until
the replacement lands in the same PR.

## Replacement chosen

**"2003 Volkswagen New Beetle" by ImperialBlue3D**, https://sketchfab.com/3d-models/2003-volkswagen-new-beetle-58ecca8d18774ec5af0f66a7daadcca6,
CC BY 4.0, downloadable, uid `58ecca8d18774ec5af0f66a7daadcca6`. Measured on the GLB (204 KB): one node, one mesh, **one primitive,
2 168 triangles, one material with one PNG atlas**, no animation. Raw bounding box x +-0.648, y -1.356..1.422, z -0.326..0.715
(the long axis is y, so it is not in game frame yet). The artist's catalogue is about 25 hand-made low-poly cars (PS1 style) with
an own description ("I made it again"), no game tags.

Fallbacks, in order, if the atlas cannot be split into roles (see plan Task 2): the same artist's "97' Volkswagen New Beetle"
(uid `85ea8934ad25460dbed8ef8337b95404`, 1 507 faces, CC BY); then a model built in code from three.js primitives (as the
compact is), with the same table entry.

## Design

- `tools/prepare-newbeetle.mjs` is rewritten for the new source with the **same output contract** (header lines 14-21 of the
  current file): metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase 2.51 m, nodes
  `newbeetle` > `body`, `wheel_FL/FR/RL/RR`, role materials Paint (white, `extras.paint`), Glass, LampHead, LampTail, Black, Trim,
  Chrome, Rubber, Interior; `EXT_meshopt_compression` only.
- Because the source is one mesh with one atlas, the tool must **split by geometry and colour**: wheels are the four wheel-shaped
  clusters of triangles (by position), and each remaining triangle gets its role from the atlas pixel at its UV centroid. The
  atlas is not shipped; no texture, no VW badge pixels (a badge area gets the body role).
- `newbeetle.js`: `drive`, `mass`, `sound`, `collision`, `type`, `defaultPaint` unchanged. Geometry-bound fields (`wheels`,
  `wheelR`, `engineAt`, `camera.cockpit/bumper`, `blinkers`) are re-measured from the new GLB.
- Credit switches to the new title, author and CC BY 4.0 in `assets/newbeetle.LICENSE.md`, `README.md`, `CHANGELOG.md`,
  `strings.js` (`creditNewBeetle`, en and de). The game stays non-commercial (the Mazda model), which also satisfies the old NC term.

## Consequences

- The car looks different: about 2 000 triangles against 30 000, flatter shading, a simpler face. Players will notice.
- The file shrinks from 863 KB to a few hundred KB; `test_newbeetle_model_is_committed_and_small` keeps its 50 KB floor.
- Cockpit and bumper cameras and the blinkers sit on the old geometry and move with the re-measure.

## Assumptions

- **A1** [confirmed] If the check shows the model is a game rip, then "Ersetzen, Name bleibt": find a clean model (CC BY /
  CC BY-NC-SA, unbranded, credited) or build one in code; the name "Rhy Bubble", colour and driving values stay. Until the
  replacement lands, the old model stays in. User answer: "Ersetzen, Name bleibt". Not re-decided here.
- **A2** [med] The check did not prove a game rip but proved a third-party conversion (3D Warehouse, licence unverifiable), so the
  confirmed answer is applied. Rejected: keep the model because no game tag exists. Evidence: `assets/newbeetle.LICENSE.md:3-5`
  names the source; Sketchfab description quoted above.
- **A3** [med] Replacement is ImperialBlue3D's 2003 New Beetle (CC BY, hand-made, 2 168 triangles). Rejected: niev "New Beetle
  Turbo S" (CC BY, but the uploader's catalogue is 46 k to 7 M-face production cars of many makes, provenance unclear); tonielpro520,
  subishi, tangwang920 (100k+ faces, tangwang920 is a re-upload of the same model as the current one).
- **A4** [med] The much lower poly count is accepted; no subdivision. Rejected: smoothing the 2k mesh up to look like 30k, which
  invents shape. `tools/prepare-newbeetle.mjs:12-13` shows the old tool simplified 152k to 30k; the new one does not simplify.
- **A5** [med] One mesh with one atlas is split by wheel-cluster geometry plus atlas-pixel colour sampling; if that cannot give clean
  roles (wheels, glass, lamps, paint), fall back as listed under "Replacement chosen" instead of shipping a textured model.
- **A6** [high] File name, vehicle id and output contract stay, so `game.js:3281`, `gltfvehicle.js` and the paint system need no change.
  Evidence: `newbeetle.js:9` (`id: 'newbeetle', url: './assets/newbeetle.glb'`).
- **A7** [high] Name `veh_newbeetle_name` "Rhy Bubble", `defaultPaint` sunflower and every `drive`/`sound`/`mass` value stay
  (`newbeetle.js:9-11`; `strings.js:755`, `1709`). Geometry-bound fields are re-measured, not kept.
- **A8** [high] The credit becomes CC BY 4.0 with the new title and author everywhere the old one stood (`README.md:135`,
  `strings.js:530`, `strings.js:1486`, `assets/newbeetle.LICENSE.md`, `tests/test_credits.py:117-123`). The old test asserts
  ddiaz-design and CC BY-NC-SA and is rewritten for the new credit; that is the one allowed test change.
- **A9** [high] The model Playwright test pins size 4.06 x 1.58 x 1.74 m (`tests/test_newbeetle_model.py:19`). The new model is
  scaled to the same 2.51 m wheelbase, so the pinned size becomes the measured size of the new GLB (same tolerances).

## Acceptance criteria

- [ ] `assets/newbeetle.glb` is built from the ImperialBlue3D model (or a listed fallback), with no texture and no VW badge, and meets the output contract.
- [ ] Four wheel nodes turn and steer; one head and one tail lamp material; the body takes paint (sunflower `#ffc61a` by default, ice `#7fd1ff` on selection).
- [ ] Table entry: only geometry-bound fields change; name, `drive`, `mass`, `sound`, `defaultPaint` are identical to today.
- [ ] Credit (title, author, CC BY 4.0, link) is correct in the licence note, README, CHANGELOG, strings (en, de); ddiaz-design is no longer credited for this car.
- [ ] `node --test tests/newbeetle.test.mjs`, `tests/test_credits.py` and `tests/test_newbeetle_model.py` pass.
- [ ] CHANGELOG `[Unreleased]` entry for players (timestamped, 1-3 bold keywords).
