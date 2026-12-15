import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from hfa.data import miles  # noqa: E402
from hfa.model import fit  # noqa: E402


def league(edge=2.5, n_seasons=6, factor=None, seed=0):
    """Round-robin seasons with known team strengths and home edge."""
    rng = np.random.default_rng(seed)
    teams = [f"T{i}" for i in range(12)]
    rows = []
    for s in range(n_seasons):
        strength = dict(zip(teams, rng.normal(0, 5, len(teams))))
        for h in teams:
            for a in teams:
                if h == a:
                    continue
                f = float(rng.random() < 0.2)
                m = strength[h] - strength[a] + edge + (factor or 0) * f + rng.normal(0, 6)
                rows.append({"season": 2000 + s, "home_team": h, "away_team": a, "home": 1.0, "margin": m, "f": f})
    return pd.DataFrame(rows)


def test_recovers_home_edge_with_strength_held_fixed():
    g = league(edge=2.5)
    out = fit(g)
    assert abs(out["home"] - 2.5) < 3 * out["home_se"]
    assert 0.1 < out["home_se"] < 0.5


def test_neutral_games_inform_strength_only():
    g = league(edge=3.0)
    g.loc[g.index[::10], "home"] = 0.0
    g.loc[g["home"] == 0, "margin"] -= 3.0  # no edge in neutral games
    assert abs(fit(g)["home"] - 3.0) < 0.6


def test_recovers_a_factor():
    g = league(edge=2.0, factor=-3.0, seed=3)
    est, se = fit(g, extra=["f"])["factors"]["f"]
    assert abs(est + 3.0) < 3 * se


def test_identical_team_edges_look_like_noise():
    g = league(edge=2.0, n_seasons=8, seed=5)
    th = fit(g, team_home=0.5)["team_home"]
    # Every team has the same true edge, so the spread of estimates is about their standard error.
    assert th["edge"].std() < 1.6 * th["se"].mean()


def test_distance():
    assert abs(miles(40.81, -74.07, 33.95, -118.34) - 2450) < 50   # New Jersey to Los Angeles
    assert miles(40.0, -75.0, 40.0, -75.0) == 0
