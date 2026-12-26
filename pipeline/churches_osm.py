"""#1717: the churches of the Zürich PoC frame -> poc/webgpu-zuerich/landmarks-churches.yaml.

OSM building=church|cathedral|chapel, or any building with amenity=place_of_worship + religion=christian; footprint
>= 120 m², centre inside the frame (data/index.json). A bell tower within 3 m of a nave is joined to it, the selection
polygon buffered 2 m. A candidate already replaced by a hand landmark (assets/landmarks/replaces.json) is skipped.
Input: a regional cut of the Swiss extract (`osmium extract -b ... -s simple`).

    python pipeline/churches_osm.py --pbf cut.osm.pbf --meta poc/webgpu-zuerich/data/meta.json \
        --frame poc/webgpu-zuerich/data/index.json --replaces poc/webgpu-zuerich/assets/landmarks/replaces.json \
        --tiles poc/webgpu-zuerich/data/tiles --out poc/webgpu-zuerich/landmarks-churches.yaml
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import shapely
import yaml

CHURCH_BUILDINGS = {"church", "cathedral", "chapel"}
MIN_AREA_M2 = 120.0
TOWER_JOIN_M = 3.0
SELECTION_BUFFER_M = 2.0


def is_candidate(tags: dict) -> bool:
    """A building that stands for one OSM church/cathedral/chapel, or any building used as a Christian place of worship."""
    building = tags.get("building")
    if building in CHURCH_BUILDINGS:
        return True
    if not building:
        return False
    return tags.get("amenity") == "place_of_worship" and tags.get("religion") == "christian"


def is_bell_tower(tags: dict) -> bool:
    return tags.get("building") == "bell_tower" or (tags.get("man_made") == "tower" and tags.get("tower:type") == "bell_tower")


def _entry_id(outline: dict) -> str:
    return f"church-r{outline['id']}" if outline.get("type") == "relation" else f"church-{outline['id']}"


def select_churches(outlines: list[dict], towers: list[dict], hand_replaced: set[int], frame: dict) -> tuple[list[dict], list[dict]]:
    """Candidate OSM outlines -> (entries for landmarks-churches.yaml, skipped with a reason)."""
    tower_polys = [shapely.Polygon(t["ring_lv95"]) for t in towers]
    entries = []
    skipped = []
    for outline in outlines:
        entry_id = _entry_id(outline)
        if outline["id"] in hand_replaced:
            skipped.append({"id": entry_id, "reason": "hand landmark"})
            continue
        poly = shapely.Polygon(outline["ring_lv95"])
        if poly.area < MIN_AREA_M2:
            skipped.append({"id": entry_id, "reason": "under 120 m²"})
            continue
        centre = poly.centroid
        if not (frame["e0"] <= centre.x <= frame["e1"] and frame["n0"] <= centre.y <= frame["n1"]):
            skipped.append({"id": entry_id, "reason": "outside frame"})
            continue
        joined = poly
        for tower_poly in tower_polys:
            if poly.distance(tower_poly) <= TOWER_JOIN_M:
                joined = joined.union(tower_poly)
        selection = joined.buffer(SELECTION_BUFFER_M)
        entries.append({
            "id": entry_id,
            "osm": outline["id"],
            "name": outline["tags"].get("name"),
            "tags": outline["tags"],
            "select": {"polygon": [list(c) for c in selection.exterior.coords[:-1]]},
            "expect": {"min_count": 1},
            "mode": "block",
        })
    return entries, skipped


def to_yaml_entries(entries: list[dict], tiles_gwr: dict, grid: dict, origin: dict) -> list[dict]:
    """Church entries (select_churches) -> landmarks-churches.yaml `landmarks:` items, with `name` and `meta` filled in."""
    out = []
    for entry in entries:
        name = entry["name"] or f"Kirche {entry['osm']}"
        osm_key = str(entry["osm"])
        year = None
        tile = None
        for tile_id, gwr in tiles_gwr.items():
            record = gwr.get(osm_key)
            if record is not None:
                year = record.get("year")
                tile = tile_id
                break
        out.append({
            "id": entry["id"],
            "name": name,
            "select": entry["select"],
            "expect": entry["expect"],
            "mode": entry["mode"],
            "meta": {
                "osm": entry["osm"],
                "religion": entry["tags"].get("religion"),
                "denomination": entry["tags"].get("denomination"),
                "year": year,
                "tile": tile,
            },
        })
    return out


def _outline(nodes) -> list:
    """A ring's node locations; a closed ring's repeated last node is dropped so the polygon is not degenerate."""
    points = [n.location for n in nodes]
    return points[:-1] if len(points) > 1 and nodes[0].ref == nodes[-1].ref else points


def read_osm(pbf: Path, meta: dict) -> tuple[list[dict], list[dict]]:
    """OSM building ways/relations with a church-like or bell-tower tag -> (outlines, towers), world coords dropped: `ring_lv95`.
    `with_areas()` turns a closed way or a multipolygon relation into one `Area`, so both shapes are read from the same
    loop (a relation's combined outer ring, not just its member ways). The pre-filter also admits `man_made`, not just
    `building`: `is_bell_tower` recognizes a standalone tower (`man_made=tower` + `tower:type=bell_tower`) with no
    `building` tag at all, which a `building`-only filter would drop before `is_bell_tower` ever saw it."""
    import osmium
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin = meta["origin"]
    outlines: list[dict] = []
    towers: list[dict] = []
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_areas() \
        .with_filter(osmium.filter.KeyFilter("building", "man_made"))
    for obj in processor:
        if not obj.is_area():
            continue
        tags = dict(obj.tags)
        candidate = is_candidate(tags)
        tower = is_bell_tower(tags)
        if not candidate and not tower:
            continue
        rings = list(obj.outer_rings())
        if not rings:
            continue
        points = _outline(rings[0])
        if len(points) < 3 or not all(p.valid() for p in points):
            continue
        ring = [list(transformer.transform(p.lon, p.lat)) for p in points]
        record = {"id": obj.orig_id(), "type": "way" if obj.from_way() else "relation", "tags": tags, "ring_lv95": ring}
        (outlines if candidate else towers).append(record)
    return outlines, towers


def _read_json(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def _lv95_frame(frame_world: dict, grid: dict, origin: dict) -> dict:
    """index.json's world-metre `frame` -> LV95 bounds, via the meta.json origin: e = origin.E + x, n = origin.N - z."""
    return {
        "e0": origin["E"] + frame_world["x0"], "e1": origin["E"] + frame_world["x1"],
        "n0": origin["N"] - frame_world["z1"], "n1": origin["N"] - frame_world["z0"],
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--frame", required=True, type=Path, help="data/index.json (the frame and tile grid)")
    parser.add_argument("--replaces", required=True, type=Path, help="assets/landmarks/replaces.json (hand landmarks)")
    parser.add_argument("--tiles", required=True, type=Path, help="data/tiles (for GWR year lookup)")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)

    meta = json.loads(args.meta.read_text(encoding="utf-8"))
    index = json.loads(args.frame.read_text(encoding="utf-8"))
    grid = index["tile"]
    frame = _lv95_frame(index["frame"], grid, meta["origin"])
    replaces = _read_json(args.replaces, {})
    hand_replaced = {bid for ids in replaces.values() for bid in ids}

    outlines, towers = read_osm(args.pbf, meta)
    entries, skipped = select_churches(outlines, towers, hand_replaced, frame)

    tiles_gwr = {}
    if args.tiles.is_dir():
        for tile_path in sorted(args.tiles.glob("*.json")):
            tile = json.loads(tile_path.read_text(encoding="utf-8"))
            if "gwr" in tile:
                tiles_gwr[tile_path.stem] = tile["gwr"]

    landmarks = to_yaml_entries(entries, tiles_gwr, grid, meta["origin"])
    landmarks_yaml = yaml.safe_load((Path(__file__).parent.parent / "poc" / "webgpu-zuerich" / "landmarks.yaml").read_text(encoding="utf-8")) \
        if (Path(__file__).parent.parent / "poc" / "webgpu-zuerich" / "landmarks.yaml").exists() else {"crs": "EPSG:2056", "origin": meta["origin"]}
    doc = {
        "crs": "EPSG:2056",
        "origin": landmarks_yaml.get("origin", {"e": meta["origin"]["E"], "n": meta["origin"]["N"], "h": 399}),
        "landmarks": [{k: v for k, v in lm.items() if k != "id"} | {"id": lm["id"]} for lm in landmarks],
        "skipped": skipped,
    }
    args.out.write_text(yaml.safe_dump(doc, allow_unicode=True, sort_keys=False), encoding="utf-8")
    print(f"{len(landmarks)} churches, {len(skipped)} skipped -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
