"""#1900: the street trees of the city tree register -> data/trees/<i>_<j>.json sidecars (TRE1).

The register of the Stadt Zürich Open Data catalogue, two WFS layers (both CC0): the **Bauminventar**
(`geo_bauminventar`, height for every tree, city and private, 37.8k of them TLM3D-derived without a
species) as the base, joined with the **Baumkataster** (`geo_baumkataster`, the trees GSZ manages, with
the measured crown diameter) within 1 m; a kataster point with no inventory point within 2 m (a newer
planting) becomes a tree of its own. The trees on ground road ribbons, against house walls and inside
OSM forests are dropped, the rest are tiled into the PoC's tile grid, one sidecar per tile, ordered so
that a prefix is an even thinning (surveyed trees first).

    python pipeline/trees_zuerich.py --fetch --build build/trees --data poc/webgpu-zuerich/data

The join and the drop tests build indexes of every point, so the bake needs about 1 GB: run it under a
memory cap so a runaway cannot take the machine down:

    systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 \
        pipeline/.venv/bin/python pipeline/trees_zuerich.py --fetch --build build/trees --data poc/webgpu-zuerich/data
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import urlencode

import shapely
from scipy.spatial import cKDTree

# m: a Baumkataster point this close to an inventory point donates its crown (and its genus when the
# inventory's is unbekannt); with no inventory point within OWN_RADIUS it becomes a tree of its own.
# Between the two it is the same tree, but not close enough to donate anything: dropped.
JOIN_RADIUS = 1.0
OWN_RADIUS = 2.0
CROWN_OF_HEIGHT = 0.62    # the mean ratio of the joined pairs (the design doc): crown = 0.62 * height
HEIGHT_OF_CROWN = 1.6     # the inverse, for a kataster-only tree: height = 1.6 * crown
CROWN_MIN, CROWN_MAX = 1.5, 18.0
OWN_HEIGHT_MIN, OWN_HEIGHT_MAX = 4.0, 30.0

CONIFER_GENERA = frozenset({
    "Picea", "Pinus", "Abies", "Larix", "Cedrus", "Taxus", "Thuja", "Chamaecyparis", "Cupressus",
    "Pseudotsuga", "Sequoia", "Sequoiadendron", "Tsuga", "Metasequoia", "Juniperus",
})

TLM = "TLM3D"   # the genauigkeit value of the swissTLM3D-derived points: no species, not surveyed


def tree_class(genus) -> int:
    """1 = conifer (a genus of the list), 0 = broadleaf -- everything else, including unbekannt and empty."""
    return 1 if genus and str(genus).split()[0] in CONIFER_GENERA else 0


def to_world(e: float, n: float, origin: dict) -> tuple[float, float]:
    """LV95 E/N -> PoC world x/z: x = E - origin.E, z = -(N - origin.N)."""
    return e - origin["E"], -(n - origin["N"])


def _point(feature) -> tuple[float, float] | None:
    """The feature's LV95 position, or None for a feature without a finite one."""
    coordinates = (feature.get("geometry") or {}).get("coordinates") or []
    if len(coordinates) < 2:
        return None
    try:
        e, n = float(coordinates[0]), float(coordinates[1])
    except (TypeError, ValueError):
        return None
    return (e, n) if math.isfinite(e) and math.isfinite(n) else None


def _props(feature) -> dict:
    return feature.get("properties") or {}


def _number(value) -> float | None:
    try:
        out = float(value)
    except (TypeError, ValueError):
        return None
    return out if math.isfinite(out) else None


def _genus(latin) -> str:
    """The genus of a Latin species or genus name (the Bauminventar carries the full species, the
    Baumkataster the genus): its first word, "" for unbekannt or nothing."""
    words = str(latin or "").split()
    return "" if not words or words[0].lower() == "unbekannt" else words[0]


def _clamp(value, low, high) -> float:
    return max(low, min(high, value))


def join_trees(inventar: list, kataster: list, origin: dict) -> list:
    """The register's trees as `[x, z, height, crown, kind, surveyed]` records in world metres, x/z and
    every size rounded to 0.1 m.

    `inventar` and `kataster` are the WFS features (see the module docstring). Every inventory point
    becomes a tree of its `hoehe`; a kataster point within JOIN_RADIUS of one donates its
    `kronendurchmesser` (and its genus when the inventory's is unbekannt), without such a match the
    crown is `clamp(0.62 * hoehe, 1.5, 18)`; a kataster point with no inventory point within OWN_RADIUS
    becomes its own tree of `clamp(1.6 * kronendurchmesser, 4, 30)`, surveyed. `kind` is tree_class of
    the genus, `surveyed` 1 unless the inventory's `genauigkeit` starts with TLM3D.
    """
    trees = []
    for feature in inventar:
        at = _point(feature)
        height = _number(_props(feature).get("hoehe"))
        if at is None or height is None:
            continue
        props = _props(feature)
        trees.append({"e": at[0], "n": at[1], "height": height, "crown": None,
                      "genus": _genus(props.get("baumart_lat")),
                      "surveyed": not str(props.get("genauigkeit", "")).startswith(TLM), "donor": None})

    near = cKDTree([(tree["e"], tree["n"]) for tree in trees]) if trees else None
    inventory_count = len(trees)   # the miss answer of the tree is this, however many own trees get appended
    for feature in kataster:
        at = _point(feature)
        crown = _number(_props(feature).get("kronendurchmesser"))
        if at is None or crown is None:
            continue
        genus = _genus(_props(feature).get("baumgattunglat"))
        # cKDTree.query answers the inventory count for "no point within the bound"; without any inventory tree every
        # kataster point is one of its own
        distance, index = near.query(at, k=1, distance_upper_bound=OWN_RADIUS) if near else (math.inf, inventory_count)
        if index == inventory_count:
            trees.append({"e": at[0], "n": at[1], "height": _clamp(HEIGHT_OF_CROWN * crown, OWN_HEIGHT_MIN, OWN_HEIGHT_MAX),
                          "crown": crown, "genus": genus, "surveyed": True, "donor": None})
        elif distance <= JOIN_RADIUS and (trees[index]["donor"] is None or distance < trees[index]["donor"][0]):
            trees[index]["donor"] = (distance, crown, genus)

    records = []
    for tree in trees:
        if tree["donor"] is not None:
            _, crown, genus = tree["donor"]
            tree["crown"] = crown
            if not tree["genus"]:
                tree["genus"] = genus
        if tree["crown"] is None:
            tree["crown"] = _clamp(CROWN_OF_HEIGHT * tree["height"], CROWN_MIN, CROWN_MAX)
        x, z = to_world(tree["e"], tree["n"], origin)
        records.append([round(x, 1), round(z, 1), round(tree["height"], 1), round(tree["crown"], 1),
                        tree_class(tree["genus"]), 1 if tree["surveyed"] else 0])
    return records


# ---------------------------------------------------------------- drops, tiling, output

BUILDING_MARGIN = 1.0   # m: a tree this close to a building outline (or inside it) is dropped


def _ring(thing) -> list | None:
    """The thing's ring as [(x, z), ...], or None when there is no usable one."""
    ring = thing.get("ring") if isinstance(thing, dict) else None
    if not isinstance(ring, list) or len(ring) < 3:
        return None
    try:
        return [(float(p[0]), float(p[1])) for p in ring]
    except (TypeError, ValueError, IndexError):
        return None


def _blocked(records: list, geoms: list, predicate) -> list:
    """The records with none of `geoms` meeting it (predicate(geom, shapely point))."""
    if not geoms:
        return list(records)
    index = shapely.STRtree(geoms)
    out = []
    for record in records:
        point = shapely.Point(record[0], record[1])
        if not any(predicate(geoms[i], point) for i in index.query(point)):
            out.append(record)
    return out


def drop_blocked(records: list, roads: list, buildings: list, forests: list) -> list:
    """`records` without the trees the city cannot have drawn there: on a ground road ribbon (layer 0,
    no bridge, no tunnel, `w/2` around the centre line), within BUILDING_MARGIN of a building outline
    (inside counts) and inside a forest ring (the forest scatter already fills it). A tree on a bridge
    road or a tunnel road stays, and one further than the margin from every wall."""
    ribbons = []
    for road in roads:
        if road.get("bridge") or road.get("tunnel") or (road.get("layer") or 0) != 0:
            continue
        pts = road.get("pts") or []
        if len(pts) < 2:
            continue
        ribbons.append(shapely.LineString([(float(p[0]), float(p[1])) for p in pts]).buffer((road.get("w") or 4) / 2))
    houses = [shapely.Polygon(ring).buffer(BUILDING_MARGIN) for ring in map(_ring, buildings) if ring]
    woods = [shapely.Polygon(ring) for ring in map(_ring, forests) if ring]
    kept = _blocked(records, ribbons, shapely.intersects)
    kept = _blocked(kept, houses, shapely.intersects)
    return _blocked(kept, woods, shapely.contains)


def _fnv(text: str) -> int:
    """FNV-1a (32 bit) of a string: the hash order of a tile's trees."""
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h = ((h ^ byte) * 0x01000193) & 0xFFFFFFFF
    return h


def tile_rows(records: list, tile: dict) -> dict:
    """The records bucketed into the grid's half-open tiles, `{"i_j": rows}` for every tile that holds
    any. Rows are `[x, z, height, crown, kind]`; the surveyed trees come first, then the TLM-derived,
    each group in FNV-1a order of "x,z" — so any prefix is an even, stable thinning and the same input
    always gives the same file. Records outside the grid fall out."""
    buckets: dict[str, list] = {}
    for record in records:
        i = math.floor((record[0] - tile["x0"]) / tile["size"])
        j = math.floor((record[1] - tile["z0"]) / tile["size"])
        if 0 <= i < tile["cols"] and 0 <= j < tile["rows"]:
            buckets.setdefault(f"{i}_{j}", []).append(record)
    order = lambda r: (0 if r[5] else 1, _fnv(f"{r[0]},{r[1]}"))
    return {tile_id: [record[:5] for record in sorted(bucket, key=order)]
            for tile_id, bucket in buckets.items()}


def with_empty_tiles(rows_by_tile: dict, tile_ids) -> dict:
    """`rows_by_tile` plus an empty row list for every id in `tile_ids` without trees: every tile gets a
    sidecar, so the page never asks for a missing file (a 404 is a console error, and the page tests
    fail on any)."""
    return {**{tile_id: [] for tile_id in tile_ids}, **rows_by_tile}


def _load_features(path: Path) -> list:
    return json.loads(path.read_text(encoding="utf-8")).get("features") or []


def log(msg) -> None:
    print(msg, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- the WFS and the bake

WFS = "https://www.ogd.stadt-zuerich.ch/wfs/geoportal/"   # + the service; ogd. without www. does not resolve
INVENTAR_TYPENAME = "Bauminventar:bauminventar"                   # geo_bauminventar
KATASTER_TYPENAME = "Baumkataster:baumkataster_baumstandorte"     # geo_baumkataster
INVENTAR_FILE = "bauminventar.geojson"
KATASTER_FILE = "baumkataster.geojson"
SOURCES = (
    "Stadt Zürich Open Data, Bauminventar (geo_bauminventar), CC0",
    "Stadt Zürich Open Data, Baumkataster (geo_baumkataster), CC0",
)
# LV95 bbox of the PoC frame (data/meta.json -> bbox.lv95)
FRAME = (2679000, 1243500, 2687500, 1250000)
PAGE = 10000    # features asked per WFS page


def wfs_url(typename: str, hits: bool = False, start: int = 0, count: int = PAGE) -> str:
    """A GetFeature URL for the frame in EPSG:2056, one page of `count` features (or just the count)."""
    service, layer = typename.split(":")
    q = {"SERVICE": "WFS", "VERSION": "1.1.0", "REQUEST": "GetFeature", "TYPENAME": layer,
         "outputFormat": "GeoJSON", "srsName": "EPSG:2056",
         "BBOX": "%s,%s,%s,%s,urn:ogc:def:crs:EPSG::2056" % FRAME}
    if hits:
        q["RESULTTYPE"] = "hits"
    else:
        q["MAXFEATURES"] = str(count)
        q["STARTINDEX"] = str(start)
    return WFS + service + "?" + urlencode(q, safe=":,")


def _hit_count(session, typename: str) -> int | None:
    """How many features the layer holds in the frame, or None when the WFS does not answer it."""
    try:
        r = session.get(wfs_url(typename, hits=True), timeout=300)
        r.raise_for_status()
        found = re.search(r'numberOfFeatures="(\d+)"', r.text)
        return int(found.group(1)) if found else None
    except Exception as error:      # noqa: BLE001 - a layer without a count is still fetched page by page
        log(f"trees: no hit count for {typename} ({error}); paging until a short page")
        return None


def fetch_layer(session, typename: str, out: Path, count: int = PAGE) -> int:
    """One WFS layer of the frame, paged, written as the GeoJSON `out`; skipped when it exists."""
    if out.exists():
        n = len(_load_features(out))
        log(f"trees: {out} exists ({n} features), not fetching")
        return n
    total = _hit_count(session, typename)
    feats, start = [], 0
    while True:
        r = session.get(wfs_url(typename, start=start, count=count), timeout=300)
        r.raise_for_status()
        page = r.json().get("features") or []
        feats += page
        log(f"trees: {typename} page at {start}: {len(page)} features")
        if not page or (total is None and len(page) < count) or (total is not None and len(feats) >= total):
            break
        start += len(page)
    if total is not None and len(feats) != total:
        log(f"trees: WARNING {typename} gave {len(feats)} of {total} features")
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".part")
    tmp.write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False), encoding="utf-8")
    tmp.rename(out)
    log(f"trees: wrote {len(feats)} features to {out}")
    return len(feats)


def fetch_layers(build: Path) -> None:
    import requests

    with requests.Session() as session:
        fetch_layer(session, INVENTAR_TYPENAME, build / INVENTAR_FILE)
        fetch_layer(session, KATASTER_TYPENAME, build / KATASTER_FILE)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--fetch", action="store_true",
                        help="download both WFS layers of the frame into --build first (skipped for files that exist)")
    parser.add_argument("--build", required=True, type=Path, help="the dir with the two WFS GeoJSON files")
    parser.add_argument("--data", required=True, type=Path,
                        help="the PoC's data dir (meta.json, index.json, tiles/); trees/ is written next to them")
    args = parser.parse_args(argv)

    if args.fetch:
        fetch_layers(args.build)
    inventar = _load_features(args.build / INVENTAR_FILE)
    kataster = _load_features(args.build / KATASTER_FILE)
    meta = json.loads((args.data / "meta.json").read_text(encoding="utf-8"))
    index = json.loads((args.data / "index.json").read_text(encoding="utf-8"))
    roads, buildings, forests = [], [], []
    for path in sorted((args.data / "tiles").glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        roads += doc.get("roads") or []
        buildings += doc.get("buildings") or []
        forests += doc.get("forests") or []

    records = join_trees(inventar, kataster, meta["origin"])
    kept = drop_blocked(records, roads, buildings, forests)
    populated = tile_rows(kept, index["tile"])
    rows_by_tile = with_empty_tiles(populated, [path.stem for path in (args.data / "tiles").glob("*.json")])

    out = args.data / "trees"
    out.mkdir(parents=True, exist_ok=True)
    for tile_id, rows in sorted(rows_by_tile.items()):
        (out / f"{tile_id}.json").write_text(
            json.dumps({"format": "TRE1", "trees": rows}, separators=(",", ":")) + "\n", encoding="utf-8")
    fetched = datetime.fromtimestamp((args.build / INVENTAR_FILE).stat().st_mtime).astimezone().isoformat(timespec="seconds")
    counts = {"inventar": len(inventar), "kataster": len(kataster), "trees": len(kept),
              "dropped": len(records) - len(kept), "tiles": len(populated)}
    (out / "meta.json").write_text(
        json.dumps({"format": "TRE1", "sources": list(SOURCES), "fetched": fetched, "counts": counts}, indent=1) + "\n",
        encoding="utf-8")
    log(f"trees: {len(kept)} of {len(records)} trees -> {len(rows_by_tile)} sidecars ({len(populated)} with trees) in {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
