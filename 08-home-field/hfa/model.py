"""Home-field advantage, estimated with team strength held fixed.

Every game's margin (or the closing spread) is modelled as

    home team rating - away team rating + home edge x (1 if not neutral) + factors . beta + noise

with one rating per team per season. Ratings get a light ridge penalty so seasons with few games
are stable; the home edge and factors are not penalised. Running the same model on the closing
spread gives the market's own home edge.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

RIDGE = 2.0   # in games' worth of zero-rating pull on each team-season rating


def design(g: pd.DataFrame, extra: list[str], team_home: bool = False):
    """Columns: team-season ratings, then home, then extra factors, then (optional) team-specific home edges."""
    keys = pd.Index(sorted(set(zip(g["season"], g["home_team"])) | set(zip(g["season"], g["away_team"]))))
    n, k = len(g), len(keys)
    hi = keys.get_indexer(list(zip(g["season"], g["home_team"])))
    ai = keys.get_indexer(list(zip(g["season"], g["away_team"])))
    teams = pd.Index(sorted(g["home_team"].unique())) if team_home else pd.Index([])
    X = np.zeros((n, k + 1 + len(extra) + len(teams)))
    X[np.arange(n), hi] += 1
    X[np.arange(n), ai] -= 1
    X[:, k] = g["home"].to_numpy()
    for j, c in enumerate(extra):
        X[:, k + 1 + j] = g[c].fillna(0).to_numpy()
    if team_home:
        ti = teams.get_indexer(g["home_team"])
        X[np.arange(n), k + 1 + len(extra) + ti] = g["home"].to_numpy()
    return X, keys, teams


def fit(g: pd.DataFrame, y: str = "margin", extra: list[str] | None = None, team_home: float | None = None) -> dict:
    """Ridge least squares. team_home, if given, is the penalty (in games) on team-specific home edges."""
    extra = extra or []
    X, keys, teams = design(g, extra, team_home is not None)
    yv = g[y].to_numpy(float)
    k = len(keys)
    pen = np.zeros(X.shape[1])
    pen[:k] = RIDGE
    if team_home is not None:
        pen[k + 1 + len(extra):] = team_home
    A = X.T @ X + np.diag(pen)
    beta = np.linalg.solve(A, X.T @ yv)
    resid = yv - X @ beta
    dof = max(len(yv) - X.shape[1], 1)
    s2 = float(resid @ resid / dof)
    Ainv = np.linalg.inv(A)
    cov = s2 * Ainv @ (X.T @ X) @ Ainv
    se = np.sqrt(np.diag(cov))
    out = {"home": float(beta[k]), "home_se": float(se[k]), "sigma": float(np.sqrt(s2)), "n": int(len(yv)),
           "factors": {c: (float(beta[k + 1 + j]), float(se[k + 1 + j])) for j, c in enumerate(extra)},
           "ratings": pd.Series(beta[:k], index=keys)}
    if team_home is not None:
        o = k + 1 + len(extra)
        out["team_home"] = pd.DataFrame({"edge": beta[o:], "se": se[o:]}, index=teams)
    return out
