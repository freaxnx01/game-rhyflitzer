"""#2404: photograph representative cutting ends (tools/cutting-end-spots.mjs) on the GPU browser -- once with the
committed data/cuttings.json (after) and once with the pre-#2404 bake (--before, answered through page.route for
**/data/cuttings.json) -- so the run-in at every free end can be judged per case: fade or plain. One 1920x1080 shot per
spot and pass into --out, plus one contact sheet per spot (the pair side by side).

    direnv exec . pipeline/.venv/bin/python poc/webgpu-zuerich/tools/cutting_ends_shots.py --out <dir> --before <file>

PW_CDP_ENDPOINT (tests/gpu_browser.py) selects the GPU browser; without it a local Chromium would render the page in
SwiftShader, whose shots would say nothing about the real look -- the script refuses, always. --out must be a fresh mktemp -d directory. ffmpeg must be on the PATH. Run it in the foreground.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tests"))
sys.path.insert(0, str(ROOT / "poc/webgpu-zuerich/tools"))
import gpu_browser  # noqa: E402  (tests/gpu_browser.py: the GPU browser endpoint and the LAN address to serve on)
import poc_backends  # noqa: E402  (tests/poc_backends.py: the routed https origin for WebGPU and the software guards)
from patrol_shots import SETTLE_MS, Refused, open_browser, open_page, serve  # noqa: E402  (tools/patrol_shots.py)
from playwright.sync_api import sync_playwright  # noqa: E402

SPOTS = ROOT / "poc/webgpu-zuerich/tools/cutting-end-spots.mjs"
READY = "() => window.__poc?.ready === true"
SET_POSE = """(o) => { window.__poc.setPose({ x: o.x, z: o.z, th: o.th }); return window.__poc.state().position; }"""
WAIT_TILES = "() => window.__poc.waitTiles()"


def pick_spots():
    done = subprocess.run(["node", str(SPOTS)], capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


def shoot_pass(browser, base, spots, out, args, before=None):
    """One pass over the spots: the committed bake (after) or the pre-change one (before, routed in)."""
    url = poc_backends.page_url("webgpu" if args.webgpu else "webgl", base)
    context, page, errors = open_page(browser, url, args)
    if before is not None:
        # the page fetched cuttings.json before the route existed: route it and reload, so this pass reads the old bake
        page.route("**/data/cuttings.json", lambda route: route.fulfill(path=str(before)))
        page.goto(url, timeout=60000)
        page.wait_for_function(READY, timeout=180000)
    page.evaluate("() => document.body.classList.add('clean-view')")   # as patrol_shots: no HUD over the scene
    names = []
    for spot in spots:
        page.evaluate(SET_POSE, spot)
        page.wait_for_function(READY, timeout=180000)
        page.evaluate(WAIT_TILES)
        page.wait_for_timeout(SETTLE_MS)
        name = f"{spot['id'].replace(':', '-')}-{spot['end']}-{'before' if before else 'after'}.png"
        page.screenshot(path=str(out / name))
        names.append(name)
        print(f"{name}: {spot['kind']}", flush=True)
    context.close()
    return names, errors


def contact_sheets(out, spots):
    """One sheet per spot: its before and after shots side by side."""
    sheets = []
    for spot in spots:
        stem = f"{spot['id'].replace(':', '-')}-{spot['end']}"
        pair = sorted(out.glob(f"{stem}-*.png"))
        if len(pair) != 2:
            print(f"no pair for {stem}: {list(p.name for p in pair)}", flush=True)
            continue
        target = out / f"sheet-{stem}.jpg"
        done = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(pair[0]), "-i", str(pair[1]),
                               "-filter_complex", "hstack", str(target)], check=False, capture_output=True, text=True)
        if done.returncode != 0:
            print(f"ffmpeg failed ({done.returncode}): {done.stderr.strip()}", flush=True)
            continue
        sheets.append(target.name)
    return sheets


def parse_args(argv):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, required=True, help="a fresh mktemp -d directory: the shots and the sheets")
    ap.add_argument("--before", type=Path, default=None, help="data/cuttings.json as it was before #2404 (the pass)")
    ap.add_argument("--webgpu", action="store_true",
                    help="#1708: the WebGPU path on the routed https origin instead of the http ?webgl=1 one")
    ap.set_defaults(game="zuerich", report_service=None)   # #2672: patrol_shots.open_page reads both; nothing is reported
    return ap.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    if shutil.which("ffmpeg") is None:
        print("ffmpeg is not on the PATH", file=sys.stderr)
        return 2
    if args.out.exists() and any(args.out.iterdir()):
        print(f"--out {args.out} is not a fresh directory: mktemp -d one, the tool names its own files", file=sys.stderr)
        return 2
    args.out.mkdir(parents=True, exist_ok=True)
    endpoint, warning = gpu_browser.resolve_endpoint(os.environ)
    if warning:
        print(warning, flush=True)
    if not endpoint:
        print("PW_CDP_ENDPOINT is not set or not reachable: the look gate needs the GPU browser. No SwiftShader, no "
              "shots -- run this where the GPU browser is.", file=sys.stderr)
        return 3
    spots = pick_spots()
    print(f"{len(spots)} spots", flush=True)
    passes = {}
    httpd, base = serve(endpoint)
    try:
        with sync_playwright() as p:
            browser = open_browser(p, endpoint)
            try:
                for name, before in (("after", None), ("before", args.before)):
                    if name == "before" and args.before is None:
                        print("no --before file: skipping the pre-#2404 pass", flush=True)
                        continue
                    passes[name] = shoot_pass(browser, base, spots, args.out, args, before)
                    print(f"{name}: {len(passes[name][0])} shots, console errors: {passes[name][1]}", flush=True)
            except Refused as refused:
                print(f"refused: {refused}", file=sys.stderr)
                return 3
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    sheets = contact_sheets(args.out, spots)
    print(f"{args.out}: sheets {sheets}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())