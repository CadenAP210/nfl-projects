"""Fit simulator parameters at weekly cutoffs.

  python scripts/fit_week.py --backtest 2023        every cutoff needed to predict 2023 onward
  python scripts/fit_week.py --season 2026 --week 14  one cutoff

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

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from nflsim.data import load_games, load_pbp  # noqa: E402
from nflsim.features import prepare  # noqa: E402
from nflsim.fit import TEAM_ALIASES, fit_params, normalise_teams  # noqa: E402

PARAMS = ROOT / "data" / "params"


def export_schedule(games) -> list[dict]:
    g = games.copy()
    for c in ("home_team", "away_team"):
        g[c] = g[c].replace(TEAM_ALIASES)
    cols = ["game_id", "season", "week", "game_type", "gameday", "home_team", "away_team", "home_score",
            "away_score", "location", "spread_line", "total_line", "home_moneyline", "away_moneyline",
            "home_qb_name", "away_qb_name"]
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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--backtest", type=int, help="first season to predict")
    ap.add_argument("--season", type=int)
    ap.add_argument("--week", type=int)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--shard", default="0/1", help="i/n: fit every n-th cutoff starting at i (run n in parallel)")
    a = ap.parse_args()

    schedule = export_schedule(load_games())
    if a.backtest:
        cuts = cutoffs_for(schedule, a.backtest)
    elif a.season and a.week:
        cuts = [(a.season, a.week)]
    else:
        ap.error("give --backtest SEASON or --season and --week")
    i, n = (int(x) for x in a.shard.split("/"))
    todo = [c for c in cuts if a.force or not (PARAMS / f"{c[0]}_{c[1]:02d}.json").exists()][i::n]
    print(f"{len(cuts)} cutoffs, {len(todo)} to fit", file=sys.stderr)
    first = min([s for s, _ in todo] + ([a.backtest] if a.backtest else []))
    pbp = prepare(normalise_teams(load_pbp(list(range(first - 2, max(r["season"] for r in schedule) + 1)))))
    if a.backtest and i == 0:
        export_actuals(pbp, a.backtest)
    PARAMS.mkdir(parents=True, exist_ok=True)
    for s, w in todo:
        t = time.time()
        params = fit_params(pbp, s, w)
        (PARAMS / f"{s}_{w:02d}.json").write_text(json.dumps(params, separators=(",", ":")))
        print(f"  {s} week {w:2d}  {time.time() - t:4.1f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
