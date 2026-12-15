"""Load nflverse draft picks and pick-for-pick trades.

draft_picks.csv: every pick since 1980 with the player's Pro Football Reference approximate value (AV).
  w_av  weighted career AV (best seasons count most)
  dr_av AV earned for the team that drafted him
Players who never played have no AV; they count as zero.

trades.csv: every trade since 2002, one row per asset. Pick rows carry the pick's season, round and the
slot it ended up being. Only trades made entirely of picks, with no conditional picks and every slot known,
are used, since a player's value can't be put on the same scale.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
URLS = {
    "draft_picks.csv": "https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv",
    "trades.csv": "https://github.com/nflverse/nfldata/raw/master/data/trades.csv",
}


def fetch() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    for name, url in URLS.items():
        print(f"  fetch {name}", file=sys.stderr)
        tmp = RAW / f"{name}.part"
        subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-draft-value", "-o", str(tmp), url], check=True)
        tmp.replace(RAW / name)


def load_picks() -> pd.DataFrame:
    d = pd.read_csv(RAW / "draft_picks.csv")
    d["dr_av"] = d["dr_av"].fillna(0.0)
    d["w_av"] = d["w_av"].fillna(0.0)
    d["starter"] = (d["seasons_started"].fillna(0) >= 4).astype(int)
    d["probowl"] = (d["probowls"].fillna(0) >= 1).astype(int)
    return d[["season", "round", "pick", "team", "pfr_player_id", "pfr_player_name", "position", "category", "side",
              "dr_av", "w_av", "starter", "probowl", "allpro", "seasons_started", "games"]]


def load_pick_trades() -> pd.DataFrame:
    """Rows of pick-only, two-team, unconditional trades: trade_id, season, gave, pick_season, pick_number, years_ahead."""
    t = pd.read_csv(RAW / "trades.csv")
    g = t.groupby("trade_id").agg(allpick=("pick_season", lambda s: s.notna().all()), cond=("conditional", lambda s: (s.fillna(0) > 0).any()),
                                  num=("pick_number", lambda s: s.notna().all()), sides=("gave", "nunique"))
    ok = g[g["allpick"] & ~g["cond"] & g["num"] & (g["sides"] == 2)].index
    t = t[t["trade_id"].isin(ok)].copy()
    t["pick_number"] = t["pick_number"].astype(int)
    t["pick_season"] = t["pick_season"].astype(int)
    t["years_ahead"] = t["pick_season"] - t["season"]
    t["draft_day"] = (t["years_ahead"] == 0) & pd.to_datetime(t["trade_date"]).dt.month.isin([4, 5])
    return t[["trade_id", "season", "trade_date", "gave", "received", "pick_season", "pick_round", "pick_number", "years_ahead", "draft_day", "pfr_id", "pfr_name"]]
