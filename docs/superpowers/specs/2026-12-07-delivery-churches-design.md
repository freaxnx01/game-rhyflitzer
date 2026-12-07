# Churches and chapels as delivery destinations (#1068)

Follow-up to #1035. Written in headless quick mode: no questions were asked, every call below is the agent's own
and is listed under Assumptions in the issue body.

## Intent

The delivery mode favours public buildings (`DELIV.publicShare` in `delivery.js:10`, pool built at
`delivery.js:98`). Today those are school, kindergarten, station, gym, pool and Werkhof. Churches and chapels are
landmarks every player knows in their village, so they make good, readable destinations ("Kirche · Kirchgasse,
Stein").

## Goals

- Buildings that are churches or chapels in OSM carry `use: "church"` or `use: "chapel"` in
  `data/world_hochrhein.json`.
- The order label names them: EN "Church" / "Chapel", DE "Kirche" / "Kapelle" (`strings.js` `delivKind`).
- They join the existing public-building pool; no new weighting.

## Non-goals

- No change to `DELIV.publicShare` or the pick logic. 34 more public buildings (83 to 117) dilute schools within
  the public pool, see Consequences.
- No new world buildings. The Reformierte Kirche Stein (OSM way 88836292) is not in the world file (#716;
  `chlandmarks.js:9-11` keeps only a collider rect for it), so it stays no destination.
- No mosque or other non-Christian worship site: the issue asks for churches and chapels. (The one mosque in the
  extract, Bad Säckingen, is not in the world file anyway.)
- No shrines, grottos or wayside crosses.

## Approaches

1. **Two kinds, `church` and `chapel`, in the existing backfill (chosen).** A new `classify` rule in
   `pipeline/backfill_building_uses.py`; labels from the same `delivKind` map. Fits #1035 exactly; the label tells
   the player which building to look for.
2. One kind `church` for both. One string less, but a chapel labelled "Kirche" is wrong on the map and the player
   looks for a tower that isn't there.
3. A separate `worship` pass or a new field. More code for no gain; `use` already is the mechanism.

## Classification

`classify(tags)` keeps all existing rules first (so a school stays a school), then:

- `building` in `church`, `cathedral` gives `church`; `building=chapel` gives `chapel`;
- else `amenity=place_of_worship` with `religion` absent or `christian`, and `building` not `shrine`, gives `church`;
- a worship match whose `name` contains `kapelle` (also the misspelling `kappelle`, case-insensitive) becomes
  `chapel` (the Kalvarienbergkapelle is tagged `building=church`).

The rest of the backfill (own tag, else smallest classified site area, else a classified node inside the footprint)
is unchanged.

## Data

The CI runner has no `pipeline/cache/osm/hochrhein.osm.pbf` (gitignored, built by `osm.py cut` on a big node), so
the implementing agent cannot re-run the backfill. The agent box ran the new rule against that cache on
2026-12-07: 34 buildings, church 24, chapel 10, nothing else changed. The plan carries that id-to-use map and a
patch step that adds only `use` to exactly those ids. Anyone with the cache can re-run the backfill instead; the
result must match.

The swissBUILDINGS3D replacements keep their OSM footprints in the world file: Fridolinskapelle Sisseln
(171822707, chapel) and Kath. Kirche Hl. Bruder Klaus Stein (407386050, church) are both in the map.
