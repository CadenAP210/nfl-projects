"""Quarterback ratings: opponent-adjusted EPA per dropback, shrunk toward what we already knew.

Within a season every dropback's EPA is modelled as

    epa = league average + home edge + quarterback effect + opposing defence effect + noise

and solved as one ridge regression. Each quarterback effect is pulled toward a prior with a strength
set by how sure that prior is; defence effects are pulled toward zero.

Between seasons each quarterback's rating is carried forward like a Kalman filter: the estimate
drifts back toward a veteran average (rho per season) and gains uncertainty (omega per season).
A quarterback with no history starts at the newcomer average with a wide spread.

Ratings are in EPA per dropback above that season's league average, so seasons compare fairly.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd


@dataclass
class Params:
    rho: float = 0.75        # how much of last season's rating (above the veteran mean) carries over
    omega: float = 0.06      # new uncertainty each season, as an SD in EPA per dropback
    vet_mean: float = 0.02   # where returning quarterbacks drift back to
    new_mean: float = -0.06  # a quarterback's prior with no history
    new_sd: float = 0.10     # and how unsure it is
    def_sd: float = 0.04     # spread of defence effects within a season
    opponents: bool = True   # adjust for defences faced
    history: bool = True     # carry ratings across seasons

    def as_dict(self):
        return asdict(self)


SIGMA2_FALLBACK = 1.8


@dataclass
class SeasonFit:
    league: float
    home: float
    qb: pd.DataFrame          # index qb: mean, var, prior_mean, prior_var, n, raw
    defence: pd.Series        # by team
    sigma2: float


def solve(d: pd.DataFrame, prior_mean: pd.Series, prior_var: pd.Series, p: Params, sigma2: float | None = None) -> SeasonFit:
    """One season (or part of one): ridge regression with per-quarterback priors."""
    qbs = pd.Index(d["qb"].unique())
    teams = pd.Index(sorted(d["opp"].unique())) if p.opponents else pd.Index([])
    nq, nt = len(qbs), len(teams)
    qi = qbs.get_indexer(d["qb"])
    mu = prior_mean.reindex(qbs).to_numpy()
    pv = prior_var.reindex(qbs).to_numpy()
    y = d["epa"].to_numpy() - mu[qi]
    home = d["home"].to_numpy().astype(float)
    if sigma2 is None:
        sigma2 = float(d["epa"].var()) if len(d) > 100 else SIGMA2_FALLBACK
    k = 2 + nq + nt
    A = np.zeros((k, k))
    b = np.zeros(k)
    # Columns: intercept, home, quarterbacks, defences. Built from cell counts, not a play-level matrix.
    A[0, 0] = len(d)
    A[0, 1] = A[1, 0] = home.sum()
    A[1, 1] = home.sum() + 1e-6  # keeps the solve defined if every play has the same home flag
    b[0] = y.sum()
    b[1] = (y * home).sum()
    nq_count = np.bincount(qi, minlength=nq).astype(float)
    hq = np.bincount(qi, weights=home, minlength=nq)
    A[0, 2:2 + nq] = A[2:2 + nq, 0] = nq_count
    A[1, 2:2 + nq] = A[2:2 + nq, 1] = hq
    A[2 + np.arange(nq), 2 + np.arange(nq)] = nq_count + sigma2 / pv
    b[2:2 + nq] = np.bincount(qi, weights=y, minlength=nq)
    if nt:
        ti = teams.get_indexer(d["opp"])
        nt_count = np.bincount(ti, minlength=nt).astype(float)
        A[0, 2 + nq:] = A[2 + nq:, 0] = nt_count
        A[1, 2 + nq:] = A[2 + nq:, 1] = np.bincount(ti, weights=home, minlength=nt)
        cross = np.zeros((nq, nt))
        np.add.at(cross, (qi, ti), 1.0)
        A[2:2 + nq, 2 + nq:] = cross
        A[2 + nq:, 2:2 + nq] = cross.T
        A[2 + nq + np.arange(nt), 2 + nq + np.arange(nt)] = nt_count + sigma2 / p.def_sd ** 2
        b[2 + nq:] = np.bincount(ti, weights=y, minlength=nt)
    x = np.linalg.solve(A, b)
    u = x[2:2 + nq]
    qb = pd.DataFrame({
        "mean": mu + u,
        "var": 1.0 / (nq_count / sigma2 + 1.0 / pv),
        "prior_mean": mu, "prior_var": pv, "n": nq_count,
        "raw": np.bincount(qi, weights=d["epa"].to_numpy(), minlength=nq) / nq_count,
    }, index=qbs)
    # Express ratings as EPA per dropback above the league average, at a neutral site against an average defence.
    league = float(d["epa"].mean())
    shift = x[0] + 0.5 * x[1] - league
    qb["mean"] += shift
    qb["raw"] -= league
    return SeasonFit(league=league, home=float(x[1]), qb=qb, defence=pd.Series(x[2 + nq:], index=teams), sigma2=sigma2)


class Ratings:
    """Runs the season-to-season filter over every season in the data."""

    def __init__(self, plays: pd.DataFrame, p: Params):
        self.p = p
        self.plays = plays
        self.state: dict[str, tuple[float, float, int]] = {}  # qb -> (mean, var, last season)
        self.fits: dict[int, SeasonFit] = {}
        self.priors: dict[int, tuple[pd.Series, pd.Series]] = {}

    def prior(self, qbs, season: int) -> tuple[pd.Series, pd.Series]:
        p = self.p
        mean, var = {}, {}
        for q in qbs:
            st = self.state.get(q) if p.history else None
            if st is None:
                mean[q], var[q] = p.new_mean, p.new_sd ** 2
                continue
            m, v, last = st
            g = season - last
            r = p.rho ** g
            mean[q] = p.vet_mean + r * (m - p.vet_mean)
            var[q] = r * r * v + p.omega ** 2 * sum(p.rho ** (2 * i) for i in range(g))
        return pd.Series(mean, dtype=float), pd.Series(var, dtype=float)

    def run(self, through: int | None = None) -> "Ratings":
        for s, d in self.plays.groupby("season"):
            if through is not None and s > through:
                break
            pm, pv = self.prior(d["qb"].unique(), s)
            fit = solve(d, pm, pv, self.p)
            self.fits[s], self.priors[s] = fit, (pm, pv)
            for q, row in fit.qb.iterrows():
                self.state[q] = (row["mean"], row["var"], s)
        return self


def half_split(d: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, int]:
    """Regular season only, cut at the middle week."""
    reg = d[~d["post"]]
    cut = reg["week"].max() // 2
    return reg[reg["week"] <= cut], reg[reg["week"] > cut], cut
