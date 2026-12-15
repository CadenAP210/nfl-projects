"""Tune the projections on 2012-2018, test them on 2019 onward, and write next week's projections.

Usage: python3 scripts/build.py [--no-fetch]
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from proj.data import COUNT_STATS, STATS, fetch, load_games, load_weekly  # noqa: E402
from proj.evaluate import eval_rows, rmse, tune  # noqa: E402
from proj.model import LEVELS, Params, coverage, fit_quantiles, pit, prior_means, project, quantiles, stat_rows, td_prob  # noqa: E402

TRAIN = (2012, 2018)
TEST_FROM = 2019
GRID = dict(decay=[0.8, 0.85, 0.9, 0.94, 0.97, 0.99], season_decay=[0.3, 0.5, 0.7, 0.9],
            k=[0.25, 0.5, 1, 2, 4, 8, 16], c=[8, 16, 32, 64, 128, 256, 1e6])


def r(x, n=2):
    if x is None:
        return None
    x = float(x)
    return None if np.isnan(x) else round(x, n)


def with_next_week(d, games, current):
    """Append a placeholder row for every active player's next game so the projection is computed for it."""
    g = games[(games["season"] == current) & games["home_score"].isna() & games["game_type"].eq("REG")]
    played = int(d[(d["season"] == current) & ~d["post"]]["week"].max())
    g = g[g["week"] > played]  # a leftover game from the latest week doesn't make it "next week"
    if g.empty:
        return d, None, []
    week = int(g["week"].min())
    g = g[g["week"] == week]
    opp = {**dict(zip(g["home_team"], g["away_team"])), **dict(zip(g["away_team"], g["home_team"]))}
    cur = d[(d["season"] == current) & ~d["post"]]
    last_week = int(cur["week"].max())
    recent = cur[cur["week"] >= last_week - 2].sort_values("t").groupby("pid").tail(1)
    recent = recent[recent["team"].isin(opp)]
    add = recent[["pid", "name", "position", "team"]].copy()
    add["season"], add["week"], add["post"], add["opp"] = current, week, False, add["team"].map(opp)
    add["t"] = int(d["t"].max()) + 1
    for s in STATS:
        add[s] = 0.0
    add["placeholder"] = True
    out = pd.concat([d.assign(placeholder=False), add], ignore_index=True)
    games_list = [{"home": h, "away": a} for h, a in zip(g["home_team"], g["away_team"])]
    return out, week, games_list


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    today = dt.date.today()
    current = today.year if today.month >= 9 else today.year - 1
    if not a.no_fetch:
        fetch(current)
    d = load_weekly()
    games = load_games()
    current = int(d["season"].max())
    latest = int(d[(d["season"] == current) & ~d["post"]]["week"].max())
    dx, next_week, next_games = with_next_week(d, games, current)
    results, upcoming, history = {}, {}, {}
    for stat, (_, positions, label) in STATS.items():
        best, train_rmse = tune(d, stat, TRAIN, GRID)
        rows = stat_rows(dx, stat)
        pri = prior_means(rows[~rows["placeholder"]], stat, TRAIN[0] - 1)
        o = project(rows, stat, best, pri)
        o["placeholder"] = rows["placeholder"].to_numpy()
        plain = project(rows, stat, best, pri, opponents=False)["mu"].to_numpy()
        o["nodef"] = plain
        real = o[~o["placeholder"]]
        tr = eval_rows(real, TRAIN)
        qt = None if stat in COUNT_STATS else fit_quantiles(tr, stat)
        te = eval_rows(real, (TEST_FROM, current))
        q = quantiles(te["mu"].to_numpy(), stat, qt)
        y = te[stat].to_numpy()
        cover80 = coverage(y, q[:, 0], q[:, -1]) if stat not in COUNT_STATS else None
        by_season = pd.Series({s: rmse(e, stat, "mu") < rmse(e, stat, "season_avg") for s, e in te.groupby("season")})
        res = {
            "label": label, "positions": list(positions), "params": best.as_dict(), "games": int(len(te)),
            "rmse": {"model": r(rmse(te, stat, "mu"), 3), "noDefence": r(rmse(te, stat, "nodef"), 3),
                     "seasonAvg": r(rmse(te, stat, "season_avg"), 3), "last3": r(rmse(te, stat, "last3"), 3)},
            "seasonsBetter": int(by_season.sum()), "seasons": int(len(by_season)),
            "cover80": r(cover80, 3), "pit": [r(v, 3) for v in pit(y, te["mu"].to_numpy(), stat, qt)],
            "quantiles": qt and {"edges": [r(e, 2) for e in qt["edges"]], "ratios": [[r(v, 3) for v in row] for row in qt["ratios"]]},
        }
        if stat in COUNT_STATS:
            yy = (y >= 1).astype(float)
            for name, col in (("model", "mu"), ("seasonAvg", "season_avg"), ("last3", "last3")):
                p = np.clip(td_prob(te[col].to_numpy()), 1e-4, 1 - 1e-4)
                res.setdefault("anyBrier", {})[name] = r(np.mean((p - yy) ** 2), 4)
                res.setdefault("anyRate", {})["actual"] = r(yy.mean(), 3)
            res["anyPredicted"] = r(td_prob(te["mu"].to_numpy()).mean(), 3)
        results[stat] = res
        print(stat, best, {k: v for k, v in res.items() if k in ("rmse", "cover80", "seasonsBetter", "anyBrier")}, file=sys.stderr, flush=True)
        # Next week.
        nxt = o[o["placeholder"]]
        nq = quantiles(nxt["mu"].to_numpy(), stat, qt)
        upcoming[stat] = [{"id": x.pid, "mu": r(x.mu, 2), "q": [r(v, 1) for v in nq[i, [0, 4, 8]]], "f": r(x.factor, 3),
                           **({"p": r(td_prob(x.mu), 3)} if stat in COUNT_STATS else {})}
                          for i, x in enumerate(nxt.itertuples())]
        # This season, week by week.
        cur = real[(real["season"] == current)]
        cq = quantiles(cur["mu"].to_numpy(), stat, qt)
        for i, x in enumerate(cur.itertuples()):
            history.setdefault(x.pid, {}).setdefault(stat, []).append([int(x.week), r(getattr(x, stat), 1), r(x.mu, 1), r(cq[i, 0], 1), r(cq[i, 8], 1)])
    players = {}
    nxt_players = dx[dx["placeholder"]]
    for x in nxt_players.itertuples():
        players[x.pid] = {"name": x.name, "pos": x.position, "team": x.team, "opp": x.opp}
    history = {k: v for k, v in history.items() if k in players}
    out = {"generated": today.isoformat(), "season": current, "latestWeek": latest, "nextWeek": next_week, "nextGames": next_games,
           "train": list(TRAIN), "testFrom": TEST_FROM, "levels": LEVELS.tolist(), "stats": results, "players": players,
           "upcoming": upcoming, "history": history}
    path = ROOT / "web" / "data" / "projections.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path} ({path.stat().st_size // 1024} KB), {len(players)} players for week {next_week}", file=sys.stderr)


if __name__ == "__main__":
    main()
