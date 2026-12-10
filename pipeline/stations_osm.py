"""#1568: the railway stations of the Zürich PoC slice -> tests/fixtures/poc-zuerich/stations.json.

railway=station|halt nodes, ways and closed ways (S-Bahn, SZU, funicular such as the Polybahn); not tram or bus stops, not
station=subway. A station mapped several times under one name (node + building, platform nodes of Zürich HB) is merged to one entry.
Input: a regional cut of the Swiss extract (`osmium extract -b ... -s simple`); output world x/z of the PoC frame (data/meta.json).

    python pipeline/stations_osm.py --pbf cut.osm.pbf --meta tests/fixtures/poc-zuerich/meta.json --out tests/fixtures/poc-zuerich/stations.json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

KINDS = {"station": "Bahnhof", "halt": "Haltestelle"}
FUNICULAR = "Standseilbahn"
EXCLUDED_STATION_TYPES = {"subway", "tram", "bus"}
KIND_RANK = {"Bahnhof": 0, FUNICULAR: 1, "Haltestelle": 2}


def classify(tags) -> str | None:
    """The kind label of a station-like object (Bahnhof / Haltestelle / Standseilbahn), None for everything else."""
    kind = KINDS.get(tags.get("railway"))
    if kind is None or not tags.get("name"):
        return None
    station_type = tags.get("station")
    if station_type in EXCLUDED_STATION_TYPES:
        return None
    return FUNICULAR if station_type == "funicular" else kind


def to_world(lon: float, lat: float, origin: dict, transformer) -> tuple[float, float]:
    """WGS84 -> PoC world x/z: x = E - origin.E, z = -(N - origin.N)."""
    east, north = transformer.transform(lon, lat)
    return east - origin["E"], -(north - origin["N"])


def inside(x: float, z: float, bbox: list[float], origin: dict) -> bool:
    east, north = x + origin["E"], origin["N"] - z
    return bbox[0] <= east <= bbox[2] and bbox[1] <= north <= bbox[3]


def _preference(record: dict) -> tuple:
    """Smaller wins: the real station kind, then the station node before an area outline, then the lowest id."""
    return (KIND_RANK[record["kind"]], 0 if record["type"] == "node" else 1, record["id"])


def merge_by_name(records: list[dict]) -> list[dict]:
    """One entry per name: the preferred record, sorted by name. `type` is dropped from the result."""
    best: dict[str, dict] = {}
    for record in records:
        known = best.get(record["name"])
        if known is None or _preference(record) < _preference(known):
            best[record["name"]] = record
    return [{k: v for k, v in rec.items() if k != "type"} for rec in sorted(best.values(), key=lambda r: r["name"])]


def _outline(way) -> list:
    """The way's node locations; a closed way's repeated last node is dropped so the centroid is not pulled towards it."""
    points = [n.location for n in way.nodes]
    return points[:-1] if len(points) > 1 and way.nodes[0].ref == way.nodes[-1].ref else points


def read_stations(pbf: Path, meta: dict) -> list[dict]:
    import osmium
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin, bbox = meta["origin"], meta["bbox"]["lv95"]
    records = []
    processor = osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.KeyFilter("railway"))
    for obj in processor:
        if not (obj.is_node() or obj.is_way()):
            continue
        kind = classify(obj.tags)
        if kind is None:
            continue
        points = [obj.location] if obj.is_node() else _outline(obj)
        if not points or not all(p.valid() for p in points):
            continue
        lon = sum(p.lon for p in points) / len(points)
        lat = sum(p.lat for p in points) / len(points)
        x, z = to_world(lon, lat, origin, transformer)
        if inside(x, z, bbox, origin):
            records.append({"name": obj.tags["name"], "kind": kind, "x": round(x, 1), "z": round(z, 1),
                            "id": obj.id, "type": "node" if obj.is_node() else "way"})
    return merge_by_name(records)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    stations = read_stations(args.pbf, json.loads(args.meta.read_text(encoding="utf-8")))
    args.out.write_text(json.dumps({"stations": stations}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(stations)} stations -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
