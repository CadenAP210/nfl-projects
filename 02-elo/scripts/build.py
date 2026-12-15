"""Fetch data, tune the Elo parameters on 2002-2015, run every game since 1999 and write web/data/elo.json.

Usage: python3 scripts/build.py [--no-fetch]
"""
from __future__ import annotations

import argparse
import datetime as dt
import itertools
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from nflelo.data import fetch, load_games, load_qb_stats, qb_game_value  # noqa: E402
from nflelo.model import Elo, Params, accuracy, brier, log_loss, points_per_elo, prepare, win_prob  # noqa: E402

TRAIN = (2002, 2015)   # 1999-2001 are burn-in, so starting ratings settle before anything is scored
TEST_FROM = 2016
QB_SHIFT = 50        # Elo points: a starter far enough from his team's norm to count as a quarterback change
GRID = {
    "k": [12, 16, 20, 24, 28],
    "revert": [0.2, 1 / 3, 0.45, 0.6],
    "bye": [0, 15, 30],
    "qb_k": [0, 2, 3, 4, 5],
    "hfa_scale": [15, 20, 25, 30],
    "qb_alpha": [0.05, 0.07, 0.1, 0.15],
}


def r(x, d=4):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(float(x), d)


def tune(rows, y, train_mask):
    best, results = None, []
    keys = list(GRID)
    for vals in itertools.product(*GRID.values()):
        kw = dict(zip(keys, vals))
        P = Params(**{**kw, "team_alpha": kw["qb_alpha"]})
        b = brier(Elo(P).run(rows)["prob"][train_mask], y[train_mask])
        results.append((b, kw))
        if best is None or b < best[0]:
            best = (b, kw)
    # One-at-a-time sensitivity around the winner, for the page.
    sens = {}
    for key in ("k", "revert", "qb_k", "hfa_scale"):
        sens[key] = [
            {"value": r(kw[key], 3), "brier": r(b, 5)}
            for b, kw in results
            if all(kw[o] == best[1][o] for o in keys if o != key)
        ]
        sens[key].sort(key=lambda d: d["value"])
    return best, sens


def grade(p, y, spread_pred, margin):
    ok = ~np.isnan(y)
    return {
        "games": int(ok.sum()),
        "brier": r(brier(p[ok], y[ok]), 4),
        "logLoss": r(log_loss(p[ok], y[ok]), 4),
        "accuracy": r(accuracy(p[ok], y[ok]), 4),
        "spreadMae": r(float(np.mean(np.abs(spread_pred - margin))), 3),
    }


def calibration(p, y, edges=np.linspace(0, 1, 11)):
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (p >= lo) & (p < hi) & ~np.isnan(y)
        if m.sum() >= 15:
            out.append({"lo": r(lo, 2), "hi": r(hi, 2), "n": int(m.sum()), "predicted": r(p[m].mean()), "actual": r(y[m].mean())})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    today = dt.date.today()
    current = today.year if today.month >= 8 else today.year - 1
    if not a.no_fetch:
        fetch(current)

    g = load_games()
    st = load_qb_stats(current)
    st["value"] = qb_game_value(st)
    rows = prepare(g, st)
    played = g["result"].notna().to_numpy()
    y = np.where(g["result"] > 0, 1.0, np.where(g["result"] < 0, 0.0, np.nan))
    y[~played] = np.nan
    margin = g["result"].to_numpy(dtype=float)
    seasons = g["season"].to_numpy()
    train = played & ~np.isnan(y) & (seasons >= TRAIN[0]) & (seasons <= TRAIN[1])

    print(f"tuning {math.prod(len(v) for v in GRID.values())} settings on {TRAIN[0]}-{TRAIN[1]}…", file=sys.stderr)
    (train_brier, best), sens = tune(rows, y, train)
    P = Params(**{**best, "team_alpha": best["qb_alpha"]})
    print("best", best, round(train_brier, 5), file=sys.stderr)

    full = Elo(P, use_qb=True).run(rows)
    plain = Elo(P, use_qb=False).run(rows)
    ppe = points_per_elo(full["diff"][train], margin[train])
    ppe_plain = points_per_elo(plain["diff"][train], margin[train])

    vegas_p = g["vegas_p"].to_numpy()
    vegas_spread = g["spread_line"].to_numpy(dtype=float)
    test = played & (seasons >= TEST_FROM) & ~np.isnan(vegas_p) & ~np.isnan(vegas_spread)

    def block(mask):
        return {
            "elo": grade(plain["prob"][mask], y[mask], plain["diff"][mask] * ppe_plain, margin[mask]),
            "eloQb": grade(full["prob"][mask], y[mask], full["diff"][mask] * ppe, margin[mask]),
            "vegas": grade(vegas_p[mask], y[mask], vegas_spread[mask], margin[mask]),
        }

    by_season = {int(s): block(test & (seasons == s)) for s in sorted(set(seasons[test]))}
    overall = block(test)
    qb_changed = test & ((np.abs(full["qadj_h"]) >= QB_SHIFT) | (np.abs(full["qadj_a"]) >= QB_SHIFT))
    train_block = {
        "elo": grade(plain["prob"][train], y[train], plain["diff"][train] * ppe_plain, margin[train]),
        "eloQb": grade(full["prob"][train], y[train], full["diff"][train] * ppe, margin[train]),
    }

    # ---------------------------------------------------------------- names
    qb_name = {}
    for side in ("home", "away"):
        for qid, name in zip(g[f"{side}_qb_id"], g[f"{side}_qb_name"]):
            if isinstance(qid, str) and isinstance(name, str):
                qb_name[qid] = name

    # ---------------------------------------------------------------- history, per season per team
    history: dict[int, dict[str, list]] = {}
    preseason: dict[int, dict[str, float]] = {}
    for i, row in g.iterrows():
        s = int(row.season)
        for side, opp, pre, post, pts, opp_pts, qcol in (
            ("home", "away", "pre_h", "post_h", "home_score", "away_score", "home_qb_id"),
            ("away", "home", "pre_a", "post_a", "away_score", "home_score", "away_qb_id"),
        ):
            t = row[f"{side}_team"]
            preseason.setdefault(s, {}).setdefault(t, r(full[pre][i], 1))
            if not played[i]:
                continue
            history.setdefault(s, {}).setdefault(t, []).append([
                int(row.week), r(full[post][i], 1), row[f"{opp}_team"], int(row[pts]), int(row[opp_pts]),
                1 if side == "home" else 0, qb_name.get(row[qcol], ""),
            ])

    cur = int(seasons[played].max())
    latest_week = int(g.loc[played & (seasons == cur), "week"].max())
    ratings = full["ratings"]
    teams = sorted(t for t in ratings if t in history.get(cur, {}))

    def rating_before(team, week):
        val = preseason[cur][team]
        for gm in history[cur][team]:
            if gm[0] < week:
                val = gm[1]
        return val

    last_starter = {}
    for i in np.where(played)[0]:
        last_starter[g.at[i, "home_team"]] = g.at[i, "home_qb_id"]
        last_starter[g.at[i, "away_team"]] = g.at[i, "away_qb_id"]

    def qb_adj(team, qid):
        prior = full["qb_prior"]
        q = full["qb_ratings"].get(qid, prior)
        return P.qb_k * (q - full["team_qb"].get(team, q))

    rows_rank = []
    for t in teams:
        gms = history[cur][t]
        w = sum(1 for x in gms if x[3] > x[4])
        l_ = sum(1 for x in gms if x[3] < x[4])
        ties = len(gms) - w - l_
        prev = rating_before(t, latest_week)
        rows_rank.append({
            "team": t, "rating": r(ratings[t], 1), "lastWeek": r(prev, 1), "preseason": preseason[cur][t],
            "record": [w, l_, ties], "qb": qb_name.get(last_starter.get(t), ""),
        })
    rows_rank.sort(key=lambda d: -d["rating"])
    prev_order = sorted(rows_rank, key=lambda d: -d["lastWeek"])
    for i, d in enumerate(rows_rank):
        d["rank"] = i + 1
        d["rankLastWeek"] = next(j + 1 for j, e in enumerate(prev_order) if e["team"] == d["team"])

    # ---------------------------------------------------------------- upcoming games
    upcoming_mask = ~played & (seasons == cur)
    upcoming = []
    if upcoming_mask.any():
        weeks = sorted(set(g.loc[upcoming_mask, "week"]))
        show = [weeks[0]]
        if (upcoming_mask & (g["week"].to_numpy() == weeks[0])).sum() < 4 and len(weeks) > 1:
            show.append(weeks[1])
        for i in np.where(upcoming_mask & g["week"].isin(show).to_numpy())[0]:
            row = g.loc[i]
            h, aw = row.home_team, row.away_team
            hq = row.home_qb_id if isinstance(row.home_qb_id, str) else last_starter.get(h)
            aq = row.away_qb_id if isinstance(row.away_qb_id, str) else last_starter.get(aw)
            hfa = 0.0 if row.neutral else full["hfa"][i]
            bye_h = P.bye if row.home_rest >= 13 else 0.0
            bye_a = P.bye if row.away_rest >= 13 else 0.0
            qh, qa = qb_adj(h, hq), qb_adj(aw, aq)
            d = ratings[h] - ratings[aw] + hfa + bye_h - bye_a + qh - qa
            upcoming.append({
                "week": int(row.week), "gameday": row.gameday, "gametime": row.gametime if isinstance(row.gametime, str) else None,
                "home": h, "away": aw, "neutral": bool(row.neutral), "homeBye": bool(bye_h), "awayBye": bool(bye_a),
                "homeQb": qb_name.get(hq, ""), "awayQb": qb_name.get(aq, ""), "homeQbAdj": r(qh, 1), "awayQbAdj": r(qa, 1),
                "p": r(win_prob(d), 4), "spread": r(d * ppe, 2), "diff": r(d, 1),
                "vegasP": r(row.vegas_p, 4), "vegasSpread": r(row.spread_line, 1),
            })

    # ---------------------------------------------------------------- quarterbacks, for the matchup tool
    recent = g[played & (seasons >= cur - 1)]
    qbs = {}
    for side in ("home", "away"):
        for t, qid, gd in zip(recent[f"{side}_team"], recent[f"{side}_qb_id"], recent["gameday"]):
            if not isinstance(qid, str) or qid not in full["qb_ratings"]:
                continue
            e = qbs.setdefault(qid, {"id": qid, "name": qb_name.get(qid, qid), "team": t, "last": gd, "starts": 0})
            e["starts"] += 1
            if gd >= e["last"]:
                e["last"], e["team"] = gd, t
    for e in qbs.values():
        e["rating"] = r(full["qb_ratings"][e["id"]], 1)

    out = {
        "generated": today.isoformat(),
        "season": cur,
        "latestWeek": latest_week,
        "params": {**best, "trainBrier": r(train_brier, 5), "pointsPerElo": r(ppe, 5), "hfaPoints": r(full["hfa_pts"], 2),
                   "hfaElo": r(P.hfa_scale * full["hfa_pts"], 1), "qbPrior": r(full["qb_prior"], 1)},
        "train": {"from": TRAIN[0], "to": TRAIN[1], **train_block},
        "sensitivity": sens,
        "test": {"from": TEST_FROM, "overall": overall, "bySeason": by_season, "qbChanged": {"threshold": QB_SHIFT, **block(qb_changed)},
                 "calibration": {"eloQb": calibration(full["prob"][test], y[test]), "vegas": calibration(vegas_p[test], y[test])}},
        "rankings": rows_rank,
        "teamQb": {t: r(full["team_qb"].get(t), 1) for t in teams},
        "qbs": sorted(qbs.values(), key=lambda e: (e["team"], -e["starts"])),
        "upcoming": upcoming,
        "history": {str(s): v for s, v in history.items()},
        "preseason": {str(s): v for s, v in preseason.items()},
    }
    dest = ROOT / "web" / "data" / "elo.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(out, separators=(",", ":")))
    o = overall
    print(f"wrote {dest} ({dest.stat().st_size // 1024} KB)", file=sys.stderr)
    for k in ("elo", "eloQb", "vegas"):
        print(f"  {k:6s} {o[k]}", file=sys.stderr)
    qc = out["test"]["qbChanged"]
    print("  qb-changed", qc["vegas"]["games"], {k: qc[k]["brier"] for k in ("elo", "eloQb", "vegas")}, file=sys.stderr)


if __name__ == "__main__":
    main()
