"""Download nflverse play-by-play and reduce it to one row per quarterback dropback.

Files are cached under data/raw/ and never committed. A dropback is any play the quarterback dropped
back on (passes, sacks, scrambles), less spikes. The value of a play is nflfastR's qb_epa: expected
points added, except that yards after a catch a receiver fumbles away aren't charged to the passer.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
CACHE = ROOT / "data" / "dropbacks.parquet"
PBP_URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{season}.parquet"
FIRST = 1999
COLUMNS = ["season", "week", "season_type", "game_id", "posteam", "defteam", "home_team", "qb_dropback", "qb_spike",
           "id", "name", "qb_epa", "pass_attempt", "sack", "complete_pass", "passing_yards", "pass_touchdown",
           "interception", "qb_scramble"]


def fetch(current: int) -> None:
    """Download missing seasons; always refresh the current one."""
    RAW.mkdir(parents=True, exist_ok=True)
    for s in range(FIRST, current + 1):
        dest = RAW / f"play_by_play_{s}.parquet"
        if dest.exists() and s != current:
            continue
        print(f"  fetch {dest.name}", file=sys.stderr)
        tmp = dest.with_suffix(".part")
        subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-qb-rankings", "-o", str(tmp), PBP_URL.format(season=s)], check=True)
        tmp.replace(dest)
    CACHE.unlink(missing_ok=True)


def load_dropbacks() -> pd.DataFrame:
    if CACHE.exists() and CACHE.stat().st_mtime >= max(p.stat().st_mtime for p in RAW.glob("play_by_play_*.parquet")):
        return pd.read_parquet(CACHE)
    frames = []
    for path in sorted(RAW.glob("play_by_play_*.parquet")):
        p = pd.read_parquet(path, columns=COLUMNS)
        p = p[p["qb_dropback"].eq(1) & p["qb_spike"].ne(1) & p["id"].notna() & p["qb_epa"].notna() & p["defteam"].notna()]
        frames.append(p)
    d = pd.concat(frames, ignore_index=True)
    out = pd.DataFrame({
        "season": d["season"].astype(int), "week": d["week"].astype(int), "post": d["season_type"].ne("REG"),
        "game_id": d["game_id"], "qb": d["id"], "name": d["name"].fillna(""), "team": d["posteam"], "opp": d["defteam"],
        "home": d["posteam"].eq(d["home_team"]).astype(int), "epa": d["qb_epa"].astype(float),
        "att": d["pass_attempt"].fillna(0).astype(int) * (1 - d["sack"].fillna(0).astype(int)),
        "cmp": d["complete_pass"].fillna(0).astype(int), "yds": d["passing_yards"].fillna(0).astype(float),
        "td": d["pass_touchdown"].fillna(0).astype(int), "int": d["interception"].fillna(0).astype(int),
    })
    # Relocated franchises keep one abbreviation.
    out[["team", "opp"]] = out[["team", "opp"]].replace({"STL": "LA", "SD": "LAC", "OAK": "LV"})
    out.to_parquet(CACHE)
    return out


def passer_rating(cmp, att, yds, td, ints):
    """The NFL passer rating formula, 0 to 158.3."""
    import numpy as np
    att = np.maximum(att, 1)
    parts = [np.clip((cmp / att - 0.3) * 5, 0, 2.375), np.clip((yds / att - 3) * 0.25, 0, 2.375),
             np.clip(td / att * 20, 0, 2.375), np.clip(2.375 - ints / att * 25, 0, 2.375)]
    return sum(parts) / 6 * 100
