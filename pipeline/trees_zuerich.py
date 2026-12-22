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

import math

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
    for feature in kataster:
        at = _point(feature)
        crown = _number(_props(feature).get("kronendurchmesser"))
        if at is None or crown is None:
            continue
        genus = _genus(_props(feature).get("baumgattunglat"))
        # cKDTree.query answers len(trees) for "no point within the bound"; without any inventory tree every
        # kataster point is one of its own
        distance, index = near.query(at, k=1, distance_upper_bound=OWN_RADIUS) if near else (math.inf, len(trees))
        if index == len(trees):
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
