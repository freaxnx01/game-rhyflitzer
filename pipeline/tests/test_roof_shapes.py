"""Zürich roof records from swissBUILDINGS3D (#1661 part 1): the CityGML line scan and one roof face."""
import numpy as np
import pytest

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
