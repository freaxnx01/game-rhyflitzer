#!/usr/bin/env python3
"""Map Madness pipeline: shared SWISSIMAGE aerial-photo reader (#2439 part 2, #2439 part 3 / #1630).

One place reads the SWISSIMAGE orthophoto for the Zürich PoC, so the ground bake (#2439) and
the roof sampler (#1630) share it: `hrefs_by_year` lists the 0.1 m assets per km square and
survey year of `ch.swisstopo.swissimage-dop10`, `read_years` reads an LV95 window of every year
straight from the COG overviews over HTTP (a whole 66-70 MB file is never downloaded), and
`masks` marks shadow and vegetation so consumers can filter both out. No CLI, no page, no data.

Licences (attribution required in the game credits):
    SWISSIMAGE: (c) swisstopo
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import rasterio
import requests

STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/{}/items"
COLLECTION = "ch.swisstopo.swissimage-dop10"

VEG_EXG = 20                                     # ExG above this counts as vegetation
SHADOW_MIN = 60                                  # Otsu shadow threshold clamped to [SHADOW_MIN, SHADOW_MAX]
SHADOW_MAX = 100


# ---------- STAC listing: every 0.1 m asset per square and year ----------

def hrefs_by_year(bbox, collection: str = COLLECTION) -> dict[str, dict[str, str]]:
    """Assets of every survey year per km square under a lon/lat bbox: {"2683-1247": {year: href}}."""
    params = {"bbox": ",".join(f"{v:.6f}" for v in bbox), "limit": 100}
    items, url = [], STAC.format(collection)
    while url:
        r = requests.get(url, params=params, timeout=60)
        r.raise_for_status()
        data = r.json()
        items += data.get("features", [])
        url = next((l["href"] for l in data.get("links", []) if l.get("rel") == "next"), None)
        params = None  # the next link already carries the query
    out: dict[str, dict[str, str]] = {}
    for it in items:
        for asset in it.get("assets", {}).values():
            href = asset.get("href", "")
            # name pattern: swissimage-dop10_<year>_<E>-<N>_<0.1|2>_2056.tif; only the 0.1 m photo
            if not href.endswith(".tif") or "_0.1_" not in Path(href).name:
                continue
            parts = Path(href).stem.split("_")
            out.setdefault(parts[2], {})[parts[1]] = href
    return out
