#!/usr/bin/env python3
"""#2446: bakes the Zürich PoC's ground detail layers (poc/webgpu-zuerich/assets/ground/*.webp) from CC0 PBR sets.

One greyscale file per layer, SIZE x SIZE: the surface's brightness over its own mean (128 = the mean, 255 = twice
it), flattened over patches larger than FLATTEN_SHARE of the tile, so that a repeated tile shows no blotch the eye
could count. The page multiplies its own ground colour by it and takes the same value as the height of the surface's
relief (js/zuerich-ground-detail.js): the layers carry no colour of their own, and the sets' displacement maps are not
used -- they hold the scan's slow swell, not the grain.

Sources: the 1K-JPG sets of ambientCG (CC0), unpacked as <downloads>/<AssetId>/<AssetId>_1K-JPG_Color.jpg.
Usage: ground_detail_textures.py <downloads> [<out dir>]      (needs Pillow and numpy; run it under a memory cap)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# layer name -> ambientCG asset id; the order is the layer order of js/zuerich-ground-detail.js (DETAIL_LAYERS)
LAYERS = (
    ("asphalt", "Asphalt031"),
    ("granite", "Asphalt023S"),
    ("concrete", "Concrete034"),
    ("gravel", "Gravel043"),
    ("grass", "Grass004"),
    ("soil", "Ground054"),
)
SIZE = 1024
FLATTEN_SHARE = 0.12   # patches wider than this share of the tile are levelled out
WEBP_QUALITY = 80


def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def wrapped_blur(field, share):
    """`field` blurred by a Gaussian of `share` of its width, wrapping around the edges (the tile repeats)."""
    n = field.shape[0]
    freq = np.fft.fftfreq(n)
    sigma = share * n
    gain = np.exp(-2 * (np.pi * sigma) ** 2 * (freq[:, None] ** 2 + freq[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(field) * gain))


def brightness_layer(colour):
    """Linear luminance over its local mean, as bytes: 128 = the mean, clipped at twice the mean."""
    linear = srgb_to_linear(colour.astype(np.float64) / 255.0)
    luminance = linear @ np.array([0.2126, 0.7152, 0.0722])
    ratio = luminance / np.maximum(wrapped_blur(luminance, FLATTEN_SHARE), 1e-4)
    return ratio / ratio.mean()


def to_bytes(field, scale):
    return np.clip(np.rint(128 + field * scale), 0, 255).astype(np.uint8)


def square_tile(pixels, overlap=96):
    """A 2:1 set (Concrete034) cut to a square that still repeats: its left square, the `overlap` columns right of
    it faded into its first columns."""
    height, width = pixels.shape[:2]
    if width == height:
        return pixels
    square = pixels[:, :height].astype(np.float64)
    ramp = np.linspace(1.0, 0.0, overlap).reshape((1, overlap) + (1,) * (pixels.ndim - 2))
    square[:, :overlap] = square[:, :overlap] * (1 - ramp) + pixels[:, height:height + overlap] * ramp
    return np.rint(square).astype(np.uint8)


def bake(downloads, asset):
    colour = square_tile(np.asarray(Image.open(downloads / asset / f"{asset}_1K-JPG_Color.jpg").convert("RGB")))
    layer = Image.fromarray(to_bytes(brightness_layer(colour) - 1.0, 127.0), "L")
    return layer if layer.size == (SIZE, SIZE) else layer.resize((SIZE, SIZE), Image.LANCZOS)


def main(argv):
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    downloads = Path(argv[1])
    out = Path(argv[2]) if len(argv) > 2 else Path(__file__).resolve().parent.parent / "assets" / "ground"
    out.mkdir(parents=True, exist_ok=True)
    for name, asset in LAYERS:
        path = out / f"{name}.webp"
        bake(downloads, asset).save(path, "WEBP", quality=WEBP_QUALITY, method=6)
        print(f"{name}: {asset} -> {path} ({path.stat().st_size} bytes)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
