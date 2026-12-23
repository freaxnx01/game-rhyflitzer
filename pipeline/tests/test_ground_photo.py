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


# ---------- material map (#2444 task 2) ----------

BOX = {"x0": 0.0, "x1": 500.0, "z0": 0.0, "z1": 500.0}


def _texel(x, z, box=BOX):
    """The (row, col) of the texel whose centre sits on the world point (x, z)."""
    pitch = (box["x1"] - box["x0"]) / (G.MAP_PX - 1)
    return round((z - box["z0"]) / pitch), round((x - box["x0"]) / pitch)


def _square(x0, z0, x1, z1):
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]


def test_PriorMap_SettRoadOverPark_RoadWins_BuildingIsNone():
    tile = {
        "forests": [{"ring": _square(0, 0, 500, 500)}],                       # the whole box is forest
        "parks": [{"ground": "grass", "ring": _square(100, 100, 400, 400)}],  # a grass park inside it
        "roads": [{"pts": [[100, 250], [400, 250]], "w": 10, "sf": 1}],       # a sett road across the park
        "buildings": [{"ring": _square(120, 120, 160, 160)}],
    }
    areas = [{"sf": 3, "ring": _square(200, 200, 300, 300)}]                   # a gravel area under the road
    prior = G.prior_map(tile, areas, BOX)
    assert prior.shape == (G.MAP_PX, G.MAP_PX)
    assert prior[_texel(50, 50)] == 5                                          # forest only: soil
    assert prior[_texel(350, 350)] == 4                                        # park over the forest: grass
    assert prior[_texel(250, 290)] == 3                                        # area over the park: gravel
    assert prior[_texel(250, 250)] == 1                                        # road over the area: sett
    assert prior[_texel(140, 140)] == G.NONE                                   # the building, painted last


def test_PhotoRule_GreenInTwoYears_Grass_GreenInOne_NotGrass():
    rgb = np.full((3, 1, 2), 90, np.float32)
    assert G.photo_rule(rgb, np.array([[2, 1]])).tolist() == [[4, 0]]


def test_PhotoRule_WarmLight_Gravel_BrightGrey_Paving_DarkGrey_Asphalt():
    rgb = np.zeros((3, 1, 3), np.float32)
    rgb[:, 0, 0] = (170, 150, 120)
    rgb[:, 0, 1] = (170, 170, 168)
    rgb[:, 0, 2] = (90, 90, 92)
    assert G.photo_rule(rgb, np.zeros((1, 3), int)).tolist() == [[3, 2, 0]]


def test_MaterialMap_SpeckleRemoved_PriorKept():
    prior = np.full((G.MAP_PX, G.MAP_PX), G.NONE, np.uint8)
    prior[:, :256] = 4                                                         # OSM says grass on the west half
    photo = np.zeros((G.MAP_PX, G.MAP_PX), np.uint8)                           # the photo says asphalt everywhere
    photo[300, 300] = 3                                                        # one gravel texel in the east half
    buildings = np.zeros((G.MAP_PX, G.MAP_PX), bool)
    buildings[10:20, 10:20] = True
    out = G.material_map(prior, photo, buildings)
    assert out[300, 300] == 0                                                  # the speckle is filtered away
    assert out[300, 100] == 4 and out[300, 400] == 0                           # prior west, photo east
    assert out[15, 15] == G.NONE                                               # buildings stay NONE


def test_MaterialMap_RoofBetweenTwoBuildings_RoofsDoNotVote():
    # A one-texel courtyard between two roofs the photo rule reads as gravel: six of the nine texels of the
    # courtyard's majority window are roof, so a roof that votes takes the courtyard with it.
    prior = np.full((G.MAP_PX, G.MAP_PX), G.NONE, np.uint8)                    # OSM is silent: the photo decides
    photo = np.zeros((G.MAP_PX, G.MAP_PX), np.uint8)                           # asphalt on the ground
    buildings = np.zeros((G.MAP_PX, G.MAP_PX), bool)
    buildings[100:104, 100:200] = True
    buildings[105:109, 100:200] = True
    photo[buildings] = 3                                                       # the warm roofs read as gravel
    out = G.material_map(prior, photo, buildings)
    assert out[104, 150] == 0                                                  # the courtyard stays asphalt
    assert out[102, 150] == G.NONE and out[106, 150] == G.NONE                 # the roofs themselves are NONE


def test_Agreement_CountsOnlyPriorPixels():
    prior = np.full((4, 4), G.NONE, np.uint8)
    prior[0, :], prior[1, :] = 0, 4
    photo = np.zeros((4, 4), np.uint8)
    photo[1, :2] = 4
    got = G.agreement(prior, photo)
    assert got["pixels"] == 8 and got["agree"] == 6
    assert got["matrix"][0][0] == 4 and got["matrix"][4][4] == 2 and got["matrix"][4][0] == 2


def test_Agreement_SoilAndSettPrior_ExcludedNotCountedAsDisagreement():
    # A forest (prior soil) and a sett lane: the photo rule cannot say either, so they are no test of it.
    prior = np.full((4, 4), G.NONE, np.uint8)
    prior[0, :], prior[1, :], prior[2, :] = G.SOIL, G.MATERIALS.index("sett"), G.ASPHALT
    photo = np.full((4, 4), G.ASPHALT, np.uint8)
    got = G.agreement(prior, photo)
    assert got["pixels"] == 4 and got["agree"] == 4 and got["excluded"] == 8
    assert got["matrix"][G.SOIL][G.ASPHALT] == 4                    # the matrix still shows what the photo made of them


# ---------- first-bake defects (#2474 review) ----------

def test_DropOutliers_TexturedStreet_KeepsMostOfTheGround():
    # Paving joints and stones: one pixel in five is more than OUTLIER_LUMA off its window's median. Closing that
    # mask over the window used to turn the whole street into one outlier (0.62 of a real Altstadt tile).
    rng = np.random.default_rng(7)
    light = np.full((H, W), 120.0, np.float32)
    light[rng.random((H, W)) < 0.2] = 160.0
    rgb = np.repeat(light[None], 3, axis=0)
    weight = G.drop_outliers(rgb, np.ones((H, W), np.float32))
    assert (weight > 0).mean() > 0.6


def test_ColourMap_WideHoleInGradient_FilledSmoothly():
    # A 200 px (80 m) building hole in a ramp: the fill continues the ramp, it does not repeat the nearest edge.
    ramp = np.repeat(np.linspace(40.0, 200.0, W, dtype=np.float32)[None], H, axis=0)
    field = np.repeat(ramp[None], 3, axis=0)
    ground = _all()
    ground[400:800, 400:800] = False
    out = G.colour_map(field, ground.astype(np.float32), ground, MARGIN_PX).astype(float)
    texel = lambda px: round((px - MARGIN_PX) * (G.MAP_PX - 1) / (W - 2 * MARGIN_PX))
    row, left, middle = texel(600), texel(450), texel(600)
    assert abs(out[0, row, middle] - ramp[0, 600]) < 12           # nearest-fill would be off by ~40
    assert np.abs(np.diff(out[0, row, left:texel(750)])).max() < 8  # no cell edges (nearest-fill steps by ~70 mid-hole)


def test_Composite_VegetationInEveryYear_NotLiftedLikeShadow():
    # Green ground in the light in every year has no usable year, but it is no shadow: the shadow gain must not
    # turn it into lime.
    years = {key: _flat(130) for key in ("2019", "2022", "2025")}
    for rgb in years.values():
        rgb[:, 100:200, 100:200] = np.array([60, 130, 50])[:, None, None]
        rgb[:, 300:400, 300:400] = 30                               # real shadow gives the gain something to learn
    rgb, weight = G.composite(years, _all())
    assert rgb[:, 150, 150].max() <= 135 and weight[150, 150] == G.WEAK_WEIGHT


def test_Composite_LiftedShadow_NeverAboveTheLitMedian():
    # Dark green shade in every year: lifted by the window's gain, but not past what lit ground looks like.
    years = {key: _flat(150) for key in ("2019", "2022", "2025")}
    for rgb in years.values():
        rgb[:, 300:600, 300:600] = 20                              # shade gives the gain (150 / 20)
        rgb[:, 100:200, 100:200] = np.array([10, 40, 10])[:, None, None]
    rgb, weight = G.composite(years, _all())
    assert weight[150, 150] == G.WEAK_WEIGHT
    assert G.aerial.luma(rgb)[150, 150] <= 151 and rgb[:, 150, 150].max() < 200


def test_WaterMask_ShellWithHole_CoversTheShellOnly():
    box = {"x0": 0.0, "x1": 500.0, "z0": 0.0, "z1": 500.0}
    lake = {"rings": [[[100, 100], [300, 100], [300, 300], [100, 300]], [[150, 150], [250, 150], [250, 250], [150, 250]]]}
    mask = G.water_mask([lake], (G.MAP_PX, G.MAP_PX), G.texel_transform(box))
    assert mask[*_texel(120, 120)] and not mask[*_texel(200, 200)] and not mask[*_texel(400, 400)]
