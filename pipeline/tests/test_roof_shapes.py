"""Zürich roof records from swissBUILDINGS3D (#1661 part 1): the CityGML line scan, the profile and the edge roles."""
import numpy as np
import pytest
import shapely

import roof_shapes as RS

GML = """<bldg:WallSurface gml:id="w">
<gml:posList>0 0 0 10 0 0 10 0 5 0 0 0</gml:posList>
</bldg:WallSurface>
<bldg:RoofSurface gml:id="r">
\t<gml:posList>0 0 5 10 0 5 10 5 8 0 0 5</gml:posList>
</bldg:RoofSurface>
<gml:posList>0 0 0 10 0 0 10 10 0 0 0 0</gml:posList>""".splitlines()


def test_ReadRoofTriangles_OnlyRoofSurfacePolygons():
    tris = list(RS.read_roof_triangles(GML))
    assert len(tris) == 1 and tris[0].shape == (3, 3) and tris[0][2].tolist() == [10.0, 5.0, 8.0]


def test_ReadRoofTriangles_UnclosedPosList_Raises():
    with pytest.raises(ValueError):
        list(RS.read_roof_triangles(["<bldg:RoofSurface>", "<gml:posList>0 0 5 10 0 5"]))


def test_FaceOf_Sloped_NormalUpAndHeights_Wall_None():
    f = RS.face_of(np.array([[0, 0, 5], [10, 0, 5], [10, 5, 8.0]]))
    assert f.nz > 0 and f.ny < 0 and (f.zmin, f.zmax) == (5.0, 8.0) and f.poly.area == pytest.approx(25)
    assert RS.face_of(np.array([[0, 0, 0], [10, 0, 0], [10, 0, 5.0]])) is None


# ---------------------------------------------------------------- profile and edge roles

BOX = shapely.Polygon([(0, 0), (8, 0), (8, 12), (0, 12)])     # edges: south, east, north, west


def slab(x0, y0, x1, y1, z_at):
    """A rectangle as two roof triangles, each paired with its plan overlap -- the input of a roof measurement."""
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    pairs = []
    for triangle in ([0, 1, 2], [0, 2, 3]):
        vertices = np.array([[x, y, z_at(x, y)] for x, y in (corners[i] for i in triangle)], float)
        face = RS.face_of(vertices)
        pairs.append((face, face.poly.area))
    return pairs


def flat_roof():
    return slab(0, 0, 8, 12, lambda x, y: 10.0)


def gable_ns():
    """A row house sloping to the south and the north only; ridge along the east-west axis at y = 6."""
    return slab(0, 0, 8, 6, lambda x, y: 10 + y * 0.8) + slab(0, 6, 8, 12, lambda x, y: 10 + (12 - y) * 0.8)


def steep_gable_ns():
    """The same shape at 58 degrees: steep faces, but nothing above them."""
    return slab(0, 0, 8, 6, lambda x, y: 10 + y * 1.6) + slab(0, 6, 8, 12, lambda x, y: 10 + (12 - y) * 1.6)


def mansard_ns():
    """1 m steep bands along the south and north walls, a shallow top above them."""
    return (slab(0, 0, 8, 1, lambda x, y: 10 + y * 3) + slab(0, 11, 8, 12, lambda x, y: 10 + (12 - y) * 3)
            + slab(0, 1, 8, 6, lambda x, y: 13 + (y - 1) * 0.3) + slab(0, 6, 8, 11, lambda x, y: 13 + (11 - y) * 0.3))


def pyramid():
    """Four faces of a 10 x 10 hip running up from eaves 10 to an apex of 14."""
    apex = (5.0, 5.0, 14.0)
    corners = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)]
    pairs = []
    for i in range(4):
        (ax, ay), (bx, by) = corners[i], corners[(i + 1) % 4]
        face = RS.face_of(np.array([[ax, ay, 10.0], [bx, by, 10.0], apex], float))
        pairs.append((face, face.poly.area))
    return pairs


def test_Profile_Flat_Pitched_Clamped_Mansard():
    assert RS.profile(flat_roof()) == {"kind": "flat"}
    assert RS.profile(gable_ns()) == {"kind": "pitched", "rr": 4.8, "rb": None}
    assert RS.profile(steep_gable_ns()) == {"kind": "pitched", "rr": 8.0, "rb": None}
    assert RS.profile(mansard_ns()) == {"kind": "mansard", "rr": 4.5, "rb": 3.0}


def test_EdgeRoles_RowHouse_PartyWallsAreGable_DormerIgnored():
    assert RS.edge_roles(BOX, gable_ns()) == "egeg"
    dormer = slab(6, 5, 8, 7, lambda x, y: 13 + (8 - x) * 0.5)
    assert RS.edge_roles(BOX, gable_ns() + dormer) == "egeg"


def test_RoofRecord_Names_Flat_Uncovered():
    assert RS.roof_record(BOX, gable_ns()) == ["gable", 4.8, "egeg"]
    assert RS.roof_record(BOX, mansard_ns()) == ["gambrel", 4.5, "egeg", 3.0]
    assert RS.roof_record(shapely.box(0, 0, 10, 10), pyramid()) == ["hipped", 4.0, "eeee"]
    assert RS.roof_record(BOX, flat_roof()) == ["flat"]
    assert RS.roof_record(BOX, slab(0, 0, 8, 5, lambda x, y: 10 + y)) is None            # 42 % covered
    assert RS.roof_record(BOX, slab(0, 0, 8, 12, lambda x, y: 10 + x * 0.5)) == ["gable", 4.0, "ggge"]
