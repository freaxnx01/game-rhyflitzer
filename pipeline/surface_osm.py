"""#2442: the OSM `surface` tags of the Zürich PoC frame -> `sf` on the tile roads and data/surfaces.json (SFC1).

OSM says what most roads are made of (74 % of the frame's highway ways carry `surface`): the material id rides on the
tile road records (`sf`, patched in place by `origId`; absent means asphalt, only ids 1-5 are written), and the paved
areas (pedestrian ways, squares, parking, pitches, playgrounds, landuse) go to `surfaces.json` for the bake, which the
page does not load. Input: a regional cut of the Swiss extract (`osmium extract -b ... -s simple`); output world x/z
of the frame (data/meta.json).

    python pipeline/surface_osm.py --pbf build/cut.osm.pbf --meta build/meta.json \
        --out poc/webgpu-zuerich/data/surfaces.json --tiles poc/webgpu-zuerich/data/tiles
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from stations_osm import to_world

MATERIALS = ("asphalt", "sett", "paving", "gravel", "grass", "soil")

# The spec's table (#2439 A): every OSM `surface` value per material id; values outside it (wood, metal) get no id.
_SURFACE_VALUES = (
    ("asphalt", "paved", "chipseal"),
    ("sett", "cobblestone", "unhewn_cobblestone"),
    ("paving_stones", "concrete", "concrete:plates", "concrete:lanes", "stone"),
    ("fine_gravel", "gravel", "compacted", "pebblestone"),
    ("grass", "grass_paver"),
    ("ground", "dirt", "earth", "unpaved", "mud", "sand", "woodchips"),
)
_SURFACE_ID = {value: sf for sf, values in enumerate(_SURFACE_VALUES) for value in values}

MIN_AREA_M2 = 20


def material_id(surface: str | None) -> int | None:
    """The material id (MATERIALS) of an OSM `surface` value, None for every value outside the table."""
    return _SURFACE_ID.get(surface)


def _is_area(tags) -> bool:
    """A closed way the bake fills with the surface material instead of a photo-only guess."""
    if tags.get("highway") == "pedestrian" or tags.get("place") == "square" or tags.get("amenity") == "parking":
        return True
    if tags.get("leisure") in ("pitch", "playground"):
        return True
    return "landuse" in tags


def _ring(pts) -> list:
    """The way's points as a ring: the closing point of a closed way is dropped."""
    return pts[:-1] if len(pts) > 1 and pts[0] == pts[-1] else list(pts)


def _ring_area(ring) -> float:
    """The shoelace area of a ring in m2."""
    return abs(sum(ring[i][0] * ring[i - 1][1] - ring[i - 1][0] * ring[i][1] for i in range(len(ring)))) / 2


def surface_records(ways: list[dict]) -> dict:
    """The tagged ways as {"ways": {str(id): material id}, "areas": [{"sf": id, "ring": [[x, z], ...]}]}.

    `ways` are `{id, pts, closed, tags}` with the points in world metres. A way with a `highway` tag whose `surface`
    is in the table goes to `ways` (an area-tagged way such as a pedestrian square goes to both); a closed way of the
    area tags with an area of at least 20 m2 becomes an `areas` entry, its ring without the closing point, rounded
    to 0.1 m. A way without a mapped `surface` is in neither: its tile road loses a stale `sf` (patch_tiles), an open
    way is never an area.
    """
    out = {"ways": {}, "areas": []}
    for w in ways:
        sf = material_id((w.get("tags") or {}).get("surface"))
        if sf is None or "id" not in w:
            continue
        if "highway" in (w.get("tags") or {}):
            out["ways"][str(w["id"])] = sf
        if w.get("closed") and _is_area(w.get("tags") or {}):
            ring = _ring(w["pts"])
            if _ring_area(ring) >= MIN_AREA_M2:
                out["areas"].append({"sf": sf, "ring": [[round(x, 1), round(z, 1)] for x, z in ring]})
    return out


def read_ways(pbf: Path, meta: dict) -> list[dict]:
    """The `surface`-tagged ways of the extract, `{id, pts, closed, tags}` with the points in world metres."""
    import osmium
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]
    ways = []
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.KeyFilter("surface"))
    for obj in processor:
        if not obj.is_way():
            continue
        pts = [to_world(n.location.lon, n.location.lat, origin, transformer) if n.location.valid() else None
               for n in obj.nodes]
        if None in pts:
            continue
        ways.append({"id": obj.id, "pts": pts, "closed": obj.is_closed(), "tags": dict(obj.tags)})
    return ways


def patch_tiles(tiles_dir: Path, ways: dict) -> dict:
    """`sf` (1-5) onto the tile roads by `origId` (as strings); absent or asphalt removes a stale `sf`.

    A tile whose roads keep their `sf` state is left as it was. Returns {"roads", "tagged", "non_asphalt"}.
    """
    counts = {"roads": 0, "tagged": 0, "non_asphalt": 0}
    for path in sorted(tiles_dir.glob("*.json")):
        tile = json.loads(path.read_text(encoding="utf-8"))
        changed = False
        for road in tile.get("roads") or []:
            counts["roads"] += 1
            if "origId" not in road:
                continue
            sf = ways.get(str(road["origId"]))
            if sf is None:                         # the way carries no surface now: a stale sf goes
                if "sf" in road:
                    del road["sf"]
                    changed = True
                continue
            counts["tagged"] += 1
            if not sf:                            # asphalt: absent means asphalt
                if "sf" in road:
                    del road["sf"]
                    changed = True
                continue
            counts["non_asphalt"] += 1
            if road.get("sf") != sf:
                road["sf"] = sf
                changed = True
        if changed:
            path.write_text(json.dumps(tile, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return counts


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--tiles", type=Path)
    args = parser.parse_args(argv)
    records = surface_records(read_ways(args.pbf, json.loads(args.meta.read_text(encoding="utf-8"))))
    areas = records["areas"]
    args.out.write_text(json.dumps({"format": "SFC1", "materials": MATERIALS, "areas": areas},
                                   ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(areas)} surfaced areas -> {args.out}", file=sys.stderr)
    if args.tiles:
        counts = patch_tiles(args.tiles, records["ways"])
        share = counts["tagged"] / counts["roads"] if counts["roads"] else 0
        print(f"{counts['tagged']} of {counts['roads']} tile roads carry a surface ({share:.0%}), "
              f"{counts['non_asphalt']} of them non-asphalt -> {args.tiles}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
