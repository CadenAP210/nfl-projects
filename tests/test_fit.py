"""Fitting checks. The data-backed ones skip when data/raw/ has not been downloaded."""
import numpy as np
import pandas as pd
import pytest

from nflsim.data import RAW
from nflsim.features import global_week, situation
from nflsim.fit import _weights

HAVE_DATA = (RAW / "play_by_play_2025.parquet").exists()


def test_situation_features():
    df = pd.DataFrame({"down": [3, 1], "ydstogo": [8, 0], "yardline_100": [4, 75], "score_differential": [-30, 7],
                       "game_seconds_remaining": [90, 3600], "half_seconds_remaining": [90, 1800]})
    f = situation(df, np.array([True, False]))
    assert f.loc[0, "down3"] == 1 and f.loc[0, "goal"] == 1 and f.loc[0, "in5"] == 1 and f.loc[0, "two_min"] == 1
    assert f.loc[0, "sd"] == pytest.approx(-3.0)  # clipped at 21 points
    assert f.loc[1, "ln_togo"] == 0.0  # togo floored at 1
    assert f.loc[1, "late"] == 0.0


def test_recency_weights_halve():
    w = _weights(np.array([100, 88, 76]), 100, 12.0)
    assert w == pytest.approx([1.0, 0.5, 0.25])
    assert global_week(2017, 1) - global_week(2016, 1) == 30


@pytest.mark.skipif(not HAVE_DATA, reason="needs scripts/fetch.py")
def test_fit_is_sane():
    from nflsim.data import load_pbp
    from nflsim.features import prepare
    from nflsim.fit import fit_params, normalise_teams

    p = prepare(normalise_teams(load_pbp([2023, 2024, 2025])))
    params = fit_params(p, 2025, 10)
    assert len(params["teams"]) == 32
    assert 0.9 < params["kick"]["xp"] < 0.99
    fg = params["kick"]["fg"]
    p40 = 1 / (1 + np.exp(-(fg["a"] + fg["b"] * 40)))
    p55 = 1 / (1 + np.exp(-(fg["a"] + fg["b"] * 55)))
    assert 0.85 < p40 < 0.97 and p55 < p40
    assert 65 <= params["special"]["kickoff"][50] <= 75  # receiving team's own 25 to 35
    for t, r in params["players"].items():
        assert r["qb"] is not None, t
        assert sum(x["share"] for x in r["targets"]) == pytest.approx(1, abs=2e-3)  # shares are rounded to 4 places


def test_weather_features_match_engine():
    from nflsim.adjust import weather_features
    x = weather_features([True, False, False], [10, 30, 75], [30, 20, 0], [0, 0, 1], [0, 1, 0])
    # same cases as tests/engine.test.mjs "weather columns match the Python definition"
    assert x.tolist() == [[1, 0, 0, 0, 0], [0, 2, 2, 0, 1], [0, 0, 0, 1, 0]]


def test_game_weather_reads_the_text_report():
    from nflsim.adjust import game_weather
    p = pd.DataFrame({
        "game_id": ["a", "b", "c", "d"],
        "roof": ["outdoors", "outdoors", "dome", "outdoors"],
        "temp": [np.nan, 40, np.nan, 60],
        "wind": [np.nan, 12, np.nan, 3],
        "weather": ["Rain Temp: 48° F, Humidity: 90%, Wind: NW 14 mph", "Light Snow Temp: 40° F",
                    "Temp: ° F, Wind: mph", "Cloudy, chance of rain Temp: 60° F"],
    })
    g = game_weather(p)
    assert g.loc["a", "temp"] == 48 and g.loc["a", "wind"] == 14 and g.loc["a", "rain"]
    assert g.loc["b", "snow"] and not g.loc["b", "rain"]
    assert g.loc["c", "indoor"] and g.loc["c", "known"]
    assert not g.loc["d", "rain"]  # a forecast "chance of rain" is not rain
