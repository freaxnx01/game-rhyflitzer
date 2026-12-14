"""Photo facade tiles by building type (#1368).

Turns one photo of a facade plus a 4-point pixel quad into the seamless tiles the game ships in
textures/facades/: rectify the quad with a homography (bilinear), cross-fade the outer 8 % of each
side with the opposite side so the tile repeats, then place a storey module twice side by side.
Raw photos stay outside the repo (--photos points at them); only the tiles are committed.

    python -m pipeline.facade_tiles --photos <dir> --manifest pipeline/facade_tiles.json --out textures/facades

Manifest entry: type, variant, photo (file name in --photos), quad (TL, TR, BR, BL px of one window
module, one storey high), optional layout ("storey", default, or "bay" for an industrial hall's wall
bay from ground to eaves), door_quad (TL, TR, BR, BL of the door leaf, frame included) and v_phase
(share of the module height rolled upward after the seam fade, so the window sits mid-tile; #1962).

Tile sizes (#1368 spec): storey module 128x192 (@2x 256x384), doubled to 256x192 (@2x 512x384);
bay 256x256 (@2x 512x512); door leaf 96x200 (@2x 192x400), full-plane UV, not made seamless.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

STOREY = {"": (128, 192), "@2x": (256, 384)}     # one window module; the tile doubles it side by side
BAY = {"": (256, 256), "@2x": (512, 512)}        # one wall bay, ground to eaves
DOOR = {"": (96, 200), "@2x": (192, 400)}        # the door leaf only, UV 0..1
SEAM_SHARE = 0.08                                # cross-fade width, share of each side


def homography(src_quad, w, h):
    """3x3 matrix mapping output pixels to source pixels for a w x h rectification whose corner pixels
    (0,0), (w-1,0), (w-1,h-1), (0,h-1) land exactly on src_quad (TL, TR, BR, BL). Solved by DLT."""
    out_corners = [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]]
    A, b = [], []
    for (x, y), (u, v) in zip(out_corners, src_quad):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    hs = np.linalg.solve(np.array(A, float), np.array(b, float))
    return np.array([[hs[0], hs[1], hs[2]], [hs[3], hs[4], hs[5]], [hs[6], hs[7], 1.0]])


def rectify(img, quad, w, h):
    """The quad of img (H, W, 3) rectified front-on to (h, w, 3) uint8, bilinear."""
    H = homography(quad, w, h)
    xs, ys = np.meshgrid(np.arange(w), np.arange(h))
    pts = np.stack([xs, ys, np.ones_like(xs)], -1).astype(float).reshape(-1, 3)
    src = pts @ H.T
    sx = np.clip(src[:, 0] / src[:, 2], 0, img.shape[1] - 1.001)
    sy = np.clip(src[:, 1] / src[:, 2], 0, img.shape[0] - 1.001)
    i, j = np.floor(sx).astype(int), np.floor(sy).astype(int)
    fu, fv = (sx - i)[:, None], (sy - j)[:, None]
    im = img.astype(np.float32)
    top = im[j, i] * (1 - fu) + im[j, i + 1] * fu
    bot = im[j + 1, i] * (1 - fu) + im[j + 1, i + 1] * fu
    return np.round(top * (1 - fv) + bot * fv).astype(np.uint8).reshape(h, w, img.shape[2])


def seamless(tile, share=SEAM_SHARE):
    """Cross-fade the outer share of each side with the opposite side (left/right, then top/bottom).
    The outermost line becomes the exact 50/50 blend, so opposite edges come out identical and the
    tile repeats without a seam. Door tiles are not tiled and skip this."""
    t = np.asarray(tile, np.float64)
    t = _fade(t, share, 0)
    t = _fade(t, share, 1)
    return t.astype(np.asarray(tile).dtype)


def _fade(t, share, axis):
    """One axis' cross-fade: weight 0.5 at the outermost line, 1.0 at the fade's inner end."""
    n = t.shape[axis]
    f = max(1, int(round(n * share)))
    src = t.copy()
    for i in range(f):
        a = 0.5 + 0.5 * (i / max(f - 1, 1))
        me = [slice(None)] * t.ndim; me[axis] = i
        op = [slice(None)] * t.ndim; op[axis] = n - 1 - i
        t[tuple(me)] = a * src[tuple(me)] + (1 - a) * src[tuple(op)]
        t[tuple(op)] = a * src[tuple(op)] + (1 - a) * src[tuple(me)]
    return t


def phase(tile, share):
    """The tile rolled up by share of its height. A seamless tile is periodic, so a roll only moves the
    seam -- it adds none. Used to put the window module's plaster band on the tile edge (#1962)."""
    t = np.asarray(tile)
    return np.roll(t, -round(share * t.shape[0]), axis=0)


def make_tiles(entry, photos):
    """One manifest entry's tiles: file name -> PIL image. All sizes per the spec above."""
    from PIL import Image
    img = np.asarray(Image.open(Path(photos) / entry["photo"]).convert("RGB"))
    layout = entry.get("layout", "storey")
    out = {}
    if layout == "bay":
        for suffix, (w, h) in BAY.items():
            out[_png_name(entry, suffix)] = _image(seamless(rectify(img, entry["quad"], w, h)))
    else:
        for suffix, (w, h) in STOREY.items():
            module = phase(seamless(rectify(img, entry["quad"], w, h)), entry.get("v_phase", 0))
            out[_png_name(entry, suffix)] = _image(np.concatenate([module, module], axis=1))
    if entry.get("door_quad") is not None:
        for suffix, (w, h) in DOOR.items():
            name = f"{entry['type']}_{entry['variant']}_door{suffix}.png"
            out[name] = _image(rectify(img, entry["door_quad"], w, h))
    return out


def _png_name(entry, suffix):
    return f"{entry['type']}_{entry['variant']}{suffix}.png"


def _image(arr):
    from PIL import Image
    return Image.fromarray(np.asarray(arr, np.uint8))


def main(argv=None):
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--photos", required=True, help="folder with the raw photos (kept outside the repo)")
    ap.add_argument("--manifest", default=str(here / "facade_tiles.json"))
    ap.add_argument("--out", default=str(here.parent / "textures" / "facades"))
    args = ap.parse_args(argv)
    photos = Path(args.photos)
    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    tiles = {}
    for entry in manifest.get("tiles", []):
        photo = photos / entry["photo"]
        if not photo.exists():
            print(f"facade_tiles: missing photo {photo}", file=sys.stderr)
            return 1
        tiles.update(make_tiles(entry, photos))
    if not tiles:
        return 0
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for name, image in sorted(tiles.items()):
        image.save(out / name)
        print(f"{out / name} {image.size[0]}x{image.size[1]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
