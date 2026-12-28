"""#2645: the patrol workflow's job matrix and input validation (scripts/patrol_matrix.py)."""
import importlib.util
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location("patrol_matrix", Path(__file__).parents[1] / "scripts" / "patrol_matrix.py")
patrol_matrix = importlib.util.module_from_spec(spec)
spec.loader.exec_module(patrol_matrix)
ALL_MODES = "derived,procedural,photo"


def jobs(**kwargs):
    arguments = {"game": "both", "zuerich_centres": "", "hochrhein_centres": "", "modes": ""}
    return patrol_matrix.build(**{**arguments, **kwargs})["include"]


def test_build_noCentres_isOneJobPerGameAsBefore():
    assert jobs() == [
        {"game": "zuerich", "shard": 1, "centres": "", "modes": ALL_MODES},
        {"game": "hochrhein", "shard": 1, "centres": "", "modes": ""}]


def test_build_zuerichCentres_areSpreadOverThreeJobsRoundRobin():
    centres = ";".join(f"{n},{-n}" for n in range(1, 10))
    zuerich = [job for job in jobs(game="zuerich", zuerich_centres=centres) if job["game"] == "zuerich"]
    assert [job["shard"] for job in zuerich] == [1, 2, 3]
    assert zuerich[0]["centres"] == "1,-1;4,-4;7,-7"
    assert zuerich[2]["centres"] == "3,-3;6,-6;9,-9"


def test_build_fewZuerichCentres_makeFewJobs():
    assert [job["shard"] for job in jobs(game="zuerich", zuerich_centres="5,6;7,8")] == [1, 2]


def test_build_hochrheinCentres_areOneJobInOrder():
    only = jobs(game="hochrhein", hochrhein_centres="1,2;3,4;5,6;7,8")
    assert only == [{"game": "hochrhein", "shard": 1, "centres": "1,2;3,4;5,6;7,8", "modes": ""}]


def test_build_modes_onlyForZuerich():
    both = jobs(modes="photo", zuerich_centres="1,1", hochrhein_centres="2,2")
    assert [job["modes"] for job in both] == ["photo", ""]


def test_build_centresOfAGameNotSelected_areIgnored():
    assert jobs(game="hochrhein", zuerich_centres="1,1") == [{"game": "hochrhein", "shard": 1, "centres": "", "modes": ""}]


@pytest.mark.parametrize("bad", ["1;2", "1,2;", ";1,2", "a,b", "1,2,3", "$(id),1", "1,2;`x`,3", "1e5,2", "123456,1", "1,2 ;3,4", "1, 2", "--r,1", "1,2\n"])
def test_build_malformedCentres_areRefused(bad):
    with pytest.raises(ValueError):
        jobs(game="zuerich", zuerich_centres=bad)


def test_build_signedDecimalsAreAccepted():
    assert jobs(game="zuerich", zuerich_centres="-7375.5,3875.25")[0]["centres"] == "-7375.5,3875.25"


def test_build_tooManyCentres_isRefused():
    with pytest.raises(ValueError):
        jobs(game="zuerich", zuerich_centres=";".join(f"{n},{n}" for n in range(13)))


@pytest.mark.parametrize("bad", ["x", "derived,derived", "derived;photo", "photo,", "$(id)", "Derived"])
def test_build_unknownModes_areRefused(bad):
    with pytest.raises(ValueError):
        jobs(modes=bad)


def test_build_unknownGame_isRefused():
    with pytest.raises(ValueError):
        jobs(game="mars")


def test_main_writesTheMatrixOutput(capsys):
    assert patrol_matrix.main({"GAME": "hochrhein", "HOCHRHEIN_CENTRES": "1,2"}) == 0
    assert capsys.readouterr().out.startswith('matrix={"include": [{"game": "hochrhein"')


def test_main_invalidInput_failsWithAnnotation(capsys):
    assert patrol_matrix.main({"GAME": "both", "ZUERICH_CENTRES": "oops"}) == 1
    assert capsys.readouterr().out.startswith("::error::")
