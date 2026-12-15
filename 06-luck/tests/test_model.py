import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from luck.model import fit_exponent, fumble_luck, game_prob, pythag, shrunk, team_table, true_spread  # noqa: E402


def games(rows):
    """rows: (game_id, team, opp, pf, pa)."""
    t = pd.DataFrame(rows, columns=["game_id", "team", "opp", "pf", "pa"])
    t["win"] = np.where(t.pf > t.pa, 1.0, np.where(t.pf == t.pa, 0.5, 0.0))
    t["margin"] = t.pf - t.pa
    return t


def test_pythag_basics():
    assert pythag(20, 20, 2.5) == 0.5
    assert pythag(30, 20, 2.5) > 0.5 > pythag(20, 30, 2.5)
    assert abs(pythag(30, 20, 2.5) + pythag(20, 30, 2.5) - 1) < 1e-12


def test_exponent_recovers_a_known_value():
    rng = np.random.default_rng(0)
    pf = rng.uniform(250, 450, 400)
    pa = rng.uniform(250, 450, 400)
    tbl = pd.DataFrame({"pf": pf, "pa": pa, "n": 16.0, "w": 16 * pythag(pf, pa, 2.7)})
    assert abs(fit_exponent(tbl) - 2.7) < 0.01


def test_fumble_luck_counts_both_sides():
    tg = games([("g1", "A", "B", 20, 10), ("g1", "B", "A", 10, 20)])
    # A fumbles twice and keeps both; B fumbles once and A recovers it.
    f = pd.DataFrame({"game_id": ["g1"] * 3, "fumbler": ["A", "A", "B"], "recoverer": ["A", "A", "A"], "kept": [1.0, 1.0, 0.0]})
    out = fumble_luck(f, 0.5, tg)
    assert abs(out.loc["A", "extra"] - 1.5) < 1e-12 and abs(out.loc["B", "extra"] + 1.5) < 1e-12
    assert out.loc["A", "fumbles"] == 3


def test_luck_parts_add_up():
    tg = games([("g1", "A", "B", 21, 20), ("g1", "B", "A", 20, 21), ("g2", "A", "C", 3, 40), ("g2", "C", "A", 40, 3)])
    f = pd.DataFrame({"game_id": ["g1"], "fumbler": ["B"], "recoverer": ["A"], "kept": [0.0]})
    t = team_table(tg, f, 0.5, 3.3, 2.5)
    assert np.allclose(t["luck"], t["close_luck"] + t["fum_luck"])
    assert t.loc["A", "close_n"] == 1 and t.loc["A", "close_w"] == 1
    # A won a squeaker and was blown out: lucky record. Fumble luck also favours it.
    assert t.loc["A", "close_luck"] > 0 and t.loc["A", "fum_luck"] > 0


def test_coin_flips_have_no_skill():
    rng = np.random.default_rng(1)
    var_true, _ = true_spread(rng.binomial(17, 0.5, 20000) / 17, 17)
    assert var_true < 0.0015


def test_shrinkage_and_game_probability():
    assert shrunk(1.0, 8, 8) == 0.75
    assert abs(game_prob(0.6, 0.6, 1.0, 1.0, 0.3) - 0.5) < 1e-12
    assert game_prob(0.6, 0.4, 0.0, 1.0, 0.3) > game_prob(0.6, 0.4, 1.0, 1.0, 0.3) > 0.5
