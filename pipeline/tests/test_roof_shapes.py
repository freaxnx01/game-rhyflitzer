"""Zürich roof records from swissBUILDINGS3D (#1661 part 1): the line scan, the measurement and the sidecar."""
import json
import zipfile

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


def test_EdgeRoles_UncoveredWing_EdgesAreEavesNotGable():
    """An L-shaped footprint whose east wing has no roof triangles: no evidence for a gable there, so a plain slope."""
    l_shape = shapely.Polygon([(0, 0), (8, 0), (8, 6), (20, 6), (20, 12), (0, 12)])
    covered_west = slab(0, 0, 8, 6, lambda x, y: 10 + y * 0.5) + slab(0, 6, 8, 12, lambda x, y: 10 + (12 - y) * 0.5)
    roles = RS.edge_roles(l_shape, covered_west)
    assert roles[2:4] == "ee"        # the wing's walls (8,6)-(20,6) and (20,6)-(20,12)


def valley():
    """A roof running up to every wall -- the low point is the middle, so no wall carries eaves."""
    low = (5.0, 5.0, 10.0)
    corners = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)]
    pairs = []
    for i in range(4):
        (ax, ay), (bx, by) = corners[i], corners[(i + 1) % 4]
        face = RS.face_of(np.array([[ax, ay, 14.0], [bx, by, 14.0], low], float))
        pairs.append((face, face.poly.area))
    return pairs


def test_EdgeRoles_ShortEdgeTakesLongerNeighboursRole():
    clipped = shapely.Polygon([(0, 0), (8, 0), (8, 11), (7, 12), (0, 12)])   # a 1.4 m cut corner
    assert RS.edge_roles(clipped, gable_ns()) == "eggeg"


def test_RoofRecord_BigRing_NoEavesEdge_NotListed():
    big_ring = shapely.Point(4, 6).buffer(5, quad_segs=12)                   # 48 vertices
    assert len(list(big_ring.exterior.coords)) - 1 > RS.MAX_RING
    assert RS.roof_record(big_ring, gable_ns()) is None
    assert RS.roof_record(shapely.box(0, 0, 10, 10), valley()) is None


def test_RoofRecord_Names_Flat_Uncovered():
    assert RS.roof_record(BOX, gable_ns()) == ["gable", 4.8, "egeg"]
    assert RS.roof_record(BOX, mansard_ns()) == ["gambrel", 4.5, "egeg", 3.0]
    assert RS.roof_record(shapely.box(0, 0, 10, 10), pyramid()) == ["hipped", 4.0, "eeee"]
    assert RS.roof_record(BOX, flat_roof()) == ["flat"]
    assert RS.roof_record(BOX, slab(0, 0, 8, 5, lambda x, y: 10 + y)) is None            # 42 % covered
    assert RS.roof_record(BOX, slab(0, 0, 8, 12, lambda x, y: 10 + x * 0.5)) == ["gable", 4.0, "ggge"]


def test_RoofRecord_StackedTriangles_DoNotInflateCoverage():
    """The same 42 % of the footprint under a dormer: 64 m2 of triangle over 40 m2 of footprint is still 42 %."""
    covered = slab(0, 0, 8, 5, lambda x, y: 10 + y)
    dormer = slab(0, 0, 8, 3, lambda x, y: 14 + y * 0.5)
    assert sum(overlap for _, overlap in covered + dormer) > RS.MIN_COVER * BOX.area
    assert RS.roof_record(BOX, covered + dormer) is None


# ---------------------------------------------------------------- assignment and the sidecar

def test_TileRings_GameToLv95_KeepsVertexOrder(tmp_path):
    tile = {"buildings": [{"id": 42, "ring": [[0, 0], [10, 0], [10, -10], [0, -10]]}]}
    (tmp_path / "0_0.json").write_text(json.dumps(tile))
    rings = RS.tile_rings(tmp_path, {"E": 1000, "N": 2000})
    assert list(rings) == ["42"]
    assert list(rings["42"].exterior.coords)[:3] == [(1000, 2000), (1010, 2000), (1010, 2010)]


def test_Assign_TriangleOverTwoHouses_CountsForBothByOverlap_OutsideDropped():
    rings = {"a": shapely.box(0, 0, 10, 10), "b": shapely.box(10, 0, 20, 10)}
    over_both = np.array([[5, 0, 10], [15, 0, 10], [15, 10, 13.0]])
    far_away = np.array([[100, 100, 10], [110, 100, 10], [110, 110, 13.0]])
    assigned = RS.assign(rings, [over_both, far_away])
    assert sorted(assigned) == ["a", "b"]
    assert [overlap for _, overlap in assigned["a"]] == pytest.approx([12.5])
    assert [overlap for _, overlap in assigned["b"]] == pytest.approx([37.5])


def test_Records_OnlyMeasuredBuildings():
    rings = {"a": BOX, "b": shapely.box(100, 100, 108, 112)}
    assigned = {"a": gable_ns(), "b": slab(100, 100, 108, 105, lambda x, y: 10 + y - 100)}
    assert RS.records(rings, assigned) == {"a": ["gable", 4.8, "egeg"]}


def test_Sidecar_SortedKeysAndStats():
    measured = {"77": ["gable", 4.8, "egeg"], "12": ["flat"], "5": ["hipped", 4.0, "eeee"]}
    items = [{"id": "swissbuildings3d_3_0_2025_1091-41", "datetime": "2025-04-01T00:00:00Z", "sha256": "ab"}]
    out = RS.sidecar(measured, items, buildings=9)
    assert list(out["roofs"]) == ["12", "5", "77"]
    assert out["source"] == {"collection": RS.COLLECTION, "items": items}
    assert out["stats"] == {"buildings": 9, "listed": 3, "flat": 1, "gable": 1, "hipped": 1}


def test_LowCoverage_ListsListedBuildingsCoveredUnder75Percent():
    rings = {"a": BOX, "b": shapely.box(100, 100, 108, 112)}
    assigned = {"a": gable_ns(), "b": slab(100, 100, 108, 109, lambda x, y: 10 + y - 100)}     # b: 75 % exactly
    wide = {"c": shapely.box(200, 200, 208, 212)}
    rings.update(wide)
    assigned["c"] = slab(200, 200, 208, 208, lambda x, y: 10 + y - 200)                           # c: 67 %
    measured = {"a": ["gable", 4.8, "egeg"], "b": ["gable", 9.0, "eeee"], "c": ["gable", 8.0, "eeee"]}
    assert RS.low_coverage(rings, assigned, measured) == ["c"]


def test_Sidecar_LowCoverageListed():
    out = RS.sidecar({"1": ["flat"]}, [], buildings=1, low_cover=["9", "3"])
    assert out["lowCover"] == ["3", "9"]


# ---------------------------------------------------------------- STAC and the build CLI

SHA = "ab" * 32


def stac_feature(item_id, datetime, href, variant="tiled"):
    return {"id": item_id, "properties": {"datetime": datetime},
            "assets": {"gml": {"type": RS.GML_ZIP_TYPE, "geoadmin:variant": variant, "href": href,
                               "checksum:multihash": "1220" + SHA},
                       "shp": {"type": "application/x.shapefile+zip", "geoadmin:variant": variant, "href": "no.zip"}}}


class FakeStac:
    """A two-page STAC answer; records every requested url so a test can show nothing was downloaded."""

    def __init__(self, pages):
        self.pages, self.urls = pages, []

    def get(self, url, **kwargs):
        self.urls.append(url)
        return FakeStac._Response(self.pages[min(len(self.urls) - 1, len(self.pages) - 1)])

    class _Response:
        def __init__(self, payload):
            self.payload = payload

        def raise_for_status(self):
            pass

        def json(self):
            return self.payload


def test_StacItems_NewestTiledGmlPerSheet_FollowsNext(monkeypatch):
    page_one = {"features": [stac_feature("swissbuildings3d_3_0_2019_1091-41", "2019-05-01T00:00:00Z", "old.zip"),
                             stac_feature("swissbuildings3d_3_0_fullcoverage", "2025-05-01T00:00:00Z", "all.zip"),
                             stac_feature("swissbuildings3d_3_0_2025_1091-14", "2025-05-01T00:00:00Z", "n14.zip",
                                          variant="fullcoverage")],
                "links": [{"rel": "next", "href": "https://stac.example/page2"}]}
    page_two = {"features": [stac_feature("swissbuildings3d_3_0_2025_1091-41", "2025-05-01T00:00:00Z", "new.zip")],
                "links": []}
    stac = FakeStac([page_one, page_two])
    monkeypatch.setattr(RS.requests, "get", stac.get)

    items = RS.stac_items([8.48, 47.33, 8.59, 47.39])

    assert [item["id"] for item in items] == ["swissbuildings3d_3_0_2025_1091-41"]
    assert items[0]["href"] == "new.zip" and items[0]["sha256"] == SHA
    assert items[0]["datetime"] == "2025-05-01T00:00:00Z"
    assert stac.urls[1] == "https://stac.example/page2"


def test_StacItems_ChecksumNotSha256_Raises(monkeypatch):
    """Without the sha2-256 every item would cache under the same `None.zip` and reuse the first tile's roofs."""
    for multihash in ("1340" + "ab" * 64, None):                 # sha2-512, then no checksum at all
        feature = stac_feature("swissbuildings3d_3_0_2025_1091-41", "2025-05-01T00:00:00Z", "new.zip")
        feature["assets"]["gml"]["checksum:multihash"] = multihash
        monkeypatch.setattr(RS.requests, "get", FakeStac([{"features": [feature], "links": []}]).get)
        with pytest.raises(ValueError):
            RS.stac_items([8.48, 47.33, 8.59, 47.39])


def test_Build_WritesSidecarFromCachedZip(tmp_path, monkeypatch):
    cache, tiles = tmp_path / "cache", tmp_path / "tiles"
    cache.mkdir(), tiles.mkdir()
    with zipfile.ZipFile(cache / f"{SHA}.zip", "w") as archive:
        archive.writestr("1091-41.gml", "\n".join(GML))
    (tiles / "0_0.json").write_text(json.dumps(
        {"buildings": [{"id": 7, "ring": [[0, 0], [10, 0], [10, -5], [0, -5]]}]}))
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps({"bbox": {"lonlat": [8.48, 47.33, 8.59, 47.39]}, "origin": {"E": 0, "N": 0}}))
    page = {"features": [stac_feature("swissbuildings3d_3_0_2025_1091-41", "2025-05-01T00:00:00Z", "new.zip")],
            "links": []}
    stac = FakeStac([page])
    monkeypatch.setattr(RS.requests, "get", stac.get)
    out = tmp_path / "roof_shapes.json"

    RS.build(tiles, meta, cache, out)

    written = json.loads(out.read_text())
    assert written["roofs"] == {"7": ["gable", 3.0, "egee"]}      # the triangle covers half: uncovered walls are eaves
    assert written["lowCover"] == ["7"]
    assert written["stats"] == {"buildings": 1, "listed": 1, "gable": 1}
    assert [item["sha256"] for item in written["source"]["items"]] == [SHA]
    assert "new.zip" not in stac.urls                      # the cached zip is used, nothing is downloaded
