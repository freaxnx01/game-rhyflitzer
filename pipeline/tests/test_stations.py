"""#1619: railway stations of a generated world -- platforms, canopies, the station building, the name board."""
import shapely
import world_stations as WS
from osm_read import Area, NamedNode, Way

CLIP = shapely.box(-1000, -1000, 1000, 1000)


def halt(i, x, z, name="Adorf", **t):
    return NamedNode(i, {"railway": "halt", "name": name, **t}, float(x), float(z))


def ring(x0, z0, x1, z1):
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1), (x0, z0)]


def plat(i, *box, **t):
    return Way(i, {"railway": "platform", **t}, shapely.LineString(ring(*box)))


def area(i, kind, *box):
    return Area(i, True, {"building": kind}, shapely.Polygon(ring(*box)))


def test_platform_canopy_and_free_board():
    out, _ = WS.build([halt(1, 0, 0)], [plat(10, -60, 5, 60, 9)],
                      [area(20, "roof", -20, 4, 20, 10), area(21, "roof", 0, 200, 10, 210)], [], CLIP)
    s, b = out[0], out[0]["board"]
    assert s["n"] == "Adorf" and len(s["platforms"][0]) == 4 and len(s["roofs"]) == 1
    assert (b["x"], b["z"], b["w"], b["off"]) == (0.0, 7.0, 9.0, 0.0) and "b" not in s


def test_station_building_gets_board_and_colours():
    recs = [{"id": 30, "rect": [0, -20, 14.0, 8.0, 0.0]}, {"id": 31, "rect": [9, 0, 14.0, 8.0, 0.0]}]
    out, _ = WS.build([halt(1, 0, 0)], [], [area(30, "train_station", -7, -24, 7, -16), area(31, "house", 2, -4, 16, 4)],
                      recs, CLIP)
    assert out[0]["b"] == 30 and out[0]["board"] == {"x": 0, "z": -20, "rot": 0.0, "w": 9, "off": 4.0}
    assert recs[0]["fc"] == WS.WALL and recs[0]["rc"] == WS.ROOF and "fc" not in recs[1]


def test_owner_and_drops():
    halts = [halt(1, 0, 0), halt(2, 900, 900, name="Bdorf"), halt(3, -900, 0, name="Leer"),
             halt(4, 0, 100, name="Tram", station="tram")]
    ways = [plat(10, 95, -2, 105, 2, name="Bdorf"),       # its name sends it to Bdorf, not the near Adorf
            plat(11, 595, -2, 605, 2),                     # unnamed, no station node within 300 m
            plat(12, -30, -10, -10, 10, tunnel="yes"),    # underground platforms never appear above ground
            Way(13, {"railway": "platform"}, shapely.LineString([(-25, 30), (25, 30)]))]  # open way -> 3 m strip
    out, stats = WS.build(halts, ways, [], [], CLIP)
    assert [s["n"] for s in out] == ["Adorf", "Bdorf"]
    assert [len(s["platforms"]) for s in out] == [1, 1]
    assert stats["platform_no_station"] == 1 and stats["bare"] == 1
