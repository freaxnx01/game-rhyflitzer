// PoC Zürich (#1902): the colours of the road markings, as sRGB hex. White for lane lines and bike lanes (#2378); the
// Swiss Fussgängerstreifen are yellow (SSV Art. 77, VSS norm), not white as in most of Europe. Pure: no three.js, so
// node --test can check the colours; zuerich-materials.js makes the materials from them.
export const MARKING_COLOURS = Object.freeze({
  line: 0xe9e7e0,     // worn off-white
  crossing: 0xf2b600  // traffic yellow
});
