"""How predictable is a run/pass call?

Models are gradient-boosted trees (scikit-learn's HistGradientBoostingClassifier) that give the chance a
call is a pass. Every prediction is out of sample: the model for season s is trained only on the four
seasons before it.

Feature sets, each adding to the one before:
  downDistance  down, distance, field position
  situation     + score, clock, timeouts, pregame win chance, home/away
  formation     + shotgun and no-huddle, which the defence sees before the snap
  team          + the offence's own tendency so far (its pass rate over expected)
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

DOWN_DISTANCE = ["down", "ydstogo", "yardline_100", "goal_to_go"]
SITUATION = DOWN_DISTANCE + ["score_differential", "game_seconds_remaining", "half_seconds_remaining", "qtr",
                             "posteam_timeouts_remaining", "defteam_timeouts_remaining", "vegas_wp", "home"]
FORMATION = SITUATION + ["shotgun", "no_huddle"]
TEAM = FORMATION + ["tend_season", "tend_last"]
SETS = {"downDistance": DOWN_DISTANCE, "situation": SITUATION, "formation": FORMATION, "team": TEAM}
WINDOW = 4
SHRINK = 150  # calls of league-average tendency mixed into a team's running pass rate over expected


def features(c: pd.DataFrame) -> pd.DataFrame:
    x = c.copy()
    x["ydstogo"] = x["ydstogo"].clip(1, 30)
    x["score_differential"] = x["score_differential"].clip(-28, 28)
    x["qtr"] = x["qtr"].clip(1, 5)
    x["vegas_wp"] = x["vegas_wp"].fillna(0.5)
    return x


def classifier(seed: int = 0) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(max_iter=250, learning_rate=0.08, max_leaf_nodes=31, min_samples_leaf=80,
                                          l2_regularization=1.0, random_state=seed)


def rolling(c: pd.DataFrame, cols: list[str], first_test: int, window: int = WINDOW) -> np.ndarray:
    """Out-of-sample pass probabilities for every call from first_test on (NaN before)."""
    out = np.full(len(c), np.nan)
    for s in sorted(c["season"].unique()):
        if s < first_test:
            continue
        tr = c["season"].between(s - window, s - 1).to_numpy()
        te = (c["season"] == s).to_numpy()
        m = classifier().fit(c.loc[tr, cols], c.loc[tr, "pass"])
        out[te] = m.predict_proba(c.loc[te, cols])[:, 1]
    return out


def tendencies(c: pd.DataFrame, p_sit: np.ndarray) -> pd.DataFrame:
    """Each offence's pass rate over expected before the current game, this season and last.

    p_sit is a situation-only pass probability for each call. Uses only earlier games, so it can be a feature.
    """
    d = pd.DataFrame({"season": c["season"], "week": c["week"], "game_id": c["game_id"], "team": c["posteam"],
                      "resid": c["pass"] - p_sit})
    g = d.groupby(["season", "team", "game_id"], sort=False).agg(week=("week", "first"), r=("resid", "sum"), n=("resid", "size")).reset_index()
    g = g.sort_values(["season", "team", "week"])
    g["r_before"] = g.groupby(["season", "team"])["r"].cumsum() - g["r"]
    g["n_before"] = g.groupby(["season", "team"])["n"].cumsum() - g["n"]
    g["tend_season"] = g["r_before"] / (g["n_before"] + SHRINK)
    full = g.groupby(["season", "team"]).agg(r=("r", "sum"), n=("n", "sum")).reset_index()
    full["tend_last"] = full["r"] / (full["n"] + SHRINK)
    full["season"] += 1
    g = g.merge(full[["season", "team", "tend_last"]], on=["season", "team"], how="left")
    g["tend_last"] = g["tend_last"].fillna(0.0)
    out = d[["season", "team", "game_id"]].merge(g[["season", "team", "game_id", "tend_season", "tend_last"]], on=["season", "team", "game_id"], how="left")
    return out[["tend_season", "tend_last"]].fillna(0.0).reset_index(drop=True)


def log_loss(y: np.ndarray, p: np.ndarray) -> float:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def accuracy(y: np.ndarray, p: np.ndarray) -> float:
    return float(np.mean((p >= 0.5) == (y == 1)))


def grid_model(c: pd.DataFrame, seasons: list[int]) -> HistGradientBoostingClassifier:
    """A formation-level model on recent seasons for the what-would-they-call explorer."""
    tr = c["season"].isin(seasons).to_numpy()
    return classifier().fit(c.loc[tr, FORMATION], c.loc[tr, "pass"])
