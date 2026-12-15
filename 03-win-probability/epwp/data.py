"""Download and load nflverse play-by-play, and label every play with what happened next.

Files are cached in data/raw/ and never committed.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
PBP_URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{season}.parquet"
FIRST_SEASON = 2016

COLUMNS = [
    "game_id", "season", "week", "season_type", "home_team", "away_team", "posteam", "defteam", "qtr", "down",
    "ydstogo", "yardline_100", "goal_to_go", "game_seconds_remaining", "half_seconds_remaining", "game_half",
    "score_differential", "posteam_timeouts_remaining", "defteam_timeouts_remaining", "play_type", "td_team",
    "field_goal_result", "safety", "result", "spread_line", "desc", "total_home_score", "total_away_score",
    "time", "game_date", "yards_gained", "home_score", "away_score",
    # nflfastR's own published model outputs, used only as the comparison
    "ep", "vegas_wp", "vegas_home_wp", "no_score_prob", "opp_fg_prob", "opp_safety_prob", "opp_td_prob", "fg_prob",
    "safety_prob", "td_prob",
]

# Next-score classes, from the side of the team with the ball, and their point values.
CLASSES = ["td", "fg", "safety", "none", "opp_safety", "opp_fg", "opp_td"]
POINTS = np.array([7.0, 3.0, 2.0, 0.0, -2.0, -3.0, -7.0])
NFLFASTR_PROBS = ["td_prob", "fg_prob", "safety_prob", "no_score_prob", "opp_safety_prob", "opp_fg_prob", "opp_td_prob"]
SCRIMMAGE = {"pass", "run", "punt", "field_goal", "no_play", "qb_kneel", "qb_spike"}


def fetch(seasons: list[int], current: int) -> None:
    for s in seasons:
        dest = RAW / f"play_by_play_{s}.parquet"
        if dest.exists() and s != current:
            continue
        print(f"  fetch {dest.name}", file=sys.stderr)
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".part")
        subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-win-probability", "-o", str(tmp), PBP_URL.format(season=s)], check=True)
        tmp.replace(dest)


def load(seasons: list[int]) -> pd.DataFrame:
    frames = [pd.read_parquet(RAW / f"play_by_play_{s}.parquet", columns=COLUMNS) for s in seasons]
    p = pd.concat(frames, ignore_index=True)
    p = p[p["posteam"].notna()].reset_index(drop=True)
    return add_labels(p)


def add_labels(p: pd.DataFrame) -> pd.DataFrame:
    """next_score: index into CLASSES for the next score in the same half, from the play's offence.
    won: 1 if the offence won the game, 0 if it lost, NaN for ties and unfinished games.
    receive_2h: 1 in the first half if the offence did not receive the opening kickoff (so gets the ball after half time)."""
    p = p.copy()
    scorer = np.where(p["td_team"].notna(), p["td_team"],
                      np.where(p["field_goal_result"].eq("made"), p["posteam"],
                               np.where(p["safety"].eq(1), p["defteam"], None)))
    kind = np.where(p["td_team"].notna(), "td", np.where(p["field_goal_result"].eq("made"), "fg",
                                                          np.where(p["safety"].eq(1), "safety", "")))
    p["_scorer"], p["_kind"] = scorer, kind
    labels = np.full(len(p), 3, dtype=int)
    for _, idx in p.groupby(["game_id", "game_half"], sort=False).indices.items():
        nxt_team, nxt_kind = None, None
        for i in idx[::-1]:
            if p.at[i, "_scorer"] is not None:
                nxt_team, nxt_kind = p.at[i, "_scorer"], p.at[i, "_kind"]
            if nxt_team is None:
                labels[i] = 3
            else:
                mine = nxt_team == p.at[i, "posteam"]
                labels[i] = CLASSES.index(nxt_kind if mine else f"opp_{nxt_kind}")
    p["next_score"] = labels
    home_off = p["posteam"].eq(p["home_team"])
    margin = np.where(home_off, p["result"], -p["result"])
    p["won"] = np.where(margin > 0, 1.0, np.where(margin < 0, 0.0, np.nan))
    p.loc[p["result"].isna(), "won"] = np.nan
    first_ko = p[p["play_type"].eq("kickoff")].groupby("game_id")["posteam"].first()
    receiver = p["game_id"].map(first_ko)
    p["receive_2h"] = ((p["qtr"] <= 2) & receiver.notna() & p["posteam"].ne(receiver)).astype(float)
    return p.drop(columns=["_scorer", "_kind"])


def scrimmage(p: pd.DataFrame) -> pd.DataFrame:
    keep = p["down"].notna() & p["play_type"].isin(SCRIMMAGE) & p["yardline_100"].notna() & p["half_seconds_remaining"].notna()
    return p[keep].reset_index(drop=True)
