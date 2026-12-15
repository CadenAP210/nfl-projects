"""Measure how predictable NFL run/pass calls are, and whether being predictable costs anything.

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

from calls.data import FIRST, fetch, load_calls  # noqa: E402
from calls.model import FORMATION, SITUATION, TEAM, DOWN_DISTANCE, accuracy, features, grid_model, log_loss, rolling, tendencies  # noqa: E402

TEST_FROM = 2014       # first season every model (including team tendencies) has four earlier seasons to learn from
SIT_TEAM = SITUATION + ["tend_season", "tend_last"]


def r(x, n=3):
    if x is None:
        return None
    x = float(x)
    return None if np.isnan(x) else round(x, n)


def corr_ci(x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    k = ~(np.isnan(x) | np.isnan(y))
    x, y = x[k], y[k]
    rho = float(np.corrcoef(x, y)[0, 1])
    z, se = np.arctanh(rho), 1 / np.sqrt(len(x) - 3)
    return {"r": r(rho), "lo": r(np.tanh(z - 1.96 * se)), "hi": r(np.tanh(z + 1.96 * se)), "n": int(len(x))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    current = dt.date.today().year if dt.date.today().month >= 9 else dt.date.today().year - 1
    seasons = list(range(FIRST, current + 1))
    if not a.no_fetch:
        fetch(seasons, current)
    c = features(load_calls(seasons, use_cache=a.no_fetch))
    y = c["pass"].to_numpy()

    print("situation model", file=sys.stderr)
    p_sit = rolling(c, SITUATION, FIRST + 4)
    # Before 2010 there's no earlier data for an out-of-sample situation model; tendencies there use the league rate.
    tend = tendencies(c, np.where(np.isnan(p_sit), y.mean(), p_sit))
    c[["tend_season", "tend_last"]] = tend.to_numpy()
    P = {"situation": p_sit}
    for name, cols in (("downDistance", DOWN_DISTANCE), ("formation", FORMATION), ("situationTeam", SIT_TEAM), ("team", TEAM)):
        print(f"{name} model", file=sys.stderr)
        P[name] = rolling(c, cols, TEST_FROM if "eam" in name else FIRST + 4)

    te = (c["season"] >= TEST_FROM).to_numpy()
    yt = y[te]
    models = {"alwaysPass": {"acc": r(accuracy(yt, np.ones(te.sum()))), "ll": r(log_loss(yt, np.full(te.sum(), yt.mean())))}}
    for k, p in P.items():
        models[k] = {"acc": r(accuracy(yt, p[te])), "ll": r(log_loss(yt, p[te]))}
    print("models", models, file=sys.stderr)

    by_season = []
    for s in range(FIRST + 4, current + 1):
        k = (c["season"] == s).to_numpy()
        row = {"season": s, "calls": int(k.sum()), "passRate": r(y[k].mean()), "shotgun": r(c.loc[k, "shotgun"].mean()),
               "alwaysPass": r(max(y[k].mean(), 1 - y[k].mean()))}
        for m in ("downDistance", "situation", "formation"):
            row[m] = r(accuracy(y[k], P[m][k]))
        by_season.append(row)

    # ---- team-seasons, from the defence's point of view (situation + formation)
    pf = P["formation"]
    c["p_form"], c["p_sit"] = pf, p_sit
    c["hit_form"] = ((pf >= 0.5) == (y == 1)).astype(float)
    c["hit_sit"] = ((p_sit >= 0.5) == (y == 1)).astype(float)
    c["ll_form"] = -(y * np.log(np.clip(pf, 1e-6, 1)) + (1 - y) * np.log(np.clip(1 - pf, 1e-6, 1)))
    c["over"] = y - p_sit
    reg = c[(c["season"] >= TEST_FROM)]
    ts = reg.groupby(["season", "posteam"]).agg(calls=("pass", "size"), passRate=("pass", "mean"), proe=("over", "mean"),
                                                 accSit=("hit_sit", "mean"), accForm=("hit_form", "mean"), llForm=("ll_form", "mean"),
                                                 shotgun=("shotgun", "mean"), epa=("epa", "mean"), success=("success", "mean")).reset_index()
    ts["gain"] = ts["accForm"] - ts["accSit"]
    full = ts[ts["season"] < current]
    nxt = full.merge(full.assign(season=full["season"] - 1), on=["season", "posteam"], suffixes=("", "_next"))
    stats = {
        "accRepeat": corr_ci(nxt["accForm"], nxt["accForm_next"]),
        "proeRepeat": corr_ci(nxt["proe"], nxt["proe_next"]),
        "gainRepeat": corr_ci(nxt["gain"], nxt["gain_next"]),
        "accEpa": corr_ci(full["accForm"], full["epa"]),
        "proeEpa": corr_ci(full["proe"], full["epa"]),
        "accNextEpa": corr_ci(nxt["accForm"], nxt["epa_next"]),
    }
    # Predictability partly reflects game script: teams trailing all day pass in obvious spots. Control for it
    # with the share of calls made while trailing by 9+.
    trail = reg.assign(t=(reg["score_differential"] <= -9).astype(float)).groupby(["season", "posteam"])["t"].mean()
    full = full.merge(trail.rename("trailing").reset_index(), on=["season", "posteam"])
    X = np.column_stack([np.ones(len(full)), full["accForm"], full["trailing"]])
    beta, *_ = np.linalg.lstsq(X, full["epa"].to_numpy(), rcond=None)
    res = full["epa"].to_numpy() - X @ beta
    cov = (res @ res / (len(full) - 3)) * np.linalg.inv(X.T @ X)
    stats["epaPerAccControlled"] = {"b": r(beta[1] * 0.05, 4), "se": r(np.sqrt(cov[1, 1]) * 0.05, 4), "per": 0.05}
    print("stats", stats, file=sys.stderr)

    # ---- does surprise pay? EPA by how expected a pass was, for each kind of call
    edges = np.linspace(0, 1, 11)
    b = np.clip(np.digitize(reg["p_form"], edges) - 1, 0, 9)
    surprise = []
    for i in range(10):
        row = {"lo": r(edges[i], 1), "hi": r(edges[i + 1], 1)}
        for kind, flag in (("run", 0), ("pass", 1)):
            s = reg[(b == i) & (reg["pass"] == flag)]
            row[kind] = {"n": int(len(s)), "epa": r(s["epa"].mean()) if len(s) >= 200 else None,
                         "se": r(s["epa"].std() / np.sqrt(len(s))) if len(s) >= 200 else None, "success": r(s["success"].mean()) if len(s) >= 200 else None}
        surprise.append(row)
    sur_pass = reg[(reg["pass"] == 1)]
    pass_lo = sur_pass[sur_pass["p_form"] < 0.4]["epa"].mean()
    pass_hi = sur_pass[sur_pass["p_form"] >= 0.8]["epa"].mean()
    print("surprise", [(x["lo"], x["run"]["epa"], x["pass"]["epa"]) for x in surprise], pass_lo, pass_hi, file=sys.stderr)

    # ---- shotgun as a tell
    recent = c[c["season"] >= current - 3]
    tell = {"seasons": [current - 3, current],
            "shotgunPass": r(recent.loc[recent["shotgun"] == 1, "pass"].mean()), "centerPass": r(recent.loc[recent["shotgun"] == 0, "pass"].mean()),
            "shotgunShare": r(recent["shotgun"].mean())}

    # ---- explorer grid
    gm = grid_model(c, list(range(current - 3, current + 1)))
    downs, dists, fields, scores = [1, 2, 3, 4], [1, 2, 3, 5, 7, 10, 15], [80, 50, 30, 10], [-14, -7, -3, 0, 3, 7, 14]
    clocks = [  # label, game seconds left, half seconds left, quarter, offence timeouts
        ("Early 1st quarter", 3300, 1500, 1, 3), ("Last 2 minutes of the half", 1920, 120, 2, 2), ("Middle of the 3rd", 2250, 1350, 3, 3),
        ("Early 4th quarter", 780, 780, 4, 3), ("Last 2 minutes", 120, 120, 4, 2)]
    rows = []
    for d in downs:
        for t in dists:
            for f in fields:
                for s in scores:
                    for ci, (_, g, h, q, to) in enumerate(clocks):
                        for sg in (0, 1):
                            rows.append({"down": d, "ydstogo": min(t, f), "yardline_100": f, "goal_to_go": int(t >= f), "score_differential": s,
                                         "game_seconds_remaining": g, "half_seconds_remaining": h, "qtr": q, "posteam_timeouts_remaining": to,
                                         "defteam_timeouts_remaining": to, "vegas_wp": 0.5, "home": 1, "shotgun": sg, "no_huddle": 0})
    G = pd.DataFrame(rows)
    gp = gm.predict_proba(G[FORMATION])[:, 1]
    # How often teams lined up in shotgun in each down/distance (for the explorer's note).
    sg_rate = recent.assign(dist=pd.cut(recent["ydstogo"], [0, 1, 2, 4, 6, 8, 12, 99], labels=dists)).groupby(["down", "dist"], observed=True)["shotgun"].mean()
    explorer = {"downs": downs, "dists": dists, "fields": fields, "scores": scores, "clocks": [x[0] for x in clocks],
                "p": [int(round(v * 1000)) for v in gp],
                "shotgunRate": [[r(sg_rate.get((d, t), np.nan), 2) for t in dists] for d in downs], "seasons": [current - 3, current]}

    teams_out = [{"season": int(x.season), "team": x.posteam, "calls": int(x.calls), "passRate": r(x.passRate), "proe": r(x.proe), "accSit": r(x.accSit),
                  "accForm": r(x.accForm), "gain": r(x.gain), "shotgun": r(x.shotgun), "epa": r(x.epa), "success": r(x.success)} for x in ts.itertuples()]
    latest_week = int(c[(c["season"] == current) & ~c["post"]]["week"].max())
    out = {"generated": dt.date.today().isoformat(), "season": current, "latestWeek": latest_week, "testFrom": TEST_FROM, "first": FIRST,
           "testCalls": int(te.sum()), "models": models, "bySeason": by_season, "teams": teams_out, "stats": stats, "surprise": surprise,
           "passEpaSurprise": r(pass_lo), "passEpaExpected": r(pass_hi), "tell": tell, "explorer": explorer}
    path = ROOT / "web" / "data" / "calls.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path} ({path.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
