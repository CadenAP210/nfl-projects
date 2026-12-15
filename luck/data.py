"""Download nflverse schedules and play-by-play, and build one row per team-game.

Results and closing point spreads come from nflverse/nfldata's games.csv. Fumbles come from
nflverse-data play-by-play. Everything is cached under data/raw/ and never committed.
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
PBP_URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{season}.parquet"
FIRST = 1999
FRANCHISE = {"STL": "LA", "SD": "LAC", "OAK": "LV"}


def _download(url: str, dest: Path) -> None:
    tmp = dest.with_suffix(dest.suffix + ".part")
    subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-luck", "-o", str(tmp), url], check=True)
    tmp.replace(dest)


def fetch(current: int) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    print("  fetch games.csv", file=sys.stderr)
    _download(GAMES_URL, RAW / "games.csv")
    for s in range(FIRST, current + 1):
        dest = RAW / f"play_by_play_{s}.parquet"
        if dest.exists() and s != current:
            continue
        print(f"  fetch {dest.name}", file=sys.stderr)
        _download(PBP_URL.format(season=s), dest)


def load_games() -> pd.DataFrame:
    """Regular-season games, played or scheduled, with the market's home win chance inputs."""
    g = pd.read_csv(RAW / "games.csv")
    g = g[(g["season"] >= FIRST) & g["game_type"].eq("REG")].copy()
    for c in ("home_team", "away_team"):
        g[c] = g[c].replace(FRANCHISE)
    g["played"] = g["home_score"].notna() & g["away_score"].notna()
    g["neutral"] = g["location"].eq("Neutral")
    return g[["game_id", "season", "week", "gameday", "home_team", "away_team", "home_score", "away_score", "played",
              "spread_line", "neutral"]].reset_index(drop=True)


def team_games(g: pd.DataFrame) -> pd.DataFrame:
    """Two rows per played game, one from each side."""
    g = g[g["played"]]
    home = pd.DataFrame({"game_id": g["game_id"], "season": g["season"], "week": g["week"], "team": g["home_team"],
                         "opp": g["away_team"], "pf": g["home_score"], "pa": g["away_score"], "home": 1})
    away = pd.DataFrame({"game_id": g["game_id"], "season": g["season"], "week": g["week"], "team": g["away_team"],
                         "opp": g["home_team"], "pf": g["away_score"], "pa": g["home_score"], "home": 0})
    t = pd.concat([home, away], ignore_index=True)
    t["win"] = np.where(t["pf"] > t["pa"], 1.0, np.where(t["pf"] == t["pa"], 0.5, 0.0))
    t["margin"] = t["pf"] - t["pa"]
    return t.sort_values(["season", "week", "team"]).reset_index(drop=True)


def load_fumbles() -> pd.DataFrame:
    """Every regular-season fumble with a known recovering team: who fumbled, who got it back, and the EPA."""
    cols = ["game_id", "season", "week", "season_type", "fumble", "fumbled_1_team", "fumble_recovery_1_team", "epa", "posteam"]
    frames = []
    for path in sorted(RAW.glob("play_by_play_*.parquet")):
        p = pd.read_parquet(path, columns=cols)
        p = p[p["season_type"].eq("REG") & p["fumble"].eq(1) & p["fumbled_1_team"].notna() & p["fumble_recovery_1_team"].notna()]
        frames.append(p)
    f = pd.concat(frames, ignore_index=True)
    for c in ("fumbled_1_team", "fumble_recovery_1_team", "posteam"):
        f[c] = f[c].replace(FRANCHISE)
    f["kept"] = f["fumbled_1_team"].eq(f["fumble_recovery_1_team"]).astype(float)
    # EPA from the fumbling team's point of view (epa is from the offence's).
    f["epa_fumbler"] = np.where(f["posteam"].eq(f["fumbled_1_team"]), f["epa"], -f["epa"])
    return f[["game_id", "season", "week", "fumbled_1_team", "fumble_recovery_1_team", "kept", "epa_fumbler"]].rename(
        columns={"fumbled_1_team": "fumbler", "fumble_recovery_1_team": "recoverer"})
