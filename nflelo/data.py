"""Download and load nflverse schedules and quarterback game stats.

The schedule (results, closing lines, each game's starting quarterbacks) is nflverse/nfldata's
games.csv. Quarterback box scores come from the nflverse-data player stats releases: one file for
1999-2024 and one file per season after that. Everything is cached under data/raw/ and never committed.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv"
STATS_OLD_URL = "https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats.parquet"
STATS_URL = "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_{season}.parquet"
OLD_STATS_LAST = 2024

# Relocated franchises keep one rating history under their current abbreviation.
FRANCHISE = {"STL": "LA", "SD": "LAC", "OAK": "LV"}


def _download(url: str, dest: Path, force: bool = False) -> Path:
    if dest.exists() and not force:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-elo", "-o", str(tmp), url], check=True)
    tmp.replace(dest)
    return dest


def fetch(current: int) -> None:
    """Download anything missing; always refresh the schedule and the current season's stats."""
    print("  fetch games.csv", file=sys.stderr)
    _download(GAMES_URL, RAW / "games.csv", force=True)
    _download(STATS_OLD_URL, RAW / "player_stats.parquet")
    for s in range(OLD_STATS_LAST + 1, current + 1):
        print(f"  fetch stats {s}", file=sys.stderr)
        _download(STATS_URL.format(season=s), RAW / f"stats_player_week_{s}.parquet", force=s == current)


def american_to_prob(odds: pd.Series) -> pd.Series:
    o = odds.astype(float)
    return np.where(o < 0, -o / (-o + 100), 100 / (o + 100))


def load_games() -> pd.DataFrame:
    """One row per game, oldest first, with franchise-mapped teams and the market's home win probability."""
    g = pd.read_csv(RAW / "games.csv")
    for c in ("home_team", "away_team"):
        g[c] = g[c].replace(FRANCHISE)
    g["neutral"] = g["location"].eq("Neutral")
    g["playoff"] = g["game_type"].ne("REG")
    # Closing moneyline with the bookmaker's margin removed.
    ph = american_to_prob(g["home_moneyline"])
    pa = american_to_prob(g["away_moneyline"])
    g["vegas_p"] = ph / (ph + pa)
    g.loc[g["home_moneyline"].isna() | g["away_moneyline"].isna(), "vegas_p"] = np.nan
    g = g.sort_values(["gameday", "gametime", "game_id"], na_position="last").reset_index(drop=True)
    return g


def load_qb_stats(current: int) -> pd.DataFrame:
    """Per-player, per-week passing and rushing lines for 1999 onward, with one schema."""
    old = pd.read_parquet(RAW / "player_stats.parquet")
    old = old.rename(columns={"interceptions": "ints"})
    frames = [old[["player_id", "player_display_name", "season", "week", "completions", "attempts", "passing_yards",
                   "passing_tds", "ints", "sacks", "carries", "rushing_yards", "rushing_tds"]]]
    for s in range(OLD_STATS_LAST + 1, current + 1):
        path = RAW / f"stats_player_week_{s}.parquet"
        if not path.exists():
            continue
        n = pd.read_parquet(path).rename(columns={"passing_interceptions": "ints", "sacks_suffered": "sacks"})
        frames.append(n[frames[0].columns])
    st = pd.concat(frames, ignore_index=True)
    num = st.columns[4:]
    st[num] = st[num].fillna(0)
    return st.groupby(["player_id", "season", "week"], as_index=False).agg(
        {"player_display_name": "first", **{c: "sum" for c in num}}
    )


def qb_game_value(st: pd.DataFrame) -> pd.Series:
    """One number per quarterback game, in the spirit of FiveThirtyEight's QB 'VALUE':
    a linear score of the box score, roughly points of team strength added above zero."""
    return (
        -2.2 * st["attempts"] + 3.7 * st["completions"] + st["passing_yards"] / 5 + 11.3 * st["passing_tds"]
        - 14.1 * st["ints"] - 8.0 * st["sacks"] - 1.1 * st["carries"] + 0.6 * st["rushing_yards"]
        + 15.9 * st["rushing_tds"]
    )
