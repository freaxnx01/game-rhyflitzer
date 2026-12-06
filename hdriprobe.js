// #1374: the Original style's diffuse ambient light, as 9 spherical-harmonics coefficients.
//
// Walls of one colour used to look the same whichever way they faced -- one hemisphere light gives
// every horizontal normal the exact same mix. These coefficients come from a real sky (the CC0 Poly
// Haven HDRI named in CREDITS.md, see pipeline/hdri_probe.py), so a wall facing the sun picks up a
// touch of its warmth and one facing away stays cooler, while the overall palette does not move.
//
// Nothing here imports three: the numbers are plain data and the two irradiance functions are the
// same maths three runs in the shader, so node can check the balance without a GPU.

// Computed offline, aligned to the game's sun azimuth and normalised so that the mean irradiance
// over the four horizontal normals plus up equals today's hemisphere light. Linear RGB, in three's
// SphericalHarmonics3 basis order. Regenerate with:
//   python pipeline/hdri_probe.py --url <the HDRI in CREDITS.md> --sun-xz -300 -200
export const PROBE_SH = [
  [0.485035, 0.506269, 0.593492],
  [0.276118, 0.353262, 0.492435],
  [-0.182091, -0.120410, -0.095530],
  [-0.153243, -0.096950, -0.046713],
  [-0.014495, -0.004782, 0.005287],
  [-0.080731, -0.064013, -0.064693],
  [0.074820, 0.035410, 0.005689],
  [0.119421, 0.005360, -0.054808],
  [0.120363, 0.027320, -0.076070],
];

// How much of Original's ambient the probe carries outdoors; the hemisphere light keeps the rest.
// The first HDRI (a clear midday sky) held the sun disc as about half of its energy, and the game
// draws that sun a second time as a DirectionalLight, so it only fit the balance budget at 0.15 --
// too little to see. The evening sky (The Sky Is On Fire) spreads its light over a glowing horizon
// instead: warm towards the sun, blue overhead and opposite. It fits every budget up to 0.45; 0.4
// gives the sun/shade luminance ratio ~1.33 and a warm/cool contrast about ten times the old one.
export const PROBE_SHARE = 0.4;

// The hemisphere light the coefficients were normalised against -- game.js must still use these two
// colours for the day look, which tests/hdriprobe.test.mjs guards.
export const HEMI_DAY = { sky: '#dfe8ff', ground: '#6a5a40' };

// three's shGetIrradianceAt (ShaderChunk/lights_pars_begin.glsl.js, r187): the SH basis convolved
// with the cosine lobe. A constant radiance L gives pi * L -- the same unit the hemisphere light
// adds in getHemisphereLightIrradiance, which is why the two may simply be summed.
const L0 = 0.886227, L1 = 2.0 * 0.511664, L2 = 2.0 * 0.429043, L2_ZZ = 0.743125, L2_C = 0.247708, L2_XY = 0.429043;

function unit([x, y, z]) {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/** The RGB irradiance 9 SH coefficients give at a surface normal. */
export function shIrradiance(sh, normal) {
  const [x, y, z] = unit(normal);
  const weight = [L0, L1 * y, L1 * z, L1 * x, L2 * x * y, L2 * y * z,
    L2_ZZ * z * z - L2_C, L2 * x * z, L2_XY * (x * x - y * y)];
  return [0, 1, 2].map((c) => weight.reduce((sum, w, i) => sum + w * sh[i][c], 0));
}

/** What a THREE.HemisphereLight of intensity 1 gives at a surface normal, both colours linear RGB. */
export function hemiIrradiance(normal, sky, ground) {
  const blend = 0.5 + 0.5 * unit(normal)[1];
  return [0, 1, 2].map((c) => ground[c] + (sky[c] - ground[c]) * blend);
}

/** The style's ambient intensity split over the hemisphere light and the probe. `probeWeight` is 1
 *  where the probe applies in full, 0 where it must stay out of the way (rooms, ring, underwater). */
export function lightSplit(styleHemi, probeWeight, share = PROBE_SHARE) {
  const probe = styleHemi * share * probeWeight;
  return { hemi: styleHemi - probe, probe };
}
