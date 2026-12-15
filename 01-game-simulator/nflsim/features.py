"""Clean play-by-play into the play classes the simulator uses, and build situation features.

The feature definitions here are mirrored exactly in web/engine.js (`situationFeatures`);
tests/test_parity.py checks that both produce the same probabilities.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

# Weeks between seasons: a season is ~22 weeks with playoffs, so 30 leaves an 8-week offseason gap
# on top, which lets recency weighting forget a little more across a summer than across one bye.
WEEKS_PER_SEASON = 30

PASS_CLASSES = ["sack", "scramble", "int", "inc", "comp"]
FOURTH_CLASSES = ["go", "punt", "fg"]

# Situation features for the play-call model (downs 1-3). Order matters: JS uses the same order.
CALL_FEATURES = ["down2", "down3", "ln_togo", "yl", "red", "in5", "goal", "sd", "late", "sd_late", "two_min", "home"]
# Pass outcome features: a smaller set, the rest is team effects.
PASS_FEATURES = ["down3", "ln_togo", "yl", "red", "in5", "goal", "home"]
FOURTH_FEATURES = ["ln_togo", "yl", "yl2", "in5", "goal", "sd", "late", "sd_late", "two_min"]


def global_week(season, week):
    return (np.asarray(season) - 2016) * WEEKS_PER_SEASON + np.asarray(week)


def situation(df: pd.DataFrame, is_home: np.ndarray) -> pd.DataFrame:
    """All situation features for a frame of plays with nflverse column names."""
    down = df["down"].to_numpy()
    togo = df["ydstogo"].clip(lower=1).to_numpy(dtype=float)
    yl = df["yardline_100"].to_numpy(dtype=float)
    sd = np.clip(df["score_differential"].to_numpy(dtype=float), -21, 21) / 7.0
    late = np.clip(1.0 - df["game_seconds_remaining"].to_numpy(dtype=float) / 1800.0, 0.0, 1.0)
    out = pd.DataFrame(
        {
            "down2": (down == 2).astype(float),
            "down3": (down == 3).astype(float),
            "ln_togo": np.log(togo),
            "yl": yl / 100.0,
            "yl2": (yl / 100.0) ** 2,
            "red": (yl <= 20).astype(float),
            "in5": (yl <= 5).astype(float),
            "goal": (togo >= yl).astype(float),
            "sd": sd,
            "late": late,
            "sd_late": sd * late,
            "two_min": (df["half_seconds_remaining"].to_numpy(dtype=float) <= 120).astype(float),
            "home": is_home.astype(float),
        },
        index=df.index,
    )
    return out


def prepare(pbp: pd.DataFrame) -> pd.DataFrame:
    """Add derived columns used throughout fitting."""
    p = pbp.copy()
    p = p[p["season_type"].isin(["REG", "POST"])]
    p["gw"] = global_week(p["season"], p["week"])
    p["is_home"] = (p["posteam"] == p["home_team"]).astype(float)
    scramble = p["qb_scramble"].fillna(0) == 1
    p["dropback"] = (p["play_type"] == "pass") | ((p["play_type"] == "run") & scramble)
    p["designed_run"] = (p["play_type"] == "run") & ~scramble
    p["scrimmage"] = (
        p["play_type"].isin(["pass", "run"])
        & p["down"].notna()
        & (p["two_point_attempt"].fillna(0) == 0)
    )
    cls = np.full(len(p), "", dtype=object)
    sack = p["sack"].fillna(0) == 1
    intc = p["interception"].fillna(0) == 1
    comp = p["complete_pass"].fillna(0) == 1
    cls[(p["dropback"] & scramble).to_numpy()] = "scramble"
    cls[(p["dropback"] & ~scramble & sack).to_numpy()] = "sack"
    cls[(p["dropback"] & ~scramble & ~sack & intc).to_numpy()] = "int"
    cls[(p["dropback"] & ~scramble & ~sack & ~intc & comp).to_numpy()] = "comp"
    cls[(p["dropback"] & ~scramble & ~sack & ~intc & ~comp).to_numpy()] = "inc"
    p["pass_class"] = cls
    return p
