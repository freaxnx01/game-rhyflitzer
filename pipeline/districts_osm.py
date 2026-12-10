"""#1569: the Stadtkreise (admin_level 9, named `Kreis N`, Kreis 1 `Altstadt` and Kreis 5 `Industriequartier` carry it in alt_name) and
the 34 statistical Quartiere (admin_level 10) of the City of Zürich -> tests/fixtures/poc-zuerich/districts.json.

A Quartier counts only when it lies inside a Kreis (OSM has other admin_level 10 areas); its Kreis is the one it overlaps most.
Polygons are in PoC world metres (x = E - origin.E, z = -(N - origin.N)), clipped to the slice plus MARGIN_M and simplified to ~2 m.
Input: `osmium tags-filter switzerland.osm.pbf r/boundary=administrative -o boundaries.osm.pbf` (that keeps the member ways and nodes).

    python pipeline/districts_osm.py --pbf boundaries.osm.pbf --meta tests/fixtures/poc-zuerich/meta.json --out tests/fixtures/poc-zuerich/districts.json
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

KREIS_LEVEL = "9"
QUARTIER_LEVEL = "10"
MARGIN_M = 100.0
SIMPLIFY_M = 2.0
KREIS_RE = re.compile(r"^Kreis (\d{1,2})$")


def kreis_number(tags) -> int | None:
    """The Stadtkreis number from `name` or `alt_name` ('Kreis 4'), None for any other area."""
    for key in ("name", "alt_name"):
        match = KREIS_RE.match(tags.get(key, ""))
        if match:
            return int(match.group(1))
    return None


def _rings(polygon) -> list:
    return [[[round(x, 1), round(z, 1)] for x, z in ring.coords] for ring in [polygon.exterior, *polygon.interiors]]


def _polys(geom) -> list:
    polygons = [geom] if geom.geom_type == "Polygon" else [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]
    return [_rings(p) for p in polygons if not p.is_empty]


def read_districts(pbf: Path, meta: dict) -> dict:
    import osmium
    import shapely
    import shapely.ops
    import shapely.wkb
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
    origin, bbox = meta["origin"], meta["bbox"]["lv95"]
    clip = shapely.box(bbox[0] - origin["E"] - MARGIN_M, origin["N"] - bbox[3] - MARGIN_M,
                       bbox[2] - origin["E"] + MARGIN_M, origin["N"] - bbox[1] + MARGIN_M)

    def to_world(lon, lat, *_):
        east, north = transformer.transform(lon, lat)
        return east - origin["E"], -(north - origin["N"])

    factory = osmium.geom.WKBFactory()
    areas = []   # (level, rel id, tags, world geometry)
    processor = osmium.FileProcessor(str(pbf)).with_areas(osmium.filter.KeyFilter("boundary"))
    for obj in processor:
        if not obj.is_area() or obj.from_way() or obj.tags.get("admin_level") not in (KREIS_LEVEL, QUARTIER_LEVEL):
            continue
        geom = shapely.ops.transform(to_world, shapely.wkb.loads(factory.create_multipolygon(obj), hex=True))
        areas.append((obj.tags["admin_level"], obj.orig_id(), dict(obj.tags), geom))

    kreise = [(kreis_number(t), i, g) for level, i, t, g in areas if level == KREIS_LEVEL and kreis_number(t) is not None]
    out = {"kreise": [], "quartiere": []}
    for number, rel_id, geom in sorted(kreise, key=lambda k: k[0]):
        clipped = geom.intersection(clip).simplify(SIMPLIFY_M)
        if not clipped.is_empty:
            out["kreise"].append({"kreis": number, "name": f"Kreis {number}", "id": rel_id, "polys": _polys(clipped)})
    for level, rel_id, tags, geom in sorted(areas, key=lambda a: a[2].get("name", "")):
        if level != QUARTIER_LEVEL or "name" not in tags:
            continue
        overlaps = [(geom.intersection(kg).area, number) for number, _, kg in kreise]
        area, number = max(overlaps, default=(0.0, None))
        clipped = geom.intersection(clip).simplify(SIMPLIFY_M)
        if area > 0.5 * geom.area and not clipped.is_empty:
            out["quartiere"].append({"name": tags["name"], "kreis": number, "id": rel_id, "polys": _polys(clipped)})
    return out


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    data = read_districts(args.pbf, json.loads(args.meta.read_text(encoding="utf-8")))
    args.out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(data['kreise'])} Kreise, {len(data['quartiere'])} Quartiere -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
