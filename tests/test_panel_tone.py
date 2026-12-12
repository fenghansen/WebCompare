import pytest
from pydantic import ValidationError

from webcompare.models import PageView, PanelState, ViewState


def test_panel_tone_round_trip_with_legacy_defaults():
    legacy = {"view": None, "rotation": 0, "flip_x": False, "flip_y": False, "stretch": 1}
    assert PanelState().model_dump(mode="json") == legacy
    adjusted = {**legacy, "gamma": 1.05, "exposure": -0.03, "gain": 2.5}
    for model in (PageView, ViewState):
        view = model.model_validate({"panels": [legacy, adjusted]})
        assert view.model_dump(mode="json")["panels"] == [legacy, adjusted]
        assert model.model_validate_json(view.model_dump_json()) == view


@pytest.mark.parametrize("key,value", [("gamma", 0), ("gain", 129), ("exposure", -9), ("exposure", float("nan"))])
def test_panel_tone_bounds(key, value):
    with pytest.raises(ValidationError):
        ViewState.model_validate({"panels": [{key: value}]})
