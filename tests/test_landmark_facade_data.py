"""#2570: the facade blocks of landmarks.yaml and the shipped index.json say the same (index.json is edited by hand when no export runs)."""
import json
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")
ROOT = Path(__file__).parents[1]


def _facades():
    config = yaml.safe_load((ROOT / "landmarks.yaml").read_text(encoding="utf-8"))["landmarks"]
    index = json.loads((ROOT / "assets" / "landmarks" / "index.json").read_text(encoding="utf-8"))["landmarks"]
    return {lm["id"]: lm.get("facade") for lm in config if lm["id"] in index}, {key: lm.get("facade") for key, lm in index.items()}


def test_facades_yaml_and_index_are_equal():
    config, index = _facades()
    assert config == {key: index[key] for key in config}


def test_gemeindehaus_has_a_glass_storey_and_a_relief():
    facade = _facades()[1]["gemeindehaus-sisseln"]
    assert set(facade["glassBand"]["spans"]) == {"s0", "w0", "n0"} and "back" in facade["glassBand"]
    assert facade["relief"]["d"] > 0 and facade["relief"]["wall"] == "w0"
