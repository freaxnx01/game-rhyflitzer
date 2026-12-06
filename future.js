// future.js (#582): the future mode „Sisslerfeld morgen" -- where its guided tour starts, which stations it leads to,
// the rule that decides what the future state shows, and the imagined Bachem halls. Pure: no DOM, no three.js, so
// node --test imports it. World metres, x east, z south; th is the heading the car faces, forward = (cos th, sin th).

export const FUTURE_TOUR = { cpRadius: 8 };   // as the tutorial's TUT.cpRadius: a station counts on arrival

// The tour drives west along the finished Südspange: in at its K295 end, the opening scene on the long straight
// before the DSM works, then on to the Bachem plot. Positions read off the Südspange's own polyline in
// data/world_hochrhein.json (way -42001, added by the pipeline for #42; the sign anchors in pipeline/anchors.json
// mark its ends today: suedspangeBaustelleOst 1513.2/430.2 at the K295, suedspangeFahrverbotOst 518/480 at section 3).
export const TOUR_DEFS = {
  hochrhein: {
    start: { x: 1510.8, z: 424.0, th: 2.437 },                                        // on the K295 leg, facing southwest down the road
    stations: [
      { id: 'suedspange', x: 1230.0, z: 573.5, hint: 'tourHintSuedspange' },          // on the straight between the K295 junction and the DSM works
      { id: 'bachem', x: 820.0, z: 503.1, hint: 'tourHintBachem' },                   // on the Südspange's west leg, the Bachem plot to the south
    ],
  },
};

export function tourFor(region) {
  return region.generated ? null : TOUR_DEFS[region.id] || null;
}

// What the future state shows: an entry tagged future-only appears only while the switch is on, a present-only one
// only while it is off (the four Südspange site signs), anything untagged stands in both. Sibling of eraShown (#530).
export function futureShown(entry, on) {
  if (entry.future) return !!on;
  if (entry.present) return !on;
  return true;
}

// The Bachem plot -- imagined, not a plan. Bachem bought about 155,000 m² from DSM in 2022; production from 2030.
// No building application, plans, renderings or heights are published, so the halls below are an illustration and the
// board beside them says so. The block is the open farmland the Südspange's west leg passes: south of the DSM works,
// north of the Bözberg railway, the A3 towards Eiken beyond it to the southwest -- OSM landuse=industrial way
// 1378060195 ("Sisslerfeld industrial site", traced into pipeline/industrial_sisslerfeld.geojson) covers it, and the
// world file's farmland rings (x 673..953 / z 513..632 and x 965..1261 / z 579..734) are the fields themselves.
// Every hall corner keeps at least 36 m from the Südspange, the field tracks, the railway, the DSM buildings and the
// two woods of the Sisslerfeld (x 1197..1306 and x 1472..1561); no wood stands inside this block, so none is cleared.
// The halls follow the road's local heading (-0.0355 rad) so they read as one site.
const ROT = -0.0355;
export const BACHEM = {
  halls: [
    { x: 720.0, z: 570.0, w: 100, d: 50, h: 16, rot: ROT },
    { x: 850.0, z: 570.0, w: 100, d: 50, h: 14, rot: ROT },
    { x: 720.0, z: 655.0, w: 100, d: 56, h: 18, rot: ROT },
    { x: 850.0, z: 655.0, w: 100, d: 56, h: 15, rot: ROT },
  ],
  board: { x: 830.0, z: 514.0, rot: ROT - Math.PI / 2 },   // on the south shoulder, its face looking back at the road
};
