"""Elo ratings for NFL teams, with a quarterback adjustment.

Every game is processed in date order. Before kickoff the home team's win probability comes from
the rating gap plus home-field advantage, a bye-week bonus and the quarterback adjustment. After the
game both teams move by K times a margin-of-victory multiplier times the surprise. Nothing about a
game is used before it is played, so every probability is a genuine forecast.
"""
from __future__ import annotations

import math
from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd

MEAN = 1500.0


@dataclass(frozen=True)
class Params:
    k: float = 20.0            # base update size
    revert: float = 1 / 3      # share of the gap to 1500 removed between seasons
    bye: float = 25.0          # Elo bonus for a team coming off 13+ days of rest
    qb_k: float = 3.3          # Elo points per point of quarterback rating above the team's norm
    hfa_scale: float = 25.0    # Elo points per point of league-wide home margin
    hfa_seasons: int = 3       # seasons of home margins behind the home-field estimate
    qb_alpha: float = 0.1      # weight of the latest start in a quarterback's rating
    team_alpha: float = 0.1    # weight of the latest start in a team's quarterback norm

    def as_dict(self) -> dict:
        return asdict(self)


def win_prob(diff: float) -> float:
    return 1.0 / (1.0 + 10.0 ** (-diff / 400.0))


def mov_mult(margin: float, winner_diff: float) -> float:
    """FiveThirtyEight's margin-of-victory multiplier: bigger wins count more, but less so when
    the favourite was expected to win big (which stops ratings from inflating)."""
    if margin == 0:
        return 1.0
    return math.log(abs(margin) + 1.0) * 2.2 / (winner_diff * 0.001 + 2.2)


def prepare(games: pd.DataFrame, qb_values: pd.DataFrame | None) -> list[tuple]:
    """Flatten the schedule into tuples for the fast loop. qb_values has player_id, season, week, value."""
    g = games.copy()
    if qb_values is not None:
        v = qb_values.set_index(["player_id", "season", "week"])["value"]
        for side in ("home", "away"):
            idx = pd.MultiIndex.from_arrays([g[f"{side}_qb_id"], g["season"], g["week"]])
            g[f"{side}_qb_value"] = v.reindex(idx).to_numpy()
    else:
        g["home_qb_value"] = np.nan
        g["away_qb_value"] = np.nan
    cols = ["season", "week", "home_team", "away_team", "neutral", "home_score", "away_score", "home_rest",
            "away_rest", "home_qb_id", "away_qb_id", "home_qb_value", "away_qb_value", "game_type"]
    out = []
    for r in g[cols].itertuples(index=False):
        out.append(tuple(None if (isinstance(x, float) and math.isnan(x)) else x for x in r))
    return out


class Elo:
    """Runs the ratings over a prepared schedule. Keeps every pre-game forecast and post-game rating."""

    def __init__(self, params: Params, use_qb: bool = True):
        self.p = params
        self.use_qb = use_qb

    def run(self, rows: list[tuple]) -> dict:
        P = self.p
        R: dict[str, float] = {}
        qb_r: dict[str, float] = {}
        team_q: dict[str, float] = {}
        debut_sum, debut_n = 0.0, 0
        season = None
        hfa_pts = 2.8                    # starting guess for 1999; replaced by data from 2000 on
        margins_by_season: dict[int, list[float]] = {}

        n = len(rows)
        prob = np.full(n, np.nan)
        diff_out = np.full(n, np.nan)
        pre_h, pre_a = np.zeros(n), np.zeros(n)
        post_h, post_a = np.full(n, np.nan), np.full(n, np.nan)
        qadj_h, qadj_a = np.zeros(n), np.zeros(n)
        hfa_out = np.zeros(n)

        for i, (s, wk, h, a, neutral, hs, as_, hr, ar, hq, aq, hv, av, gtype) in enumerate(rows):
            if s != season:
                season = s
                for t in R:
                    R[t] = MEAN + (1 - P.revert) * (R[t] - MEAN)
                prev = [m for y in range(s - P.hfa_seasons, s) for m in margins_by_season.get(y, [])]
                if prev:
                    hfa_pts = sum(prev) / len(prev)
            rh = R.setdefault(h, MEAN)
            ra = R.setdefault(a, MEAN)
            hfa = 0.0 if neutral else P.hfa_scale * hfa_pts
            bye_h = P.bye if (hr is not None and hr >= 13) else 0.0
            bye_a = P.bye if (ar is not None and ar >= 13) else 0.0
            prior = debut_sum / debut_n if debut_n else 0.0
            qh = qa = 0.0
            if self.use_qb:
                if hq is not None:
                    qh = P.qb_k * (qb_r.get(hq, prior) - team_q.get(h, qb_r.get(hq, prior)))
                if aq is not None:
                    qa = P.qb_k * (qb_r.get(aq, prior) - team_q.get(a, qb_r.get(aq, prior)))
            d = rh - ra + hfa + bye_h - bye_a + qh - qa
            p = win_prob(d)
            prob[i], diff_out[i] = p, d
            pre_h[i], pre_a[i] = rh, ra
            qadj_h[i], qadj_a[i] = qh, qa
            hfa_out[i] = hfa
            if hs is None or as_ is None:
                continue
            margin = hs - as_
            res = 1.0 if margin > 0 else 0.0 if margin < 0 else 0.5
            mult = mov_mult(margin, d if margin > 0 else -d)
            shift = P.k * mult * (res - p)
            R[h] = rh + shift
            R[a] = ra - shift
            post_h[i], post_a[i] = R[h], R[a]
            if not neutral and gtype == "REG":
                margins_by_season.setdefault(s, []).append(margin)
            for q, val, t in ((hq, hv, h), (aq, av, a)):
                if q is None or val is None:
                    continue
                if q not in qb_r:
                    debut_sum += val
                    debut_n += 1
                    qb_r[q] = prior
                qb_r[q] = (1 - P.qb_alpha) * qb_r[q] + P.qb_alpha * val
                team_q[t] = (1 - P.team_alpha) * team_q.get(t, qb_r[q]) + P.team_alpha * val

        return {
            "prob": prob, "diff": diff_out, "pre_h": pre_h, "pre_a": pre_a, "post_h": post_h, "post_a": post_a,
            "qadj_h": qadj_h, "qadj_a": qadj_a, "hfa": hfa_out, "ratings": dict(R), "qb_ratings": dict(qb_r),
            "team_qb": dict(team_q), "qb_prior": debut_sum / debut_n if debut_n else 0.0, "hfa_pts": hfa_pts,
        }


def brier(p: np.ndarray, y: np.ndarray) -> float:
    return float(np.mean((p - y) ** 2))


def log_loss(p: np.ndarray, y: np.ndarray) -> float:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def accuracy(p: np.ndarray, y: np.ndarray) -> float:
    """Share of decided games where the side given 50%+ won (ties left out by the caller)."""
    return float(np.mean((p > 0.5) == (y == 1)))


def points_per_elo(diff: np.ndarray, margin: np.ndarray) -> float:
    """Least-squares slope of final margin on the pre-game Elo gap, through the origin."""
    return float(np.sum(diff * margin) / np.sum(diff * diff))
