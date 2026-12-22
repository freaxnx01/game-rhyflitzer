"""#2412: the tram ways of the Zürich frame -- which OSM ways become data/tram.json rails.

Plain dicts, no pbf: `tram_ways` itself is the contract (ways with world pts); `read_tram` only feeds it the extract,
`main` writes the sidecar a human bakes after the merge.
"""
import json

import pytest

import tram_osm as T


def way(osm_id, pts, **tags):
    return {"id": osm_id, "pts": pts, "tags": tags}


FRAME = [-100.0, -100.0, 100.0, 100.0]


def test_tramWays_keepsATramWay() -> None:
    assert T.tram_ways([way(1, [[0.0, 0.0], [10.0, 0.0]], railway="tram")], FRAME) == [[[0.0, 0.0], [10.0, 0.0]]]


@pytest.mark.parametrize("tags", [
    dict(railway="rail"),
    dict(railway="subway"),
    dict(railway="tram", bridge="yes"),
    dict(railway="tram", tunnel="yes"),
    dict(railway="tram", service="yard"),
    dict(railway="tram", service="siding"),
])
def test_tramWays_notATramWayOrOnInfrastructure_dropped(tags) -> None:
    assert T.tram_ways([way(1, [[0.0, 0.0], [10.0, 0.0]], **tags)], FRAME) == []


def test_tramWays_bridgeNoTunnelNo_kept() -> None:
    tram = way(1, [[0.0, 0.0], [10.0, 0.0]], railway="tram", bridge="no", tunnel="no")
    assert T.tram_ways([tram], FRAME) == [[[0.0, 0.0], [10.0, 0.0]]]


def test_tramWays_wayWithNoPointInTheFrame_dropped() -> None:
    assert T.tram_ways([way(1, [[1000.0, 1000.0], [2000.0, 2000.0]], railway="tram")], FRAME) == []


def test_tramWays_wayPartlyInTheFrame_keptWhole() -> None:
    pts = [[0.0, 0.0], [1000.0, 1000.0]]
    assert T.tram_ways([way(1, pts, railway="tram")], FRAME) == [[[0.0, 0.0], [1000.0, 1000.0]]]


def test_tramWays_coordinatesRoundedToDecimetres() -> None:
    off = way(1, [[10.12345, -0.04001], [20.06, 1.0]], railway="tram")
    assert T.tram_ways([off], FRAME) == [[[10.1, -0.0], [20.1, 1.0]]]


def test_worldFrame_theBboxInWorldMetres() -> None:
    meta = {"origin": {"E": 2683375.0, "N": 1247375.0}, "bbox": {"lv95": [2679000, 1243500, 2687500, 1250000]}}
    assert T.world_frame(meta) == [-4375.0, -2625.0, 4125.0, 3875.0]


def test_main_writesTheTramFile(tmp_path, capsys) -> None:
    body = (
        '<node id="1" lon="8.542539" lat="47.371939"/>'
        '<node id="2" lon="8.543539" lat="47.371939"/>'
        '<node id="3" lon="8.542439" lat="47.371939"/>'
        '<node id="4" lon="8.542539" lat="47.371739"/>'
        '<node id="5" lon="8.50" lat="47.50"/>'
        '<way id="100"><nd ref="1"/><nd ref="2"/><tag k="railway" v="tram"/></way>'
        '<way id="101"><nd ref="3"/><nd ref="1"/><tag k="railway" v="tram"/></way>'
        '<way id="102"><nd ref="1"/><nd ref="2"/><tag k="railway" v="tram"/><tag k="bridge" v="yes"/></way>'
        '<way id="103"><nd ref="1"/><nd ref="2"/><tag k="railway" v="tram"/><tag k="service" v="yard"/></way>'
        '<way id="104"><nd ref="1"/><nd ref="2"/><tag k="railway" v="rail"/></way>'
        '<way id="105"><nd ref="4"/><nd ref="5"/><tag k="railway" v="tram"/></way>'
        '<way id="106"><nd ref="4"/><nd ref="5"/><tag k="railway" v="tram"/><tag k="tunnel" v="yes"/></way>'
    )
    pbf = tmp_path / "cut.osm"
    pbf.write_text('<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">' + body + "</osm>", encoding="utf-8")
    meta = tmp_path / "meta.json"
    origin = {"E": 2683375.0, "N": 1247375.0}
    meta.write_text(json.dumps({"origin": origin, "bbox": {"lv95": [2679000, 1243500, 2687500, 1250000]}}),
                    encoding="utf-8")
    out = tmp_path / "tram.json"
    assert T.main(["--pbf", str(pbf), "--meta", str(meta), "--out", str(out)]) == 0

    from pyproj import Transformer
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)

    def w(lon, lat):
        x, z = T.to_world(lon, lat, origin, transformer)
        return [round(x, 1), round(z, 1)]

    written = json.loads(out.read_text(encoding="utf-8"))
    assert written["format"] == "TRM1"
    # ways 102 (bridge), 103 (yard), 104 (rail) and 106 (tunnel) are dropped; way 105 has a point in the frame
    # and is kept whole; sorted by first point: 101 (west of 100), then 100 and 105 (same x, 105 further south)
    assert written["ways"] == [[w(8.542439, 47.371939), w(8.542539, 47.371939)],
                              [w(8.542539, 47.371939), w(8.543539, 47.371939)],
                              [w(8.542539, 47.371739), w(8.50, 47.50)]]
    assert capsys.readouterr().err.startswith("3 tram ways, ")
