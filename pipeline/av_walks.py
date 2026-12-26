#!/usr/bin/env python3
"""#1634: Zürich sidewalks and traffic islands from the Amtliche Vermessung (AV) Bodenbecking, fetched from
geodienste.ch's av_0 WFS (ms:LCSF) and written as a frame-wide sidecar (poc/webgpu-zuerich/data/walks.json) in world
metres, for the tile pipeline to clip into the tile data.

    python av_walks.py --meta ../poc/webgpu-zuerich/data/meta.json --global ../poc/webgpu-zuerich/data/global.json \
        --out ../build/walks.json --cache ../cache/av

A walk is the cover class Trottoir (sidewalk) or Verkehrsinsel (traffic island), fetched per 500 m square of the
tiles frame, server-side filtered on `Art`. Rings are deduped by their GML id (first wins), split free of the water
bodies (the game draws its own bridge decks there), and dropped under MIN_AREA. Licence: Amtliche Vermessung
(c) Kanton Zürich, via geodienste.ch, Freie Nutzung (OGD).
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree

import shapely

WFS_URL = "https://geodienste.ch/db/av_0/deu"
SOURCE = "Amtliche Vermessung Kanton Zürich (geodienste.ch av_0, LCSF)"
SQUARE = 500.0          # m: the WFS is queried in squares this big
MIN_AREA = 1.0          # m2: a sliver under this is dropped
RETRIES = 3
TIMEOUT = 120

NS = {
    "wfs": "http://www.opengis.net/wfs/2.0",
    "gml": "http://www.opengis.net/gml/3.2",
    "ms": "http://mapserver.gis.umn.edu/mapserver",
}
GML_ID = f"{{{NS['gml']}}}id"

KIND_BY_ART = {"Trottoir": "trottoir", "Verkehrsinsel": "insel"}


def _pos_list(text: str) -> list[tuple[float, float]]:
    values = [float(v) for v in text.split()]
    points = [(values[i], values[i + 1]) for i in range(0, len(values), 2)]
    if len(points) > 1 and points[0] == points[-1]:
        points = points[:-1]
    return points


def _rings(polygon_el) -> list[list[tuple[float, float]]]:
    rings = []
    exterior = polygon_el.find("gml:exterior/gml:LinearRing/gml:posList", NS)
    rings.append(_pos_list(exterior.text))
    for interior in polygon_el.findall("gml:interior/gml:LinearRing/gml:posList", NS):
        rings.append(_pos_list(interior.text))
    return rings


def parse_gml(xml: bytes) -> tuple[list[dict], int, int]:
    """The ms:LCSF members of a WFS GetFeature response: `{"id", "art", "rings"}` (LV95 tuples, exterior first), plus
    the response's numberMatched/numberReturned (int)."""
    root = ElementTree.fromstring(xml)
    matched = int(root.get("numberMatched"))
    returned = int(root.get("numberReturned"))
    features = []
    for member in root.findall("wfs:member/ms:LCSF", NS):
        art = member.find("ms:Art", NS).text
        polygon = member.find("ms:msGeometry/gml:Polygon", NS)
        if polygon is not None:
            features.append({"id": member.get(GML_ID), "art": art, "rings": _rings(polygon)})
            continue
        # a gml:MultiSurface: one feature per surface member, `id~0`, `id~1`, ... (stable across squares, so the
        # dedupe by id still drops the copies a neighbouring square returns)
        parts = member.findall("ms:msGeometry/gml:MultiSurface/gml:surfaceMember/gml:Polygon", NS)
        for index, part in enumerate(parts):
            features.append({"id": f"{member.get(GML_ID)}~{index}", "art": art, "rings": _rings(part)})
    return features, matched, returned


def to_world(rings: list[list[tuple[float, float]]], origin: dict) -> list[list[list[float]]]:
    """LV95 rings to world metres: x = E - origin.E, z = origin.N - N (north flipped to the game's +z = south)."""
    return [[[round(e - origin["E"], 2), round(origin["N"] - n, 2)] for e, n in ring] for ring in rings]


def _polygon_parts(geom) -> list:
    if geom.is_empty:
        return []
    if isinstance(geom, shapely.Polygon):
        return [geom]
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, shapely.Polygon) and not g.is_empty]


def _ring_of(polygon) -> list[list[float]]:
    coords = [[round(x, 2), round(z, 2)] for x, z in polygon.exterior.coords]
    return coords[:-1] if len(coords) > 1 and coords[0] == coords[-1] else coords


def _holes_of(polygon) -> list[list[list[float]]]:
    holes = []
    for interior in polygon.interiors:
        coords = [[round(x, 2), round(z, 2)] for x, z in interior.coords]
        holes.append(coords[:-1] if len(coords) > 1 and coords[0] == coords[-1] else coords)
    return holes


def walks_from(features: list[dict], origin: dict, water_rings: list) -> list[dict]:
    """The deduped (by id, first wins), water-cut, area-filtered walk records of `features`: `{id, kind, ring, holes}`
    in world metres. A feature split by the water cut becomes one record per surviving part, `id#0`, `id#1`, ...
    (plain `id` when exactly one part survives)."""
    water = shapely.union_all([shapely.make_valid(shapely.Polygon(ring)) for ring in water_rings]) if water_rings else None
    seen = set()
    walks = []
    for feature in features:
        if feature["id"] in seen or feature["art"] not in KIND_BY_ART:
            continue
        seen.add(feature["id"])
        rings = to_world(feature["rings"], origin)
        polygon = shapely.make_valid(shapely.Polygon(rings[0], rings[1:]))
        if water is not None:
            polygon = polygon.difference(water)
        parts = [part for part in _polygon_parts(polygon) if part.area >= MIN_AREA]
        kind = KIND_BY_ART[feature["art"]]
        for index, part in enumerate(parts):
            walk_id = feature["id"] if len(parts) == 1 else f"{feature['id']}#{index}"
            walks.append({"id": walk_id, "kind": kind, "ring": _ring_of(part), "holes": _holes_of(part)})
    return walks


def _filter_xml(e0: float, n0: float, e1: float, n1: float) -> str:
    return (
        '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2">'
        "<fes:And>"
        "<fes:BBOX><fes:ValueReference>msGeometry</fes:ValueReference>"
        '<gml:Envelope srsName="urn:ogc:def:crs:EPSG::2056">'
        f"<gml:lowerCorner>{e0} {n0}</gml:lowerCorner><gml:upperCorner>{e1} {n1}</gml:upperCorner>"
        "</gml:Envelope></fes:BBOX>"
        "<fes:Or>"
        '<fes:PropertyIsEqualTo><fes:ValueReference>Art</fes:ValueReference><fes:Literal>Trottoir</fes:Literal></fes:PropertyIsEqualTo>'
        '<fes:PropertyIsEqualTo><fes:ValueReference>Art</fes:ValueReference><fes:Literal>Verkehrsinsel</fes:Literal></fes:PropertyIsEqualTo>'
        "</fes:Or>"
        "</fes:And>"
        "</fes:Filter>"
    )


def _request_xml(session, e0: float, n0: float, e1: float, n1: float) -> bytes:
    params = {
        "SERVICE": "WFS", "VERSION": "2.0.0", "REQUEST": "GetFeature", "TYPENAMES": "ms:LCSF",
        "SRSNAME": "urn:ogc:def:crs:EPSG::2056", "FILTER": _filter_xml(e0, n0, e1, n1),
    }
    last_error = None
    for _ in range(RETRIES):
        try:
            response = session.get(WFS_URL, params=params, timeout=TIMEOUT)
            response.raise_for_status()
            return response.content
        except Exception as error:  # noqa: BLE001 -- retried, then re-raised below
            last_error = error
    raise last_error


def fetch_square(session, e0: float, n0: float, e1: float, n1: float, cache: Path | None) -> list[dict]:
    """The raw LCSF features of one square (`parse_gml`'s features), from `cache/<e0>_<n0>.gml` when given and
    present, else fetched and (when `cache` is given) written there. Raises when the server truncated the response
    (`numberMatched != numberReturned`): a cap on the result set, not every sidewalk in the square."""
    cache_file = Path(cache) / f"{int(e0)}_{int(n0)}.gml" if cache else None
    if cache_file and cache_file.exists():
        xml = cache_file.read_bytes()
    else:
        xml = _request_xml(session, e0, n0, e1, n1)
    features, matched, returned = parse_gml(xml)
    if matched != returned:
        raise RuntimeError(f"truncated response for square {e0},{n0}: numberMatched={matched} numberReturned={returned}")
    if cache_file and not cache_file.exists():
        cache_file.parent.mkdir(parents=True, exist_ok=True)
        cache_file.write_bytes(xml)
    return features


def _squares(x0: float, z0: float, x1: float, z1: float):
    e = x0
    while e < x1:
        n = z0
        e1 = min(e + SQUARE, x1)
        while n < z1:
            n1 = min(n + SQUARE, z1)
            yield e, n, e1, n1
            n = n1
        e = e1


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--meta", required=True, type=Path)
    parser.add_argument("--global", dest="global_file", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--cache", type=Path, default=None)
    args = parser.parse_args(argv)

    import requests

    meta = json.loads(args.meta.read_text())
    origin = meta["origin"]
    x0, z0, x1, z1 = meta["bbox"]["lv95"]
    global_doc = json.loads(args.global_file.read_text())
    water_rings = [ring for body in global_doc.get("water", []) for ring in body.get("rings", [])]

    session = requests.Session()
    features = []
    for e0, n0, e1, n1 in _squares(x0, z0, x1, z1):
        square_features = fetch_square(session, e0, n0, e1, n1, args.cache)
        features.extend(square_features)
        print(f"square {int(e0)},{int(n0)}: {len(square_features)} features", file=sys.stderr)

    walks = walks_from(features, origin, water_rings)
    counts = {kind: sum(1 for w in walks if w["kind"] == kind) for kind in ("trottoir", "insel")}
    print(f"walks: {counts}", file=sys.stderr)

    doc = {"version": 1, "source": SOURCE, "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"), "walks": walks}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(doc, separators=(",", ":")))


if __name__ == "__main__":
    main()
