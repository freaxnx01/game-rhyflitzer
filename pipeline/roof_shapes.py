"""Zürich roof records from swissBUILDINGS3D 3.0 (#1661 part 1).

Where the OSM data has no roof shape a Zürich house is a flat-topped box -- 9,734 of the frame's 29,848 buildings, most
of the Altstadt among them, though they really carry pitched clay roofs. This module measures the real roof over every
shipped building from the swisstopo LoD2 triangles and writes one small roof record per building into a sidecar:
shape name, ridge rise, mansard break and, per footprint edge, whether the roof slopes down to that wall (eaves) or the
wall rises to the roof (gable or party wall). The tiles and the page are not touched; parts 2 and 3 of #1661 bake the
records into the shipped tiles.

    python -m pipeline.roof_shapes build --tiles poc/webgpu-zuerich/data/tiles \
        --meta poc/webgpu-zuerich/data/meta.json --cache <dir> --out pipeline/roof_shapes_zuerich.json

A swisstopo tile is one 2.5 GB CityGML file; `xml.etree.iterparse` ran out of a 2 GB cap on it twice, because cleared
elements stay as shells under one huge anonymous building. The FME output writes one tag per line, so a line scan that
keeps the `posList` lines inside a `bldg:RoofSurface` reads the whole tile in 45 s with flat memory -- that is what
`read_roof_triangles` does. There is no roof-type attribute in the data: every number here is measured off the triangles.
"""
from __future__ import annotations

import argparse
import io
import json
import math
import re
import sys
import zipfile
from collections import Counter
from pathlib import Path
from typing import Iterator, NamedTuple

import numpy as np
import requests
import shapely

FLAT_TILT = 10.0        # degrees: a face tilted under this counts as flat
FLAT_SHARE = 0.7        # share of the roof area that must be flat for the whole roof to be flat
STEEP_TILT = 55.0       # degrees: the steep lower stage of a mansard roof
MANSARD_SHARE = 0.3     # share of the pitched area the steep faces must make for a mansard profile
RISE = (1.0, 8.0)       # m: the ridge rise is clamped to this
MIN_OVERLAP = 0.3       # m2: a triangle covering less of a footprint than this is not counted for it
MIN_PLAN_AREA = 0.02    # m2: a triangle with a smaller plan outline is noise
MIN_NZ = 0.05           # a face more vertical than this is a wall the data labels as roof
MIN_COVER = 0.5         # share of the footprint the roof triangles must cover for the building to be listed
LOW_COVER = 0.75        # share of the footprint under which a listed record is flagged in `lowCover`
MAX_RING = 40           # vertices: a longer footprint ring is not measured (the bake skips it too)
EAVES_CONE = 50.0       # degrees: how far a face may slope off an edge's outward normal and still make it eaves
INSET = 1.0             # m: how far inside an edge the roof over it is sampled
SHORT_EDGE = 1.5        # m: a shorter edge takes the role of its longer neighbour
NARROW_EDGE = 2.0       # m: under this only the edge's midpoint is sampled, not 25/50/75 %
EAVES_LEVEL = 0.2       # percentile of the pitched faces' lowest points that is the eaves level
RIDGE_LEVEL = 0.95      # percentile of the faces' highest points that is the ridge

STAC_ROOT = "https://data.geo.admin.ch/api/stac/v0.9"
COLLECTION = "ch.swisstopo.swissbuildings3d_3_0"
GML_ZIP_TYPE = "application/x.gml+zip"
ITEM_ID = re.compile(r"_(\d{4})_(\d{4}-\d{2})$")      # ..._<survey year>_<map sheet>


def log(message):
    print(message, file=sys.stderr, flush=True)


class RoofFace(NamedTuple):
    """One roof triangle: its plan outline in LV95, its upward unit normal and its height range."""

    poly: shapely.Polygon
    nx: float
    ny: float
    nz: float
    zmin: float
    zmax: float


def read_roof_triangles(lines) -> Iterator[np.ndarray]:
    """The roof polygons of a swissBUILDINGS3D CityGML stream as (n, 3) E/N/H arrays, closing vertex dropped.

    Only `gml:posList` lines inside a `bldg:RoofSurface` are read; wall, ground and unlabelled solids are skipped.
    The reader relies on the FME output's one-tag-per-line layout and raises on a `posList` that spans lines."""
    in_roof = False
    for line in lines:
        text = line.strip()
        if text.startswith("<bldg:RoofSurface"):
            in_roof = True
        elif text.startswith("</bldg:RoofSurface"):
            in_roof = False
        elif in_roof and text.startswith("<gml:posList"):
            yield _pos_list(text)


def _pos_list(text: str) -> np.ndarray:
    """The vertices of one `<gml:posList>...</gml:posList>` line, the repeated closing vertex dropped."""
    open_end = text.index(">") + 1
    close = text.find("</gml:posList")
    if close < 0:
        raise ValueError(f"posList not closed on its own line: {text[:60]}")
    ring = np.array(text[open_end:close].split(), float).reshape(-1, 3)
    return ring[:-1]


def face_of(vertices: np.ndarray) -> RoofFace | None:
    """One roof triangle as a RoofFace, or None when it carries no usable roof area.

    None for under three vertices, an invalid plan outline, a plan area under MIN_PLAN_AREA, or a face steeper than
    MIN_NZ allows (a wall that the data labels as roof). The normal is Newell's, flipped to point up."""
    if len(vertices) < 3:
        return None
    poly = shapely.Polygon(vertices[:, :2])
    if not poly.is_valid or poly.area < MIN_PLAN_AREA:
        return None
    normal = _newell(vertices)
    if normal[2] < MIN_NZ:
        return None
    return RoofFace(poly, *normal, float(vertices[:, 2].min()), float(vertices[:, 2].max()))


def _newell(vertices: np.ndarray) -> tuple[float, float, float]:
    """The unit normal of a planar polygon (Newell's method), flipped so it points up (nz > 0)."""
    following = np.roll(vertices, -1, axis=0)
    x, y, z = vertices.T
    xf, yf, zf = following.T
    normal = np.array([((y - yf) * (z + zf)).sum(), ((z - zf) * (x + xf)).sum(), ((x - xf) * (y + yf)).sum()])
    length = np.linalg.norm(normal)
    if length == 0:
        return (0.0, 0.0, 0.0)
    normal = normal / length
    if normal[2] < 0:
        normal = -normal
    return (float(normal[0]), float(normal[1]), float(normal[2]))


# ---------------------------------------------------------------- the roof over one building
#
# The measurement input is a list of (RoofFace, plan overlap in m2) pairs: every triangle that overlaps the building's
# footprint ring, weighted by how much of it does. Weights are true (sloped) areas -- the plan overlap divided by nz --
# so a steep band is not counted by its short shadow, and every percentile is weighted by them.


def profile(faces: list[tuple[RoofFace, float]]) -> dict:
    """The roof's profile: `{"kind": "flat"}`, or the kind with the ridge rise `rr` and the mansard break `rb`, in m
    above the eaves. Flat when at least FLAT_SHARE of the area tilts under FLAT_TILT; mansard when the steep faces
    make at least MANSARD_SHARE of the pitched area and other faces lie above them; else pitched."""
    weights = np.array([overlap / face.nz for face, overlap in faces])
    tilts = np.array([_tilt(face) for face, _ in faces])
    if weights[tilts < FLAT_TILT].sum() >= FLAT_SHARE * weights.sum():
        return {"kind": "flat"}

    pitched, steep = tilts >= FLAT_TILT, tilts >= STEEP_TILT
    lows = np.array([face.zmin for face, _ in faces])
    highs = np.array([face.zmax for face, _ in faces])
    eaves = _percentile(lows[pitched], weights[pitched], EAVES_LEVEL)
    rise = _clamp(_percentile(highs, weights, RIDGE_LEVEL) - eaves, *RISE)
    if not _is_mansard(weights, pitched, steep, (lows + highs) / 2):
        return {"kind": "pitched", "rr": round(rise, 1), "rb": None}
    brk = _clamp(_percentile(highs[steep], weights[steep], 0.5) - eaves, RISE[0], rise)
    return {"kind": "mansard", "rr": round(rise, 1), "rb": round(brk, 1)}


def _is_mansard(weights, pitched, steep, mids) -> bool:
    """A mansard profile: the steep faces carry enough of the pitched area, and the faces that are not steep sit above
    them -- without that second test a plain 58 degree gable would read as the steep stage of a mansard."""
    if weights[steep].sum() < MANSARD_SHARE * weights[pitched].sum():
        return False
    others = ~steep
    if not others.any():
        return False
    return np.average(mids[others], weights=weights[others]) > np.average(mids[steep], weights=weights[steep])


def edge_roles(ring: shapely.Polygon, faces: list[tuple[RoofFace, float]]) -> str:
    """One role per footprint edge in the ring's own order -- edge `i` runs from vertex `i` to vertex `i + 1`:
    `e` where the roof slopes down to that wall (eaves), `g` where the wall rises to the roof (gable or party wall).
    This is what puts the ridge of a row house parallel to the street and gives an L-shaped house two ridges."""
    corners = _ring_corners(ring)
    normals = _outward_normals(corners, ring.exterior.is_ccw)
    roles = [_edge_role(corners[i], corners[(i + 1) % len(corners)], normals[i], faces) for i in range(len(corners))]
    return "".join(_short_edges_follow_neighbours(corners, roles))


def roof_record(ring: shapely.Polygon, faces: list[tuple[RoofFace, float]]) -> list | None:
    """The sidecar record of one building -- `["flat"]`, `[name, rr, roles]` or `[name, rr, roles, rb]` -- or None when
    the roof over it cannot be measured: the footprint is covered under MIN_COVER, the ring has over MAX_RING vertices,
    or a pitched roof came out without a single eaves edge."""
    if len(_ring_corners(ring)) > MAX_RING:
        return None
    if _covered_area(ring, faces) < MIN_COVER * ring.area:
        return None

    measured = profile(faces)
    if measured["kind"] == "flat":
        return ["flat"]
    roles = edge_roles(ring, faces)
    if "e" not in roles:
        return None
    record = [_name(measured["kind"], roles), measured["rr"], roles]
    if measured["rb"] is not None:
        record.append(measured["rb"])
    return record


def _covered_area(ring: shapely.Polygon, faces: list[tuple[RoofFace, float]]) -> float:
    """How much of the footprint the roof triangles really cover, in m2 -- the union of their plan outlines, not the
    sum of the overlaps. A dormer sits in plan on the roof it is cut into, and swisstopo's triangulation overlaps
    itself here and there, so the sum runs over the footprint area and would let a half-measured roof pass MIN_COVER."""
    return shapely.union_all([face.poly for face, _ in faces]).intersection(ring).area


def _name(kind: str, roles: str) -> str:
    """The OSM `roof:shape` word for a profile and its edge roles: a gable side makes a gable, all eaves a hip.

    `gambrel` and `mansard` are measured here and kept in the record even though today's client collapses them into
    `gable` and `hipped` (`world_buildings.ROOF_KIND`, #1316): part 2 of #1661 bakes a two-stage roof mesh from the
    name and the `rb` break height, so a name collapsed here would have to be guessed back there."""
    if "g" in roles:
        return "gambrel" if kind == "mansard" else "gable"
    return "mansard" if kind == "mansard" else "hipped"


def _edge_role(start, end, normal, faces) -> str:
    """The role of one edge: `e` when at least half of the sampled points hit a pitched face sloping down off it.
    An edge with no roof under any sample point has no evidence for a gable and stays `e`, a plain slope."""
    votes = [_votes_eaves(point, normal, faces) for point in _sample_points(start, end, normal)]
    hits = [vote for vote in votes if vote is not None]
    if not hits:
        return "e"
    return "e" if 2 * sum(hits) >= len(hits) else "g"


def _sample_points(start, end, normal):
    """The points the roof is read at: 25/50/75 % along the edge and INSET inside it; a narrow edge only its middle."""
    start, end = np.array(start, float), np.array(end, float)
    fractions = (0.5,) if np.linalg.norm(end - start) < NARROW_EDGE else (0.25, 0.5, 0.75)
    return [shapely.Point(start + f * (end - start) - INSET * normal) for f in fractions]


def _votes_eaves(point, normal, faces) -> bool | None:
    """Whether the roof at one point slopes down off the edge -- None when no face covers the point at all."""
    face = _face_under(point, faces)
    if face is None:
        return None
    if _tilt(face) < FLAT_TILT:
        return False
    downslope = np.array([face.nx, face.ny])
    downslope = downslope / np.linalg.norm(downslope)
    return float(downslope @ normal) >= math.cos(math.radians(EAVES_CONE))


def _face_under(point, faces) -> RoofFace | None:
    """The face covering the point with the largest plan overlap, so a dormer never outvotes the roof it sits on."""
    covering = [(overlap, face) for face, overlap in faces if face.poly.covers(point)]
    if not covering:
        return None
    return max(covering, key=lambda pair: pair[0])[1]


def _short_edges_follow_neighbours(corners, roles) -> list[str]:
    """An edge under SHORT_EDGE is too short to sample reliably and takes the role of its longer neighbour."""
    lengths = [math.dist(corners[i], corners[(i + 1) % len(corners)]) for i in range(len(corners))]
    out = list(roles)
    for i, length in enumerate(lengths):
        if length >= SHORT_EDGE:
            continue
        before, after = (i - 1) % len(roles), (i + 1) % len(roles)
        out[i] = roles[before] if lengths[before] >= lengths[after] else roles[after]
    return out


def _outward_normals(corners, counter_clockwise: bool):
    """The outward unit normal of every edge: the edge direction turned away from the ring's inside."""
    normals = []
    for i, (x, y) in enumerate(corners):
        end_x, end_y = corners[(i + 1) % len(corners)]
        dx, dy = end_x - x, end_y - y
        length = math.hypot(dx, dy)
        if length == 0:                       # a repeated vertex: any direction, the short-edge rule overrides it
            normals.append(np.array([1.0, 0.0]))
            continue
        normal = np.array([dy, -dx]) if counter_clockwise else np.array([-dy, dx])
        normals.append(normal / length)
    return normals


def _ring_corners(ring: shapely.Polygon) -> list[tuple[float, float]]:
    """The ring's vertices in its own order, without the repeated closing one."""
    return list(ring.exterior.coords)[:-1]


def _tilt(face: RoofFace) -> float:
    """How far the face tilts off horizontal, in degrees."""
    return math.degrees(math.acos(min(1.0, face.nz)))


def _percentile(values, weights, share: float) -> float:
    """The weighted percentile: the smallest value whose cumulative weight reaches the given share."""
    order = np.argsort(values)
    sorted_values, sorted_weights = np.asarray(values)[order], np.asarray(weights)[order]
    cumulative = np.cumsum(sorted_weights) / sorted_weights.sum()
    return float(sorted_values[min(int(np.searchsorted(cumulative, share)), len(sorted_values) - 1)])


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


# ---------------------------------------------------------------- all buildings of the frame


def tile_rings(tiles_dir, origin: dict) -> dict[str, shapely.Polygon]:
    """Every shipped building's footprint ring in LV95, keyed by its id: `E = x + origin.E`, `N = origin.N - z`.
    The vertex order is the tile's own, so a record's roles line up with the ring the bake and the page read."""
    rings: dict[str, shapely.Polygon] = {}
    for path in sorted(Path(tiles_dir).glob("*.json")):
        for building in json.loads(path.read_text()).get("buildings", []):
            rings[str(building["id"])] = _lv95_ring(building["ring"], origin)
    return rings


def _lv95_ring(ring, origin: dict) -> shapely.Polygon:
    return shapely.Polygon([(x + origin["E"], origin["N"] - z) for x, z in ring])


def assign(rings: dict[str, shapely.Polygon], triangles) -> dict[str, list[tuple[RoofFace, float]]]:
    """Every roof triangle handed to each building ring whose footprint it covers by at least MIN_OVERLAP m2, with
    that overlap. A triangle over two houses counts for both: swisstopo's roofs do not stop at the OSM party wall."""
    ids = list(rings)
    tree = shapely.STRtree([rings[building_id] for building_id in ids])
    assigned: dict[str, list[tuple[RoofFace, float]]] = {}
    for vertices in triangles:
        face = face_of(vertices)
        if face is None:
            continue
        for index in tree.query(face.poly):
            building_id = ids[index]
            overlap = rings[building_id].intersection(face.poly).area
            if overlap >= MIN_OVERLAP:
                assigned.setdefault(building_id, []).append((face, overlap))
    return assigned


def records(rings: dict[str, shapely.Polygon], assigned) -> dict[str, list]:
    """The roof record of every building whose roof could be measured; the others stay as they are today."""
    measured = {}
    for building_id, faces in assigned.items():
        record = roof_record(rings[building_id], faces)
        if record is not None:
            measured[building_id] = record
    return measured


def low_coverage(rings: dict[str, shapely.Polygon], assigned, measured: dict[str, list]) -> list[str]:
    """The listed buildings whose footprint the roof triangles cover under LOW_COVER -- part of their roof is a guess
    (uncovered edges read as eaves), so the bake may prefer a hip or flat roof for them."""
    return sorted(
        building_id for building_id in measured
        if _covered_area(rings[building_id], assigned[building_id]) < LOW_COVER * rings[building_id].area
    )


def sidecar(measured: dict[str, list], items: list[dict], buildings: int, low_cover=()) -> dict:
    """The sidecar document: where the roofs come from, how many were listed per shape, the records by building id and
    the ids of the records measured over a poorly covered footprint."""
    names = Counter(record[0] for record in measured.values())
    return {
        "source": {"collection": COLLECTION, "items": items},
        "stats": {"buildings": buildings, "listed": len(measured), **{name: names[name] for name in sorted(names)}},
        "roofs": {building_id: measured[building_id] for building_id in sorted(measured)},
        "lowCover": sorted(low_cover),
    }


# ---------------------------------------------------------------- the source tiles and the build


def stac_items(lonlat_bbox) -> list[dict]:
    """The newest tiled CityGML item per swisstopo map sheet over the bbox, sorted by item id.

    Each item carries its `id`, `datetime`, the download `href` and the `sha256` the download is cached under.
    Items without a `<year>_<sheet>` suffix are the fullcoverage ones (all of Switzerland in one file) and are
    skipped, as are assets of another format or of the untiled variant."""
    params = {"bbox": ",".join(f"{v:.6f}" for v in lonlat_bbox), "limit": 100}
    url = f"{STAC_ROOT}/collections/{COLLECTION}/items"
    newest: dict[str, tuple[str, dict]] = {}
    while url:
        response = requests.get(url, params=params, timeout=60)
        response.raise_for_status()
        page = response.json()
        for feature in page.get("features", []):
            found = _tiled_gml(feature)
            if found is None:
                continue
            sheet, year, item = found
            if sheet not in newest or year > newest[sheet][0]:
                newest[sheet] = (year, item)
        url = next((link["href"] for link in page.get("links", []) if link.get("rel") == "next"), None)
        params = None       # the next link already carries the query
    return [item for _, item in sorted(newest.values(), key=lambda pair: pair[1]["id"])]


def _tiled_gml(feature: dict):
    """A feature's sheet, survey year and item dict, or None when it carries no tiled CityGML asset."""
    match = ITEM_ID.search(feature["id"])
    if not match:
        return None
    for asset in feature.get("assets", {}).values():
        if asset.get("type") == GML_ZIP_TYPE and asset.get("geoadmin:variant") == "tiled":
            return match.group(2), match.group(1), {
                "id": feature["id"],
                "datetime": feature.get("properties", {}).get("datetime"),
                "href": asset["href"],
                "sha256": _sha256_of(asset.get("checksum:multihash")),
            }
    return None


def _sha256_of(multihash: str | None) -> str:
    """The SHA-256 inside a STAC `checksum:multihash`, whose `1220` prefix says sha2-256, 32 bytes.

    Raises when the asset carries no sha2-256: the cache path is the hash, so without it every tile of the run would
    share one file name and later sheets would be measured off the first sheet's roofs."""
    if not multihash or not multihash.startswith("1220"):
        raise ValueError(f"asset has no sha2-256 checksum:multihash to cache it under: {multihash!r}")
    return multihash[4:]


def cached_download(item: dict, cache: Path) -> Path:
    """The item's zip in the cache, downloaded only when it is not there yet -- a tile is 185 to 258 MB."""
    cache.mkdir(parents=True, exist_ok=True)
    target = cache / f"{item['sha256']}.zip"
    if target.exists():
        return target
    log(f"roofs: downloading {item['id']}")
    with requests.get(item["href"], stream=True, timeout=600) as response:
        response.raise_for_status()
        part = target.with_suffix(".part")
        with open(part, "wb") as out:
            for chunk in response.iter_content(1 << 20):
                out.write(chunk)
        part.rename(target)
    log(f"roofs: downloaded {item['id']} -> {target.name}")
    return target


def gml_lines(zip_path: Path) -> Iterator[str]:
    """The CityGML member of a swisstopo tile zip as a line stream, so the 2.5 GB file is never held in memory."""
    with zipfile.ZipFile(zip_path) as archive:
        members = [name for name in archive.namelist() if name.lower().endswith(".gml")]
        if not members:
            raise ValueError(f"no .gml member in {zip_path.name}")
        with archive.open(members[0]) as member:
            yield from io.TextIOWrapper(member, encoding="utf-8", errors="replace")


def build(tiles_dir, meta_path, cache, out_path) -> dict:
    """Measure the roof over every shipped building and write the sidecar.

    The footprint rings come from the shipped tiles, the roof triangles from the newest swisstopo tile of every map
    sheet over the frame. Only the triangles that land on a footprint are kept, so the scan's memory stays flat."""
    meta = json.loads(Path(meta_path).read_text())
    rings = tile_rings(tiles_dir, meta["origin"])
    items = stac_items(meta["bbox"]["lonlat"])
    log(f"roofs: {len(rings)} footprints, {len(items)} swisstopo tiles")

    assigned: dict[str, list[tuple[RoofFace, float]]] = {}
    for item in items:
        log(f"roofs: scanning {item['id']}")
        zip_path = cached_download(item, Path(cache))
        found = assign(rings, read_roof_triangles(gml_lines(zip_path)))
        for building_id, faces in found.items():
            assigned.setdefault(building_id, []).extend(faces)
        log(f"roofs: scanned {item['id']}, {len(found)} buildings with roof triangles")

    measured = records(rings, assigned)
    document = sidecar(measured, items, len(rings), low_coverage(rings, assigned, measured))
    Path(out_path).write_text(json.dumps(document, ensure_ascii=False), encoding="utf-8")
    log(f"roofs: {document['stats']} -> {out_path}")
    return document


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    builder = sub.add_parser("build", help="measure every shipped building's roof and write the sidecar")
    builder.add_argument("--tiles", required=True, help="directory of the shipped tile json files")
    builder.add_argument("--meta", required=True, help="meta.json of the world (bbox and origin)")
    builder.add_argument("--cache", required=True, help="directory the swisstopo tile zips are cached in")
    builder.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    build(args.tiles, args.meta, args.cache, args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
