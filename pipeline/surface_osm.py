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
