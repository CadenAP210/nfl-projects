import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from calls.model import SHRINK, accuracy, log_loss, rolling, tendencies  # noqa: E402


def toy(seasons=range(2010, 2016), n=3000, seed=0):
    rng = np.random.default_rng(seed)
    rows = []
    for s in seasons:
        down = rng.integers(1, 5, n)
        dist = rng.integers(1, 16, n)
        p = 1 / (1 + np.exp(-(-1.5 + 0.5 * down + 0.12 * dist)))
        rows.append(pd.DataFrame({"season": s, "down": down, "ydstogo": dist, "pass": (rng.random(n) < p).astype(int), "p_true": p}))
    return pd.concat(rows, ignore_index=True)


def test_rolling_is_out_of_sample_and_learns():
    c = toy()
    p = rolling(c, ["down", "ydstogo"], 2014)
    assert np.isnan(p[c["season"] < 2014]).all() and not np.isnan(p[c["season"] >= 2014]).any()
    k = c["season"] >= 2014
    # Close to the true probabilities, and nearly as good as knowing them.
    assert np.abs(p[k] - c.loc[k, "p_true"]).mean() < 0.05
    assert log_loss(c.loc[k, "pass"].to_numpy(), p[k]) < log_loss(c.loc[k, "pass"].to_numpy(), c.loc[k, "p_true"].to_numpy()) + 0.01


def test_tendency_uses_only_earlier_games():
    c = pd.DataFrame({"season": [2020] * 6 + [2021] * 2, "week": [1, 1, 2, 2, 3, 3, 1, 1], "game_id": list("aabbcc") + ["d", "d"],
                      "posteam": ["X"] * 8, "pass": [1, 1, 0, 0, 1, 1, 1, 1]})
    t = tendencies(c, np.full(8, 0.5))
    assert (t["tend_season"].iloc[:2] == 0).all()                       # first game: nothing known yet
    assert np.isclose(t["tend_season"].iloc[2], 1.0 / (2 + SHRINK))      # after game a: two passes, +0.5 each
    assert t["tend_season"].iloc[4] == 0                                  # game b's two runs cancel it out
    assert np.isclose(t["tend_last"].iloc[6], 1.0 / (6 + SHRINK))         # next season sees last season's total (+1, -1, +1)
    assert (t["tend_season"].iloc[6:] == 0).all()


def test_scores():
    y = np.array([1, 0, 1, 1])
    assert accuracy(y, np.array([0.9, 0.2, 0.4, 0.6])) == 0.75
    assert np.isclose(log_loss(y, np.full(4, 0.5)), np.log(2))
