"""The Hauptstrasse from the Smile roundabout onto the Sissle bridge (deck w52453787, swissTLM3D 12.21 m at its west end).

The deck's west end was pinned to its 11 m bank road's DEM profile, which follows the river bank down to 10.67 m: from the
roundabout the road fell 2.1 m into a dip and the deck climbed 1.2 m out of it. A single measured deck now lifts its bank
road up to its measured end (liftBankProfiles), so the drive from the roundabout across the deck only descends."""
from playwright.sync_api import sync_playwright

from test_world_fingerprint import open_world

# the drive height (groundAt from above) every 2 m along the approach and the deck, x 1276 -> 1326, z on the axis
DRIVE = """() => { const out = []; for (let x = 1276; x <= 1326; x += 2) { const z = -147.5 - (x - 1276) * 0.05; out.push(window.__mm.ground(x, z, 40)); } return out; }"""


def test_roundabout_to_bridge_only_descends(server):
    with sync_playwright() as p:
        b, page = open_world(p, server)
        hs = page.evaluate(DRIVE)
        errors = page.errors
        b.close()
    assert errors == []
    rises = [round(b - a, 2) for a, b in zip(hs, hs[1:]) if b - a > 0.1]
    assert not rises, f"the drive climbs again on the way down: {rises} in {[round(h, 2) for h in hs]}"
    assert hs[0] - min(hs[:8]) < 1.0, f"the 11 m from the roundabout fall {hs[0] - min(hs[:8]):.2f} m"
