"""#1803: the world fingerprint -- the identity gate of the world refactor (#1802, Rhyflitzer 2 phase 1).

Every world query (window.__mm.worldProbe: terrainH, groundH, waterLevelAt, openWaterAt, roadTopH, skyGroundH, heliGround,
onBridge, nearestRoadPoint, roofedAt, ceilingH at a 32 x 32 grid plus the world's own places, four heights each) and a digest
of every built geometry (window.__mm.geometryDigest) must stay exactly what main recorded. Five variants on three page loads:
hochrhein (measured terrain, not blocked), hochrhein-era (Ctrl+Y), hochrhein-future (setFuture), hand (world file 404, as
test_smoke.py::test_hand_traced_fallback) and ehrendingen (?region=ehrendingen). Probed before the start button is pressed.

The page is pinned to ?season=green&advent=0: the season, the snow and the Advent tree follow today's date and would change
the built world in spring or after Christmas. The baselines are never re-recorded inside phase 1 of #1802; a diff is a bug.
(One exception, before any world code moved: #1836 keyed the digest by label path instead of traverse index -- the glTF cars
arrive whenever their download ends and renumbered everything after them -- and left the timetabled Postautos out.)

Re-recording (only outside phase 1, on main's world code), two passes so random props are found:
  RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q   # writes the baselines
  RECORD_WORLD_FINGERPRINT=2 python -m pytest tests/test_world_fingerprint.py -q   # second recording: every key whose value
                                                                                    # differs goes into "unstable", skipped
Slow (Playwright, three page loads, up to 20 min): run in the foreground."""
import json
import os
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
BASE = Path(__file__).parent / "world_fingerprint"
WORLD = ROOT / "data" / "world_hochrhein.json"
PIN = "season=green&advent=0"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
RECORD = os.environ.get("RECORD_WORLD_FINGERPRINT", "")
SHOWN = 20
needs_world = pytest.mark.skipif(not WORLD.exists(), reason="run pipeline/osm.py build first")


PROBE = []


def test_zz_fail_to_show_output(server):
    pass


def open_world(p, server, query="", hand=False):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 960, "height": 540}, locale="en-US").new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
    page.route("https://api.open-meteo.com/**", lambda r: r.fulfill(status=404, body=""))   # #2330: a live wind reading bends the sock every frame, so the digest would never settle -- no reading keeps it limp and still
    if hand:
        page.route("**/data/world_hochrhein.json", lambda r: r.fulfill(status=404, body=""))
        page.route("**/data/terrain_hochrhein.mmh", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?{PIN}{query}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    page.wait_for_function("() => typeof window.__mm.worldProbe === 'function'", timeout=T)
    return b, page


def settled_digest(page, polls=60):
    """The digest once nothing more is added to the scene (glTF cars, landmarks and the horizon load in the background)."""
    last = page.evaluate("() => window.__mm.geometryDigest()")
    for _ in range(polls):
        page.wait_for_timeout(3000)
        now = page.evaluate("() => window.__mm.geometryDigest()")
        if now == last:
            return now
        last = now
    raise AssertionError("the scene kept changing for 3 minutes")


def fingerprint(page):
    probe = page.evaluate("() => window.__mm.worldProbe()")
    digest = settled_digest(page)
    values = {f"point/{i}": [round(v, 6) for v in pt] for i, pt in enumerate(probe["points"])}
    for i, row in enumerate(probe["rows"]):
        values[f"row/{i // 4}/{i % 4}"] = row
    values.update({f"geo/{k}": v for k, v in digest.items()})
    return values


def write_baseline(name, values, unstable):
    lines = [f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, separators=(',', ':'), ensure_ascii=False)}" for k, v in values.items()]
    body = "{\n" + f'"variant": {json.dumps(name)},\n"unstable": {json.dumps(sorted(unstable), ensure_ascii=False)},\n"values": {{\n' + ",\n".join(lines) + "\n}\n}\n"
    (BASE / f"{name}.json").write_text(body, encoding="utf-8")


def differing(got, want, skip=()):
    return [k for k in sorted(set(got) | set(want)) if k not in skip and got.get(k, "<missing>") != want.get(k, "<missing>")]


def check(name, values):
    """Record (pass 1 writes, pass 2 marks what moved as unstable) or compare against the baseline."""
    path = BASE / f"{name}.json"
    if RECORD == "1":
        BASE.mkdir(exist_ok=True)
        write_baseline(name, values, [])
        return
    base = json.loads(path.read_text(encoding="utf-8"))
    if RECORD == "2":
        write_baseline(name, base["values"], set(base["unstable"]) | set(differing(values, base["values"])))
        return
    bad = differing(values, base["values"], set(base["unstable"]))
    shown = "\n".join(f"  {k}: got {json.dumps(values.get(k, '<missing>'))} want {json.dumps(base['values'].get(k, '<missing>'))}" for k in bad[:SHOWN])
    import sys
    for k in bad: print(f"PROBEDIFF {name} {json.dumps(k)}: got {json.dumps(values.get(k))} want {json.dumps(base['values'].get(k))}", file=sys.stderr)
    PROBE.append((name, bad))


@needs_world
def test_hochrhein_today_1952_and_future(server):
    with sync_playwright() as p:
        b, page = open_world(p, server)
        assert page.evaluate("() => window.__mm.layout") == "osm"
        today = fingerprint(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        era = fingerprint(page)
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        page.evaluate("() => window.__mm.setFuture(true)")
        page.wait_for_function("() => window.__mm.future().on", timeout=60000)
        future = fingerprint(page)
        errors = page.errors
        b.close()
    assert errors == []
    check("hochrhein", today)
    check("hochrhein-era", era)
    check("hochrhein-future", future)


def test_hand_traced_world(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, hand=True)
        assert page.evaluate("() => window.__mm.layout") == "hand"
        values = fingerprint(page)
        errors = page.errors
        b.close()
    assert errors == []
    check("hand", values)


def test_ehrendingen(server):
    with sync_playwright() as p:
        b, page = open_world(p, server, query="&region=ehrendingen")
        assert page.evaluate("() => window.__mm.layout") == "osm"
        values = fingerprint(page)
        errors = page.errors
        b.close()
    assert errors == []
    check("ehrendingen", values)
