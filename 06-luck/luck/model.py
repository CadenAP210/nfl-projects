"""Splitting a team's record into what it earned and what bounced its way.

Two kinds of luck are measured, both in wins:

- **Close-game luck**: actual wins minus the wins its points for and against usually produce
  (the Pythagorean expectation). Teams that win more one-score games than their scoring
  suggests land here.
- **Fumble luck**: whether a fumble is recovered by the team that dropped it is close to a coin
  flip. Each recovery above or below the league rate is worth a fixed number of points; take
  those points out and recompute the Pythagorean wins.

What is left, the Pythagorean wins on fumble-neutral points, is called the luck-free record.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.optimize import minimize, minimize_scalar


def pythag(pf, pa, x):
    pf = np.maximum(np.asarray(pf, float), 1e-9)
    pa = np.maximum(np.asarray(pa, float), 1e-9)
    return pf ** x / (pf ** x + pa ** x)


def fit_exponent(tbl: pd.DataFrame) -> float:
    """Exponent that best turns season points into season win percentage."""
    def loss(x):
        return float(np.mean((pythag(tbl["pf"], tbl["pa"], x) - tbl["w"] / tbl["n"]) ** 2))
    return float(minimize_scalar(loss, bounds=(1.0, 5.0), method="bounded").x)


def recovery_rate(f: pd.DataFrame, season: int, back: int = 3) -> float:
    """League rate at which the fumbling team keeps the ball, from the seasons before this one."""
    prior = f[(f["season"] < season) & (f["season"] >= season - back)]
    if len(prior) < 500:
        prior = f[f["season"] <= season]
    return float(prior["kept"].mean())


def fumble_luck(f: pd.DataFrame, rate: float, tg: pd.DataFrame) -> pd.DataFrame:
    """Recoveries above expectation per team, counting its own fumbles and its opponents'.

    The fumbling team keeps the ball with chance `rate`; its opponent gets it with chance 1 - rate.
    """
    opp_of = tg.set_index(["game_id", "team"])["opp"]
    f = f[f.set_index(["game_id", "fumbler"]).index.isin(opp_of.index)]
    own = pd.DataFrame({"team": f["fumbler"].to_numpy(), "extra": (f["kept"] - rate).to_numpy()})
    other = opp_of.reindex(pd.MultiIndex.from_frame(f[["game_id", "fumbler"]])).to_numpy()
    opp = pd.DataFrame({"team": other, "extra": ((1.0 - f["kept"]) - (1.0 - rate)).to_numpy()})
    out = pd.concat([own, opp]).groupby("team")["extra"].agg(["sum", "size"])
    return out.rename(columns={"sum": "extra", "size": "fumbles"})


def team_table(tg: pd.DataFrame, f: pd.DataFrame, rate: float, value: float, x: float) -> pd.DataFrame:
    """Records, points and both kinds of luck for a set of team-games (a season or part of one)."""
    t = tg.groupby("team").agg(n=("win", "size"), w=("win", "sum"), pf=("pf", "sum"), pa=("pa", "sum"),
                               close_n=("margin", lambda m: int((m.abs() <= 8).sum())))
    close = tg[tg["margin"].abs() <= 8].groupby("team")["win"].sum()
    t["close_w"] = close.reindex(t.index).fillna(0.0)
    fl = fumble_luck(f[f["game_id"].isin(tg["game_id"])], rate, tg).reindex(t.index).fillna(0.0)
    t["fum_extra"] = fl["extra"]
    t["fum_n"] = fl["fumbles"].astype(int)
    t["fum_pts"] = t["fum_extra"] * value
    t["pyth"] = pythag(t["pf"], t["pa"], x)
    t["clean"] = pythag(t["pf"] - t["fum_pts"] / 2, t["pa"] + t["fum_pts"] / 2, x)
    t["pyth_w"] = t["pyth"] * t["n"]
    t["clean_w"] = t["clean"] * t["n"]
    t["close_luck"] = t["w"] - t["pyth_w"]
    t["fum_luck"] = t["pyth_w"] - t["clean_w"]
    t["luck"] = t["w"] - t["clean_w"]
    return t


# ------------------------------------------------------------------ game forecasts

def logit(p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def shrunk(base, n, k):
    """A first-half measure pulled toward .500 by k games' worth of average."""
    return (n * base + k * 0.5) / (n + k)


def game_prob(sh, sa, neutral, c, h):
    return 1 / (1 + np.exp(-(c * (logit(sh) - logit(sa)) + h * (1 - neutral))))


def fit_game_model(rows: pd.DataFrame, base: str) -> dict:
    """Shrinkage k, scale c and home edge h that minimise log loss on training games."""
    y = rows["home_win"].to_numpy()
    def loss(v):
        k, c, h = np.exp(v[0]), v[1], v[2]
        p = game_prob(shrunk(rows[f"h_{base}"], rows["h_n"], k), shrunk(rows[f"a_{base}"], rows["a_n"], k), rows["neutral"], c, h)
        p = np.clip(p, 1e-6, 1 - 1e-6)
        return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
    r = minimize(loss, [np.log(5.0), 1.0, 0.2], method="Nelder-Mead", options={"xatol": 1e-5, "fatol": 1e-8, "maxiter": 4000})
    return {"k": float(np.exp(r.x[0])), "c": float(r.x[1]), "h": float(r.x[2])}


def predict(rows: pd.DataFrame, base: str, m: dict) -> np.ndarray:
    return game_prob(shrunk(rows[f"h_{base}"], rows["h_n"], m["k"]), shrunk(rows[f"a_{base}"], rows["a_n"], m["k"]),
                     rows["neutral"], m["c"], m["h"])


def fit_spread_sigma(rows: pd.DataFrame) -> float:
    y = rows["home_win"].to_numpy()
    from scipy.stats import norm
    def loss(s):
        p = np.clip(norm.cdf(rows["spread_line"] / s), 1e-6, 1 - 1e-6)
        return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
    return float(minimize_scalar(loss, bounds=(5, 25), method="bounded").x)


def scores(y, p) -> dict:
    y = np.asarray(y, float)
    p = np.clip(np.asarray(p, float), 1e-6, 1 - 1e-6)
    return {"brier": float(np.mean((p - y) ** 2)), "logLoss": float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))),
            "accuracy": float(np.mean((p > 0.5) == (y > 0.5)))}


def true_spread(win_pct: np.ndarray, n: float) -> tuple[float, float]:
    """Talent variance in win percentage after removing coin-flip noise, and the games at which they're equal."""
    obs = float(np.var(win_pct, ddof=1))
    var_true = max((obs - 0.25 / n) / (1 - 1 / n), 1e-6)
    return var_true, (0.25 - var_true) / var_true
