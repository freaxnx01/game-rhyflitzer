// fogcull.js (#2200, fps on the Tab A8): a mesh that lies wholly in the fog draws nothing but fog colour, so it need not be
// drawn at all. three.js fogs by view depth (-mvPosition.z), not by distance, so the test is the depth of the bounding
// sphere's near side along the view axis. Pure: no three.js, no DOM (node --test imports it).

// how deep a fog reaches before it covers everything: a linear fog's far; FogExp2 (1 - exp(-(density * depth)^2)) at
// 99.5 %, which it only approaches
export function fogReach(fog) {
  if (!fog) return Infinity;
  if (fog.isFogExp2) return Math.sqrt(-Math.log(0.005)) / fog.density;
  return fog.far;
}

// whether a sphere (centre c, radius r) lies wholly deeper than `reach` along the unit view direction fwd from cam
export function sphereBeyond(cam, fwd, c, r, reach) {
  const depth = (c[0] - cam[0]) * fwd[0] + (c[1] - cam[1]) * fwd[1] + (c[2] - cam[2]) * fwd[2];
  return depth - r > reach;
}
