import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from nflelo.data import qb_game_value  # noqa: E402
from nflelo.model import Elo, Params, mov_mult, points_per_elo, win_prob  # noqa: E402


def row(season, week, home, away, hs, as_, hq=None, aq=None, hv=None, av=None, neutral=False, hr=7, ar=7):
    return (season, week, home, away, neutral, hs, as_, hr, ar, hq, aq, hv, av, "REG")


def test_win_prob_is_symmetric():
    assert win_prob(0) == 0.5
    assert math.isclose(win_prob(120) + win_prob(-120), 1.0)
    assert math.isclose(win_prob(400), 10 / 11)


def test_mov_multiplier_grows_with_margin_and_shrinks_for_big_favourites():
    assert mov_mult(14, 0) > mov_mult(3, 0)
    assert mov_mult(14, 300) < mov_mult(14, 0)
    assert mov_mult(0, 0) == 1.0


def test_updates_are_zero_sum():
    rows = [row(2000, 1, "A", "B", 24, 10), row(2000, 2, "B", "C", 17, 20), row(2000, 3, "C", "A", 3, 30)]
    out = Elo(Params(), use_qb=False).run(rows)
    assert math.isclose(sum(out["ratings"].values()), 1500 * 3, abs_tol=1e-9)


def test_forecasts_never_see_their_own_or_later_results():
    a = [row(2000, 1, "A", "B", 24, 10), row(2000, 2, "A", "B", 10, 13), row(2000, 3, "B", "A", 7, 6)]
    b = a[:2] + [row(2000, 3, "B", "A", 0, 45)]
    pa = Elo(Params(), use_qb=False).run(a)["prob"]
    pb = Elo(Params(), use_qb=False).run(b)["prob"]
    assert np.allclose(pa, pb)


def test_ratings_revert_between_seasons():
    P = Params(revert=0.5, bye=0)
    rows = [row(2000, 1, "A", "B", 40, 0), row(2001, 1, "A", "B", None, None)]
    out = Elo(P, use_qb=False).run(rows)
    after = out["post_h"][0]
    assert math.isclose(out["pre_h"][1], 1500 + 0.5 * (after - 1500))


def test_backup_quarterback_lowers_the_forecast():
    P = Params(qb_k=3, bye=0)
    history = [row(2000, w, "A", "B", 20, 17, "star", "b1", 90, 30) for w in range(1, 61)]
    with_star = history + [row(2000, 61, "A", "B", None, None, "star", "b1")]
    with_backup = history + [row(2000, 61, "A", "B", None, None, "backup", "b1")]
    p_star = Elo(P).run(with_star)["prob"][-1]
    p_backup = Elo(P).run(with_backup)["prob"][-1]
    assert p_backup < p_star


def test_neutral_site_drops_home_field():
    P = Params(bye=0)
    rows_home = [row(2005, 1, "A", "B", None, None)]
    rows_neutral = [row(2005, 1, "A", "B", None, None, neutral=True)]
    assert Elo(P, use_qb=False).run(rows_neutral)["prob"][0] == 0.5
    assert Elo(P, use_qb=False).run(rows_home)["prob"][0] > 0.5


def test_qb_value_formula():
    st = pd.DataFrame([{"attempts": 30, "completions": 20, "passing_yards": 250, "passing_tds": 2, "ints": 1,
                        "sacks": 2, "carries": 3, "rushing_yards": 15, "rushing_tds": 0}])
    expected = -2.2 * 30 + 3.7 * 20 + 250 / 5 + 11.3 * 2 - 14.1 - 16 - 3.3 + 9
    assert math.isclose(qb_game_value(st)[0], expected)


def test_points_per_elo_recovers_slope():
    d = np.array([-200.0, -50, 0, 80, 300])
    assert math.isclose(points_per_elo(d, d * 0.04), 0.04)
