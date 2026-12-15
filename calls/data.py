"""Load run/pass calls from nflverse play-by-play.

A "call" is every scrimmage play whose play type is run or pass, plus the pre-snap situation.
Dropbacks (passes, sacks and scrambles) count as pass calls; designed runs count as runs. Kneels, spikes,
special teams and no-plays are left out. Play-by-play parquet files are cached in data/raw/ (never
committed). Shotgun is recorded reliably from 2006, so that's where the study starts.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
CACHE = ROOT / "data" / "calls.parquet"
PBP_URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{season}.parquet"
FIRST = 2006
FRANCHISE = {"STL": "LA", "SD": "LAC", "OAK": "LV", "LAR": "LA"}

COLS = ["game_id", "season", "week", "season_type", "posteam", "defteam", "play_type", "qb_dropback", "shotgun", "no_huddle",
        "down", "ydstogo", "yardline_100", "goal_to_go", "score_differential", "game_seconds_remaining", "half_seconds_remaining",
        "qtr", "posteam_timeouts_remaining", "defteam_timeouts_remaining", "vegas_wp", "epa", "success", "posteam_type"]


def fetch(seasons: list[int], current: int) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    for s in seasons:
        path = RAW / f"play_by_play_{s}.parquet"
        if path.exists() and s != current:
            continue
        print(f"  fetch play-by-play {s}", file=sys.stderr)
        tmp = path.with_suffix(".part")
        subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-play-calling", "-o", str(tmp), PBP_URL.format(season=s)], check=True)
        tmp.replace(path)


def load_calls(seasons: list[int], use_cache: bool = True) -> pd.DataFrame:
    if use_cache and CACHE.exists():
        c = pd.read_parquet(CACHE)
        if set(seasons) <= set(c["season"].unique()):
            return c[c["season"].isin(seasons)].reset_index(drop=True)
    parts = []
    for s in seasons:
        p = pd.read_parquet(RAW / f"play_by_play_{s}.parquet", columns=COLS)
        p = p[p["play_type"].isin(["run", "pass"]) & p["down"].notna()]
        parts.append(p)
    c = pd.concat(parts, ignore_index=True)
    for col in ("posteam", "defteam"):
        c[col] = c[col].replace(FRANCHISE)
    c["pass"] = c["qb_dropback"].fillna(0).astype(np.int8)
    c["post"] = c["season_type"].eq("POST")
    c["home"] = c["posteam_type"].eq("home").astype(np.int8)
    c["shotgun"] = c["shotgun"].fillna(0).astype(np.int8)
    c["no_huddle"] = c["no_huddle"].fillna(0).astype(np.int8)
    c["goal_to_go"] = c["goal_to_go"].fillna(0).astype(np.int8)
    c["down"] = c["down"].astype(np.int8)
    c = c.drop(columns=["qb_dropback", "posteam_type", "season_type"])
    c = c.sort_values(["season", "week", "game_id", "game_seconds_remaining"], ascending=[True, True, True, False], kind="stable").reset_index(drop=True)
    if use_cache:
        c.to_parquet(CACHE)
    return c
