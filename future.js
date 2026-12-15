// future.js (#582): the future mode „Sisslerfeld morgen" -- where its guided tour starts, which stations it leads to,
// the rule that decides what the future state shows, and the imagined Bachem halls. Pure: no DOM, no three.js, so
// node --test imports it. World metres, x east, z south; th is the heading the car faces, forward = (cos th, sin th).

export const FUTURE_TOUR = { cpRadius: 8, hintCps: 15, hintPadS: 2, hintMinS: 8, hintMaxS: 30 };   // as the tutorial's TUT.cpRadius: a station counts on arrival; #2109: tourHintSeconds turns these into a station's hint duration

// The tour starts at the Smile-Kreisel (#1750), drives ≈ 615 m south on the Laufenburgerstrasse to the Südspange's
// K295 end (1528.2 / 409.2), then west along the finished Südspange: the opening scene on the long straight before
// the DSM works, then on to the Bachem plot. Positions read off the Südspange's own polyline in
// data/world_hochrhein.json (way -42001, added by the pipeline for #42; the sign anchors in pipeline/anchors.json
// mark its ends today: suedspangeBaustelleOst 1513.2/430.2 at the K295, suedspangeFahrverbotOst 518/480 at section 3).
export const TOUR_DEFS = {
  hochrhein: {
    start: { x: 1265.4, z: -121.2, th: 1.246 },                                       // #1750: on the Smile-Kreisel's south exit (Laufenburgerstrasse), facing south towards the Südspange
    stations: [
      { id: 'suedspange', x: 1230.0, z: 573.5, hint: 'tourHintSuedspange' },          // on the straight between the K295 junction and the DSM works
      { id: 'bachem', x: 820.0, z: 503.1, hint: 'tourHintBachem' },                   // on the Südspange's west leg, the Bachem plot to the south
      // #581: on the field road south of the cable car's valley station (cablecar.js CABLECAR.valley, 41 m north of here);
      // #2112: the ride's arrival continues the tour -- the car is parked on the Murger Weg (OSM way 108784140), 30 m
      // south of the top station, and the player walks to it
      { id: 'seilbahn', x: 1046.3, z: -141.2, hint: 'tourHintSeilbahn', awaitsRide: true, afterRide: { x: 1046.0, z: -696.0, th: -0.0895 } },
      // #1752/#2112: last stop, reached by driving the bridge north to south -- on the south approach of the planned
      // Rhine bridge Sisseln (rheinquerung.js CROSSINGS[0]), past its board, the deck behind
      { id: 'sisseln', x: 1356.0, z: -226.0, hint: 'tourHintSisseln' },
    ],
  },
};

export function tourFor(region) {
  return region.generated ? null : TOUR_DEFS[region.id] || null;
}

// #2112: only the last station ends the tour (on its checkpoint).
export function tourDone(def, reached) { return reached === def.stations.length - 1; }

// #2112: the station just reached (`reached` = its index + 1 is the count of stations reached) is a ride whose arrival has not come yet
export function tourAwaitsRide(def, reached, rideDone) {
  return reached > 0 && !!def.stations[reached - 1]?.awaitsRide && !rideDone;
}

// #1751: the line the tour hint shows on the way to the next station: the just-reached station's own hint while its
// time lasts (`reached` is its index, `hintLeft` the seconds of it still to show), then the drive-to line (-1).
export function tourLegHint(reached, hintLeft) {
  return reached > 0 && hintLeft > 0 ? reached - 1 : -1;
}

// #2109: how long a station's text shows: reading time of the rendered text, clamped.
export function tourHintSeconds(text) {
  const t = FUTURE_TOUR.hintPadS + [...String(text)].length / FUTURE_TOUR.hintCps;
  return Math.min(FUTURE_TOUR.hintMaxS, Math.max(FUTURE_TOUR.hintMinS, t));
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
