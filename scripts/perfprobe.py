#!/usr/bin/env python3
"""#550: the weak-hardware probe. Loads the real game headless in Chromium (SwiftShader) under CDP-throttled
"old laptop" and "old phone" profiles and measures what a reader on weak hardware feels: ms to the start
screen and to the world, the per-stage build times (the game's own console lines), transferred bytes, JS
heap, and a 10 s fps floor per heavy scene (Sisseln, the Hideout, the prop yard) -- plus what a reader
without WebGL sees.

    python scripts/perfprobe.py --out /tmp/perf-xyz                  # all three profiles + the WebGL-off run
    python scripts/perfprobe.py --out /tmp/perf-xyz --profile phone   # one profile only

The fps numbers are SwiftShader's floor (headless software GL draws under 1 fps), never a device's fps;
real-device numbers come from the checklist in the report (open the game with ?debug). Raw <profile>.json,
webgl-off.json and summary.md go to --out; profiles already measured in --out are kept, so a rerun can
refresh a single one. No tokens, no CI, files nothing. The GPU browser (PW_CDP_ENDPOINT) is deliberately
ignored: the issue rejects it, this probe always launches the local SwiftShader Chromium.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))   # shots.py: the static server and the READY/LOADED waits
sys.path.insert(0, str(ROOT / "tests"))     # hermetic_api.py: the gallery stub, like shots.py

# "old laptop" and "old phone" as CDP can fake them (the issue allows throttled profiles; Chrome's named
# presets change between versions, so the numbers are ours). cpu: Emulation.setCPUThrottlingRate rate;
# net: Mbit/s-class down/up and RTT for Network.emulateNetworkConditions; phone adds a Pixel-class viewport.
PROFILES = {
    "baseline": {"cpu": 1, "net": None, "viewport": None, "dpr": None, "touch": False},
    "laptop": {"cpu": 4, "net": {"down_kbps": 10000, "up_kbps": 2000, "rtt_ms": 40}, "viewport": None, "dpr": None, "touch": False},
    "phone": {"cpu": 6, "net": {"down_kbps": 4000, "up_kbps": 1000, "rtt_ms": 150},
              "viewport": {"width": 412, "height": 915}, "dpr": 2.625, "touch": True},
}
SCENES = ("sisseln", "hideout", "props")   # the issue's three heavy places; SISSLEN_* is the Hinterdorfstrasse drive
STAGE_RE = re.compile(r"^Building the world: the (\w+) stage took (\d+) ms\.$")   # game.js logStageDone


def network_conditions(net: dict | None) -> dict:
    """CDP Network.emulateNetworkConditions params; throughput is bytes/second, -1 = not throttled."""
    if net is None:
        return {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1}
    return {"offline": False, "latency": net["rtt_ms"],
            "downloadThroughput": net["down_kbps"] * 1000 / 8, "uploadThroughput": net["up_kbps"] * 1000 / 8}


def parse_stage_times(lines: list[str]) -> dict[str, int]:
    """Stage -> ms, in the order the game logged the lines; stages that never appear are simply absent."""
    times = {}
    for line in lines:
        found = STAGE_RE.match(line)
        if found:
            times[found.group(1)] = int(found.group(2))
    return times


def top_requests(requests: list[dict], n: int = 5) -> list[dict]:
    """The n largest requests; a missing or null byte count reads as 0 (failed or unmeasured)."""
    filled = [{**r, "bytes": r.get("bytes") or 0} for r in requests]
    return sorted(filled, key=lambda r: r["bytes"], reverse=True)[:n]


def secs(ms) -> str:
    return "-" if ms is None else f"{ms / 1000:.1f} s"


def megabytes(b) -> str:
    return "-" if b is None else f"{b / 1e6:.1f} MB"   # 1 MB = 1 000 000 bytes, like the plan


def count(n) -> str:
    return f"{n / 1e6:.1f} M" if n >= 1e6 else f"{n / 1e3:.1f} k" if n >= 1e3 else f"{n}"


def scene_cell(scene: dict) -> str:
    if "skipped" in scene:
        return f"skipped ({scene['skipped']})"
    return f"{scene['fps']:.1f} fps · {scene['calls']} calls · {count(scene['triangles'])} tris · {scene['phys_ms']:.1f} ms sim"


def heap_cell(result: dict) -> str:
    if result.get("heap_mb") is None:
        return "-"
    after = result.get("heap_after_mb")
    base = f"{result['heap_mb']:.0f}"
    return f"{base} / {after:.0f} MB" if after is not None else f"{base} MB"


def summary_table(results: dict[str, dict]) -> str:
    """The one Markdown table for the report; the fps columns say (SwiftShader) so nobody reads them as a device's fps."""
    header = ["Profile", "Start screen", "World loaded", "Transferred", "Heap"]
    header += [f"{s}: fps floor (SwiftShader) / calls / tris / sim ms" for s in SCENES]
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    for name, result in results.items():
        row = [name, secs(result.get("ready_ms")), secs(result.get("loaded_ms")),
               megabytes(result.get("bytes")), heap_cell(result)]
        row += [scene_cell(result.get("scenes", {}).get(s, {"skipped": "not measured"})) for s in SCENES]
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)
