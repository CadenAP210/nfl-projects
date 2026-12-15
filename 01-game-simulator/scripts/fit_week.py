"""Fit simulator parameters at weekly cutoffs.

  python scripts/fit_week.py --backtest 2023        every cutoff needed to predict 2023 onward
  python scripts/fit_week.py --season 2026 --week 14  one cutoff
  python scripts/fit_week.py --backtest 2023 --adjust-only   add QB and weather effects to existing files

A cutoff (season, week) uses every play through that week and predicts the following week. Files
go to data/params/{season}_{week:02d}.json; existing files are kept unless --force, so a weekly
refresh only fits the new week. The schedule is exported alongside as data/schedule.json.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from nflsim.adjust import fit_weather, game_weather, starting_qbs, weather_season  # noqa: E402
from nflsim.data import FIRST_SEASON, load_games, load_pbp  # noqa: E402
from nflsim.features import prepare  # noqa: E402
from nflsim.fit import REG, TEAM_ALIASES, fit_adjust, fit_params, normalise_teams  # noqa: E402

PARAMS = ROOT / "data" / "params"


def export_schedule(games) -> list[dict]:
    g = games.copy()
    for c in ("home_team", "away_team"):
        g[c] = g[c].replace(TEAM_ALIASES)
    cols = ["game_id", "season", "week", "game_type", "gameday", "home_team", "away_team", "home_score",
            "away_score", "location", "spread_line", "total_line", "home_moneyline", "away_moneyline",
            "home_qb_name", "away_qb_name", "roof", "temp", "wind"]
    rows = json.loads(g[cols].to_json(orient="records"))
    (ROOT / "data" / "schedule.json").write_text(json.dumps(rows))
    return rows


def current_week(schedule: list[dict]) -> tuple[int, int]:
    """The earliest week of the latest season that still has an unplayed game."""
    latest = max(r["season"] for r in schedule)
    open_weeks = [r["week"] for r in schedule if r["season"] == latest and r["home_score"] is None]
    return latest, min(open_weeks) if open_weeks else max(r["week"] for r in schedule if r["season"] == latest)


def cutoff_for(schedule: list[dict], season: int, week: int) -> tuple[int, int]:
    """Games in (season, week) are predicted from everything through the week before; week 1 from
    the end of the previous season, playoffs included."""
    if week > 1:
        return season, week - 1
    return season - 1, max(r["week"] for r in schedule if r["season"] == season - 1)


def cutoffs_for(schedule: list[dict], first_season: int) -> list[tuple[int, int]]:
    """Every cutoff needed to predict each played game from first_season on, plus the current week."""
    weeks = {(r["season"], r["week"]) for r in schedule if r["season"] >= first_season and r["home_score"] is not None}
    weeks.add(current_week(schedule))
    return sorted({cutoff_for(schedule, s, w) for s, w in weeks})


def export_actuals(pbp, first_season: int) -> None:
    """Real box-score lines for players in backtest games, to grade the simulated stat ranges."""
    p = pbp[(pbp["season"] >= first_season) & (pbp["play_type"].isin(["pass", "run"]))]
    p = p[p["two_point_attempt"].fillna(0) == 0]
    out: dict[str, dict[str, list[float]]] = {}

    def add(df, id_col, name_col, key):
        g = df.groupby(["game_id", id_col])["yards_gained"].sum()
        for (gid, pid), yds in g.items():
            out.setdefault(gid, {}).setdefault(pid, [0.0, 0.0, 0.0])[key] = float(yds)

    comp = p[p["complete_pass"] == 1]
    add(comp, "passer_player_id", "passer_player_name", 0)
    add(comp, "receiver_player_id", "receiver_player_name", 2)
    add(p[p["rusher_player_id"].notna() & (p["qb_kneel"].fillna(0) == 0)], "rusher_player_id", "rusher_player_name", 1)
    (ROOT / "data" / "actuals.json").write_text(json.dumps(out, separators=(",", ":")))


def export_gameinfo(pbp, schedule: list[dict], first_season: int) -> None:
    """Each game's real starting quarterbacks and weather, for the backtest's informed run, and the
    roof for games not yet played."""
    p = pbp[pbp["season"] >= first_season]
    starters = starting_qbs(p)
    wx = game_weather(p)
    out = {}
    for gid, row in wx.iterrows():
        out[gid] = {
            "qb": starters.get(gid, {}),
            "weather": None if not row["known"] else {
                "indoor": bool(row["indoor"]),
                "temp": None if pd.isna(row["temp"]) else float(row["temp"]),
                "wind": None if pd.isna(row["wind"]) else float(row["wind"]),
                "precip": "snow" if row["snow"] else "rain" if row["rain"] else "none",
            },
        }
    (ROOT / "data" / "gameinfo.json").write_text(json.dumps(out, separators=(",", ":")))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--backtest", type=int, help="first season to predict")
    ap.add_argument("--season", type=int)
    ap.add_argument("--week", type=int)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--shard", default="0/1", help="i/n: fit every n-th cutoff starting at i (run n in parallel)")
    ap.add_argument("--adjust-only", action="store_true", help="refit only the QB and weather effects in existing files")
    a = ap.parse_args()

    schedule = export_schedule(load_games())
    if a.backtest:
        cuts = cutoffs_for(schedule, a.backtest)
    elif a.season and a.week:
        cuts = [(a.season, a.week)]
    else:
        ap.error("give --backtest SEASON or --season and --week")
    i, n = (int(x) for x in a.shard.split("/"))
    path = lambda c: PARAMS / f"{c[0]}_{c[1]:02d}.json"  # noqa: E731
    if a.adjust_only:
        todo = [c for c in cuts if path(c).exists()][i::n]
    else:
        todo = [c for c in cuts if a.force or not path(c).exists()][i::n]
    print(f"{len(cuts)} cutoffs, {len(todo)} to fit", file=sys.stderr)
    # Weather effects use every season since 2016; the other models only the last three.
    pbp = prepare(normalise_teams(load_pbp(list(range(FIRST_SEASON, max(r["season"] for r in schedule) + 1)))))
    if a.backtest and i == 0:
        export_actuals(pbp, a.backtest)
        export_gameinfo(pbp, schedule, a.backtest)
    PARAMS.mkdir(parents=True, exist_ok=True)
    weather_fits: dict[int, dict] = {}
    for s, w in todo:
        t = time.time()
        ws = weather_season(s, w)
        if ws not in weather_fits:
            weather_fits[ws] = fit_weather(pbp, ws, REG)
        if a.adjust_only:
            params = json.loads(path((s, w)).read_text())
            params["adjust"] = fit_adjust(pbp, s, w, weather=weather_fits[ws])
        else:
            params = fit_params(pbp, s, w, weather=weather_fits[ws])
        path((s, w)).write_text(json.dumps(params, separators=(",", ":")))
        print(f"  {s} week {w:2d}  {time.time() - t:4.1f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
