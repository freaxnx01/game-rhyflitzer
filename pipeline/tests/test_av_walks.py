"""#1634: the AV (Amtliche Vermessung) sidewalks and traffic islands of the Zürich frame, fetched from geodienste.ch's
av_0 WFS (ms:LCSF, Bodenbedeckung) -- parsed, converted to world metres, deduped, cut free of water, dropped under
1 m2. Licence: Amtliche Vermessung (c) Kanton Zürich, via geodienste.ch, Freie Nutzung (OGD).
"""
from pathlib import Path

import pytest

import av_walks as A

FIXTURE = Path(__file__).parent / "fixtures" / "av_lcsf_sample.gml"
ORIGIN = {"E": 2683375.0, "N": 1247375.0}


class FakeResponse:
    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        pass


class FakeSession:
    def __init__(self, content):
        self.content = content

    def get(self, url, params=None, timeout=None):
        return FakeResponse(self.content)


def test_parse_gml_reads_features_with_holes():
    feats, matched, returned = A.parse_gml(FIXTURE.read_bytes())
    assert (matched, returned) == (3, 3)
    assert [f["art"] for f in feats] == ["Trottoir", "Verkehrsinsel", "Trottoir"]
    assert len(feats[0]["rings"]) == 2 and feats[0]["rings"][0][0] == (2683400.0, 1247200.0)


def test_to_world_flips_north_to_z():
    assert A.to_world([[(2683400.0, 1247200.0)]], ORIGIN) == [[[25.0, 175.0]]]


def test_walks_from_dedupes_keeps_holes_drops_tiny():
    feats, _, _ = A.parse_gml(FIXTURE.read_bytes())
    walks = A.walks_from(feats + feats[:1], ORIGIN, [])
    assert [(w["id"], w["kind"]) for w in walks] == [("LCSF.1", "trottoir"), ("LCSF.2", "insel")]
    assert len(walks[0]["holes"]) == 1


def test_walks_from_cuts_away_water():
    feats, _, _ = A.parse_gml(FIXTURE.read_bytes())
    water = [[[25, 175], [30, 175], [30, 165], [25, 165]]]   # west half of LCSF.1 (world x 25..35, z 165..175)
    w = A.walks_from(feats[:1], ORIGIN, water)[0]
    assert min(x for x, _ in w["ring"]) >= 30 - 1e-6


def test_fetch_square_fails_when_truncated(tmp_path):
    with pytest.raises(RuntimeError, match="truncated"):
        A.fetch_square(FakeSession(FIXTURE.read_bytes().replace(b'numberMatched="3"', b'numberMatched="5"')),
                        2683000, 1247000, 2683500, 1247500, None)
