"""The light graphics profile's world fingerprint (#2146, light road gap fix): test_world_fingerprint.py records the
full profile only, so light's own terrain (its 8 m road fit, its bakes) drifted unnoticed -- its ground sat 0.3-0.6 m
under the roads beside Sisseln's Hauptstrasse since v0.58.3 at least. Same probe and geometry digest as the full gate,
on ?gfx=light (Hochrhein today only).

Baseline: tests/world_fingerprint/hochrhein-light.json, recorded after the light road gap fix. Re-recording, as the full
gate (two passes so random props are found), only when a change to light's world is intended:
  RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint_light.py -q
  RECORD_WORLD_FINGERPRINT=2 python -m pytest tests/test_world_fingerprint_light.py -q
Slow (Playwright, one page load, up to 10 min): run in the foreground."""
from playwright.sync_api import sync_playwright

from test_world_fingerprint import check, fingerprint, needs_world, open_world


@needs_world
def test_hochrhein_light(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, query="&gfx=light")
        assert page.evaluate("() => window.__mm.layout") == "osm"
        assert page.evaluate("() => window.__mm.gfx().profile") == "light"
        values = fingerprint(page)
        errors = page.errors
        b.close()
    assert errors == []
    check("hochrhein-light", values)
