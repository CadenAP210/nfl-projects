"""Next-game projections for one stat, with a range.

The projected average for a player's next game is

    (recency-weighted average of his past games + k games at the position average)
    / (total weight + k)
    x the opposing defence's factor for that stat and position.

Weights fall by `decay` per game back and by an extra `season_decay` per season boundary. The
defence factor is the same kind of weighted average of what the defence has allowed to that
position, relative to the league, pulled toward 1 by `c` games of league average.

The range comes from the spread of actual results around past projections. For yards and
receptions, quantiles of actual / projected are taken from the training seasons in bins of the
projection. Touchdowns are counts and use a Poisson distribution around the projected average.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd
from scipy.stats import poisson

from .data import COUNT_STATS, STATS

LEVELS = np.array([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9])


@dataclass
class Params:
    decay: float = 0.9
    season_decay: float = 0.6
    k: float = 3.0
    c: float = 8.0

    def as_dict(self):
        return asdict(self)


def _ew(groups: np.ndarray, seasons: np.ndarray, x: np.ndarray, decay: float, sdecay: float):
    """For each row, the decayed sum and weight of the earlier rows in its group (rows sorted by group, then time)."""
    n = len(x)
    S = np.zeros(n)
    W = np.zeros(n)
    cnt = np.zeros(n)
    for i in range(1, n):
        if groups[i] != groups[i - 1]:
            continue
        g = sdecay ** (seasons[i] - seasons[i - 1])
        S[i] = g * (decay * S[i - 1] + x[i - 1])
        W[i] = g * (decay * W[i - 1] + 1.0)
        cnt[i] = cnt[i - 1] + 1
    return S, W, cnt


def stat_rows(d: pd.DataFrame, stat: str) -> pd.DataFrame:
    return d[d["position"].isin(STATS[stat][1])].sort_values(["pid", "t"]).reset_index(drop=True)


def prior_means(rows: pd.DataFrame, stat: str, until: int) -> dict:
    tr = rows[rows["season"] <= until]
    return tr.groupby("position")[stat].mean().to_dict()


def defence_factor(rows: pd.DataFrame, stat: str, p: Params) -> np.ndarray:
    """Per row: the opponent's allowed-to-this-position factor before this game."""
    allowed = rows.groupby(["opp", "position", "t", "season"], as_index=False)[stat].sum().sort_values(["opp", "position", "t"])
    # League average allowed per team-game for this position, from earlier seasons only.
    by_season = allowed.groupby(["position", "season"])[stat].mean().unstack(0)
    league = by_season.expanding().mean().shift(1).fillna(by_season.iloc[0]).stack().rename("league")
    allowed = allowed.join(league, on=["season", "position"])
    key = (allowed["opp"] + "|" + allowed["position"]).to_numpy()
    S, W, _ = _ew(key, allowed["season"].to_numpy(), allowed[stat].to_numpy(), p.decay, p.season_decay)
    L = allowed["league"].to_numpy()
    allowed["factor"] = (S + p.c * L) / np.maximum((W + p.c) * L, 1e-9)
    f = rows.merge(allowed[["opp", "position", "t", "factor"]], on=["opp", "position", "t"], how="left")["factor"]
    return f.fillna(1.0).to_numpy()


def project(rows: pd.DataFrame, stat: str, p: Params, priors: dict, opponents: bool = True) -> pd.DataFrame:
    """Adds mu (projected average), n_prior (games of history) and the two baselines to each row."""
    x = rows[stat].to_numpy()
    pid = rows["pid"].to_numpy()
    seasons = rows["season"].to_numpy()
    S, W, cnt = _ew(pid, seasons, x, p.decay, p.season_decay)
    m = rows["position"].map(priors).to_numpy()
    out = rows[["pid", "name", "position", "season", "week", "post", "team", "opp", "t", stat]].copy()
    out["own"] = (S + p.k * m) / (W + p.k)
    out["factor"] = defence_factor(rows, stat, p) if opponents else 1.0
    out["mu"] = out["own"] * out["factor"]
    out["n_prior"] = cnt
    # Baselines: this season's average so far (last season's if none yet) and the last three games.
    g = rows.assign(x=x).groupby("pid")["x"]
    out["last3"] = g.transform(lambda s: s.shift(1).rolling(3, min_periods=1).mean()).to_numpy()
    gs = rows.assign(x=x).groupby(["pid", "season"])["x"]
    season_avg = gs.transform(lambda s: s.shift(1).expanding().mean()).to_numpy()
    last_season = rows.assign(x=x).groupby(["pid", "season"])["x"].mean().rename("prev").reset_index()
    last_season["season"] += 1
    prev = rows[["pid", "season"]].merge(last_season, on=["pid", "season"], how="left")["prev"].to_numpy()
    out["season_avg"] = np.where(np.isnan(season_avg), prev, season_avg)
    return out


# ------------------------------------------------------------------ ranges

def fit_quantiles(train: pd.DataFrame, stat: str, bins: int = 10) -> dict:
    """Quantiles of actual / projected in bins of the projection (yards and receptions)."""
    t = train[train["mu"] > 0.05]
    edges = np.unique(np.quantile(t["mu"], np.linspace(0, 1, bins + 1)))
    edges[0], edges[-1] = 0.0, np.inf
    idx = np.clip(np.searchsorted(edges, t["mu"], side="right") - 1, 0, len(edges) - 2)
    ratio = (t[stat] / t["mu"]).to_numpy()
    table = [np.quantile(ratio[idx == b], LEVELS).tolist() for b in range(len(edges) - 1)]
    return {"edges": edges[1:-1].tolist(), "ratios": table}


def quantiles(mu: np.ndarray, stat: str, qt: dict | None) -> np.ndarray:
    """Rows x LEVELS predicted quantiles."""
    mu = np.asarray(mu, float)
    if stat in COUNT_STATS:
        return np.column_stack([poisson.ppf(lv, np.maximum(mu, 1e-6)) for lv in LEVELS])
    b = np.searchsorted(np.asarray(qt["edges"]), mu, side="right")
    r = np.asarray(qt["ratios"])[b]
    return mu[:, None] * r


def pit(actual: np.ndarray, mu: np.ndarray, stat: str, qt: dict | None) -> np.ndarray:
    """Share of results below each predicted quantile, for calibration.

    Ties count half: many players finish at exactly 0 yards, which is also their low quantile. For
    whole-number counts each result covers a stretch of the distribution (from P(X < x) to P(X <= x)),
    and the share is averaged over that stretch, the expected value of the usual randomised check.
    """
    if stat in COUNT_STATS:
        m = np.maximum(mu, 1e-6)
        lo = poisson.cdf(actual - 1, m)
        hi = poisson.cdf(actual, m)
        span = np.maximum(hi - lo, 1e-12)
        return np.array([np.mean(np.clip((lv - lo) / span, 0, 1)) for lv in LEVELS])
    q = quantiles(mu, stat, qt)
    a = actual[:, None]
    return (a < q).mean(axis=0) + 0.5 * (a == q).mean(axis=0)


def coverage(actual: np.ndarray, q_lo: np.ndarray, q_hi: np.ndarray) -> float:
    """Share inside the range, counting results exactly on an end as half in."""
    inside = (actual > q_lo) & (actual < q_hi)
    edge = (actual == q_lo) | (actual == q_hi)
    return float(np.mean(inside + 0.5 * edge))


def td_prob(mu) -> np.ndarray:
    """Chance of at least one, from a Poisson average."""
    return 1 - np.exp(-np.maximum(np.asarray(mu, float), 0))
