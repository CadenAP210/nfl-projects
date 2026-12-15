"""Scoring helpers: which rows count, and errors for each method."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .model import Params, prior_means, project, stat_rows

MIN_HISTORY = 3


def eval_rows(o: pd.DataFrame, seasons) -> pd.DataFrame:
    """Games in `seasons` for players with some history and both baselines defined."""
    lo, hi = seasons
    return o[o["season"].between(lo, hi) & (o["n_prior"] >= MIN_HISTORY) & o["season_avg"].notna() & o["last3"].notna()]


def rmse(e: pd.DataFrame, stat: str, col: str) -> float:
    return float(np.sqrt(np.mean((e[col] - e[stat]) ** 2)))


def tune(d: pd.DataFrame, stat: str, train: tuple[int, int], grid: dict, rounds: int = 3):
    rows = stat_rows(d, stat)
    pri = prior_means(rows, stat, train[0] - 1)
    best = Params()
    def loss(p):
        return rmse(eval_rows(project(rows, stat, p, pri), train), stat, "mu")
    cur = loss(best)
    for _ in range(rounds):
        moved = False
        for k, vals in grid.items():
            for v in vals:
                p = Params(**{**best.as_dict(), k: v})
                e = loss(p)
                if e < cur - 1e-6:
                    cur, best, moved = e, p, True
        if not moved:
            break
    return best, cur
