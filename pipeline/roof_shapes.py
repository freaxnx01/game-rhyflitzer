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

from typing import Iterator, NamedTuple

import numpy as np
import shapely

FLAT_TILT = 10.0        # degrees: a face tilted under this counts as flat
FLAT_SHARE = 0.7        # share of the roof area that must be flat for the whole roof to be flat
STEEP_TILT = 55.0       # degrees: the steep lower stage of a mansard roof
MANSARD_SHARE = 0.3     # share of the pitched area the steep faces must make for a mansard profile
RISE = (1.0, 8.0)       # m: the ridge rise is clamped to this
MIN_PLAN_AREA = 0.02    # m2: a triangle with a smaller plan outline is noise
MIN_NZ = 0.05           # a face more vertical than this is a wall the data labels as roof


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
