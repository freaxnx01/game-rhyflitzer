"""#2338 (B1 of #2200): a second mesh per role ("stage 2"), merged and added after stage 1's.

Without a flag nothing goes into stage 2. With ?stage2=houses the whole houses stage pushes into the stage-2 part maps;
the drawn world must then fingerprint like the recorded single-pass build (today, 1952, future) -- a role merged in two
parts may be stored indexed where one merge was not, so such a key is checked by its triangle corners instead -- and the
look switch must reach the stage-2 meshes. Slow (three page loads on SwiftShader): run in the foreground."""
import json

import pytest
from playwright.sync_api import sync_playwright

from test_world_fingerprint import BASE, RECORD, differing, fingerprint, needs_world, open_world

pytestmark = [needs_world, pytest.mark.skipif(RECORD != "", reason="the fingerprint baselines are being re-recorded")]


def baseline(name):
    return json.loads((BASE / f"{name}.json").read_text(encoding="utf-8"))


def three_states(page):
    """(fingerprint, corner digest) today, in 1952 (Ctrl+Y) and in the future state -- the fingerprint test's sequence."""
    corners = "() => window.__mm.cornerDigest()"
    today = (fingerprint(page), page.evaluate(corners))
    page.keyboard.press("Control+y")
    page.wait_for_function("() => window.__mm.era().on", timeout=60000)
    era = (fingerprint(page), page.evaluate(corners))
    page.keyboard.press("Control+y")
    page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
    page.evaluate("() => window.__mm.setFuture(true)")
    page.wait_for_function("() => window.__mm.future().on", timeout=60000)
    future = (fingerprint(page), page.evaluate(corners))
    return {"hochrhein": today, "hochrhein-era": era, "hochrhein-future": future}


def assert_same_world(name, split, single):
    """The split build fingerprints like the baseline; a geometry key may differ only where mergeRole stored the role the
    other way (indexed or not), and then its triangle corners must be exactly the single-pass build's."""
    base = baseline(name)
    values, corners = split
    bad = differing(values, base["values"], set(base["unstable"]))
    real = [k for k in bad if not k.startswith("geo/") or corners.get(k[4:]) != single[1].get(k[4:])]
    shown = "\n".join(f"  {k}: got {json.dumps(values.get(k, '<missing>'))} want {json.dumps(base['values'].get(k, '<missing>'))}" for k in real[:20])
    assert not real, f"{name} with stage 2: {len(real)} keys differ:\n{shown}"


def test_houses_in_stage2_draw_the_same_world(server):
    with sync_playwright() as p:
        b, page = open_world(p, server)
        off = page.evaluate("() => window.__mm.stage2()")
        single = three_states(page)
        errors = page.errors
        b.close()
        b, page = open_world(p, server, "&stage2=houses")
        on = page.evaluate("() => window.__mm.stage2()")
        split = three_states(page)
        page.evaluate("() => window.__mm.setStyle('smooth')")
        smooth = page.evaluate("() => window.__mm.stage2()")
        page.evaluate("() => window.__mm.setStyle('original')")
        original = page.evaluate("() => window.__mm.stage2()")
        errors += page.errors
        b.close()
    assert errors == []
    assert off["flag"] is None and off["roles"] == 0
    assert on["flag"] == "houses" and on["roles"] > 0
    for name in single:
        assert_same_world(name, split[name], single[name])
    # the look switch reaches every stage-2 mesh
    assert smooth["unstyled"] == [] and original["unstyled"] == []


def test_far_houses_in_stage2_draw_the_same_world(server):
    """#2200 B3: ?stage2=radius defers the OSM houses beyond 1.5 km to stage 2 (built after the menu shows, a slice per
    frame); once it is done the world is the single pass's, every deferred house drew its predicted RNG count and
    pushed the solid stage 1 had pushed for it (mismatch 0)."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        single = three_states(page)
        b.close()
        b, page = open_world(p, server, "&stage2=radius")
        state = page.evaluate("() => window.__mm.stage2()")
        split = three_states(page)
        errors = page.errors
        b.close()
    assert errors == []
    assert state["mode"] == "radius" and not state["pending"] and state["deferred"] > 1000 and state["mismatch"] == 0
    assert state["unstyled"] == []
    for name in single:
        assert_same_world(name, split[name], single[name])


def test_debug_load_line_times_the_far_houses(server):
    """#2200 B3: the debug panel's load line shows when the far houses were done, as seconds after the menu, so a tablet
    run needs no stopwatch for the wait until the other modes unlock."""
    with sync_playwright() as p:
        b, page = open_world(p, server, "&stage2=radius&debug")
        page.wait_for_function("() => /far \\+\\d+\\.\\d/.test(document.getElementById('debugtext').innerText)", timeout=60000)
        line = next(l for l in page.inner_text("#debugtext").split("\n") if l.startswith("load "))
        b.close()
    assert " · far +" in line
