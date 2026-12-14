import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from qbrank.data import passer_rating  # noqa: E402
from qbrank.model import Params, Ratings, half_split, solve  # noqa: E402


def synthetic(n_per=4000, seed=0, qb_eff=None, def_eff=None, season=2020):
    rng = np.random.default_rng(seed)
    qb_eff = qb_eff or {"A": 0.15, "B": 0.0, "C": -0.15}
    def_eff = def_eff or {f"D{i}": e for i, e in enumerate([-0.1, -0.05, 0.0, 0.05, 0.1])}
    rows = []
    for q, e in qb_eff.items():
        opps = rng.choice(list(def_eff), n_per)
        home = rng.integers(0, 2, n_per)
        y = 0.05 + e + np.array([def_eff[o] for o in opps]) + 0.02 * (home - 0.5) + rng.normal(0, 1.3, n_per)
        rows.append(pd.DataFrame({"season": season, "week": rng.integers(1, 19, n_per), "post": False, "qb": q, "name": q,
                                  "team": q, "opp": opps, "home": home, "epa": y}))
    return pd.concat(rows, ignore_index=True)


def flat_prior(qbs, mean=0.0, sd=1.0):
    return pd.Series(mean, index=qbs), pd.Series(sd ** 2, index=qbs)


def test_passer_rating_bounds():
    assert abs(passer_rating(20, 20, 400, 5, 0) - 158.33) < 0.01
    assert passer_rating(0, 20, 0, 0, 5) == 0


def test_recovers_quarterback_and_defence_effects():
    d = synthetic()
    fit = solve(d, *flat_prior(["A", "B", "C"]), Params(def_sd=0.2))
    m = fit.qb["mean"]
    assert abs((m["A"] - m["B"]) - 0.15) < 0.06 and abs((m["B"] - m["C"]) - 0.15) < 0.06
    assert fit.defence["D4"] > fit.defence["D0"]


def test_small_samples_stay_near_the_prior():
    d = synthetic(n_per=30, seed=1)
    fit = solve(d, *flat_prior(["A", "B", "C"], mean=0.0, sd=0.05), Params())
    raw_spread = fit.qb["raw"].max() - fit.qb["raw"].min()
    assert fit.qb["mean"].max() - fit.qb["mean"].min() < raw_spread / 2


def test_opponent_adjustment_credits_a_hard_schedule():
    # Same quarterback quality, but one only faces the best defence.
    rng = np.random.default_rng(2)
    rows = []
    for q, opp in [("A", "TOUGH"), ("B", "EASY")]:
        for o in [opp, "MID"]:
            y = 0.0 + {"TOUGH": -0.2, "EASY": 0.2, "MID": 0.0}[o] + rng.normal(0, 1.0, 3000)
            rows.append(pd.DataFrame({"qb": q, "opp": o, "home": 0, "epa": y}))
    d = pd.concat(rows, ignore_index=True)
    adj = solve(d, *flat_prior(["A", "B"]), Params(def_sd=0.3)).qb["mean"]
    raw = solve(d, *flat_prior(["A", "B"]), Params(opponents=False)).qb["mean"]
    assert raw["B"] - raw["A"] > 0.15
    assert abs(adj["B"] - adj["A"]) < 0.08


def test_prior_carries_over_and_widens_with_gaps():
    p = Params(rho=0.8, omega=0.05, vet_mean=0.0, new_mean=-0.05, new_sd=0.1)
    R = Ratings(pd.DataFrame(), p)
    R.state = {"A": (0.2, 0.002, 2019)}
    m1, v1 = R.prior(["A", "Z"], 2020)
    m3, v3 = R.prior(["A"], 2022)
    assert abs(m1["A"] - 0.16) < 1e-9 and m1["Z"] == -0.05 and abs(v1["Z"] - 0.01) < 1e-12
    assert m3["A"] < m1["A"] and v3["A"] > v1["A"]


def test_half_split_drops_playoffs():
    d = synthetic(n_per=500)
    d.loc[d.index[:50], "post"] = True
    first, second, cut = half_split(d)
    assert cut == 9 and first["week"].max() <= 9 and second["week"].min() > 9
    assert not first["post"].any() and not second["post"].any()
