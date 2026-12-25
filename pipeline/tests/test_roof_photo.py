import numpy as np
from affine import Affine

import roof_photo as R

RES = 0.2                                        # m per pixel of the read the sampler works on
E0, N1 = 2683000.0, 1248000.0                    # the north-west corner of the test window


def _pixels(colour, count):
    """`count` pixels of one colour, as `roof_pixels` returns them: (n, 3) uint8."""
    return np.tile([list(colour)], (count, 1)).astype(np.uint8)


def _alternating(dark, light, count):
    """A rough grey roof: `count` pixels alternating between two greys, so the luma spread is wide."""
    greys = np.array([[dark] * 3, [light] * 3], np.uint8)
    return greys[np.arange(count) % 2]


def _window(height, width, colour=(120, 70, 50)):
    """One survey year of the test window: (3, H, W) uint8 at RES, row 0 at the north edge."""
    return np.stack([np.full((height, width), channel, np.uint8) for channel in colour])


TRANSFORM = Affine(RES, 0.0, E0, 0.0, -RES, N1)


def _ring(east, north, width, height):
    """A rectangular roof outline in LV95, from its north-west corner."""
    return [(east, north), (east + width, north), (east + width, north - height), (east, north - height)]


def test_SampleRoof_PlainRoof_MedianColour():
    assert R.sample_roof(_pixels((120, 70, 50), 500), flat=False) == {"pc": "#784632"}


def test_SampleRoof_ShadowAndTreeEdge_Ignored():
    pixels = np.vstack([_pixels((120, 70, 50), 300), _pixels((20, 20, 25), 150), _pixels((40, 110, 40), 100)])
    assert R.sample_roof(pixels, flat=False) == {"pc": "#784632"}


def test_SampleRoof_PitchedUnderCanopy_None():
    pixels = np.vstack([_pixels((40, 110, 40), 400), _pixels((120, 70, 50), 40)])
    assert R.sample_roof(pixels, flat=False) is None


def test_SampleRoof_FlatClasses():
    assert R.sample_roof(_pixels((150, 152, 155), 200), flat=True)["pm"] == "metal"        # smooth grey: sheet metal
    assert R.sample_roof(_alternating(80, 160, 200), flat=True)["pm"] == "gravel"          # rough grey: gravel
    assert R.sample_roof(_pixels((170, 90, 60), 200), flat=True)["pm"] == "tiles"
    assert R.sample_roof(_pixels((70, 120, 50), 200), flat=True) == {"pc": "#467832", "pm": "green"}
    assert "pm" not in R.sample_roof(_pixels((150, 152, 155), 200), flat=False)            # pitched roofs get no class


def test_SampleRoof_UnderMinPixels_None():
    assert R.sample_roof(_pixels((120, 70, 50), R.MIN_PIXELS), flat=False) is not None
    assert R.sample_roof(_pixels((120, 70, 50), R.MIN_PIXELS - 1), flat=False) is None


def test_RoofPixels_SquareRing_EdgeShrunk():
    pixels = R.roof_pixels(_window(100, 100), TRANSFORM, _ring(E0 + 2.0, N1 - 2.0, 10.0, 10.0))
    assert pixels.shape == (40 * 40, 3)                        # EDGE = 1 m off every side: 8 m x 8 m at 0.2 m
    assert (pixels == [120, 70, 50]).all()


def test_RoofPixels_RingThinnerThanEdge_UsesRing():
    pixels = R.roof_pixels(_window(100, 100), TRANSFORM, _ring(E0 + 2.0, N1 - 2.0, 1.6, 10.0))
    assert pixels.shape == (8 * 50, 3)                         # buffer(-1.0) is empty, so the ring itself is sampled


def test_YearOrder_LeastGreenFirst():
    years = {"2022": _window(20, 20, (60, 120, 50)), "2019": _window(20, 20, (100, 100, 98)),
             "2025": _window(20, 20, (110, 112, 108))}
    assert R.year_order(years) == ["2019", "2025", "2022"]      # the leaf-on summer flight is asked last


def test_Choose_FirstUsableYearWins():
    # the crown of a tree hides the roof in the first year; the leaf-off year that follows gives the colour
    assert R.choose([None, {"pc": "#784632"}, {"pc": "#101010"}], flat=False) == {"pc": "#784632"}


def test_Choose_FlatGreenInOneYearOnly_NotGreen():
    assert R.choose([{"pc": "#888888", "pm": "gravel"}, {"pc": "#467832", "pm": "green"}], flat=True)["pm"] == "gravel"
    assert R.choose([{"pc": "#467832", "pm": "green"}, {"pc": "#888888", "pm": "metal"}],
                    flat=True) == {"pc": "#888888", "pm": "metal"}


def test_Choose_FlatGreenInTheOnlyYear_Gravel():
    assert R.choose([{"pc": "#467832", "pm": "green"}, None], flat=True) == {"pc": "#467832", "pm": "gravel"}


def test_Choose_FlatGreenInTwoYears_Green():
    greens = [{"pc": "#467832", "pm": "green"}, {"pc": "#4a7a35", "pm": "green"}, None]
    assert R.choose(greens, flat=True) == {"pc": "#467832", "pm": "green"}


def test_Choose_PitchedGreen_None_AllNone_None():
    assert R.choose([{"pc": "#467832"}], flat=False) is None   # moss, or a crown that never clears: the palette stays
    assert R.choose([None, None], flat=False) is None


def _chroma(colour):
    lightness, a, b = R._oklab([int(colour[at:at + 2], 16) / 255.0 for at in (1, 3, 5)])
    return lightness, float(np.hypot(a, b))


def test_BoostChroma_MutedBrown_ChromaRisesLightnessStays():
    before, after = _chroma("#6b5a50"), _chroma(R.boost_chroma("#6b5a50"))
    assert abs(after[0] - before[0]) < 0.01
    assert 1.3 < after[1] / before[1] < 1.5


def test_BoostChroma_Grey_StaysGrey():
    assert R.boost_chroma("#808080") == "#808080"


def test_BoostChroma_VividRed_StaysInGamutHueKept():
    boosted = R.boost_chroma("#c03020")
    assert boosted != "#c03020" and R._in_gamut(*R._oklab([int(boosted[at:at + 2], 16) / 255.0 for at in (1, 3, 5)]))
    assert int(boosted[1:3], 16) > int(boosted[3:5], 16) > int(boosted[5:7], 16)


def test_SampleBuildings_Roof_ColourIsBoosted():
    buildings = [{"ring": [(0, 0), (20, 0), (20, 20), (0, 20)]}]
    window = _window(200, 200, (120, 100, 90))
    R.sample_buildings(buildings, {"E": E0, "N": N1}, {"y": window}, TRANSFORM)
    assert buildings[0]["pc"] == R.boost_chroma("#78645a")
