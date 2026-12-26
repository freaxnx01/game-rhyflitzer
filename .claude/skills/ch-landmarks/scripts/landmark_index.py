"""Dependency-free helpers of fetch_landmarks.py: index entries, sacral check, triangle count.

Kept apart from fetch_landmarks.py so they can be unit-tested without trimesh/lxml/pyproj (#1717).
"""
from __future__ import annotations

META_KEYS = ("osm", "year", "tile", "religion", "denomination")


def index_entry(name: str, file: str, bounds: dict, triangles: int, meta: dict | None) -> dict:
    """One `index.json` landmark entry. `meta` fields (osm, year, tile, ...) land at the top level, where the PoC reads them."""
    entry = {"name": name, "file": file, "bounds": bounds, "attribution": "© swisstopo", "triangles": triangles}
    for key in META_KEYS:
        if meta and meta.get(key) is not None:
            entry[key] = meta[key]
    return entry


def objektart_ok(hits_attrs: list[dict], prefix: str) -> bool:
    """True when any hit's OBJEKTART starts with `prefix` (e.g. "Sakral")."""
    return any(str(attrs.get("OBJEKTART") or "").startswith(prefix) for attrs in hits_attrs)


def unique_triangle_count(triangles) -> int:
    """Number of triangles after dropping exact duplicates (vertex order ignored)."""
    return len({tuple(sorted(tuple(v) for v in tri)) for tri in triangles})
