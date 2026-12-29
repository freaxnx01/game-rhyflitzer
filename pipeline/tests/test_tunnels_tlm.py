import json
from pathlib import Path

import pytest

import tlm_structures
import tunnels_tlm
from tunnels_tlm import build

META = {"origin": {"E": 1000, "N": 2000}, "base": 400, "bbox": {"lv95": [900, 1900, 1100, 2100]}}
REPO = Path(__file__).resolve().parents[2]


def rec(layer, kunstbaute, objektart, name, pts):
    return {"l": layer, "k": kunstbaute, "s": -2, "o": objektart, "n": name, "p": [pts]}


def doc(structures):
    return {"format": "TLMS1", "release": "test", "structures": structures, "partners": []}


def test_build_converts_to_game_coordinates():
    t = build(doc([rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2000, 410], [1050, 2000, 412]])]), META)["tunnels"][0]
    assert t["pts"] == [[0.0, 0.0, 10.0], [50.0, 0.0, 12.0]]
    assert t["w"] == 7 and t["kind"] == "road" and t["portals"] == [True, True]
    assert t["name"] == "T" and t["cls"] == "4m Strasse" and t["gallery"] is False


def test_build_chains_pieces_of_one_tunnel():
    out = build(doc([rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2000, 410], [1020, 2000, 410]]),
                     rec("road", "Tunnel", "4m Strasse", "T", [[1020.3, 2000, 410], [1040, 2000, 410]])]), META)["tunnels"]
    assert len(out) == 1 and out[0]["portals"] == [True, True] and len(out[0]["pts"]) == 3


def test_build_clips_at_box_and_marks_edge():
    t = build(doc([rec("road", "Tunnel", "Autobahn", "U", [[1050, 2000, 410], [1150, 2000, 420]])]), META)["tunnels"][0]
    assert t["pts"][-1] == [100.0, 0.0, 15.0] and t["portals"] == [True, "edge"] and t["w"] == 11


def test_build_keeps_galleries_and_drops_other_kinds():
    out = build(doc([rec("road", "Galerie", "6m Strasse", "G", [[1000, 2000, 410], [1050, 2000, 410]]),
                     rec("road", "Bruecke", "6m Strasse", "B", [[1000, 2010, 410], [1050, 2010, 410]]),
                     rec("road", "Unterfuehrung", "6m Strasse", "P", [[1000, 2020, 410], [1050, 2020, 410]])]), META)["tunnels"]
    assert [t["name"] for t in out] == ["G"]
    assert out[0]["gallery"] is True and out[0]["w"] == 8


def test_build_rail_tunnel_is_five_metres_wide():
    t = build(doc([rec("rail", "Tunnel", "Normalspur", "W", [[1000, 2000, 405], [1050, 2000, 405]])]), META)["tunnels"][0]
    assert t["kind"] == "rail" and t["w"] == 5


def test_build_end_meeting_other_tunnel_is_no_portal():
    out = build(doc([rec("road", "Tunnel", "Autostrasse", "M", [[1000, 1950, 410], [1000, 2050, 410]]),
                     rec("road", "Tunnel", "Einfahrt", "M", [[1050, 2000, 410], [1000, 2000, 410]])]), META)["tunnels"]
    einfahrt = [t for t in out if t["cls"] == "Einfahrt"][0]
    assert einfahrt["portals"] == [True, False]
    assert [t for t in out if t["cls"] == "Autostrasse"][0]["portals"] == [True, True]


def test_build_sorts_and_numbers_the_tunnels():
    out = build(doc([rec("rail", "Tunnel", "Normalspur", "W", [[1000, 2000, 405], [1050, 2000, 405]]),
                     rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2010, 410], [1050, 2010, 410]])]), META)["tunnels"]
    assert [t["name"] for t in out] == ["W", "T"]       # by kind first: rail before road
    assert [t["id"] for t in out] == [0, 1]


def test_build_drops_tunnels_outside_the_box():
    assert build(doc([rec("road", "Tunnel", "4m Strasse", "T", [[1200, 2000, 410], [1300, 2000, 410]])]), META)["tunnels"] == []


def test_build_stamps_format_and_source():
    out = build(doc([]), META)
    assert out["format"] == "TUN1" and out["source"] == "swissTLM3D © swisstopo"


@pytest.mark.skipif(not tlm_structures.DEFAULT.exists(), reason="the TLM extract is not committed here")
def test_real_extract_has_ulmbergtunnel_with_two_portals():
    meta = json.loads((REPO / "poc/webgpu-zuerich/data/meta.json").read_text(encoding="utf-8"))
    tunnels = build(tlm_structures.load(), meta)["tunnels"]
    ulm = [t for t in tunnels if t["name"] == "Ulmbergtunnel"]
    assert ulm and any(t["portals"] == [True, True] for t in ulm)
    names = {t["name"] for t in tunnels}
    assert {"Uetlibergtunnel", "Milchbucktunnel", "Weinbergtunnel"} <= names


@pytest.mark.skipif(not tlm_structures.DEFAULT.exists(), reason="the TLM extract is not committed here")
def test_real_extract_clips_uetlibergtunnel_at_the_frame_edge():
    meta = json.loads((REPO / "poc/webgpu-zuerich/data/meta.json").read_text(encoding="utf-8"))
    uetli = [t for t in build(tlm_structures.load(), meta)["tunnels"] if t["name"] == "Uetlibergtunnel"]
    assert uetli and all("edge" in t["portals"] for t in uetli)


def test_length_of_a_tunnel_is_its_axis_length():
    t = build(doc([rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2000, 410], [1030, 2040, 410]])]), META)["tunnels"][0]
    assert tunnels_tlm.length(t) == pytest.approx(50.0, abs=0.1)


def test_keep_ids_oldTunnelsKeepTheirIdAndNewOnesFollow():
    """#1775: a bigger frame adds tunnels in front of the old ones in the sorted order; the old ones must not move."""
    small = {"bbox": {"lv95": [900, 1900, 1100, 2100]}}
    old = build(doc([rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2000, 410], [1050, 2000, 412]])]), {**META, **small})
    grown_meta = {**META, "bbox": {"lv95": [900, 1900, 1100, 2300]}}
    grown = build(doc([rec("road", "Tunnel", "4m Strasse", "A", [[1000, 2200, 410], [1050, 2200, 412]]),
                       rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2000, 410], [1050, 2000, 412]])]), grown_meta)
    assert [t["name"] for t in grown["tunnels"]] == ["A", "T"]
    kept = tunnels_tlm.keep_ids(grown, old)["tunnels"]
    assert [(t["name"], t["id"]) for t in kept] == [("T", 0), ("A", 1)]


def test_build_underpasses_streetUnderASquare_isTakenWithItsFloor():
    """#2773: TLM files the street under a square as Unterfuehrung; the footway and the stairs beside it are no street."""
    out = tunnels_tlm.build_underpasses(doc([
        rec("road", "Unterfuehrung", "4m Strasse", "Quai", [[1000, 2000, 412], [1050, 2000, 411]]),
        rec("road", "Unterfuehrung", "2m Weg", "Weg", [[1000, 2010, 412], [1050, 2010, 412]]),
        rec("road", "Unterfuehrung mit Treppe", "4m Strasse", "Treppe", [[1000, 2020, 412], [1050, 2020, 412]]),
        rec("rail", "Unterfuehrung", "Normalspur", "Gleis", [[1000, 2030, 412], [1050, 2030, 412]]),
        rec("road", "Tunnel", "4m Strasse", "T", [[1000, 2040, 412], [1050, 2040, 412]])]), META)
    assert out["format"] == "UPA1"
    assert [u["name"] for u in out["underpasses"]] == ["Quai"]
    assert out["underpasses"][0]["pts"] == [[0.0, 0.0, 12.0], [50.0, 0.0, 11.0]]


@pytest.mark.skipif(not tlm_structures.DEFAULT.exists(), reason="the TLM extract is not committed here")
def test_real_extract_underpasses_areTheCommittedAxesAndHoldBothBahnhofquaiCarriageways():
    meta = json.loads((REPO / "poc/webgpu-zuerich/data/meta.json").read_text(encoding="utf-8"))
    built = tunnels_tlm.build_underpasses(tlm_structures.load(), meta)
    committed = json.loads((REPO / "poc/webgpu-zuerich/data/underpass-axes.json").read_text(encoding="utf-8"))
    assert built == committed
    quai = [u for u in built["underpasses"] if u["name"] == "Bahnhofquai"]
    assert len(quai) == 2 and all(11 < p[2] < 12.5 for u in quai for p in u["pts"])


def test_beside_the_edge_motorwayTube_liesHalfItsWidthRightOfItsInnerEdge():
    pair = build(doc([rec("road", "Tunnel", "Autobahn", "U", [[1010, 2000, 410], [1050, 2000, 420]]),
                        rec("road", "Tunnel", "Autobahn", "V", [[1050, 2001.5, 420], [1010, 2001.5, 410]]),
                        rec("road", "Tunnel", "6m Strasse", "W", [[1010, 1980, 410], [1050, 1980, 420]])]), META)
    before = {t["name"]: t["pts"] for t in json.loads(json.dumps(pair))["tunnels"]}
    after = {t["name"]: t["pts"] for t in tunnels_tlm.beside_the_edge(pair)["tunnels"]}
    assert after["W"] == before["W"]
    # z grows south: eastbound U moves south, westbound V north, and the 11 m floors keep the 1.5 m of the median
    assert [round(q[1] - p[1], 1) for p, q in zip(before["U"], after["U"])] == [5.5, 5.5]
    assert [round(q[1] - p[1], 1) for p, q in zip(before["V"], after["V"])] == [-5.5, -5.5]
    assert [p[2] for p in after["U"]] == [p[2] for p in before["U"]]
