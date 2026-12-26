"""#1657: the horizon ring builder -- the two bands over the frame, water flattening, land-use classes, the Alps
ridges and the ZHR1 encoder, all on synthetic data (the real build needs the swissALTI3D download, agent-jobs)."""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import shapely

import horizon_ring as hr

FIXTURE = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "poc-zuerich" / "horizon-small.zhr"
FRAME = {"x0": -4376, "x1": 4124, "z0": -2628, "z1": 3872}   # the frame as #1657 was written against


def test_bands_for_frame_extents():
    b0, b1 = hr.bands_for(FRAME)
    assert (b0["step"], b0["x0"], b0["z0"]) == (50.0, -10376.0, -8628.0)
    assert b0["hole"] == [-4376, -2628, 4124, 3872]
    assert b0["w"] == (10124 - -10376) / 50 + 1 and b0["h"] == (9872 - -8628) / 50 + 1
    assert b1["step"] == 200.0
    assert b1["hole"] == [-10176, -8428, 9924, 9672]   # band 0's box shrunk by 200 m on every side


def test_band1_beyond_25km_is_no_sample():
    _, b1 = hr.bands_for(FRAME)
    mask = hr.sample_mask(b1)
    assert mask[0, int((-126 - b1["x0"]) // 200)], "the north edge midpoint (25.0 km out) stays"
    assert not mask[0, 0], "the corner (35.4 km from the centre) is no sample"


def test_band0_rim_equals_coarse_edge():
    b0, _ = hr.bands_for(FRAME)
    hdr = {"x0": FRAME["x0"], "z0": FRAME["z0"], "w": 426, "h": 326, "step": 20.0, "off": 0.0}
    xs = hdr["x0"] + np.arange(hdr["w"]) * hdr["step"]
    zs = hdr["z0"] + np.arange(hdr["h"]) * hdr["step"]
    plane = 40.0 + 0.001 * np.broadcast_to(xs, (zs.size, xs.size))          # 40 + x/1000: exact under bilinear
    heights = np.full((b0["h"], b0["w"]), -999.0)
    hr.copy_coarse_rim(b0, heights, hdr, plane)
    rim, X, _ = hr.rim_mask(b0), *hr.band_grid(b0)
    hx0, hz0, hx1, hz1 = b0["hole"]
    across = 2 * ((hx1 - hx0) / b0["step"] + 1) + 2 * ((hz1 - hz0) / b0["step"] + 1) - 4
    assert rim.sum() == across, "the rim is the frame edge rectangle, not the band's outer boundary"
    assert np.allclose(heights[rim], 40.0 + X[rim] / 1000.0), "the rim takes the coarse heights"
    assert np.all(heights[~rim] == -999.0), "only the rim changes"


def test_water_component_is_flat():
    heights = np.array([[10.0, 12.0, 1.0, 1.0], [11.0, 13.0, 1.0, 1.0], [1.0, 1.0, 1.0, 20.0]])
    classes = np.array([[2, 2, 0, 0], [2, 2, 0, 0], [0, 0, 0, 2]], np.uint8)
    out = hr.flatten_water(heights, classes)
    assert np.all(out[:2, :2] == 10.0), "the 4-connected component sits flat at its minimum"
    assert out[2, 3] == 20.0, "the other component keeps its own minimum"
    assert out[2, 2] == 1.0, "the land between them stays"


def test_classes_water_beats_forest():
    band = {"x0": 0.0, "z0": 0.0, "w": 10, "h": 10, "step": 10.0, "hole": None}
    forest, water, built = shapely.box(10, 10, 60, 60), shapely.box(20, 20, 40, 40), shapely.box(50, 50, 70, 70)
    out = hr.rasterise_classes(band, {hr.CLASS_FOREST: [forest], hr.CLASS_WATER: [water], hr.CLASS_BUILTUP: [built]})
    assert out[3, 3] == hr.CLASS_WATER, "water wins over the forest it lies in"
    assert out[6, 6] == hr.CLASS_BUILTUP, "built-up wins over the forest it lies in"
    assert out[5, 3] == hr.CLASS_FOREST, "(30, 50): forest alone"
    assert out[0, 0] == hr.CLASS_OPEN
    assert out[9, 0] == hr.CLASS_OPEN, "beyond every polygon stays open"


def cone(dist_m, az_deg, height, radius):
    """dem_at of one cone of `height` (world y) at `dist_m` metres, `az_deg` from the centre (0 = north = -z)."""
    def dem(X, Z):
        px, pz = math.sin(math.radians(az_deg)) * dist_m, -math.cos(math.radians(az_deg)) * dist_m
        return height * np.maximum(0.0, 1.0 - np.hypot(X - px, Z - pz) / radius)
    return dem


def test_ridge_layers_single_peak():
    ridges = hr.ridge_layers(cone(60000, 180, 3000.0, 5000.0), (0.0, 0.0), az=2880)
    assert ridges.shape == (3, 2880, 3) and ridges.dtype == np.float32
    p0 = ridges[0, 1440]        # azimuth 180 degrees
    assert np.all(np.isfinite(p0))
    assert abs(math.hypot(p0[0], p0[2]) - 60000) <= 250.0 + 1e-6, "layer 0 sits on the cone"
    assert abs(p0[1] - 3000.0) < 1.0
    assert np.isnan(ridges[1, 1440]).all() and np.isnan(ridges[2, 1440]).all(), "no nearer, lower ridge exists"


def test_ridge_layers_secondary_needs_1deg_and_5km():
    def two_cones(X, Z):
        return np.maximum(cone(80000, 0, 5600.0, 4000.0)(X, Z), cone(60000, 0, 2600.0, 4000.0)(X, Z))
    ridges = hr.ridge_layers(two_cones, (0.0, 0.0), az=8)
    assert abs(math.hypot(*ridges[0, 0][::2]) - 80000) <= 250.0 + 1e-6, "layer 0 is the far, high cone"
    assert abs(math.hypot(*ridges[1, 0][::2]) - 60000) <= 250.0 + 1e-6, "layer 1 is the nearer, 1.5-degree-lower cone"
    assert np.isnan(ridges[2, 0]).all()

    def not_lower(X, Z):     # only 0.5 degrees below layer 0: no secondary
        return np.maximum(cone(80000, 0, 5600.0, 4000.0)(X, Z), cone(60000, 0, 3672.0, 4000.0)(X, Z))
    assert np.isnan(hr.ridge_layers(not_lower, (0.0, 0.0), az=8)[1, 0]).all()

    def not_nearer(X, Z):    # 2 km nearer only: no secondary
        return np.maximum(cone(80000, 0, 5600.0, 4000.0)(X, Z), cone(78000, 0, 2600.0, 4000.0)(X, Z))
    assert np.isnan(hr.ridge_layers(not_nearer, (0.0, 0.0), az=8)[1, 0]).all()


def small_fixture_input():
    bands = [{"x0": 0.0, "z0": 0.0, "w": 3, "h": 3, "step": 50.0, "off": 0.0, "hole": [0.0, 0.0, 100.0, 100.0],
              "heights": np.array([3.0, 4.5, 6.0, 7.5, np.nan, 10.5, 12.0, 13.5, 15.0], np.float32),
              "classes": np.array([0, 1, 2, 3, 0, 1, 2, 3, 0], np.uint8)}]
    points = np.array([[np.nan] * 3, [25000.0, 300.0, 0.0], [-26000.0, 280.0, 3000.0], [np.nan] * 3], np.float32)
    return {"base": 392.0, "q": 0.1, "hole": [0.0, 0.0, 100.0, 100.0]}, bands, \
        {"layers": 1, "az": 4, "from": 25000.0, "to": 120000.0, "points": points}


def test_encode_matches_js_fixture():
    header, bands, ridges = small_fixture_input()
    out = hr.encode_zhr(header, bands, ridges)
    assert out == FIXTURE.read_bytes(), "the Python encoder is byte-identical to the JS encodeZhr"


def test_size_over_budget_fails():
    header, bands, ridges = small_fixture_input()
    bands = [{**bands[0], "w": 600, "h": 600,
              "heights": np.zeros(600 * 600, np.float32), "classes": np.zeros(600 * 600, np.uint8)}]
    try:
        hr.encode_zhr(header, bands, ridges)
    except SystemExit as e:
        assert "1,000,000" in str(e)
    else:
        raise AssertionError("a file over the size budget must fail the build")


def test_missing_swiss_tile_falls_back_to_copernicus_shifted():
    swiss = np.full((4, 4), 500.0)
    swiss[0, 0] = np.nan                       # where no swissALTI3D tile reached
    cop = np.full((4, 4), 499.0)               # Copernicus, a metre off
    out, shift = hr.fill_missing(swiss, cop)
    assert shift == 1.0
    assert out[0, 0] == 500.0, "the gap takes Copernicus plus the median overlap shift"
    assert np.all(out[1:] == 500.0), "the measured samples stay as they were"


def test_read_zth_negativeOffset_readsHeightsBelowZero(tmp_path):
    # the frame's coarse.zth has off -7.18: adding it to the uint16 samples overflowed under numpy 2
    import json, struct
    header = json.dumps({"w": 2, "h": 1, "step": 50, "x0": 0, "z0": 0, "off": -7.18}).encode()
    path = tmp_path / "neg.zth"
    path.write_bytes(b"ZTH1" + struct.pack("<I", len(header)) + header + np.array([0, 1000], "<u2").tobytes())
    hdr, heights = hr.read_zth(path)
    assert hdr["off"] == -7.18
    np.testing.assert_allclose(heights, [[-7.18, 2.82]])


def test_ridge_record_fromRidgeLayers_encodes():
    # build() handed encode_zhr the bare ridge_layers array; the encoder wants the record with its layout
    header, bands, _ = small_fixture_input()
    points = np.full((hr.RIDGE_LAYERS, 4, 3), np.nan, np.float32)
    record = hr.ridge_record(points, az=4)
    assert record["layers"] == hr.RIDGE_LAYERS and record["az"] == 4
    out = hr.encode_zhr(header, bands, record)
    assert out[:4] == b"ZHR1"


def test_land_polygons_shapelyImport_resolves():
    # `import shapely.transform` fails on shapely 2 (it is a function, not a module)
    import inspect
    assert "import shapely.transform" not in inspect.getsource(hr.land_polygons)


def test_mask_no_samples_holeAndBeyondDisc_areNaN():
    # PR#2653: build() never applied sample_mask -- the real file had 0 no-sample cells, so band 1 drew its square
    # corners out to 35 km and over band 0 (same depth, z-fighting), and band 0 over the frame
    b0, b1 = hr.bands_for(FRAME)
    for band in (b0, b1):
        heights = np.full((band["h"], band["w"]), 7.0)
        out = hr.mask_no_samples(band, heights)
        keep = hr.sample_mask(band)
        assert np.all(np.isnan(out[~keep])) and np.all(out[keep] == 7.0)
    assert np.isnan(hr.mask_no_samples(b1, np.zeros((b1["h"], b1["w"]))))[0, 0], "band 1's corner is no sample"


def test_ridge_grid_coversTheWholeAnnulus():
    # PR#2653: the ridges read the Copernicus DEM fetched for band 1 (25 km square); map_coordinates' mode="nearest"
    # clamped every ray beyond it to the edge, so layer 0 sat on the DEM's border at 25-28 km and the Alps were missing
    g = hr.ridge_grid((-1626.0, 122.0))
    x1 = g["x0"] + (g["w"] - 1) * g["step"]
    z1 = g["z0"] + (g["h"] - 1) * g["step"]
    assert g["x0"] <= -1626.0 - hr.RIDGE_TO and x1 >= -1626.0 + hr.RIDGE_TO
    assert g["z0"] <= 122.0 - hr.RIDGE_TO and z1 >= 122.0 + hr.RIDGE_TO
    assert g["step"] == hr.RIDGE_STEP
