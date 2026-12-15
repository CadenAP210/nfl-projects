import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from proj.model import LEVELS, Params, _ew, coverage, fit_quantiles, pit, project, quantiles, td_prob  # noqa: E402


def test_weighted_history_uses_only_earlier_games():
    g = np.array(["a", "a", "a", "b", "b"])
    s = np.array([2020, 2020, 2021, 2020, 2020])
    x = np.array([10.0, 20.0, 30.0, 5.0, 7.0])
    S, W, n = _ew(g, s, x, 0.5, 0.1)
    assert S[0] == 0 and W[0] == 0 and S[3] == 0          # first game of each player has no history
    assert S[1] == 10 and W[1] == 1
    # Third game is in a new season: everything is scaled by 0.1.
    assert np.isclose(S[2], 0.1 * (0.5 * 10 + 20)) and np.isclose(W[2], 0.1 * 1.5)
    assert list(n) == [0, 1, 2, 0, 1]


def toy(n=40, mean=60.0, seed=0):
    rng = np.random.default_rng(seed)
    rows = []
    for i in range(n):
        rows.append({"pid": "p", "name": "P", "position": "WR", "season": 2020 + i // 17, "week": i % 17 + 1, "post": False,
                     "team": "A", "opp": "BCD"[i % 3], "t": i, "rec_yds": max(0.0, rng.normal(mean, 25))})
    return pd.DataFrame(rows)


def test_projection_moves_toward_the_player_and_baselines_are_causal():
    d = toy()
    o = project(d, "rec_yds", Params(k=2, c=1e6), {"WR": 30.0})
    assert o["mu"].iloc[0] == 30.0                       # nothing known: the prior
    assert abs(o["mu"].iloc[-1] - 60) < 15                # plenty known: near his level
    assert np.isnan(o["last3"].iloc[0]) and np.isclose(o["last3"].iloc[3], d["rec_yds"].iloc[:3].mean())


def test_quantiles_scale_with_the_projection():
    rng = np.random.default_rng(1)
    mu = rng.uniform(10, 100, 5000)
    tr = pd.DataFrame({"mu": mu, "rec_yds": mu * rng.lognormal(0, 0.5, 5000)})
    qt = fit_quantiles(tr, "rec_yds")
    q = quantiles(np.array([20.0, 80.0]), "rec_yds", qt)
    assert (np.diff(q, axis=1) >= 0).all() and q[1, 4] > q[0, 4]
    shares = pit(tr["rec_yds"].to_numpy(), mu, "rec_yds", qt)
    assert np.allclose(shares, LEVELS, atol=0.02)         # calibrated on its own training data


def test_touchdown_chance():
    assert np.isclose(td_prob(0.0), 0) and np.isclose(td_prob(np.log(2)), 0.5)
    q = quantiles(np.array([0.5]), "td", None)
    assert q[0, 0] == 0 and q[0, -1] >= 1


def test_ties_count_half():
    assert coverage(np.array([0.0, 5.0, 20.0]), np.array([0.0, 0.0, 0.0]), np.array([10.0, 10.0, 10.0])) == 0.5
    # Poisson results drawn from the predicted distribution are calibrated.
    rng = np.random.default_rng(2)
    mu = rng.uniform(0.1, 1.5, 20000)
    assert np.allclose(pit(rng.poisson(mu).astype(float), mu, "td", None), LEVELS, atol=0.02)
