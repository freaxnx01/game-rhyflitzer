"""Offline HDRI -> light-probe coefficients (#1374): read a Radiance .hdr, project it onto 9 SH
coefficients in three.js' basis, yaw it so the sun sits at the game's sun azimuth, and scale it to the
brightness of today's hemisphere light."""
import math
import struct

import numpy as np
import pytest

import hdri_probe

SKY = (0.74, 0.80, 1.00)        # roughly '#dfe8ff' in linear
GROUND = (0.14, 0.10, 0.05)     # roughly '#6a5a40' in linear


def env(f, h=64, w=128):
    """An equirect radiance map whose three channels all hold f(x, y, z) over the unit sphere."""
    d = hdri_probe.directions(h, w)
    gray = np.broadcast_to(np.asarray(f(d[..., 0], d[..., 1], d[..., 2]), float), (h, w))
    return np.repeat(gray[..., None], 3, axis=2).astype(np.float32)


def rgbe_bytes(rgb):
    """One Radiance RGBE pixel for a linear RGB triple (the encoder Radiance's colr_color uses)."""
    m = max(rgb)
    if m < 1e-32:
        return bytes((0, 0, 0, 0))
    frac, exp = math.frexp(m)
    scale = frac * 256.0 / m
    return bytes((int(rgb[0] * scale), int(rgb[1] * scale), int(rgb[2] * scale), exp + 128))


def write_flat_hdr(path, pixels):
    """A minimal uncompressed (flat) .hdr file; pixels is a (h, w, 3) float array."""
    h, w = pixels.shape[:2]
    body = b"".join(rgbe_bytes(tuple(px)) for row in pixels for px in row)
    path.write_bytes(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n" + f"-Y {h} +X {w}\n".encode() + body)


def write_rle_hdr(path, pixels):
    """The same image as new-style RLE scanlines: each of the four components run-length encoded."""
    h, w = pixels.shape[:2]
    out = [b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n", f"-Y {h} +X {w}\n".encode()]
    for row in pixels:
        quads = [rgbe_bytes(tuple(px)) for px in row]
        out.append(struct.pack("BBBB", 2, 2, w >> 8, w & 0xFF))
        for c in range(4):
            stream = bytes(q[c] for q in quads)
            out.append(bytes((len(stream),)) + stream)      # one literal run (<= 128 bytes)
    path.write_bytes(b"".join(out))


def test_directions_unitLength_andAzimuthIsAtan2XZ():
    d = hdri_probe.directions(16, 32)
    assert np.allclose(np.linalg.norm(d, axis=2), 1.0, atol=1e-6)
    assert d[0, 0, 1] > 0.9 and d[-1, 0, 1] < -0.9        # row 0 is the zenith, the last row the nadir


def test_project_sh_constantEnv_onlyL0():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 2.0 + 0 * x))
    assert np.allclose(sh[0], 2 * math.sqrt(4 * math.pi), rtol=1e-3)
    assert np.abs(sh[1:]).max() < 2e-3


def test_project_sh_gradient_knownY1():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + y))
    assert np.allclose(sh[1], 0.488603 * 4 * math.pi / 3, rtol=2e-2)
    assert np.allclose(sh[0], math.sqrt(4 * math.pi), rtol=1e-3)


def test_irradiance_constantEnv_isPiTimesRadiance():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + 0 * x))
    assert np.allclose(hdri_probe.irradiance(sh, (0, 1, 0)), math.pi, rtol=1e-2)
    assert np.allclose(hdri_probe.irradiance(sh, (1, 0, 0)), math.pi, rtol=1e-2)


def test_irradiance_gradientEnv_brighterTowardsTheBrightSide():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + x))
    assert hdri_probe.irradiance(sh, (1, 0, 0))[0] > hdri_probe.irradiance(sh, (-1, 0, 0))[0]


def test_rotate_to_sun_brightestPixelFacesSunAzimuth():
    e = env(lambda x, y, z: 1.0 + 0 * x)
    e[20, 100] = 500.0
    h, w = e.shape[:2]
    out = hdri_probe.rotate_to_sun(e, (-300, -200))
    row, col = np.unravel_index(out.mean(axis=2).argmax(), out.shape[:2])
    d = hdri_probe.directions(h, w)[row, col]
    want = math.atan2(-300, -200)
    diff = (math.atan2(d[0], d[2]) - want + math.pi) % (2 * math.pi) - math.pi
    assert abs(diff) <= math.pi / w                       # exact up to the column the roll lands on
    assert row == 20                                      # a yaw never moves a pixel off its latitude


def test_normalise_meanEqualsHemisphere():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + x))
    out = hdri_probe.normalise(sh, SKY, GROUND)
    want = (3 * np.asarray(SKY) + 2 * np.asarray(GROUND)) / 5
    assert np.allclose(hdri_probe.mean_irradiance(out), want, rtol=1e-6)


def test_normalise_keepsTheDirectionalShape():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + x))
    out = hdri_probe.normalise(sh, SKY, GROUND)
    ratio = hdri_probe.irradiance(out, (1, 0, 0)) / hdri_probe.irradiance(out, (-1, 0, 0))
    raw = hdri_probe.irradiance(sh, (1, 0, 0)) / hdri_probe.irradiance(sh, (-1, 0, 0))
    assert np.allclose(ratio, raw, rtol=1e-6)


@pytest.mark.parametrize("writer", [write_flat_hdr, write_rle_hdr])
def test_read_hdr_tinyFile_roundTrip(tmp_path, writer):
    want = np.array([[[1.0, 0.5, 0.75], [8.0, 8.0, 8.0], [0.0, 0.0, 0.0], [120.0, 60.0, 90.0],
                      [0.1, 0.2, 0.15], [2.0, 1.0, 1.5], [16.0, 12.0, 9.0], [0.75, 0.75, 0.75]],
                     [[3.0, 2.0, 4.0], [0.25, 0.3, 0.2], [64.0, 48.0, 56.0], [1.5, 1.0, 1.25],
                      [0.0, 0.0, 0.0], [5.0, 4.0, 3.0], [0.9, 0.8, 1.0], [40.0, 30.0, 20.0]]])
    path = tmp_path / "tiny.hdr"
    writer(path, want)
    got = hdri_probe.read_hdr(str(path))
    assert got.shape == (2, 8, 3)
    # RGBE shares one exponent per pixel, so 1 % is of the pixel's brightest channel, not of each
    assert np.all(np.abs(got - want) <= 0.01 * want.max(axis=2, keepdims=True) + 1e-6)


def test_emit_nineRowsOfThree():
    sh = hdri_probe.project_sh(env(lambda x, y, z: 1.0 + x))
    text = hdri_probe.emit(sh)
    assert text.startswith("export const PROBE_SH = [")
    assert text.rstrip().endswith("];")
    rows = [row for row in text.splitlines() if row.strip().startswith("[")]
    assert len(rows) == 9
    assert all(len(row.strip().strip("[],").split(",")) == 3 for row in rows)
