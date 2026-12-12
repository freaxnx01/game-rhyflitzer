// The J dialog's landmarks (#41): names and Gemeinden kept by hand here, positions from the loaded world
// (an anchors.landmarks key or a world building id), or a fixed game point (at). Pure: no DOM, no three.js.
export const GEMEINDEN = ['Wallbach', 'Zuzgen', 'Mumpf', 'Hellikon', 'Obermumpf', 'Bad Säckingen', 'Stein', 'Münchwilen', 'Schupfart', 'Eiken', 'Sisseln', 'Oeschgen', 'Frick', 'Murg'];   // west → east
export const GEMEINDEN_DE = ['Wallbach', 'Bad Säckingen', 'Murg'];   // #782: the German Gemeinden; every other one is Swiss

// Gemeinden verified against OpenStreetMap on 2026-10-02/03 (#41, #46, #81, #103) and 2026-10-10 (#47),
// the village places and stations on 2026-11-09 (#782)
export const LANDMARK_INFO = [
  // #782: village centre = OSM place node, J snaps to the nearest road
  { name: 'Dorfzentrum Wallbach', gemeinde: 'Wallbach', at: [-3984.9, -1744.8] },
  // #782: Lohnberg is a hamlet of Zuzgen
  { name: 'Lohnberg', gemeinde: 'Zuzgen', at: [-3721.1, 2697.5] },
  // #782: village centre = OSM place node; the station building w1556606688
  { name: 'Dorfzentrum Mumpf', gemeinde: 'Mumpf', at: [-3484.8, 596.6] },
  { name: 'Bahnhof Mumpf', gemeinde: 'Mumpf', building: 1556606688 },
  { name: 'A3-Brücke Mumpf', gemeinde: 'Mumpf', at: [-3385, 692], modern: true },   // #1417: Ankengasse under the A3 bridge (the debug spot dbgSpotA3West); J snaps to Ankengasse 1.4 m away; the bridge is not there in 1952
  // #782: village centre = OSM place node, J snaps to the nearest road
  { name: 'Dorfzentrum Hellikon', gemeinde: 'Hellikon', at: [-3142.8, 4582.5] },
  // #782: village centre = OSM place node, J snaps to the nearest road
  { name: 'Dorfzentrum Obermumpf', gemeinde: 'Obermumpf', at: [-2160.9, 2378.8] },
  { name: 'Fridolinsmünster', gemeinde: 'Bad Säckingen', anchor: 'muenster' },
  { name: 'Holzbrücke', gemeinde: 'Bad Säckingen', anchor: 'holzbruecke' },
  { name: 'Fridolinsbrücke', gemeinde: 'Bad Säckingen', anchor: 'fridolinsbruecke', jump: [-1211.0, 535.5] },   // #79: J lands on the Swiss approach (Stein), westbound, ~23 m before the deck
  { name: 'Schloss Schönau (Trompeterschloss)', gemeinde: 'Bad Säckingen', building: 390621357 },
  { name: 'Gallusturm', gemeinde: 'Bad Säckingen', building: 25835477 },
  { name: 'Diebsturm', gemeinde: 'Bad Säckingen', building: 92036948 },
  { name: 'Bahnhof Bad Säckingen', gemeinde: 'Bad Säckingen', building: 25049518 },     // station building of n313032305
  { name: 'Kursaal', gemeinde: 'Bad Säckingen', building: 91592556 },                  // contains n426864010
  { name: 'Aqualon Therme', gemeinde: 'Bad Säckingen', building: 92039355 },
  { name: 'Bergsee', gemeinde: 'Bad Säckingen', at: [-2349, -2207], jump: [-2281.8, -2179.9] },   // #94: the OSM lake "Bergsee" above Bad Säckingen (its ring mean); J lands on Am Bergsee, facing across the water
  { name: 'Rhein-Wracks', gemeinde: 'Bad Säckingen', at: [-1088.4, -406.4], wreck: true },   // #215: the capsized rowing boat and the rusty car on the Rhine bed (#101); J puts the car on the bed beside them (index.html jumpToWreck, position from the built wrecks); at is only the list position
  { name: 'Kirche Bruder Klaus', gemeinde: 'Stein', building: 407386050 },        // #715: Kath. Kirche Hl. Bruder Klaus, Schulstrasse 5 (the swissBUILDINGS3D model stands on this box)
  { name: 'Reformierte Kirche', gemeinde: 'Stein', at: [-1177.97, 795.86] },      // #715: Gartenstrasse 9 (w88836292, not in the world file, #716): its rect centre
  { name: 'Bahnhof Stein-Säckingen', gemeinde: 'Stein', anchor: 'stationStein' },
  { name: 'Plattform Sisslerfeld', gemeinde: 'Münchwilen', anchor: 'plattform', jump: [330.0, 418.6], look: [304.75, 427.08] },   // #94 / #526: the tower stands on Parzelle 1765 south of the Geuerenstrasse; J lands 25 m east of it on the Geuerenstrasse, looking at it
  { name: 'Reservoir Hübel', gemeinde: 'Münchwilen', at: [-712.8, 1528.2], jump: [-703.3, 1419.1], look: [-703.7, 1423.6] },   // #102: the hideout in the Hübel (always listed, the name keeps the tower secret); J lands on the Hübel looking at the gate (look: the tunnel mouth)
  { name: 'Flugplatz Schupfart', gemeinde: 'Schupfart', anchor: 'flugplatzSchupfart', jump: [-1117.3, 4684.8], look: [-1117.4, 4656.8], draw: [-1014.6, 4716.9] },   // #47: LSZI on the Tafeljura (r2782819, Gemeinde Schupfart r1684421); #1629: J parks the car 7 m behind and 7.5 m left of the Super Cub's stand, looking 20 m ahead of the plane, so it stands beside it instead of in front of it; #1417: the random draw keeps the road end where Staffelweg starts (the apron is off the main network)
  { name: 'Venom J-1648', gemeinde: 'Schupfart', at: [-1020, 4700], jump: [-1014.6, 4716.9], look: [-1020, 4700], modern: true },   // #1966: the jet on its mount (#1419, venom.js VENOM.at); J lands at the Staffelweg's lane end 17.7 m north, a 1952 road, facing it; modern: not there in 1952
  { name: 'DSM-Kamin', gemeinde: 'Eiken', anchor: 'dsmChimney' },
  { name: 'Bahnhof Sisseln', gemeinde: 'Eiken', anchor: 'stationSisseln' },
  { name: 'Bahnhof Eiken', gemeinde: 'Eiken', building: 199241726 },
  { name: 'LANDI-Turm', gemeinde: 'Eiken', anchor: 'landiTurm' },                    // Sisslerstrasse 19.1, w197688923 (#81)
  { name: 'Südspange Sisslerfeld', gemeinde: 'Eiken', at: [1528, 409], jump: [1509.2, 425.4], look: [1441.4, 483.1] },   // #125: listed at the K295 junction, the road's start; #42: J lands 25 m into the Südspange, looking down it into the cutting
  { name: 'Güggeli-Foodtruck', gemeinde: 'Eiken', anchor: 'foodTruck' },            // on the Hauptstrasse (#205); the position lives in pipeline/anchors.json
  { name: 'Fahrzeug-Depot', gemeinde: 'Eiken', at: [400, 170], jump: [337.7, 170], depot: true, modern: true },   // #553: every vehicle on the depot meadow west of the DSM site (#1301; #530: modern, not there in 1952); J lands at the strip's west end, mid-depth, facing east
  { name: 'Weihnachtsbaum', gemeinde: 'Eiken', at: [490, 170], look: [490, 170], modern: true, advent: true },   // #1422: the Advent tree on the meadow east of the depot; listed only from 1 December to 6 January (#530: modern, not there in 1952)
  { name: 'DSM-Wasserturm', gemeinde: 'Sisseln', anchor: 'dsmWaterTower' },
  { name: 'Smile-Kreisel', gemeinde: 'Sisseln', anchor: 'smileKreisel' },
  { name: 'Hallenbad Sissila', gemeinde: 'Sisseln', anchor: 'hallenbad', modern: true },   // #1240: built long after 1952
  { name: 'Bodenackerstrasse 6', gemeinde: 'Sisseln', building: 171822634 },
  { name: 'Bodenackerstrasse 10B', gemeinde: 'Sisseln', building: 171822943 },
  { name: 'Sprungschanze', gemeinde: 'Sisseln', anchor: 'jumpRamp', ramp: true },     // J puts the car on its run-up, not on a road (#80)
  { name: 'Gemeindehaus Sisseln', gemeinde: 'Sisseln', building: 171822808 },
  { name: 'Schulhaus Sisseln', gemeinde: 'Sisseln', building: 171822721 },
  { name: 'Neues Schulhaus Sisseln', gemeinde: 'Sisseln', building: 282842878 },   // #507
  { name: 'Volg Sisseln', gemeinde: 'Sisseln', building: 171822900 },               // #507: Hauptstrasse 17
  { name: 'Straussenfarm Sisseln', gemeinde: 'Sisseln', at: [2345, -318], look: [2385, -400], modern: true },   // #846: the ostrich paddock beside the farm; J snaps to the Hauptstrasse in front, looking at the fence; #1240: not there in 1952
  { name: 'Fridolinskapelle', gemeinde: 'Sisseln', building: 171822707 },   // #1417: OSM w171822707, the chapel of Sisseln
  { name: 'Rhein-Ufer Sisseln', gemeinde: 'Sisseln', at: [1404.4, -425.5], look: [1401.4, -443.5] },   // #1417: the bend of Innermattstrasse, 18 m from the Rhine bank; look = the nearest bank point
  // #782: village centre = OSM place node, J snaps to the nearest road
  { name: 'Dorfzentrum Oeschgen', gemeinde: 'Oeschgen', at: [3788.1, 3471.3] },
  // #782: village centre = OSM place node; the station building w164951714
  { name: 'Dorfzentrum Frick', gemeinde: 'Frick', at: [4040.6, 4762.8] },
  { name: 'Bahnhof Frick', gemeinde: 'Frick', building: 164951714 },
  // #782: village centre = OSM place node; Rothaus is a hamlet of Murg; the halt n3255719712 has no building
  { name: 'Dorfzentrum Murg', gemeinde: 'Murg', at: [4361.6, -689.8] },
  { name: 'Bahnhof Murg (Baden)', gemeinde: 'Murg', at: [3877.0, -347.8] },
  { name: 'Rothaus', gemeinde: 'Murg', at: [2581.9, -838.3] },
];

// #127: the second region. Positions from the Ehrendingen world (pipeline/anchors_ehrendingen.json, kept buildings).
export const GEMEINDEN_EHRENDINGEN = ['Ehrendingen'];
export const LANDMARK_INFO_EHRENDINGEN = [
  { name: 'Im Böndlern', gemeinde: 'Ehrendingen', anchor: 'boendlern' },
  { name: 'ARA Ehrendingen', gemeinde: 'Ehrendingen', building: 178797287 },
  { name: 'Wanderweg', gemeinde: 'Ehrendingen', anchor: 'wanderweg' },              // junction of Hofrain and Steinbuckweg (spec A3)
  { name: 'Kath. Kirche Ehrendingen', gemeinde: 'Ehrendingen', building: 114544595 },
  { name: 'Reformierte Kirche Ehrendingen', gemeinde: 'Ehrendingen', building: 114544599 },
  { name: 'Kapelle St. Anna', gemeinde: 'Ehrendingen', building: 102158022 },
  { name: 'Mehrzweckhalle Lägernbreite', gemeinde: 'Ehrendingen', building: 178797165 },
  { name: 'Gemeindehaus Unterdorf', gemeinde: 'Ehrendingen', anchor: 'gemeindehausUnterdorf' },
];

export function foldText(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function ringMean(ring) {
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return { x: x / ring.length, z: z / ring.length };
}

function sourcePos(item, anchors, buildingsById) {
  if (item.at) return { x: item.at[0], z: item.at[1] };   // #125: a fixed game point, independent of what the world carries
  if (item.anchor) {
    const a = anchors[item.anchor];
    return a ? { x: a.x, z: a.z, ...(a.modern ? { modern: true } : {}) } : null;   // #530: modern follows the source anchor
  }
  const b = buildingsById.get(Number(item.building));
  return b && b.ring && b.ring.length ? { ...ringMean(b.ring), ...(b.modern ? { modern: true } : {}) } : null;   // #530: modern follows the source building
}

// #1422: a seasonal item (the Advent tree) is listed only while its season runs -- the caller knows the date
export function landmarkEntries(info, anchors, buildings, gemeinden = GEMEINDEN, { advent = false } = {}) {
  const byId = new Map((buildings || []).map(b => [Number(b.id), b]));
  const found = [];
  info.forEach((item, i) => {
    if (item.advent && !advent) return;
    const p = sourcePos(item, anchors || {}, byId);
    if (p) found.push({ n: item.name, g: item.gemeinde, x: p.x, z: p.z, ...(p.modern || item.modern ? { modern: true } : {}), ...(item.jump ? { j: [...item.jump] } : {}), ...(item.look ? { look: [...item.look] } : {}), ...(item.draw ? { draw: [...item.draw] } : {}), ...(item.ramp ? { ramp: true } : {}), ...(item.wreck ? { wreck: true } : {}), ...(item.depot ? { depot: true } : {}), i });
  });
  found.sort((a, b) => gemeinden.indexOf(a.g) - gemeinden.indexOf(b.g) || a.i - b.i);
  return found.map(({ i, ...entry }) => entry);
}

// #79: a road heading (car forward = (cos th, sin th)) turned, if needed, so the car faces (tx, tz)
export function faceToward(th, x, z, tx, tz) {
  return Math.cos(th) * (tx - x) + Math.sin(th) * (tz - z) < 0 ? th + Math.PI : th;
}

export function filterLandmarks(entries, query, gemeinde) {
  const q = foldText(query.trim());
  return entries.filter(e => (!gemeinde || e.g === gemeinde) && (!q || foldText(e.n).includes(q)));
}

export function gemeindenOf(entries, gemeinden = GEMEINDEN) {
  const present = new Set(entries.map(e => e.g));
  return gemeinden.filter(g => present.has(g));
}

// #782: the present Gemeinden split into a CH and a DE row, west → east; an empty row is dropped,
// and without a German list one unlabelled row keeps today's look
export function chipRows(present, de) {
  if (!de.length) return present.length ? [{ country: null, gemeinden: present }] : [];
  const ch = present.filter(g => !de.includes(g)), ger = present.filter(g => de.includes(g));
  return [...(ch.length ? [{ country: 'CH', gemeinden: ch }] : []), ...(ger.length ? [{ country: 'DE', gemeinden: ger }] : [])];
}

// The Sprungschanze's run-up (#80): runUp metres before the low edge x0, centred across it, facing up the ramp
// (th 0 = +x, the direction groundH raises it).
export function rampApproach(ramp, runUp) {
  return { x: ramp.x0 - runUp, z: (ramp.z0 + ramp.z1) / 2, th: 0 };
}

// #1728: the Sprungschanze's support frame -- `bays` stations along the deck from the first bay to the lip, a post 0.3 m
// in from each edge; `top` is the deck's rise above the ground there (none at x0: the deck lies on the ground)
export function rampPosts(ramp, bays) {
  const out = [];
  for (let k = 1; k <= bays; k++) {
    const x = ramp.x0 + (ramp.x1 - ramp.x0) * k / bays, top = ramp.h * k / bays;
    out.push({ x, z: ramp.z0 + 0.3, top }, { x, z: ramp.z1 - 0.3, top });
  }
  return out;
}
