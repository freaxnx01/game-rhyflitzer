"""Pure helpers of the ch-landmarks export (#1717 Task 4): index entries with meta, the sacral check, the triangle count."""
import importlib.util
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / ".claude" / "skills" / "ch-landmarks" / "scripts"
spec = importlib.util.spec_from_file_location("landmark_index", SCRIPTS / "landmark_index.py")
landmark_index = importlib.util.module_from_spec(spec)
spec.loader.exec_module(landmark_index)

BOUNDS = {"min": [0, 0, 0], "max": [1, 2, 3]}


def test_index_entry_withMeta_mergesMetaAtTopLevel():
    meta = {"osm": 61412467, "year": 1908, "tile": "8_6", "religion": "christian", "denomination": "reformed"}
    entry = landmark_index.index_entry("Grossmünster", "a.glb", BOUNDS, 3000, meta)
    assert entry["osm"] == 61412467 and entry["year"] == 1908 and entry["tile"] == "8_6"
    assert entry["religion"] == "christian" and entry["denomination"] == "reformed"
    assert entry["triangles"] == 3000
    assert entry["name"] == "Grossmünster" and entry["file"] == "a.glb" and entry["bounds"] == BOUNDS
    assert "meta" not in entry


def test_index_entry_withoutMeta_addsOnlyTriangles():
    base = {"name", "file", "bounds", "attribution", "triangles"}
    assert set(landmark_index.index_entry("X", "x.glb", BOUNDS, 10, None)) == base
    assert set(landmark_index.index_entry("X", "x.glb", BOUNDS, 10, {})) == base


def test_objektart_ok_sacralPrefix_true():
    assert landmark_index.objektart_ok([{"OBJEKTART": "Sakraler Turm"}], "Sakral")


def test_objektart_ok_plainBuilding_false():
    assert not landmark_index.objektart_ok([{"OBJEKTART": "Gebaeude Einzelhaus"}], "Sakral")


def test_objektart_ok_noObjektart_false():
    assert not landmark_index.objektart_ok([{}], "Sakral")


def test_objektart_ok_anyHitMatching_true():
    assert landmark_index.objektart_ok([{"OBJEKTART": "Gebaeude Einzelhaus"}, {"OBJEKTART": "Sakrales Gebaeude"}], "Sakral")


def test_unique_triangle_count_everyTriangleTwice_halves():
    tris = [((0, 0, 0), (1, 0, 0), (0, 1, 0)), ((0, 0, 1), (1, 0, 1), (0, 1, 1))]
    assert landmark_index.unique_triangle_count(tris + tris) == 2


def test_unique_triangle_count_vertexOrderIgnored():
    a = ((0, 0, 0), (1, 0, 0), (0, 1, 0))
    b = ((0, 1, 0), (0, 0, 0), (1, 0, 0))
    assert landmark_index.unique_triangle_count([a, b]) == 1
