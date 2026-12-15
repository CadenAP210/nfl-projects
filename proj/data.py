"""Download and load nflverse weekly player stats and schedules.

Weekly box scores come from the nflverse-data player stats releases: one file for 1999-2024 and
one per season after that. The schedule (for next week's opponents) is nflverse/nfldata's games.csv.
Files are cached under data/raw/ and never committed.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv"
STATS_OLD_URL = "https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats.parquet"
STATS_URL = "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_{season}.parquet"
OLD_LAST = 2024
FRANCHISE = {"STL": "LA", "SD": "LAC", "OAK": "LV"}
POSITIONS = ("QB", "RB", "WR", "TE")

# Stat key -> (source column(s), positions it is projected for, label)
STATS = {
    "pass_yds": (["passing_yards"], ("QB",), "Passing yards"),
    "pass_td": (["passing_tds"], ("QB",), "Passing TDs"),
    "rush_yds": (["rushing_yards"], ("QB", "RB"), "Rushing yards"),
    "rec": (["receptions"], ("RB", "WR", "TE"), "Receptions"),
    "rec_yds": (["receiving_yards"], ("RB", "WR", "TE"), "Receiving yards"),
    "td": (["rushing_tds", "receiving_tds"], ("RB", "WR", "TE"), "Rushing + receiving TDs"),
}
COUNT_STATS = ("pass_td", "td")


def _download(url: str, dest: Path, force: bool = False) -> None:
    if dest.exists() and not force:
        return
    tmp = dest.with_suffix(dest.suffix + ".part")
    subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-player-projections", "-o", str(tmp), url], check=True)
    tmp.replace(dest)


def fetch(current: int) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    print("  fetch games.csv", file=sys.stderr)
    _download(GAMES_URL, RAW / "games.csv", force=True)
    _download(STATS_OLD_URL, RAW / "player_stats.parquet")
    for s in range(OLD_LAST + 1, current + 1):
        print(f"  fetch stats {s}", file=sys.stderr)
        _download(STATS_URL.format(season=s), RAW / f"stats_player_week_{s}.parquet", force=s == current)


def load_weekly() -> pd.DataFrame:
    """One row per player-game for QBs, RBs, WRs and TEs, regular season and playoffs, oldest first."""
    old = pd.read_parquet(RAW / "player_stats.parquet").rename(columns={"recent_team": "team"})
    frames = [old]
    for path in sorted(RAW.glob("stats_player_week_*.parquet")):
        frames.append(pd.read_parquet(path))
    cols = {"player_id", "player_display_name", "position", "season", "week", "season_type", "team", "opponent_team"}
    for src, _, _ in STATS.values():
        cols |= set(src)
    d = pd.concat([f[[c for c in f.columns if c in cols]] for f in frames], ignore_index=True)
    d = d[d["position"].isin(POSITIONS)].copy()
    d[["team", "opponent_team"]] = d[["team", "opponent_team"]].replace(FRANCHISE)
    out = d[["player_id", "player_display_name", "position", "season", "week", "season_type", "team", "opponent_team"]].rename(
        columns={"player_id": "pid", "player_display_name": "name", "opponent_team": "opp"})
    out["post"] = out.pop("season_type").ne("REG")
    for key, (src, _, _) in STATS.items():
        out[key] = d[src].fillna(0).sum(axis=1).astype(float)
    out = out.sort_values(["season", "post", "week"]).reset_index(drop=True)
    out["t"] = out.groupby(["season", "post", "week"], sort=False).ngroup()  # global game-week index
    return out


def load_games() -> pd.DataFrame:
    g = pd.read_csv(RAW / "games.csv")
    for c in ("home_team", "away_team"):
        g[c] = g[c].replace(FRANCHISE)
    return g
