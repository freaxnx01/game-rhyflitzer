// The flat colours the paving meshes are built in (sRGB hex), in a module of their own: the mesh builders colour their
// vertices with them, and the square material (zuerich-materials.js, #2446) tells a square's surface from them.

// #1719 A4/A7: the paving surface's tone of a square or pedestrian area.
// `quartzite` is the Vals quartzite of the Sechseläutenplatz (silver grey, a touch green). The square material tells the
// tones apart by their red alone, so every red must keep its distance from the others.
export const SQUARE_COLOURS = Object.freeze({ slabs: 0xa7a39b, quartzite: 0x9b978f, sett: 0x8a857c, asphalt: 0x5a5c60 });

// The way the quartzite's courses run (world x, z): along the front of the opera house, as they are laid.
export const QUARTZITE_COURSE = Object.freeze([0.8883, -0.4592]);

// #1634: the kerb stone of a sidewalk's edge and of a square's kerb band.
export const KERB_STONE_HEX = 0xcfcbc2;
