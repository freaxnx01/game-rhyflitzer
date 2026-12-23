"""#2163: the second visit reads the world's data files from the device (datacache.js, IndexedDB).

One browser context, light profile, ?datacache=1 (tests/hermetic_api.py switches the cache off for every other test):
1. first load: every data file misses and is fetched; once the world is complete they are stored;
2. second load: every one is a hit, none of them is requested from the server, and the world fingerprint (the light
   gate's probe and geometry digest, minus its unstable keys) equals the first load's -- the device's copy builds the
   same world;
3. a changed file (here datahash.js names another hash for the world file, as after a data deploy): that copy no longer
   counts and the file is fetched (and not stored: its bytes do not match what this page was told), the others still
   come from the device.

Slow (Playwright, three page loads plus two fingerprints, up to 15 min): run in the foreground.
"""
import json
import re

from playwright.sync_api import sync_playwright

from conftest import start_ready
from test_world_fingerprint import ARGS, BASE, PIN, T, differing, fingerprint, needs_world

QUERY = f"{PIN}&gfx=light&datacache=1"
WORLD = "./data/world_hochrhein.json"


def load(page, asked):
    asked.clear()
    page.goto(f"{page.server}/index.html?{QUERY}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    page.wait_for_function("() => window.__mm.dataCache().filled", timeout=T)
    return page.evaluate("() => window.__mm.dataCache()")


def requested(asked, urls):
    names = {u.removeprefix("./") for u in urls}
    return [a for a in asked if a.lstrip("/") in names]


def other_world_hash(route):
    body = route.fetch().text()
    route.fulfill(status=200, content_type="text/javascript", body=re.sub(r"('\./data/world_hochrhein\.json': \{ hash: ')[0-9a-f]{8}", r"\g<1>00000000", body))


@needs_world
def test_second_visit_reads_the_data_files_from_the_device(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 960, "height": 540}, locale="en-US").new_page()
        page.server, errors, asked = server, [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: asked.append(re.sub(r"^https?://[^/]+", "", r.url).split("?")[0]))
        page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
        page.route("https://api.open-meteo.com/**", lambda r: r.fulfill(status=404, body=""))   # as the fingerprint gate: no wind, so the digest settles

        first = load(page, asked)
        assert first["on"] and first["hits"] == [] and len(first["misses"]) == 7, first
        assert sorted(first["stored"]) == sorted(first["misses"]), first
        built_from_network = fingerprint(page)

        second = load(page, asked)
        assert second["misses"] == [] and sorted(second["hits"]) == sorted(first["stored"]), second
        assert requested(asked, first["stored"]) == [], asked
        assert page.evaluate("() => window.__mm.groundBake().source") == "baked"
        built_from_device = fingerprint(page)

        page.route("**/datahash.js", other_world_hash)
        third = load(page, asked)
        assert third["misses"] == [WORLD], third
        assert sorted(third["hits"]) == sorted(u for u in first["stored"] if u != WORLD), third
        # fetched for the load, and once more by the fill, which finds the bytes do not match the hash this page was told
        assert requested(asked, [WORLD]) == ["/data/world_hochrhein.json"] * 2, asked
        assert third["stored"] == [], third
        b.close()

    assert errors == [], errors
    unstable = set(json.loads((BASE / "hochrhein-light.json").read_text(encoding="utf-8"))["unstable"])   # random props, as the gate skips them
    bad = differing(built_from_device, built_from_network, unstable)
    assert not bad, f"{len(bad)} fingerprint keys differ between the network and the device copy: {bad[:20]}"
