import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fourth.decide import Models, options  # noqa: E402
from fourth.wp import WinProb  # noqa: E402

M = Models(json.loads((ROOT / "web/data/models.json").read_text()))
WP = WinProb()
BASE = dict(down=4, half_seconds=1500, game_seconds=3300, qtr=1, score_diff=0, pos_to=3, def_to=3, home=1, receive_2h=0, spread=0)


def call(**kw):
    o = options({**BASE, **kw}, M, WP)
    vals = {k: float(np.asarray(o[k]).ravel()[0]) for k in ("go", "fg", "punt")}
    return max((v, k) for k, v in vals.items() if not np.isnan(v))[1], o


def test_conversion_falls_with_distance():
    assert M.p_convert(np.array([1.0]), np.array([50.0]))[0] > M.p_convert(np.array([5.0]), np.array([50.0]))[0] > M.p_convert(np.array([12.0]), np.array([50.0]))[0]


def test_field_goals_get_harder_and_stop():
    p = M.p_field_goal(np.array([5.0, 20.0, 35.0]))
    assert p[0] > 0.95 and p[0] > p[1] > p[2]
    assert M.p_field_goal(np.array([60.0]))[0] == 0


def test_no_punting_or_long_kicks_from_bad_spots():
    _, o = call(ydstogo=10, yardline_100=80)
    assert np.isnan(np.asarray(o["fg"]).ravel()[0])
    _, o = call(ydstogo=5, yardline_100=15)
    assert np.isnan(np.asarray(o["punt"]).ravel()[0])


def test_textbook_calls():
    assert call(ydstogo=10, yardline_100=75)[0] == "punt"
    assert call(ydstogo=1, yardline_100=50)[0] == "go"
    assert call(ydstogo=9, yardline_100=12)[0] == "fg"
    assert call(ydstogo=8, yardline_100=20, qtr=4, half_seconds=60, game_seconds=60, score_diff=-4)[0] == "go"


def test_vectorised_matches_single():
    many = options({**BASE, "ydstogo": np.array([1.0, 4.0, 10.0]), "yardline_100": np.array([50.0, 35.0, 75.0])}, M, WP)
    one = options({**BASE, "ydstogo": np.array([4.0]), "yardline_100": np.array([35.0])}, M, WP)
    for k in ("go", "fg", "punt"):
        assert abs(np.asarray(many[k])[1] - np.asarray(one[k])[0]) < 1e-9
