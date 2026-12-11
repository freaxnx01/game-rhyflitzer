# Zuerich PoC: Niederdorfstrasse road no longer blue (#1577)

## Problem (measured 2026-12-11 on current main, GPU browser, 1920x1080, spot key 2)

The road surface of Niederdorfstrasse (and the paved terrain beside it) reads saturated blue where it lies in
the shade of the narrow street. Mean RGB of a shaded road patch at the spot pose, midday, dry:
`(32, 69, 109)` (b/r 3.4); the sunlit road patch `(78, 94, 109)` (b/r 1.4). Golden hour looks the same. The
Limmatquai road is only mildly violet, so it is the canyon shade that makes it obvious. No water layer is
involved: `global.json` has no water ring within 52 m of the spot and no stream near it (checked), `uRoadWetness`
is 0.28 at golden and 0.08 at midday (`lighting.js:43,68`), so the wet film / puddle masks of
`createRoadSurfaceMaterial` (`zuerich-materials.js:129`) are near zero.

## Root cause

The shaded road receives no sun, only the cool sky: the baked Preetham sky environment (`bakeEnvironmentMap`,
`lighting.js:255`, `envIntensity` 0.54 golden / 0.58 midday) and the hemisphere light (`hemiSky` 0x9abbe6 / 0xaad2ff,
intensity ~1.5). The asphalt albedo (`0x3f4145`..`0x6b6d71`, `zuerich-materials.js:134-135`) has a slight blue cast
that the sky light multiplies. Experiments (each reverted): road metalness 0 changed nothing; `hemiSky` forced to
grey 0x808080 gave `(25, 54, 88)`; `environmentIntensity` 0 gave `(12, 25, 42)` (sun patch becomes grey 40,43,47).
So the baked sky environment is the main contributor, the hemisphere light the second. `uCanyonBounce`
(warm bounce) is set per preset (`lighting.js:306`) but no material reads it.

## Design

Fix in the materials, not in the shared lighting presets (those colour every surface and the time-of-day look).

1. Road asphalt albedo: neutral to slightly warm (r >= b) instead of the blue-grey pair, so the sky light lands
   near neutral grey. Local to `createRoadSurfaceMaterial`.
2. If the shaded paved terrain beside the road stays visibly blue after 1, give the pavement vertex colour the
   same warm correction (`zuerich-ground.js`, the pavement tone near line 127) - measured, not assumed.
3. Only if 1 and 2 cannot reach the target, add a warm bounce term using `cityUniforms.uCanyonBounce` to the road
   `emissiveNode`. Do not edit the `TIME_PRESETS` colours.

Target (measured by the new test): shaded road patch b/r <= 1.6 and sunlit patch b/r <= 1.25 at golden and
midday; the road must stay darker than the sunlit pavement (no washed-out grey).

## Assumptions

- **A1** [med] Albedo correction is enough; lighting presets stay untouched. Rejected: lowering
  `envIntensity`/hemi per preset, because it dims and re-tints all buildings and trees. Evidence: the
  `createRoadSurfaceMaterial` colours at `zuerich-materials.js:134-135`, and the env-off experiment above.
- **A2** [med] A shaded road lit by blue sky is physically a little bluish; the target b/r <= 1.6 (from 3.4)
  is "reads as asphalt", picked from the measurement, adjustable by the implementer within reason.
- **A3** [high] No wet/water layer causes it (data probe + wetness values above).

## Consequences

- Other streets' shaded road also warms slightly (intended).
- Wet look (`R`) keeps its darkening; only the dry albedo changes.
