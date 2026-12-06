"""#1374: one HDRI -> the 9 SH coefficients of the Original style's light probe.

Offline only: the game never downloads an HDRI. This reads a Radiance `.hdr`, projects it onto the
9 real spherical-harmonics basis functions in three.js' order, yaws it so the sun sits at the game's
sun azimuth, and scales each colour channel so the probe is on average as bright as today's
hemisphere light. The result is pasted into `hdriprobe.js`.

    python hdri_probe.py --url https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_48d_partly_cloudy_puresky_1k.hdr --sun-xz -300 -200

Units: `irradiance` is three's `shGetIrradianceAt` (a constant radiance L gives pi * L), the same
quantity the hemisphere light adds in the shader -- which is why the coefficients are normalised
against it and never compared raw.
"""
import argparse
import math
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np

# three's SphericalHarmonics3.getBasisAt, band by band (src/math/SphericalHarmonics3.js)
BASIS_L0 = 0.282095
BASIS_L1 = 0.488603
BASIS_L2 = 1.092548
BASIS_L2_Z = 0.315392
BASIS_L2_XY = 0.546274
# three's shGetIrradianceAt (ShaderChunk/lights_pars_begin.glsl.js): the basis convolved with the
# cosine lobe (A0 = pi, A1 = 2pi/3, A2 = pi/4)
IRR_L0 = 0.886227
IRR_L1 = 2.0 * 0.511664
IRR_L2 = 2.0 * 0.429043
IRR_L2_ZZ = 0.743125
IRR_L2_C = 0.247708
IRR_L2_XY = 0.429043

# the five normals the hemisphere light is matched on: the four horizontal ones and up
MEAN_NORMALS = ((1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0))

HEMI_SKY_HEX = "#dfe8ff"        # game.js: new THREE.HemisphereLight(0xdfe8ff, 0x6a5a40, 0.9)
HEMI_GROUND_HEX = "#6a5a40"


# --- colours ---------------------------------------------------------------------------------

def srgb_to_linear(c):
    """One sRGB channel in 0..1 to linear, as three's ColorManagement does for `new Color('#rrggbb')`."""
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(text):
    """'#dfe8ff' -> the linear RGB triple three stores in a Color."""
    h = text.lstrip("#")
    return np.array([srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4)])


# --- the equirect sphere ---------------------------------------------------------------------

def directions(h, w):
    """Unit directions of an equirect image, y up: row 0 is the zenith, column centres run the full
    circle so that the azimuth of a pixel is exactly `atan2(x, z)`."""
    theta = (np.arange(h) + 0.5) / h * math.pi
    phi = (np.arange(w) + 0.5) / w * 2 * math.pi - math.pi
    sin_theta, cos_theta = np.sin(theta)[:, None], np.cos(theta)[:, None]
    return np.stack([sin_theta * np.sin(phi)[None, :],
                     np.broadcast_to(cos_theta, (h, w)),
                     sin_theta * np.cos(phi)[None, :]], axis=2)


def solid_angles(h, w):
    """The solid angle each pixel covers: sin(theta) dtheta dphi."""
    theta = (np.arange(h) + 0.5) / h * math.pi
    return np.broadcast_to((np.sin(theta) * (math.pi / h) * (2 * math.pi / w))[:, None], (h, w))


def sh_basis(d):
    """The 9 real SH basis functions at every direction of a (..., 3) array -> (..., 9)."""
    x, y, z = d[..., 0], d[..., 1], d[..., 2]
    return np.stack([np.broadcast_to(np.float64(BASIS_L0), x.shape),
                     BASIS_L1 * y, BASIS_L1 * z, BASIS_L1 * x,
                     BASIS_L2 * x * y, BASIS_L2 * y * z,
                     BASIS_L2_Z * (3 * z * z - 1),
                     BASIS_L2 * x * z,
                     BASIS_L2_XY * (x * x - y * y)], axis=-1)


def project_sh(env):
    """An equirect radiance map (h, w, 3) -> its 9 x 3 SH coefficients."""
    h, w = env.shape[:2]
    weights = sh_basis(directions(h, w)) * solid_angles(h, w)[..., None]
    return np.einsum("ijk,ijc->kc", weights, env.astype(np.float64))


def irradiance(sh, normal):
    """three's shGetIrradianceAt for a unit (or unnormalised) normal -> an RGB irradiance."""
    n = np.asarray(normal, dtype=float)
    x, y, z = n / np.linalg.norm(n)
    return (sh[0] * IRR_L0
            + sh[1] * IRR_L1 * y + sh[2] * IRR_L1 * z + sh[3] * IRR_L1 * x
            + sh[4] * IRR_L2 * x * y + sh[5] * IRR_L2 * y * z
            + sh[6] * (IRR_L2_ZZ * z * z - IRR_L2_C)
            + sh[7] * IRR_L2 * x * z
            + sh[8] * IRR_L2_XY * (x * x - y * y))


def mean_irradiance(sh):
    """The mean irradiance over the four horizontal normals and up."""
    return np.mean([irradiance(sh, n) for n in MEAN_NORMALS], axis=0)


def rotate_to_sun(env, sun_xz):
    """Yaw the map about y so its brightest pixel lies at the azimuth of the game's sun position."""
    h, w = env.shape[:2]
    row, col = np.unravel_index(env.mean(axis=2).argmax(), env.shape[:2])
    here = math.atan2(*directions(h, w)[row, col][[0, 2]])
    want = math.atan2(sun_xz[0], sun_xz[1])
    delta = (want - here + math.pi) % (2 * math.pi) - math.pi
    return np.roll(env, round(delta / (2 * math.pi / w)), axis=1)


def normalise(sh, sky, ground):
    """Scale each channel so the mean irradiance over MEAN_NORMALS equals the hemisphere light's."""
    target = (3 * np.asarray(sky, dtype=float) + 2 * np.asarray(ground, dtype=float)) / 5
    return sh * (target / mean_irradiance(sh))


# --- Radiance .hdr ---------------------------------------------------------------------------

def _rgbe_to_float(rgbe):
    """RGBE bytes (..., 4) -> linear RGB floats; exponent 0 is black."""
    out = np.zeros(rgbe.shape[:-1] + (3,), dtype=np.float32)
    lit = rgbe[..., 3] > 0
    scale = np.ldexp(1.0, rgbe[..., 3][lit].astype(np.int32) - (128 + 8))
    out[lit] = (rgbe[..., :3][lit].astype(np.float32) + 0.5) * scale[:, None]
    return out


def _decode_rle_scanline(data, pos, w):
    """One new-style RLE scanline: four component streams of literal and repeat runs."""
    out = np.empty((w, 4), dtype=np.uint8)
    for c in range(4):
        x = 0
        while x < w:
            count = data[pos]
            pos += 1
            if count > 128:
                out[x:x + count - 128, c] = data[pos]
                x += count - 128
                pos += 1
            else:
                out[x:x + count, c] = np.frombuffer(data, np.uint8, count, pos)
                x += count
                pos += count
    return out, pos


def read_hdr(path):
    """A Radiance .hdr (flat or new-style RLE scanlines) -> an (h, w, 3) float32 radiance map."""
    data = Path(path).read_bytes()
    end = data.index(b"\n\n")
    head = data.index(b"\n", end + 2)
    axes = data[end + 2:head].decode("ascii").split()
    if axes[0] != "-Y" or axes[2] != "+X":
        raise ValueError(f"unsupported .hdr orientation {axes!r}: only '-Y h +X w' is handled")
    h, w = int(axes[1]), int(axes[3])
    pos, rows = head + 1, []
    for _ in range(h):
        if 8 <= w <= 0x7FFF and data[pos] == 2 and data[pos + 1] == 2 and (data[pos + 2] << 8 | data[pos + 3]) == w:
            row, pos = _decode_rle_scanline(data, pos + 4, w)
        else:
            row = np.frombuffer(data, np.uint8, w * 4, pos).reshape(w, 4)
            pos += w * 4
        rows.append(row)
    return _rgbe_to_float(np.stack(rows))


# --- output ----------------------------------------------------------------------------------

def emit(sh):
    """The ready `export const PROBE_SH = [...]` block for hdriprobe.js."""
    rows = "".join(f"  [{r:.6f}, {g:.6f}, {b:.6f}],\n" for r, g, b in sh)
    return f"export const PROBE_SH = [\n{rows}];\n"


def _report(sh, sun_xz, target):
    """The numbers the builder checks the look against; warns on more than 10 % drift."""
    sun = (sun_xz[0], 0, sun_xz[1])
    shade = (-sun_xz[0], 0, -sun_xz[1])
    up = irradiance(sh, (0, 1, 0))
    horizontal = np.mean([irradiance(sh, n) for n in MEAN_NORMALS[:4]], axis=0)
    lines = [f"up              {np.round(up, 4).tolist()}",
             f"horizontal mean {np.round(horizontal, 4).tolist()}",
             f"sun side        {np.round(irradiance(sh, sun), 4).tolist()}",
             f"shade side      {np.round(irradiance(sh, shade), 4).tolist()}",
             f"hemisphere mean {np.round(target, 4).tolist()}"]
    for name, value in (("up", up), ("horizontal mean", horizontal)):
        drift = np.abs(value / target - 1).max()
        if drift > 0.10:
            lines.append(f"WARNING: {name} is {drift:.1%} off the hemisphere mean (budget 10 %)")
    return "\n".join(lines)


def _fetch(url, into):
    import requests

    print(f"downloading {url}", file=sys.stderr)
    response = requests.get(url, timeout=300)
    response.raise_for_status()
    path = into / "env.hdr"
    path.write_bytes(response.content)
    print(f"downloaded {len(response.content)} bytes", file=sys.stderr)
    return path


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--url", help="HDRI to download (used when --hdr is not given)")
    parser.add_argument("--hdr", help="a local .hdr instead of --url")
    parser.add_argument("--sun-xz", nargs=2, type=float, default=[-300.0, -200.0],
                        help="the game's sun position in x and z; the HDRI is yawed onto it")
    parser.add_argument("--sky", default=HEMI_SKY_HEX, help="the hemisphere light's sky colour")
    parser.add_argument("--ground", default=HEMI_GROUND_HEX, help="its ground colour")
    args = parser.parse_args(argv)
    if not args.url and not args.hdr:
        parser.error("give either --hdr or --url")

    temp = None
    try:
        if args.hdr:
            path = Path(args.hdr)
        else:
            temp = Path(tempfile.mkdtemp(prefix="hdri_probe_"))
            path = _fetch(args.url, temp)
        env = read_hdr(str(path))
    finally:
        if temp:
            shutil.rmtree(temp, ignore_errors=True)

    sky, ground = hex_to_linear(args.sky), hex_to_linear(args.ground)
    sh = normalise(project_sh(rotate_to_sun(env, args.sun_xz)), sky, ground)
    print(emit(sh))
    print(_report(sh, args.sun_xz, (3 * sky + 2 * ground) / 5), file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
