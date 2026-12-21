"""#2200: the baked light ground stage (data/bake_hochrhein_light_ground.bin) loads and builds bit for bit the ground
the live sampling builds.

A normal light load uses the ground bake (window.__mm.groundBake().source === 'baked', nothing taken live);
&groundbake=0 samples every vertex and stream live. With &groundhash=1 both report FNV-1a hashes of the ground plane's,
the patches' and the streams' arrays (positions, colours, normals, the stream surfaces' float64 heights) -- they must
be identical. The full profile is not baked (reason 'baked for the light profile only'), ?nobake=1 builds the terrain
live and so samples the ground live ('terrain built live').

Slow (Playwright, several page loads): run in the foreground.
"""
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from conftest import start_ready

ROOT = Path(__file__).parents[1]
GROUND_BAKE = ROOT / "data" / "bake_hochrhein_light_ground.bin"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
T = 300000
PIN = "season=green&advent=0"
needs_bake = pytest.mark.skipif(not GROUND_BAKE.exists(), reason="run node pipeline/bake_ground.mjs first")


def load_ground_bake(p, server, query):
    b = p.chromium.launch(args=ARGS)
    page = b.new_context(viewport={"width": 960, "height": 540}).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/api/gallery", lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?{PIN}&{query}")
    page.wait_for_selector("#startbtn", timeout=T)
    page.wait_for_function(start_ready(), timeout=T)
    out = page.evaluate("() => window.__mm.groundBake()")
    b.close()
    return out, errors


@needs_bake
def test_baked_light_ground_matches_live_bit_for_bit(server):
    with sync_playwright() as p:
        baked, errors = load_ground_bake(p, server, "gfx=light&groundhash=1")
        assert errors == [], errors
        live, errors = load_ground_bake(p, server, "gfx=light&groundhash=1&groundbake=0")
        assert errors == [], errors

    assert baked["source"] == "baked", baked
    assert baked["live"] == {"plane": 0, "cells": 0, "streams": 0}, baked
    assert live["source"] == "live" and live["reason"] == "disabled by ?groundbake=0", live
    for part in ("plane", "patches", "streams"):
        assert baked["hash"].get(part), (part, baked["hash"])
        assert baked["hash"][part] == live["hash"][part], (part, baked["hash"], live["hash"])


@needs_bake
def test_full_profile_and_nobake_sample_the_ground_live(server):
    with sync_playwright() as p:
        full, errors = load_ground_bake(p, server, "gfx=full")
        assert errors == [], errors
        nobake, errors = load_ground_bake(p, server, "gfx=light&nobake=1")
        assert errors == [], errors

    assert full["source"] == "live" and full["reason"] == "baked for the light profile only", full
    assert nobake["source"] == "live" and nobake["reason"] == "terrain built live", nobake
