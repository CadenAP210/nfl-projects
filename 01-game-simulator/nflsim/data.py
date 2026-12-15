"""Download and load nflverse data.

Play-by-play comes from the nflverse-data GitHub releases, one parquet file per season.
Schedules (with results and closing lines) come from nflverse/nfldata's games.csv.
Files are cached under data/raw/ and never committed.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
PBP_URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{season}.parquet"
GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv"
FIRST_SEASON = 2016

# Only the columns the models use, which keeps memory small.
PBP_COLUMNS = [
    "game_id", "season", "week", "season_type", "home_team", "away_team", "posteam", "defteam",
    "qtr", "game_seconds_remaining", "half_seconds_remaining", "down", "ydstogo", "yardline_100",
    "score_differential", "play_type", "yards_gained", "pass_attempt", "rush_attempt", "sack",
    "complete_pass", "interception", "fumble_lost", "touchdown", "pass_touchdown", "rush_touchdown",
    "td_team", "first_down", "penalty", "penalty_team", "penalty_yards", "field_goal_attempt",
    "field_goal_result", "kick_distance", "extra_point_result", "two_point_attempt",
    "two_point_conv_result", "punt_attempt", "return_yards", "touchback", "kickoff_attempt",
    "qb_kneel", "qb_spike", "passer_player_id", "passer_player_name", "rusher_player_id",
    "rusher_player_name", "receiver_player_id", "receiver_player_name", "air_yards",
    "posteam_timeouts_remaining", "defteam_timeouts_remaining", "drive", "play_id", "safety", "out_of_bounds", "incomplete_pass", "timeout", "timeout_team",
    "aborted_play", "qb_scramble", "kicker_player_id", "kicker_player_name", "roof", "temp", "wind", "weather",
]


def _download(url: str, dest: Path, force: bool = False) -> Path:
    if dest.exists() and not force:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    # curl uses the system certificate store, which some Python builds lack.
    subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-game-simulator", "-o", str(tmp), url], check=True)
    tmp.replace(dest)
    return dest


def fetch(seasons: list[int], refresh_current: bool = True) -> None:
    """Download any missing seasons; always re-download the latest season and the schedule."""
    latest = max(seasons)
    for s in seasons:
        path = RAW / f"play_by_play_{s}.parquet"
        force = refresh_current and s == latest
        print(f"  {'refresh' if force else 'have' if path.exists() else 'fetch'} {path.name}", file=sys.stderr)
        _download(PBP_URL.format(season=s), path, force=force)
    _download(GAMES_URL, RAW / "games.csv", force=True)


def load_pbp(seasons: list[int]) -> pd.DataFrame:
    frames = []
    for s in seasons:
        df = pd.read_parquet(RAW / f"play_by_play_{s}.parquet", columns=PBP_COLUMNS)
        frames.append(df)
    return pd.concat(frames, ignore_index=True)


def load_games() -> pd.DataFrame:
    g = pd.read_csv(RAW / "games.csv")
    return g[g["season"] >= FIRST_SEASON].reset_index(drop=True)
