"""The test: from a quarterback's first half of a season (and, for the model, earlier seasons),
predict his EPA per dropback over the second half.

The second-half average is itself noisy, so every method's error includes the same unavoidable
part, the play-to-play noise divided by the dropbacks. Scores subtract that out and report the
error that is left ("excess error"), which a perfect knowledge of each quarterback would bring to zero.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .data import passer_rating
from .model import Params, Ratings, half_split, solve

MIN_FIRST = 20    # dropbacks in the first half to make a prediction at all
MIN_SECOND = 50   # dropbacks in the second half for there to be something to check
Z80 = 1.2816


def halves(d: pd.DataFrame, p: Params, seasons) -> pd.DataFrame:
    """One row per quarterback-season in `seasons` with the model's prediction and the raw inputs."""
    seasons = set(seasons)
    R = Ratings(d, p)
    rows = []
    for s, ds in d.groupby("season"):
        if s > max(seasons):
            break
        if s in seasons:
            first, second, cut = half_split(ds)
            pm, pv = R.prior(first["qb"].unique(), s)
            fit = solve(first, pm, pv, p)
            g2 = second.groupby("qb")
            n2 = g2.size()
            s2 = float(second["epa"].var())
            for q, row in fit.qb.iterrows():
                if row["n"] < MIN_FIRST or n2.get(q, 0) < MIN_SECOND:
                    continue
                sec = second[second["qb"] == q]
                opp = fit.defence.reindex(sec["opp"]).fillna(0.0).mean() if p.opponents else 0.0
                pred = fit.league + row["mean"] + fit.home * (sec["home"].mean() - 0.5) + opp
                f = first[first["qb"] == q]
                rows.append({
                    "season": s, "qb": q, "name": f["name"].mode().iat[0], "n1": int(row["n"]), "n2": int(n2[q]),
                    "target": float(sec["epa"].mean()), "league": fit.league, "pred": pred, "var": row["var"],
                    "raw": fit.league + row["raw"], "noise": s2 / n2[q],
                    "rating": float(passer_rating(f["cmp"].sum(), f["att"].sum(), f["yds"].sum(), f["td"].sum(), f["int"].sum())),
                })
        pm, pv = R.prior(ds["qb"].unique(), s)
        fit = solve(ds, pm, pv, p)
        R.fits[s] = fit
        for q, row in fit.qb.iterrows():
            R.state[q] = (row["mean"], row["var"], s)
    return pd.DataFrame(rows)


def score(h: pd.DataFrame, pred: str = "pred") -> dict:
    w = h["n2"].to_numpy(float)
    err = (h[pred] - h["target"]).to_numpy()
    wmse = float(np.sum(w * err ** 2) / w.sum())
    noise = float(np.sum(w * h["noise"]) / w.sum())
    out = {"n": int(len(h)), "excess": wmse - noise, "mse": wmse, "noise": noise}
    if pred == "pred" and "var" in h:
        sd = np.sqrt(h["var"] + h["noise"])
        out["coverage80"] = float(np.mean(np.abs(err) <= Z80 * sd))
    return out


def fit_rating_map(h: pd.DataFrame) -> tuple[float, float]:
    """Weighted least squares: second-half EPA above league average from first-half passer rating."""
    w = h["n2"].to_numpy(float)
    X = np.column_stack([np.ones(len(h)), h["rating"]])
    y = (h["target"] - h["league"]).to_numpy()
    a, b = np.linalg.lstsq(X * np.sqrt(w)[:, None], y * np.sqrt(w), rcond=None)[0]
    return float(a), float(b)
