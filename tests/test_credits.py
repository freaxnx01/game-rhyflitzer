"""#201: the Eiffel Tower model („Eiffel Tower" by Johnson Martin, CC BY 4.0) is credited wherever the licence asks for it. No browser."""
from pathlib import Path

ROOT = Path(__file__).parents[1]
GLB = ROOT / "assets" / "models" / "eiffel_tower.glb"


def test_eiffel_model_is_credited_everywhere():
    for f in ("README.md", "CHANGELOG.md", "assets/models/eiffel_tower.LICENSE.txt"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "Johnson Martin" in t and "CC BY 4.0" in t and "skfb.ly/AIU9" in t, f


def test_eiffel_model_is_committed():
    assert GLB.exists(), "copy the maintainer's eiffel_tower.desktop.glb to assets/models/eiffel_tower.glb (#201)"
    assert GLB.stat().st_size > 2_000_000


def test_titanic_model_is_credited_everywhere():
    """#422: "RMS Titanic" by Union, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/models/titanic.LICENSE.txt"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "Union" in t and "CC BY 4.0" in t and "f0a6aa63294f45a2bf330c28502b2b67" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditTitanic") == 2 and 'data-i18n="creditTitanic"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_titanic_model_is_committed_and_small():
    glb = ROOT / "assets" / "models" / "titanic.glb"
    assert glb.exists() and 500_000 < glb.stat().st_size < 5_000_000


def test_hatchback_model_is_credited_everywhere():
    """#236: "2020 Mazda 3 Hatchback" by OUTPISTON, CC BY-NC-SA 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/hatchback.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "OUTPISTON" in t and "CC BY-NC-SA 4.0" in t and "skfb.ly/pAOpM" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditHatchback") == 2 and 'data-i18n="creditHatchback"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_hatchback_model_is_committed_and_small():
    glb = ROOT / "assets" / "hatchback.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 500 * 1024


def test_mini_model_is_credited_everywhere():
    """#468: "Mr Bean Car FBX" by Sxi.Sai, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/mini.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "Sxi.Sai" in t and "CC BY 4.0" in t and "Mr Bean Car FBX" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditMini") == 2 and 'data-i18n="creditMini"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_mini_model_is_committed_and_small():
    glb = ROOT / "assets" / "mini.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 500 * 1024


def test_bus_model_is_credited_everywhere():
    """#478: "Mercedes+CITARO+II+RATP" by moussasy.sy715, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/bus.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "moussasy.sy715" in t and "CC BY 4.0" in t and "Mercedes+CITARO+II+RATP" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditBus") == 2 and 'data-i18n="creditBus"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_bus_model_is_committed_and_small():
    glb = ROOT / "assets" / "bus.glb"
    assert glb.exists() and 100_000 < glb.stat().st_size <= 800 * 1024


def test_modelt_model_is_credited_everywhere():
    """#521: "Ford Model T Downloadable" by Libau Media (robinmikart), CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/modelt.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "robinmikart" in t and "CC BY 4.0" in t and "Ford Model T Downloadable" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditModelT") == 2 and 'data-i18n="creditModelT"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_modelt_model_is_committed_and_small():
    glb = ROOT / "assets" / "modelt.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 600 * 1024


def test_duck_model_is_credited_everywhere():
    """#1968: "Citroen 2cv" by 3DDomino, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/duck.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "3DDomino" in t and "CC BY 4.0" in t and "Citroen 2cv" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditDuck") == 2 and 'data-i18n="creditDuck"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_duck_model_is_committed_and_small():
    glb = ROOT / "assets" / "duck.glb"
    assert glb.exists() and 100_000 < glb.stat().st_size <= 1024 * 1024


def test_rally_model_is_credited_everywhere():
    """"2013 Hyundai - i20 WRC" by D3NK, 3D Warehouse General Model License -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/rally.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "D3NK" in t and "General Model License" in t and "2013 Hyundai - i20 WRC" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditRally") == 2 and 'data-i18n="creditRally"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_rally_model_is_committed_and_small():
    glb = ROOT / "assets" / "rally.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_beetle_model_is_credited_everywhere():
    """"VW Beetle Florida v2" by Libau Media (robinmikart), CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/beetle.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "robinmikart" in t and "CC BY 4.0" in t and "VW Beetle Florida v2" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditBeetle") == 2 and 'data-i18n="creditBeetle"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_beetle_model_is_committed_and_small():
    glb = ROOT / "assets" / "beetle.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 800 * 1024


def test_newbeetle_model_is_credited_everywhere():
    """"1998 Volkswagen New Beetle" by ddiaz-design, CC BY-NC-SA 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/newbeetle.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "ddiaz-design" in t and "CC BY-NC-SA 4.0" in t and "1998 Volkswagen New Beetle" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditNewBeetle") == 2 and 'data-i18n="creditNewBeetle"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_newbeetle_model_is_committed_and_small():
    glb = ROOT / "assets" / "newbeetle.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_tumbler_model_is_credited_everywhere():
    """"Batmobile-The Dark Knight Tumbler" by Gravity Jack, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/tumbler.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "Gravity Jack" in t and "CC BY 4.0" in t and "Batmobile-The Dark Knight Tumbler" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditTumbler") == 2 and 'data-i18n="creditTumbler"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_tumbler_model_is_committed_and_small():
    glb = ROOT / "assets" / "tumbler.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_coupe_model_is_credited_everywhere():
    """"2012 BMW 1M" by OUTPISTON, CC BY-NC-SA 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/coupe.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "OUTPISTON" in t and "CC BY-NC-SA 4.0" in t and "2012 BMW 1M" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditCoupe") == 2 and 'data-i18n="creditCoupe"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_coupe_model_is_committed_and_small():
    glb = ROOT / "assets" / "coupe.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_hyper_model_is_credited_everywhere():
    """"Free Bugatti Chiron" by ALIEEEN, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/hyper.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "ALIEEEN" in t and "CC BY 4.0" in t and "Free Bugatti Chiron" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditHyper") == 2 and 'data-i18n="creditHyper"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_hyper_model_is_committed_and_small():
    glb = ROOT / "assets" / "hyper.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_mclaren_model_is_credited_everywhere():
    """"McLaren P1" by hartwelkisaka, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/mclaren.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "hartwelkisaka" in t and "CC BY 4.0" in t and "McLaren P1" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditMclaren") == 2 and 'data-i18n="creditMclaren"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_mclaren_model_is_committed_and_small():
    glb = ROOT / "assets" / "mclaren.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_bulldog_model_is_credited_everywhere():
    """"Chevrolet Caprice Classic Sedan" by popit228fm, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/bulldog.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "popit228fm" in t and "CC BY 4.0" in t and "Chevrolet Caprice Classic Sedan" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditBulldog") == 2 and 'data-i18n="creditBulldog"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_bulldog_model_is_committed_and_small():
    glb = ROOT / "assets" / "bulldog.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_wobbler_model_is_credited_everywhere():
    """"Reliant-regal-supervan" by 3DDomino, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/wobbler.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "3DDomino" in t and "CC BY 4.0" in t and "Reliant-regal-supervan" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditWobbler") == 2 and 'data-i18n="creditWobbler"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_wobbler_model_is_committed_and_small():
    glb = ROOT / "assets" / "wobbler.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_mixer_model_is_credited_everywhere():
    """"Magirus D serie mixer truck" by Randonavt, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/mixer.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "Randonavt" in t and "CC BY 4.0" in t and "Magirus D serie mixer truck" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditMixer") == 2 and 'data-i18n="creditMixer"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_mixer_model_is_committed_and_small():
    glb = ROOT / "assets" / "mixer.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_fizz_model_is_credited_everywhere():
    """"XYZ School - NY marathon - Coca-Cola truck" by leslava, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/fizz.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "leslava" in t and "CC BY 4.0" in t and "XYZ School - NY marathon - Coca-Cola truck" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditFizz") == 2 and 'data-i18n="creditFizz"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_fizz_model_is_committed_and_small():
    glb = ROOT / "assets" / "fizz.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_harvester_model_is_credited_everywhere():
    """"Harvester Near Completion" by webbsketches, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/harvester.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "webbsketches" in t and "CC BY 4.0" in t and "Harvester Near Completion" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditHarvester") == 2 and 'data-i18n="creditHarvester"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_harvester_model_is_committed_and_small():
    glb = ROOT / "assets" / "harvester.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_knight_model_is_credited_everywhere():
    """"KITT - Knight Rider" by thenerdybirdy, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/knight.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "thenerdybirdy" in t and "CC BY 4.0" in t and "KITT - Knight Rider" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditKnight") == 2 and 'data-i18n="creditKnight"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_knight_model_is_committed_and_small():
    glb = ROOT / "assets" / "knight.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_blaze_model_is_credited_everywhere():
    """"Low Poly Fire Truck" by jg-3d, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/blaze.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "jg-3d" in t and "CC BY 4.0" in t and "Low Poly Fire Truck" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditBlaze") == 2 and 'data-i18n="creditBlaze"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_blaze_model_is_committed_and_small():
    glb = ROOT / "assets" / "blaze.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_estate_model_is_credited_everywhere():
    """"2009 Skoda Octavia Combi" by tonielpro520, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/estate.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "tonielpro520" in t and "CC BY 4.0" in t and "2009 Skoda Octavia Combi" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditEstate") == 2 and 'data-i18n="creditEstate"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_estate_model_is_committed_and_small():
    glb = ROOT / "assets" / "estate.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_pony_model_is_credited_everywhere():
    """#863: "1965 Ford Mustang Convertible" by kristian123, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/pony.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "kristian123" in t and "CC BY 4.0" in t and "1965 Ford Mustang Convertible" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditPony") == 2 and 'data-i18n="creditPony"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_pony_model_is_committed_and_small():
    glb = ROOT / "assets" / "pony.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_ds9_and_defiant_models_are_credited_everywhere():
    """#620: "Deep Space Nine - Star Trek" by rossrobotics and "U.S.S. Defiant" by Feltman_Langer, both CC BY 4.0 (Sketchfab) --
    README, CHANGELOG, CREDITS.md, the licence notes beside the files, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "CREDITS.md", "assets/models/ds9.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "rossrobotics" in t and "Feltman_Langer" in t and "CC BY 4.0" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    index = (ROOT / "index.html").read_text(encoding="utf-8")
    assert strings.count("creditDs9") == 2 and strings.count("creditDefiant") == 2
    assert 'data-i18n="creditDs9"' in index and 'data-i18n="creditDefiant"' in index


def test_ds9_model_is_committed_and_small():
    glb = ROOT / "assets" / "models" / "ds9.glb"
    assert glb.exists() and 1_000_000 < glb.stat().st_size <= 2.5 * 1024 * 1024


def test_tanker_model_is_credited_everywhere():
    """"MAN TGX 2010 V8 - High-Detail Semi-Truck" by DevPoly3D, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/tanker.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "DevPoly3D" in t and "CC BY 4.0" in t and "MAN TGX 2010 V8" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditTanker") == 2 and 'data-i18n="creditTanker"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_data_sources_doc_describes_the_real_pipeline_1716():
    """#1716: docs/02-data-sources.md must describe what the pipeline actually reads, not the early
    strategy. No Overpass API, no "check before release"; the BFS terms page is cited for GWR;
    the swisstopo table lists the products in the pipeline; LoD2/DOP20 are "not used yet";
    SWISSIMAGE is planned per #1338; GTFS/Copernicus/Mapillary/Pixelkarte point at doc 13."""
    t = (ROOT / "docs" / "02-data-sources.md").read_text(encoding="utf-8")
    assert "Overpass" not in t, "the Overpass API is not used (pipeline/osm.py:11)"
    assert "check before release" not in t, "the GWR terms are settled (BFS general terms)"
    assert "https://www.bfs.admin.ch/de/nutzungsbedingungen" in t, "GWR cites the BFS terms page"
    for product in ("swissALTI3D", "swissSURFACE3D", "swissTLM3D", "swissBOUNDARIES3D",
                    "swissBUILDINGS3D", "SWISSIMAGE"):
        assert product in t, f"swisstopo table lists {product}"
    assert "DGM1" in t, "LGL table lists DGM1 (used)"
    assert "LoD2" in t and "DOP20" in t, "LGL table mentions LoD2 and DOP20"
    assert "not used yet" in t, "LoD2/DOP20 are marked not used yet"
    assert "13-data-sources-by-country.md" in t, "points at the by-country doc for the rest"


def test_credits_lists_the_three_landmark_churches_and_swissboundaries_1716():
    """#1716: CREDITS.md names the three shipped swissBUILDINGS3D landmark GLBs, adds a
    swissBOUNDARIES3D line, and a line for the Vasa model and the asphalt texture as own work."""
    t = (ROOT / "CREDITS.md").read_text(encoding="utf-8")
    assert "swissBUILDINGS3D" in t
    for name in ("Fridolinskapelle Sisseln", "Kath. Kirche Hl. Bruder Klaus Stein",
                 "Reformierte Kirche Stein", "Gemeindehaus Sisseln", "Schulhaus Sisseln",
                 "Neues Schulhaus Sisseln", "Turnhalle Sisseln", "Kindergarten Sisseln"):
        assert name in t, f"CREDITS names {name}"
    assert "swissBOUNDARIES3D" in t and "swisstopo" in t, "new swissBOUNDARIES3D line"
    assert "vasa" in t and "asphalt" in t and "own work" in t, "own-work line for vasa + asphalt"


def test_vasa_and_asphalt_have_licence_files_1716():
    """#1716: the Vasa model and the asphalt texture are own work, MIT like the repo; their
    LICENSE.md files sit next to the assets."""
    vasa = (ROOT / "assets" / "models" / "vasa.LICENSE.md").read_text(encoding="utf-8")
    assert "own work" in vasa and "MIT" in vasa
    assert "scripts/vasa/build.mjs" in vasa, "names the procedural build script"
    asphalt = (ROOT / "textures" / "asphalt_sisseln.LICENSE.md").read_text(encoding="utf-8")
    assert "own" in asphalt and "MIT" in asphalt and "Sisseln" in asphalt


def test_boxer_model_is_credited_everywhere():
    """"2006 Subaru Impreza WRX STI" by iammoney45, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/boxer.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "iammoney45" in t and "CC BY 4.0" in t and "2006 Subaru Impreza WRX STI" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditBoxer") == 2 and 'data-i18n="creditBoxer"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_boxer_model_is_committed_and_small():
    glb = ROOT / "assets" / "boxer.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_wedge_model_is_credited_everywhere():
    """"1989 Lamborghini Countach" by SINNIK, CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/wedge.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "SINNIK" in t and "CC BY 4.0" in t and "1989 Lamborghini Countach" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditWedge") == 2 and 'data-i18n="creditWedge"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_wedge_model_is_committed_and_small():
    glb = ROOT / "assets" / "wedge.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_rumble_model_is_credited_everywhere():
    """#864: "Ford Model A downloadable" by Libau Media (robinmikart), CC BY 4.0 (Sketchfab) -- README, CHANGELOG, the licence note beside the file, and the F1 help (both languages)."""
    for f in ("README.md", "CHANGELOG.md", "assets/rumble.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "robinmikart" in t and "CC BY 4.0" in t and "Ford Model A downloadable" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditRumble") == 2 and 'data-i18n="creditRumble"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_rumble_model_is_committed_and_small():
    glb = ROOT / "assets" / "rumble.glb"
    assert glb.exists() and 50_000 < glb.stat().st_size <= 1000 * 1024


def test_hunter_model_is_credited_everywhere():
    """#2691: "Hunter" by manilov.ap, CC BY 4.0 (Sketchfab) -- README, CREDITS, CHANGELOG, the licence note beside the file, and the About credits (both languages)."""
    for f in ("README.md", "CREDITS.md", "CHANGELOG.md", "assets/hunter.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "manilov.ap" in t and "CC BY 4.0" in t and "Hunter" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditHunter") == 2 and 'data-i18n="creditHunter"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_hunter_model_is_committed_and_small():
    glb = ROOT / "assets" / "hunter.glb"
    assert glb.exists() and 100_000 < glb.stat().st_size <= 800 * 1024


def test_mirage_model_is_credited_everywhere():
    """#2695: "Dassault Mirage IIIE" by mgg8, CC0 (Sketchfab) -- credited like the others although CC0 does not ask for it."""
    for f in ("README.md", "CREDITS.md", "CHANGELOG.md", "assets/mirage.LICENSE.md"):
        t = (ROOT / f).read_text(encoding="utf-8")
        assert "mgg8" in t and "CC0" in t and "Mirage" in t, f
    strings = (ROOT / "strings.js").read_text(encoding="utf-8")
    assert strings.count("creditMirage") == 2 and 'data-i18n="creditMirage"' in (ROOT / "index.html").read_text(encoding="utf-8")


def test_mirage_model_is_committed_and_small():
    glb = ROOT / "assets" / "mirage.glb"
    assert glb.exists() and 100_000 < glb.stat().st_size <= 800 * 1024
