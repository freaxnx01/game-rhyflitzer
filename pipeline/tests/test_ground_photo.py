import numpy as np

import ground_photo as G

# One tile window as the bake works it: the 500 m box grown by MARGIN = 8 m, at 0.4 m.
MARGIN_PX = 20
H = W = 1290


def _flat(value, h=H, w=W):
    """One survey year of a flat grey window."""
    return np.full((3, h, w), value, np.uint8)


def _all(h=H, w=W):
    """The ground mask of a window without a building."""
    return np.ones((h, w), bool)


def test_Composite_ShadowInOneYear_TakesTheOtherYears():
    a = _flat(120)
    b = _flat(124)
    c = _flat(122)
    c[:, 100:200, 100:200] = 30                                   # shadow patch in one year
    rgb, weight = G.composite({"2019": a, "2022": b, "2025": c}, _all())
    assert abs(rgb[0, 150, 150] - 122) <= 2 and weight[150, 150] == 1


def test_Composite_NoUsableYear_BrightestTimesGain_WeakWeight():
    a, b, c = _flat(120), _flat(124), _flat(122)
    for year in (a, b, c):
        year[:, 100:200, 100:200] = 30
    a[:, 100:200, 100:200] = 34                                   # the brightest year of the patch
    rgb, weight = G.composite({"2019": a, "2022": b, "2025": c}, _all())
    assert not np.isnan(rgb).any()
    assert weight[150, 150] == G.WEAK_WEIGHT and weight[600, 600] == 1
    assert 100 <= rgb[0, 150, 150] <= 150                         # lifted to about the lit tone, not left at 34


def test_DropOutliers_CarAndYellowStripe_WeightZero():
    rgb = _flat(120).astype(np.float32)
    rgb[:, 300:305, 300:310] = 230
    rgb[:, 400:402, 400:420] = np.array([200, 170, 40])[:, None, None]
    weight = G.drop_outliers(rgb, np.ones(rgb.shape[1:], np.float32))
    assert weight[302, 305] == 0 and weight[401, 410] == 0 and weight[600, 600] == 1


def test_ColourMap_BuildingFootprint_FilledFromGround_NotBlack():
    ground = _all()
    ground[500:600, 500:600] = False
    out = G.colour_map(_flat(120).astype(np.float32), ground.astype(np.float32), ground, MARGIN_PX)
    assert out.shape == (3, G.MAP_PX, G.MAP_PX) and out.min() >= 110


def test_ColourMap_NeighbourTiles_ShareEdgeTexels():
    # One 1000 m x 500 m east-west gradient, read as two neighbouring tiles: the left box spans world x 0 ... 500,
    # the right 500 ... 1000, each grown by 8 m. Their shared edge is the left tile's last and the right tile's
    # first texel column.
    span = round((1000 + 2 * 8) / 0.4)                            # the whole gradient at 0.4 m
    ramp = np.linspace(0.0, 200.0, span, dtype=np.float32)         # 100.0 at the shared edge, clear of a rounding tie
    field = np.repeat(np.repeat(ramp[None, None, :], H, axis=1), 3, axis=0)
    left = G.colour_map(field[:, :, :W], _all(), _all(), MARGIN_PX)
    right = G.colour_map(field[:, :, span - W:], _all(), _all(), MARGIN_PX)
    assert np.array_equal(left[:, :, G.MAP_PX - 1], right[:, :, 0])
