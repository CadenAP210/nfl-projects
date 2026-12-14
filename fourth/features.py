# Copied unchanged from nfl_win_probability/epwp/features.py; the network weights in web/data/wp_model.json were trained on these inputs.
"""Model inputs. web/model.js computes exactly the same numbers in the browser; tests check they agree.

A game state, always from the side of the team with the ball:
  down 1-4, ydstogo, yardline_100 (yards from the opponent's goal line), half_seconds, game_seconds,
  qtr (5 = overtime), score_diff (offence minus defence), pos_to and def_to (timeouts left), home (1 if the
  offence is the home team), receive_2h (1 in the first half if the offence gets the second-half kickoff),
  spread (points the offence was favoured by before the game; negative if it was the underdog).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

EP_NAMES = ["yardline", "half_time", "down1", "down2", "down3", "down4", "togo", "log_togo", "goal_to_go",
            "pos_to", "def_to", "home", "half_time_x_yardline"]
WP_NAMES = ["ep", "score_diff", "game_time", "half_time", "second_half", "overtime", "spread_time",
            "diff_time_ratio", "lead_vs_clock", "down1", "down2", "down3", "down4", "togo", "yardline", "pos_to", "def_to", "home",
            "receive_2h", "kneel_margin"]


def state_frame(p: pd.DataFrame) -> pd.DataFrame:
    """Build the state columns from nflverse play-by-play."""
    home = p["posteam"].eq(p["home_team"]).astype(float)
    spread = np.where(home == 1, p["spread_line"], -p["spread_line"])
    return pd.DataFrame({
        "down": p["down"].astype(float), "ydstogo": p["ydstogo"].astype(float), "yardline_100": p["yardline_100"].astype(float),
        "half_seconds": p["half_seconds_remaining"].astype(float), "game_seconds": p["game_seconds_remaining"].astype(float),
        "qtr": p["qtr"].astype(float), "score_diff": p["score_differential"].astype(float),
        "pos_to": p["posteam_timeouts_remaining"].astype(float), "def_to": p["defteam_timeouts_remaining"].astype(float),
        "home": home, "receive_2h": p["receive_2h"].astype(float), "spread": pd.Series(spread, index=p.index).fillna(0.0).astype(float),
    })


def ep_features(s: pd.DataFrame) -> np.ndarray:
    yl = s["yardline_100"] / 100
    ht = s["half_seconds"].clip(0, 1800) / 1800
    togo = s["ydstogo"].clip(1, 30)
    d = s["down"]
    return np.column_stack([
        yl, ht, d == 1, d == 2, d == 3, d == 4, togo / 10, np.log(togo), (s["ydstogo"] >= s["yardline_100"]),
        s["pos_to"].clip(0, 3) / 3, s["def_to"].clip(0, 3) / 3, s["home"], ht * yl,
    ]).astype(float)


def wp_features(s: pd.DataFrame, ep: np.ndarray) -> np.ndarray:
    ot = (s["qtr"] >= 5).astype(float)
    game_t = np.where(ot == 1, 0.0, s["game_seconds"].clip(0, 3600) / 3600)
    elapsed = 1 - game_t
    decay = np.exp(-4 * elapsed)
    sd = s["score_diff"] / 14
    togo = s["ydstogo"].clip(1, 30)
    d = s["down"]
    return np.column_stack([
        ep / 7, sd, game_t, s["half_seconds"].clip(0, 1800) / 1800, (s["qtr"] >= 3).astype(float), ot,
        s["spread"] / 14 * decay, np.clip(sd / decay, -10, 10),
        np.clip(s["score_diff"] / (7 * np.sqrt(game_t + ot * 0.1 + 0.004)), -12, 12), d == 1, d == 2, d == 3, d == 4, togo / 10,
        s["yardline_100"] / 100, s["pos_to"].clip(0, 3) / 3, s["def_to"].clip(0, 3) / 3, s["home"], s["receive_2h"],
        kneel_margin(s),
    ]).astype(float)


def kneel_margin(s: pd.DataFrame) -> np.ndarray:
    """Minutes the offence could still kneel off beyond what is left, if it leads in the 4th quarter.

    Each remaining down burns about 40 seconds unless the defence stops the clock with a timeout.
    Positive means the game can be run out; the networks can't learn that corner from so few plays alone."""
    downs_left = 4 - s["down"].clip(1, 4) + 1
    stops = np.minimum(s["def_to"].clip(0, 3), downs_left)
    burn = 40 * (downs_left - stops) + 2 * stops
    m = np.clip((burn - s["game_seconds"]) / 60, -3, 1)
    return np.where((s["qtr"] == 4) & (s["score_diff"] > 0), m, -3.0)
