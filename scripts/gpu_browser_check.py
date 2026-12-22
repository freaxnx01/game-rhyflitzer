#!/usr/bin/env python3
"""#304: the GPU browser health check -- one line that tells "up and on the GPU" from "down" and "up but rendering in
software" (a Chromium that lost its render node answers /json/version as happily as a healthy one).

    python3 scripts/gpu_browser_check.py          # human-readable report
    python3 scripts/gpu_browser_check.py --json  # one JSON object, for scripts

Exit 0 gpu, 1 software, 2 unreachable, 3 off. PW_CDP_ENDPOINT (tests/gpu_browser.py) selects the browser; the
endpoint and the runbook live in the homelab vault (Services/gpu-browser), not in this repo. Nothing here starts a
local browser: without an endpoint the answer is "off"."""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))   # gpu_browser.py: endpoint_from, reachable, CONNECT_TIMEOUT_MS
import gpu_browser  # noqa: E402

EXIT_CODES = {"gpu": 0, "software": 1, "unreachable": 2, "off": 3}
SOFTWARE_MARKERS = ("swiftshader", "llvmpipe", "softpipe", "software")
PROBE_TIMEOUT_S = 3   # like gpu_browser.reachable

# like the game's renderer probe in tests/test_hideout.py (WEBGL_debug_renderer_info / UNMASKED_RENDERER_WEBGL)
RENDERER_JS = """() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
}"""


def classify_renderer(renderer: str | None) -> str:
    """'gpu', or 'software' when the string names a software rasterizer (SwiftShader, llvmpipe, softpipe, Software)
    or WebGL is missing altogether (None)."""
    if not renderer:
        return "software"
    lowered = renderer.lower()
    return "software" if any(marker in lowered for marker in SOFTWARE_MARKERS) else "gpu"


def read_version(endpoint: str, timeout: float = PROBE_TIMEOUT_S) -> str | None:
    """The Browser field of <endpoint>/json/version (a trailing '/' is tolerated), or None when it cannot be read."""
    try:
        with urllib.request.urlopen(endpoint.rstrip("/") + "/json/version", timeout=timeout) as response:
            return json.loads(response.read()).get("Browser")
    except (OSError, ValueError):   # refused, timeout, HTTP error, not-JSON
        return None


def read_renderer(endpoint: str) -> str | None:
    """The remote Chromium's WebGL renderer string, read over CDP on an about:blank page; None when WebGL is
    unavailable. Raises the Playwright error when the connect fails -- the caller turns that into 'unreachable'."""
    from playwright.sync_api import sync_playwright   # inside: the pure parts must not need a browser

    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(endpoint, timeout=gpu_browser.CONNECT_TIMEOUT_MS)
        context = page = None
        try:
            context = browser.new_context()
            page = context.new_page()
            page.goto("about:blank")
            return page.evaluate(RENDERER_JS)
        finally:
            if page is not None:
                page.close()
            if context is not None:
                context.close()
            browser.close()   # over CDP this disconnects; the remote Chromium keeps running


def check(env: dict, probe=gpu_browser.reachable, version=read_version, renderer=read_renderer) -> dict:
    """The full report: endpoint, reachable, browser, renderer, error, verdict -- every key always present."""
    result = {"endpoint": None, "reachable": False, "browser": None, "renderer": None, "error": None, "verdict": "off"}
    endpoint = gpu_browser.endpoint_from(env)
    if endpoint is None:
        return result
    result["endpoint"] = endpoint
    if not probe(endpoint):
        result["verdict"] = "unreachable"
        return result
    result["reachable"] = True
    result["browser"] = version(endpoint)
    try:
        result["renderer"] = renderer(endpoint)
    except Exception as error:   # probe answered but CDP does not: relay up, Chromium hung
        result["error"] = str(error)
        result["verdict"] = "unreachable"
        return result
    result["verdict"] = classify_renderer(result["renderer"])
    return result


def report_lines(result: dict) -> list[str]:
    """The verdict first, then the fields that are set."""
    lines = [f"GPU browser: {result['verdict']}"]
    if result["endpoint"] is not None:
        lines.append(f"  endpoint: {result['endpoint']}")
        lines.append(f"  probe: {'reachable' if result['reachable'] else 'not reachable'}")
    if result["browser"] is not None:
        lines.append(f"  browser: {result['browser']}")
    if result["renderer"] is not None:
        lines.append(f"  renderer: {result['renderer']}")
    if result["error"] is not None:
        lines.append(f"  error: {result['error']}")
    return lines


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="GPU browser health check: gpu / software / unreachable / off (#304).")
    ap.add_argument("--json", action="store_true", help="print one JSON object instead of the report lines")
    args = ap.parse_args(argv)
    result = check(os.environ)
    if args.json:
        print(json.dumps(result))
    else:
        print("\n".join(report_lines(result)))
    return EXIT_CODES[result["verdict"]]


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
