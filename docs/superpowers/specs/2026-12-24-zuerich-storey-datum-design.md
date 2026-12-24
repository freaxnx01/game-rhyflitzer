# Zürich PoC: storey grid starts at the street (#1576)

## Problem

A house's window grid (storeys, string courses, window rows) is counted up from the terrain height at the footprint centre.
`buildBuildings` sets `base = heightAt(terrain, cx, cz)` (`poc/webgpu-zuerich/js/zuerich-buildings.js:199-200`) and passes it
to `wallGeometry` as `ground`. That value becomes `uv.y = height above ground` (`zuerich-buildings.js:47`) and the `baseY`
attribute (`zuerich-buildings.js:66`, `zuerich-mesh.js:77`). The facade shaders read both (`zuerich-facades.js:136`,
`zuerich-materials.js:222`). The walls themselves reach down to `plinthBase` (`zuerich-building-facts.js:49`), so a house on a slope has plain plinth
between the foot and the first storey line.

Where the street wall stands lower than the centre (id 282514039 by 4.2 m, id 75732015 by 1.8 m, both Limmatquai) the ground storey hangs above
the pavement over plain plinth.

## Fix

Give every house a **street datum**: the lowest drawn-data ground along the wall that faces the street, never above the centre height.
The datum replaces the centre height as the origin of the storey grid and the window grid.

- New pure function `streetDatum({ ring, base, streetPieces, ground })` in `zuerich-building-facts.js`. It picks the footprint edge whose middle is nearest a street
  (the existing `streetEdge` logic, moved from `zuerich-buildings.js:129` together with `pointToSegment` and `distanceToStreet`, with its 3 m minimum wall length),
  samples `ground` along that edge with `footprintSamples` spacing (4 m), and returns `min(base, lowest sample)`, but never below `groundRange(...).lo`.
  With no usable street edge it returns `base` (unchanged behaviour).
- Street pieces for the datum: all roads of the slice with `bridge === false` and `layer === 0` (any class, footways included: the pavement is what the
  storey must meet). The photo wall and derived facade keep using the Limmatquai-only pieces they use today.
- `buildBuildings` uses the datum as the `ground` argument of `wallGeometry` (so `uv.y`, `baseY` and `wallTop = eaves - datum` follow) and as the origin of the photo wall
  (`base: datum + band.offset`, `zuerich-buildings.js:229`). Eaves and roof stay at `base + height` (unchanged silhouette).
- Storey height stays `height / storeys(height, era)` (`zuerich-buildings.js:208`); the grid just shifts down. The top storey of a house on a slope
  may be cut by the eaves; that is accepted.

## Consequences

- Houses on flat ground and on a slope that falls away from the street keep their look (datum = centre height).
- Houses with the street wall lower than the centre get a lower grid origin: the ground storey now starts at the pavement.
- The patrol check "Gelände an der Fassade" now measures against the datum (see Patrol check).

## Patrol check

Kind `streetGap` (panel label "Erdgeschoss über der Strasse"): the datum (the grid origin the page draws from) over the lowest drawn terrain-mesh ground along the street wall.
Threshold 0.5 m. Measured against the 8 m mesh, not the 4 m data. Reproduces on ids 282514039 and 75732015 against the old centre-based origin.
README "## Patrol" table gets this row; "Gelände an der Fassade" changes its reference from "(centre)" to "(street datum)".

## Out of scope

Storey height from the datum-to-eaves span; terrain or road changes; houses without a street (keep centre height).
