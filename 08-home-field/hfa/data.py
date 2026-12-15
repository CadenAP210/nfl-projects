"""Load nflverse games and add travel, time zones, rest and other context.

Results, closing spreads, rest days, roofs and division flags come from nflverse/nfldata's games.csv
(cached under data/raw/, never committed). Stadium locations are approximate city coordinates of each
team's home stadium in that season, written out below.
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
FIRST = 1999
FRANCHISE = {"STL": "LA", "SD": "LAC", "OAK": "LV"}

# Home stadium (lat, lon, standard UTC offset). Arizona is listed at UTC-7 like the rest of Mountain time.
HOME = {
    "ARI": (33.53, -112.26, -7), "ATL": (33.76, -84.40, -5), "BAL": (39.28, -76.62, -5), "BUF": (42.77, -78.79, -5),
    "CAR": (35.23, -80.85, -5), "CHI": (41.86, -87.62, -6), "CIN": (39.10, -84.52, -5), "CLE": (41.51, -81.70, -5),
    "DAL": (32.75, -97.09, -6), "DEN": (39.74, -105.02, -7), "DET": (42.34, -83.05, -5), "GB": (44.50, -88.06, -6),
    "HOU": (29.68, -95.41, -6), "IND": (39.76, -86.16, -5), "JAX": (30.32, -81.64, -5), "KC": (39.05, -94.48, -6),
    "LA": (33.95, -118.34, -8), "LAC": (33.95, -118.34, -8), "LV": (36.09, -115.18, -8), "MIA": (25.96, -80.24, -5),
    "MIN": (44.97, -93.26, -6), "NE": (42.09, -71.26, -5), "NO": (29.95, -90.08, -6), "NYG": (40.81, -74.07, -5),
    "NYJ": (40.81, -74.07, -5), "PHI": (39.90, -75.17, -5), "PIT": (40.45, -80.02, -5), "SEA": (47.60, -122.33, -8),
    "SF": (37.40, -121.97, -8), "TB": (27.98, -82.50, -5), "TEN": (36.17, -86.77, -6), "WAS": (38.91, -76.86, -5),
}
# Before a move, the franchise played here (last season at the old home).
OLD_HOME = {"LA": (2015, (38.63, -90.19, -6)), "LAC": (2016, (32.78, -117.12, -8)), "LV": (2019, (37.75, -122.20, -8))}


def fetch() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    print("  fetch games.csv", file=sys.stderr)
    tmp = RAW / "games.csv.part"
    subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-home-field", "-o", str(tmp), GAMES_URL], check=True)
    tmp.replace(RAW / "games.csv")


def home_of(team: str, season: int):
    if team in OLD_HOME and season <= OLD_HOME[team][0]:
        return OLD_HOME[team][1]
    return HOME[team]


def miles(lat1, lon1, lat2, lon2):
    """Great-circle distance in miles."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dl = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 3958.8 * 2 * np.arcsin(np.sqrt(a))


def load_games() -> pd.DataFrame:
    """Played games from 1999 with margin, spread and context. `home` is 0 for neutral sites."""
    g = pd.read_csv(RAW / "games.csv")
    g = g[(g["season"] >= FIRST) & g["home_score"].notna()].copy()
    for c in ("home_team", "away_team"):
        g[c] = g[c].replace(FRANCHISE)
    g["margin"] = g["home_score"] - g["away_score"]
    g["neutral"] = g["location"].eq("Neutral")
    g["home"] = (~g["neutral"]).astype(float)
    g["playoff"] = g["game_type"].ne("REG")
    hl = [home_of(t, s) for t, s in zip(g["home_team"], g["season"])]
    al = [home_of(t, s) for t, s in zip(g["away_team"], g["season"])]
    g["travel"] = np.where(g["neutral"], np.nan, miles([h[0] for h in hl], [h[1] for h in hl], [a[0] for a in al], [a[1] for a in al]))
    # Time zones the visitor's body clock is shifted: positive when travelling east.
    g["tz_shift"] = np.where(g["neutral"], np.nan, [h[2] - a[2] for h, a in zip(hl, al)])
    g["rest_edge"] = (g["home_rest"] - g["away_rest"]).clip(-7, 7)
    g["div"] = g["div_game"].fillna(0).astype(float)
    g["dome"] = g["roof"].isin(["dome", "closed"]).astype(float)
    g["denver"] = (g["home_team"].eq("DEN") & ~g["neutral"]).astype(float)
    hour = pd.to_numeric(g["gametime"].str.slice(0, 2), errors="coerce")
    g["night"] = (hour >= 19).astype(float)
    # West-coast visitors in an early Eastern kickoff (body clock 10am).
    g["west_early"] = ((g["tz_shift"] >= 2) & (hour < 14)).astype(float)
    cols = ["game_id", "season", "week", "game_type", "playoff", "gameday", "home_team", "away_team", "home_score", "away_score",
            "margin", "spread_line", "neutral", "home", "travel", "tz_shift", "rest_edge", "div", "dome", "denver", "night",
            "west_early", "stadium"]
    return g[cols].sort_values(["season", "week", "game_id"]).reset_index(drop=True)
