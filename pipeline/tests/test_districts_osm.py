"""#1569: Stadtkreise (admin_level 9) and Quartiere (admin_level 10) of Zürich from OSM (real ids: Altstadt = Kreis 1 r1693096,
Lindenhof r1693094, Kreis 2 r1693145, Enge r1693214; Gottmadingen r1679969 lies outside every Kreis)."""
import json

import pytest

import districts_osm as D

META = {"origin": {"E": 2683375.0097175282, "N": 1247374.9992174963}, "bbox": {"lv95": [2682250.0, 1246250.0, 2684500.0, 1248500.0]}}


def square(first_id, lon, lat, size):
    nodes = [(lon, lat), (lon + size, lat), (lon + size, lat + size), (lon, lat + size)]
    xml = "".join(f'<node id="{first_id + i}" lat="{b}" lon="{a}"/>' for i, (a, b) in enumerate(nodes))
    refs = [first_id + i for i in (0, 1, 2, 3, 0)]
    return xml, "".join(f'<nd ref="{r}"/>' for r in refs)


def boundary(rel_id, way_id, first_node, lon, lat, size, level, **tags):
    nodes, nds = square(first_node, lon, lat, size)
    body = "".join(f'<tag k="{k}" v="{v}"/>' for k, v in {"boundary": "administrative", "type": "boundary", "admin_level": level, **tags}.items())
    return nodes + f'<way id="{way_id}">{nds}</way><relation id="{rel_id}"><member type="way" ref="{way_id}" role="outer"/>{body}</relation>'


def write_osm(tmp_path):
    parts = [
        boundary(1693096, 1, 100, 8.534, 47.370, 0.012, 9, name="Altstadt", alt_name="Kreis 1"),
        boundary(1693145, 2, 200, 8.520, 47.355, 0.014, 9, name="Kreis 2", alt_name="Wollishofen;Leimbach;Enge"),
        boundary(1693094, 3, 300, 8.538, 47.372, 0.004, 10, name="Lindenhof"),
        boundary(1693214, 4, 400, 8.523, 47.358, 0.004, 10, name="Enge"),
        boundary(1679969, 5, 500, 8.900, 47.700, 0.004, 10, name="Gottmadingen"),
    ]
    path = tmp_path / "b.osm"
    path.write_text('<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">' + "".join(parts) + "</osm>", encoding="utf-8")
    return path


def test_kreisNumber_nameOrAltName():
    assert D.kreis_number({"name": "Kreis 4"}) == 4
    assert D.kreis_number({"name": "Altstadt", "alt_name": "Kreis 1"}) == 1
    assert D.kreis_number({"name": "Industriequartier", "alt_name": "Kreis 5"}) == 5
    assert D.kreis_number({"name": "Töss"}) is None
    assert D.kreis_number({"name": "Altstadt", "alt_name": "Wollishofen;Leimbach;Enge"}) is None


def test_read_districts_realIds_kreisAndQuartierWithKreisNumber(tmp_path):
    data = D.read_districts(write_osm(tmp_path), META)
    assert [(k["kreis"], k["name"], k["id"]) for k in data["kreise"]] == [(1, "Kreis 1", 1693096), (2, "Kreis 2", 1693145)]
    assert [(q["name"], q["kreis"], q["id"]) for q in data["quartiere"]] == [("Enge", 2, 1693214), ("Lindenhof", 1, 1693094)]


def test_read_districts_polygonsInWorldMetres_clippedToTheSlice(tmp_path):
    data = D.read_districts(write_osm(tmp_path), META)
    lindenhof = next(q for q in data["quartiere"] if q["name"] == "Lindenhof")
    ring = lindenhof["polys"][0][0]
    xs, zs = [p[0] for p in ring], [p[1] for p in ring]
    assert ring[0] == ring[-1]
    assert -400 < min(xs) < max(xs) < 0 and -460 < min(zs) < max(zs) < 0, (min(xs), max(xs), min(zs), max(zs))
    assert 250 < max(xs) - min(xs) < 350 and 400 < max(zs) - min(zs) < 500
    kreis2 = next(k for k in data["kreise"] if k["kreis"] == 2)
    assert min(p[0] for p in kreis2["polys"][0][0]) >= -1125 - D.MARGIN_M - 1   # clipped to the slice plus margin


def test_main_writesTheFile(tmp_path):
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps(META), encoding="utf-8")
    out = tmp_path / "districts.json"
    assert D.main(["--pbf", str(write_osm(tmp_path)), "--meta", str(meta), "--out", str(out)]) == 0
    assert set(json.loads(out.read_text(encoding="utf-8"))) == {"kreise", "quartiere"}
