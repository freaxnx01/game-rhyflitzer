"""#1551: a few named OSM places (Zoo etc.) for the jump directory of the tiled Zürich PoC."""
import json

import pytest
from pyproj import Transformer

import places_osm as P

META = {"origin": {"E": 2683375.0097175282, "N": 1247374.9992174963}}
TO_LV95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
SQUARE = [(8.5483, 47.3665), (8.5485, 47.3665), (8.5485, 47.3667), (8.5483, 47.3667)]
HOLES = [(8.5493, 47.3665), (8.5495, 47.3665), (8.5495, 47.3667), (8.5493, 47.3667)]


def nd(osm_id, lon_lat):
    return f'<node id="{osm_id}" lat="{lon_lat[1]}" lon="{lon_lat[0]}"/>'


def ring(way_id, node_ids, name=None):
    refs = "".join(f'<nd ref="{i}"/>' for i in node_ids + [node_ids[0]])
    tag = f'<tag k="name" v="{name}"/>' if name else ""
    return f'<way id="{way_id}">{refs}{tag}</way>'


def write_osm(tmp_path):
    items = [
        '<node id="1" lat="47.37" lon="8.54"><tag k="name" v="Bellevue"/></node>',
        *[nd(100 + i, c) for i, c in enumerate(SQUARE)],
        ring(500, [100, 101, 102, 103], "Park am Quai"),
        *[nd(200 + i, c) for i, c in enumerate(HOLES)],
        ring(600, [200, 201, 202, 203]),
        '<relation id="700"><member type="way" ref="600" role="outer"/><tag k="type" v="multipolygon"/>'
        '<tag k="name" v="Zoo Zürich"/><tag k="leisure" v="zoo"/></relation>',
    ]
    path = tmp_path / "cut.osm"
    path.write_text('<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">' + "".join(items) + "</osm>", encoding="utf-8")
    return path


def expected(corners):
    lon = sum(c[0] for c in corners) / 4
    lat = sum(c[1] for c in corners) / 4
    east, north = TO_LV95.transform(lon, lat)
    return east - META["origin"]["E"], -(north - META["origin"]["N"])


def test_places_resolvesNodeWayRelation(tmp_path):
    places = {p["osm"]: p for p in P.read_places(write_osm(tmp_path), META, ["n1", "w500", "r700"])}
    assert {k: v["name"] for k, v in places.items()} == {"n1": "Bellevue", "w500": "Park am Quai", "r700": "Zoo Zürich"}
    east, north = TO_LV95.transform(8.54, 47.37)
    assert places["n1"]["x"] == pytest.approx(east - META["origin"]["E"], abs=0.5)
    assert places["n1"]["z"] == pytest.approx(-(north - META["origin"]["N"]), abs=0.5)
    for key, corners in (("w500", SQUARE), ("r700", HOLES)):
        x, z = expected(corners)
        assert places[key]["x"] == pytest.approx(x, abs=0.5) and places[key]["z"] == pytest.approx(z, abs=0.5)


def test_places_missingIdFails(tmp_path, capsys):
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps(META), encoding="utf-8")
    out = tmp_path / "places.json"
    code = P.main(["--pbf", str(write_osm(tmp_path)), "--meta", str(meta), "--ids", "n1", "w999", "r888", "--out", str(out)])
    err = capsys.readouterr().err
    assert code == 1 and "w999" in err and "r888" in err and not out.exists()


def test_main_writesThePlacesFile(tmp_path):
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps(META), encoding="utf-8")
    out = tmp_path / "places.json"
    assert P.main(["--pbf", str(write_osm(tmp_path)), "--meta", str(meta), "--ids", "r700", "n1", "--out", str(out)]) == 0
    assert [p["osm"] for p in json.loads(out.read_text(encoding="utf-8"))["places"]] == ["r700", "n1"]
