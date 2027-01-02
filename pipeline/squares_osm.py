#!/usr/bin/env python3
"""#1719: Zürich's squares and pedestrian areas from OSM (Overpass) -> build/squares.json, a sidecar for the WebGPU PoC
(poc/webgpu-zuerich/tools/tile-squares.mjs clips it into the committed tiles).

A square is `place=square`, `highway=pedestrian` + `area=yes` (or a pedestrian multipolygon relation), or
`area:highway=pedestrian|footway` -- paved only (gravel/grass squares are left to the park ground, #1555), not a
bridge/tunnel/covered/indoor area, not a carriageway `area:highway` or a traffic island. Overlaps are dissolved by
priority (`area:highway` > `highway=pedestrian` > `place=square`) and water is cut out. This is the pipeline's one
deliberate exception to "never use the public Overpass API" (osm.py): the full regional cut only exists on
agent-jobs, so a one-off Overpass query is the only source this script's own run can build from (#1719 A3).

    python squares_osm.py --meta ../poc/webgpu-zuerich/data/meta.json --global ../poc/webgpu-zuerich/data/global.json \
        --out ../build/squares.json --cache ../build/squares-overpass.json

Licence: data (c) OpenStreetMap contributors, ODbL.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np
import requests
import shapely

import geo
from parks_osm import GRAVEL, GRASS

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "rhyflitzer-poc-squares"
RETRY_COUNT = 3
RETRY_WAIT = 30.0
TIMEOUT = 180

MIN_AREA = 4.0        # m2: a sliver left after dissolving or cutting out water is not a square
AREA_HIGHWAY_OK = {"pedestrian", "footway"}
SETT = {"sett", "cobblestone", "unhewn_cobblestone"}
TONE_BY_ID = {"r15900079": "quartzite"}   # the Sechseläutenplatz: Vals quartzite, which its OSM tags do not say
PRIORITY = ("area_highway", "pedestrian", "square")   # highest first: what a lower one loses to a higher one


def _blocked(tags: dict) -> bool:
    """Bridges, non-ground layers, tunnels, covered or indoor areas: none of these are a square the car can drive past."""
    if tags.get("bridge", "no") != "no":
        return True
    if tags.get("layer", "0") != "0":
        return True
    if tags.get("tunnel", "no") != "no":
        return True
    if tags.get("covered") == "yes" or tags.get("indoor") == "yes":
        return True
    return False


def _tone(tags: dict) -> str:
    surface = tags.get("surface", "")
    if surface in SETT:
        return "sett"
    if surface == "asphalt":
        return "asphalt"
    return "slabs"


def classify(tags: dict) -> tuple[str, str] | None:
    """(source, tone) for a square/pedestrian-area element, else None. `source` is 'area_highway', 'pedestrian' or
    'square' -- the dissolve priority order."""
    if _blocked(tags):
        return None
    area_highway = tags.get("area:highway")
    if area_highway is not None:
        if area_highway not in AREA_HIGHWAY_OK:
            return None
        return "area_highway", _tone(tags)
    if tags.get("highway") == "pedestrian":
        if tags.get("area") != "yes" and tags.get("type") != "multipolygon":
            return None   # a closed footpath, not a mapped area
        return "pedestrian", _tone(tags)
    if tags.get("place") == "square":
        surface = tags.get("surface", "")
        if surface in GRAVEL or surface in GRASS:
            return None   # the park ground already draws these (#1555)
        return "square", _tone(tags)
    return None


def ways_of(element: dict) -> list[int]:
    """The OSM way ids of the element's own outline: the way itself, or a relation's `outer` member ways."""
    if element.get("type") == "way":
        return [element["id"]]
    if element.get("type") == "relation":
        return [m["ref"] for m in element.get("members", []) if m.get("type") == "way" and m.get("role") == "outer"]
    return []


def elem_id(element: dict) -> str:
    return f"{'w' if element.get('type') == 'way' else 'r'}{element['id']}"


def _coords(points) -> list:
    return [(p["lon"], p["lat"]) for p in (points or []) if p is not None]


def _polygons(geom) -> list:
    return [g for g in getattr(geom, "geoms", [geom]) if isinstance(g, shapely.Polygon) and not g.is_empty]


def _valid_polygons(geom):
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
    parts = _polygons(geom)
    if not parts:
        return None
    return parts[0] if len(parts) == 1 else shapely.MultiPolygon(parts)


def polygons(element: dict):
    """A way or relation's own polygon (lon/lat), or None without one: a way needs a closed ring of >= 4 points; a
    relation is its `outer` members polygonized, minus its `inner` members polygonized. Invalid rings are repaired
    with `make_valid`; non-polygon parts are dropped."""
    if element.get("type") == "way":
        coords = _coords(element.get("geometry"))
        if len(coords) < 4 or coords[0] != coords[-1]:
            return None
        return _valid_polygons(shapely.Polygon(coords))
    if element.get("type") == "relation":
        outers, inners = [], []
        for member in element.get("members", []):
            if member.get("type") != "way":
                continue
            coords = _coords(member.get("geometry"))
            if len(coords) < 2:
                continue
            (outers if member.get("role") == "outer" else inners).append(shapely.LineString(coords))
        if not outers:
            return None
        outer = shapely.unary_union(_polygons(shapely.polygonize(outers)))
        if outer.is_empty:
            return None
        if inners:
            inner = shapely.unary_union(_polygons(shapely.polygonize(inners)))
            outer = outer.difference(inner)
        return _valid_polygons(outer)
    return None


def _project(geom, frame: geo.Frame):
    """lon/lat -> world x/z (geo.Frame.to_game), vectorised over every coordinate of `geom`."""
    def transform(coords):
        x, z = frame.to_game(coords[:, 0], coords[:, 1])
        return np.column_stack([x, z])
    return shapely.transform(geom, transform)


def dissolve(items: list) -> list:
    """`items`: `[(source, tone, way_ids, elem_id, geom)]` (geom in world metres). Each item's geometry has the union
    of every higher-priority item's own geometry subtracted (A6); items of the same priority do not affect each
    other. Returns `[(tone, way_ids, elem_id, geom)]`, higher-priority sources first."""
    by_source: dict = {source: [] for source in PRIORITY}
    for item in items:
        by_source[item[0]].append(item)
    higher = shapely.Polygon()
    out = []
    for source in PRIORITY:
        entries = by_source[source]
        for _, tone, way_ids, eid, geom in entries:
            g = geom.difference(higher) if not higher.is_empty else geom
            if not g.is_empty:
                out.append((tone, way_ids, eid, g))
        if entries:
            higher = shapely.union(higher, shapely.unary_union([entry[4] for entry in entries]))
    return out


def minus_water(geom, water_rings: list):
    """`geom` with every ring of `water_rings` ([[x, z], ...], world metres) cut out (#1545: the Limmat, Sihl and lake
    are bridge decks the PoC draws itself, not paving)."""
    rings = [ring for ring in water_rings if len(ring) >= 3]
    if not rings:
        return geom
    # #1634 (av_walks.py) found global.json water rings that self-cross ("unable to assign free hole to a shell"
    # from unary_union): each ring is repaired before the union.
    water = shapely.unary_union([shapely.make_valid(shapely.Polygon(ring)) for ring in rings])
    return geom.difference(water) if not water.is_empty else geom


def _ring(coords) -> list:
    return [[round(x, 2), round(z, 2)] for x, z in list(coords)[:-1]]


def records(elements: list, frame: geo.Frame, water_rings: list) -> list:
    """The square records of `elements` (Overpass `out geom` ways/relations): `{ id, ways, tone, ring, holes }`,
    world metres, multipolygons split into one record per part (`#k` suffix from the second part on), parts under
    MIN_AREA dropped."""
    items = []
    for element in elements:
        classified = classify(element.get("tags") or {})
        if classified is None:
            continue
        source, tone = classified
        tone = TONE_BY_ID.get(elem_id(element), tone)
        raw = polygons(element)
        if raw is None or raw.is_empty:
            continue
        geom = _project(raw, frame)
        if geom.is_empty:
            continue
        items.append((source, tone, ways_of(element), elem_id(element), geom))
    out = []
    for tone, way_ids, eid, geom in dissolve(items):
        geom = minus_water(geom, water_rings)
        if geom.is_empty:
            continue
        parts = sorted(_polygons(geom), key=lambda poly: -poly.area)
        for k, poly in enumerate(parts):
            if poly.area < MIN_AREA:
                continue
            out.append({
                "id": eid if k == 0 else f"{eid}#{k}",
                "ways": way_ids,
                "tone": tone,
                "ring": _ring(poly.exterior.coords),
                "holes": [_ring(ring.coords) for ring in poly.interiors],
            })
    return out


def build_query(bbox) -> str:
    w, s, e, n = bbox
    box = f"{s},{w},{n},{e}"
    area_highway = "|".join(sorted(AREA_HIGHWAY_OK))
    return (
        f'[out:json][timeout:{TIMEOUT}];\n(\n'
        f'  way["place"="square"]({box});\n'
        f'  relation["place"="square"]({box});\n'
        f'  way["highway"="pedestrian"]["area"="yes"]({box});\n'
        f'  relation["highway"="pedestrian"]["type"="multipolygon"]({box});\n'
        f'  way["area:highway"~"^({area_highway})$"]({box});\n'
        f'  relation["area:highway"~"^({area_highway})$"]({box});\n'
        f');\nout geom;'
    )


def fetch(query: str, cache: Path | None = None, post=requests.post, sleep=time.sleep) -> dict:
    """The Overpass JSON for `query`: `cache`'s content when it already exists (no network at all), else POSTed to
    OVERPASS_URL, three tries RETRY_WAIT s apart. Writes `cache` after a successful fetch. Raises RuntimeError
    without touching `cache` when every try fails."""
    if cache and Path(cache).exists():
        return json.loads(Path(cache).read_text(encoding="utf-8"))
    last_error = None
    for attempt in range(RETRY_COUNT):
        if attempt:
            sleep(RETRY_WAIT)
        try:
            response = post(OVERPASS_URL, data={"data": query}, timeout=TIMEOUT, headers={"User-Agent": USER_AGENT})
            response.raise_for_status()
            doc = response.json()
        except Exception as error:  # noqa: BLE001 -- any transport/HTTP/JSON failure is a retryable Overpass failure
            last_error = error
            continue
        if cache:
            Path(cache).parent.mkdir(parents=True, exist_ok=True)
            Path(cache).write_text(json.dumps(doc), encoding="utf-8")
        return doc
    raise RuntimeError(f"Overpass unreachable after {RETRY_COUNT} tries: {last_error}")


def main_with(post, argv=None, sleep=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--meta", required=True, type=Path, help="data/meta.json: the frame's bbox and origin")
    ap.add_argument("--global", dest="global_", required=True, type=Path, help="data/global.json: the frame's water")
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--cache", default=None, type=Path, help="raw Overpass JSON: read when it exists, written after a fetch")
    a = ap.parse_args(argv)
    meta = json.loads(a.meta.read_text(encoding="utf-8"))
    global_doc = json.loads(a.global_.read_text(encoding="utf-8"))
    frame = geo.Frame(meta["origin"]["lat"], meta["origin"]["lon"])
    water_rings = [ring for body in global_doc.get("water", []) for ring in body.get("rings", [])]
    query = build_query(meta["bbox"]["lonlat"])
    fetch_kwargs = {"post": post}
    if sleep is not None:
        fetch_kwargs["sleep"] = sleep
    doc = fetch(query, a.cache, **fetch_kwargs)
    elements = doc.get("elements", [])
    squares = records(elements, frame, water_rings)
    by_source = Counter(classify(element.get("tags") or {})[0] for element in elements if classify(element.get("tags") or {}))
    by_tone = Counter(square["tone"] for square in squares)
    out_doc = {
        "version": 1,
        "source": "OpenStreetMap (Overpass)",
        "fetched": dt.datetime.now(dt.timezone.utc).date().isoformat(),
        "counts": {"squares": len(squares), "bySource": dict(by_source), "byTone": dict(by_tone)},
        "squares": squares,
    }
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(out_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"squares {len(squares)} (from {len(elements)} elements): by source {dict(by_source)}, by tone {dict(by_tone)}", file=sys.stderr)
    return 0


def main(argv=None) -> int:
    return main_with(requests.post, argv, time.sleep)


if __name__ == "__main__":
    sys.exit(main())
