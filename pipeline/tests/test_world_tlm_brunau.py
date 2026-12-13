"""#1789: the Brunau junction decks, matched against the committed swissTLM3D extract (tlm_structures.json.gz).

The fixture holds the ten bridge roads of the A3 junction Brunau as the Zürich PoC tiles carry them
(`poc/webgpu-zuerich/data/tiles/5_11.json`, fields id, cls, w, layer, bridge, pts) with the frame's origin and base.
The layer-2 and layer-3 ramps there run within 8 m of each other in plan and about 8.5 m apart in height, which is what
made the per-sample match read the neighbouring deck (steps of 8.2 to 8.7 m along 30166658, 137477226 and 137477231).
"""
import json
from pathlib import Path

import pytest

import tlm_structures
import world_tlm

FIXTURE = Path(__file__).parent / "fixtures" / "brunau_decks.json"
MAX_STEP = 1.0   # m between two consecutive 2 m samples of a deck profile (further apart: pro rata, see _steps)


@pytest.fixture(scope="module")
def matched():
    doc = tlm_structures.load()
    if doc is None:
        pytest.skip(f"{tlm_structures.DEFAULT} not found")
    fx = json.loads(FIXTURE.read_text(encoding="utf-8"))
    world = {"format": "MMW1", "origin": fx["origin"], "sources": [], "railBridges": [], "roads": fx["roads"],
             "anchors": {"landmarks": {}}}
    world_tlm.apply(world, doc, fx["base"])
    return world["roads"]


def _steps(profile: list) -> list:
    """The height step between consecutive samples of a profile, each as a share of what MAX_STEP allows over its own
    stretch: a hole in the profile (the samples that read a neighbouring deck are dropped) may hold more than one
    sample's worth of rise."""
    return [abs(b[1] - a[1]) / (MAX_STEP * max(b[0] - a[0], world_tlm.SAMPLE) / world_tlm.SAMPLE)
            for a, b in zip(profile, profile[1:])]


def test_brunau_decks_have_no_level_jumps(matched):
    for road in matched:
        profile = road.get("tlm")
        assert profile, road["id"]
        assert max(_steps(profile)) <= 1.0, (road["id"], profile)
