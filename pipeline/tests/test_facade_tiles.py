"""Photo facade tiles (#1368): a photo plus a 4-point quad becomes seamless storey/bay/door tiles."""
import json

import numpy as np
import pytest

import facade_tiles as FT

W, H = 400, 300          # synthetic photo size
QUAD = [[80, 60], [330, 45], [345, 260], [70, 230]]     # TL, TR, BR, BL source px of one window module
DOOR_QUAD = [[150, 100], [246, 98], [248, 295], [148, 298]]   # TL, TR, BR, BL of the door leaf


def checkerboard(quad, w, h, cell_w, cell_h, img_w=W, img_h=H, ss=4):
    """A source image whose quad holds a checkerboard warped by the quad's perspective (black outside).
    Each source pixel is the average over an ss x ss subsample of its area, so the source edges carry
    their own anti-aliasing and a rectified crossing keeps its sub-pixel position (a hard 0/255 edge
    would push the bilinear samples around by their phase)."""
    Hi = np.linalg.inv(FT.homography(quad, w, h))
    sy, sx = np.mgrid[0:img_h, 0:img_w]
    acc = np.zeros((img_h, img_w))
    for dy in range(ss):
        for dx in range(ss):
            pts = np.stack([sx + (dx + 0.5) / ss, sy + (dy + 0.5) / ss, np.ones_like(sx)], -1).astype(float) @ Hi.T
            ox, oy = pts[..., 0] / pts[..., 2], pts[..., 1] / pts[..., 2]
            inside = (ox >= 0) & (ox < w) & (oy >= 0) & (oy < h)
            cell = (np.floor(ox / cell_w).astype(int) + np.floor(oy / cell_h).astype(int)) % 2
            acc += np.where(inside, cell * 255.0, 0.0)
    img = np.zeros((img_h, img_w, 3), np.uint8)
    img[:] = np.round(acc / (ss * ss))[..., None]
    return img


def edge_columns(out, x_expected, rows, span=4):
    """The measured sub-pixel column of the vertical checker edge near x_expected, one per given row:
    the linearly interpolated mid-grey crossing. Rows that straddle a horizontal cell boundary are the
    caller's to exclude -- their samples mix both cells and smear the edge out."""
    row_img = out[:, :, 0].astype(float)
    lo, hi = max(x_expected - span, 0), min(x_expected + span, out.shape[1] - 1)
    cols = []
    for y in rows:
        pairs = [i for i in range(hi - lo) if row_img[y, lo + i] != row_img[y, lo + i + 1]
                 and (row_img[y, lo + i] - 128) * (row_img[y, lo + i + 1] - 128) <= 0]
        assert pairs, f"row {y}: no crossing near {x_expected}"
        a, b = row_img[y, lo + pairs[0]], row_img[y, lo + pairs[0] + 1]
        cols.append(lo + pairs[0] + (128 - a) / (b - a))
    return np.array(cols)


def test_rectify_checkerboardQuad_straightEdges():
    src = checkerboard(QUAD, 128, 192, 32, 48)     # 4 x 4 cells, vertical edges at x = 32, 64, 96
    out = FT.rectify(src, QUAD, 128, 192)
    assert out.shape == (192, 128, 3)
    rows = [y for y in range(192) if min(abs(y - b) for b in (48, 96, 144)) > 3]   # skip the rows on a horizontal cell boundary
    for x0 in (32, 64, 96):
        cols = edge_columns(out, x0, rows)
        assert len(cols) == len(rows)
        assert cols.max() - cols.min() <= 1.0, f"edge {x0} wobbles {cols.max() - cols.min():.2f} px"
        assert abs(cols.mean() - x0) <= 1.0, f"edge {x0} at {cols.mean():.2f}"


def test_homography_mapsOutputCornersOntoQuad():
    H = FT.homography(QUAD, 128, 192)
    corners = [[0, 0], [127, 0], [127, 191], [0, 191]]
    for c, q in zip(corners, QUAD):
        p = np.array([*c, 1.0]) @ H.T
        assert np.allclose(p[:2] / p[2], q, atol=1e-6)


def test_seamless_tile_edgesMatch():
    t = FT.seamless(np.random.default_rng(1).random((192, 128, 3)))
    assert np.abs(t[:, 0] - t[:, -1]).max() < 0.05 and np.abs(t[0] - t[-1]).max() < 0.05


def test_make_tiles_storeyWithDoor_namesAndSizes(tmp_path):
    photo = tmp_path / "house.jpg"
    photo.write_bytes(_png_bytes(checkerboard(QUAD, 128, 192, 32, 24)))
    entry = {"type": "house", "variant": 1, "photo": "house.jpg", "quad": QUAD, "door_quad": DOOR_QUAD}
    out = FT.make_tiles(entry, tmp_path)
    assert {k: v.size for k, v in out.items()} == {"house_1.png": (256, 192), "house_1@2x.png": (512, 384),
                                                   "house_1_door.png": (96, 200), "house_1_door@2x.png": (192, 400)}


def test_make_tiles_bay_sizes(tmp_path):
    photo = tmp_path / "hall.jpg"
    photo.write_bytes(_png_bytes(checkerboard(QUAD, 256, 256, 64, 32)))
    entry = {"type": "industrial", "variant": 1, "photo": "hall.jpg", "quad": QUAD, "layout": "bay"}
    out = FT.make_tiles(entry, tmp_path)
    assert {k: v.size for k, v in out.items()} == {"industrial_1.png": (256, 256), "industrial_1@2x.png": (512, 512)}


def test_phase_ShareOfHeight_RollsRowsUp():
    t = np.arange(384 * 2 * 3, dtype=np.uint8).reshape(384, 2, 3)
    out = FT.phase(t, 80 / 384)
    assert out.shape == t.shape and out.dtype == t.dtype
    assert np.array_equal(out[0], t[80])
    assert np.array_equal(out[-80], t[0])


def test_phase_ZeroShare_Unchanged():
    t = np.random.default_rng(1).integers(0, 255, (192, 4, 3), dtype=np.uint8)
    assert np.array_equal(FT.phase(t, 0), t)


def test_makeTiles_VPhase_StoreyModuleRolled(tmp_path):
    photo = tmp_path / "p.jpg"
    photo.write_bytes(_png_bytes(checkerboard(QUAD, 128, 192, 32, 48)))
    entry = {"type": "t", "variant": 1, "photo": "p.jpg", "quad": QUAD}
    plain = FT.make_tiles(entry, tmp_path)
    rolled = FT.make_tiles({**entry, "v_phase": 0.25}, tmp_path)
    a, b = np.asarray(plain["t_1.png"]), np.asarray(rolled["t_1.png"])
    assert np.array_equal(b, np.roll(a, -48, axis=0))


def test_main_emptyManifest_writesNothing(tmp_path):
    photos, manifest, out = tmp_path / "photos", tmp_path / "m.json", tmp_path / "out"
    photos.mkdir()
    manifest.write_text(json.dumps({"tiles": []}))
    assert FT.main(["--photos", str(photos), "--manifest", str(manifest), "--out", str(out)]) == 0
    assert not out.exists() or not any(out.iterdir())


def test_main_missingPhoto_failsNamingFile(tmp_path, capsys):
    photos, manifest, out = tmp_path / "photos", tmp_path / "m.json", tmp_path / "out"
    photos.mkdir()
    manifest.write_text(json.dumps({"tiles": [{"type": "house", "variant": 1, "photo": "nope.jpg", "quad": QUAD}]}))
    assert FT.main(["--photos", str(photos), "--manifest", str(manifest), "--out", str(out)]) != 0
    assert "nope.jpg" in capsys.readouterr().err
    assert not out.exists() or not any(out.iterdir())


def _png_bytes(arr):
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG")
    return buf.getvalue()
