"""#1568: railway stations of the Zürich slice from OSM (real ids: Zürich HB n1236383343, Stadelhofen n1239733410, Polybahn n29542965)."""
import json

import pytest
from pyproj import Transformer

import stations_osm as S

META = {"origin": {"E": 2683375.0097175282, "N": 1247374.9992174963}, "bbox": {"lv95": [2682250.0, 1246250.0, 2684500.0, 1248500.0]}}
HB = (8.539363882, 47.378100399)
STADELHOFEN = (8.548385659, 47.366564141)
POLYBAHN = (8.544172609, 47.376518128)
OUTSIDE = (8.608731186, 47.371287408)


def node(osm_id, lon_lat, **tags):
    body = "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
    return f'<node id="{osm_id}" lat="{lon_lat[1]}" lon="{lon_lat[0]}">{body}</node>'


def write_osm(tmp_path, *items):
    path = tmp_path / "cut.osm"
    path.write_text('<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">' + "".join(items) + "</osm>", encoding="utf-8")
    return path


def test_classify_stationHaltFunicular_giveKinds():
    assert S.classify({"railway": "station", "name": "Zürich Enge"}) == "Bahnhof"
    assert S.classify({"railway": "halt", "name": "Zürich Selnau"}) == "Haltestelle"
    assert S.classify({"railway": "station", "station": "funicular", "name": "Central Polybahn"}) == "Standseilbahn"


@pytest.mark.parametrize("tags", [
    {"railway": "tram_stop", "name": "Bellevue"},
    {"railway": "station", "station": "subway", "name": "Metro"},
    {"railway": "station"},
    {"railway": "rail", "name": "Gleis"},
    {"highway": "bus_stop", "name": "Bahnhofquai"},
])
def test_classify_tramBusSubwayUnnamed_none(tags):
    assert S.classify(tags) is None


def test_mergeByName_duplicatesKeepTheStationNode_sortedByName():
    records = [
        {"name": "Zürich Hauptbahnhof", "kind": "Haltestelle", "x": 1, "z": 1, "id": 5, "type": "node"},
        {"name": "Zürich Hauptbahnhof", "kind": "Bahnhof", "x": 2, "z": 2, "id": 1236383343, "type": "node"},
        {"name": "Zürich Hauptbahnhof", "kind": "Bahnhof", "x": 3, "z": 3, "id": 7, "type": "way"},
        {"name": "Zürich Enge", "kind": "Bahnhof", "x": 4, "z": 4, "id": 1270614835, "type": "node"},
    ]
    merged = S.merge_by_name(records)
    assert [r["name"] for r in merged] == ["Zürich Enge", "Zürich Hauptbahnhof"]
    assert merged[1] == {"name": "Zürich Hauptbahnhof", "kind": "Bahnhof", "x": 2, "z": 2, "id": 1236383343}


def test_readStations_realIds_worldCoordinatesAndFilters(tmp_path):
    path = write_osm(
        tmp_path,
        node(1236383343, HB, railway="station", name="Zürich Hauptbahnhof"),
        node(1239733410, STADELHOFEN, railway="station", name="Zürich Stadelhofen"),
        node(29542965, POLYBAHN, railway="station", station="funicular", name="Central Polybahn"),
        node(11, STADELHOFEN, railway="tram_stop", name="Stadelhofen"),
        node(12, OUTSIDE, railway="station", name="Zürich Wiedikon Weit"),
    )
    stations = {s["name"]: s for s in S.read_stations(path, META)}
    assert set(stations) == {"Zürich Hauptbahnhof", "Zürich Stadelhofen", "Central Polybahn"}
    hb = stations["Zürich Hauptbahnhof"]
    assert (hb["kind"], hb["id"]) == ("Bahnhof", 1236383343)
    assert hb["x"] == pytest.approx(-249.4, abs=0.3) and hb["z"] == pytest.approx(-681.6, abs=0.3)
    assert stations["Central Polybahn"]["kind"] == "Standseilbahn"
    assert stations["Zürich Stadelhofen"]["z"] == pytest.approx(591.3, abs=0.3)


def test_readStations_closedWay_usesTheCentroid(tmp_path):
    corners = [(8.5483, 47.3665), (8.5485, 47.3665), (8.5485, 47.3667), (8.5483, 47.3667)]
    nodes = [node(100 + i, c) for i, c in enumerate(corners)]
    way = '<way id="500">' + "".join(f'<nd ref="{100 + i}"/>' for i in (0, 1, 2, 3, 0)) + '<tag k="railway" v="station"/><tag k="name" v="Zürich Stadelhofen"/></way>'
    stations = S.read_stations(write_osm(tmp_path, *nodes, way), META)
    assert [(s["name"], s["id"]) for s in stations] == [("Zürich Stadelhofen", 500)]
    east, north = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True).transform(8.5484, 47.3666)
    assert stations[0]["x"] == pytest.approx(east - META["origin"]["E"], abs=0.5)
    assert stations[0]["z"] == pytest.approx(-(north - META["origin"]["N"]), abs=0.5)


def test_main_writesTheStationsFile(tmp_path):
    pbf = write_osm(tmp_path, node(1270614835, (8.5314, 47.3637), railway="station", name="Zürich Enge"))
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps(META), encoding="utf-8")
    out = tmp_path / "stations.json"
    assert S.main(["--pbf", str(pbf), "--meta", str(meta), "--out", str(out)]) == 0
    assert [s["name"] for s in json.loads(out.read_text(encoding="utf-8"))["stations"]] == ["Zürich Enge"]
