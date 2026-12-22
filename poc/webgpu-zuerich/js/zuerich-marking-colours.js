// PoC Zürich (#1902): the colours of the road markings, as sRGB hex. White for lane lines and bike lanes (#2378); the
// Swiss Fussgängerstreifen are yellow (SSV Art. 77, VSS norm), not white as in most of Europe; the tram rails are dark
// steel (#2412). Pure: no three.js, so node --test can check the colours; zuerich-materials.js makes the materials
// from them.
export const MARKING_COLOURS = Object.freeze({
  line: 0xe9e7e0,     // worn off-white
  crossing: 0xf2b600,  // traffic yellow
  tramRail: 0x3b3e43  // dark steel
});

// #1902: how the yellow paint answers the light, measured on the page. The colour above is right, the image was not:
// - In the midday sun the paint's radiance reaches about (1.9, 1.0, 0), far up the shoulder of the ACES tone mapper, which
//   bleaches every bright saturated colour towards white (saturation 0.44 on screen). Above `knee` the red channel
//   therefore bends towards `ceiling`, the brightest the tone mapper still shows as a saturated yellow.
// - In the shade the only light is the blue sky, which lifts green over red and turns the paint lime (hue 60°); the warm
//   low sun pulls the other way, to orange. Green per red is therefore held in a narrow band: the paint keeps its hue
//   under coloured light, as it does to the eye, which adapts where the tone mapper does not. The band's upper end is
//   wider in the dark (`shadeGreenPerRed` at black, `maxGreenPerRed` from the knee up): the same green per red reads about
//   5° more orange at the brightness of the shade than at that of the sun.
// A darker hex cannot do this: dark enough for the sun, it is brown in the shade. Roughness has no part in it (0.75 and 1
// measure the same).
export const CROSSING_PAINT = Object.freeze({
  knee: 0.5,
  ceiling: 0.75,
  minGreenPerRed: 0.44,
  maxGreenPerRed: 0.54,
  shadeGreenPerRed: 0.74
});

/** The red channel bent towards the ceiling: unchanged up to the knee, never over the ceiling, always rising. */
function limitedRed(red) {
  const { knee, ceiling } = CROSSING_PAINT;
  if (red <= knee) return red;
  const span = ceiling - knee;
  return knee + span * (1 - Math.exp(-(red - knee) / span));
}

/** The most green per red the paint shows at this brightness: the shade's limit at black, the sun's from the knee up. */
export function greenPerRedLimit(red) {
  const { knee, maxGreenPerRed, shadeGreenPerRed } = CROSSING_PAINT;
  const towardsSun = Math.min(Math.max(red / knee, 0), 1);
  return shadeGreenPerRed + (maxGreenPerRed - shadeGreenPerRed) * towardsSun;
}

/**
 * #1902: the paint's lit colour as it goes to the tone mapper, scene-linear [r, g, b] in and out. The reference for the
 * shader in zuerich-materials.js (createCrossingMaterial), which does the same sums in TSL.
 */
export function crossingPaintResponse([red, green, blue]) {
  if (red <= 0) return [0, 0, 0];
  const limited = limitedRed(red);
  const greenPerRed = Math.min(Math.max(green / red, CROSSING_PAINT.minGreenPerRed), greenPerRedLimit(red));
  return [limited, limited * greenPerRed, blue * limited / red];
}
