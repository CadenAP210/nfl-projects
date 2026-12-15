"""Fit the conversion, field-goal and punt models, grade every fourth down since 2016, write web/data/.

Usage: python3 scripts/build.py [--no-fetch]
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import subprocess
import sys
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from fourth.decide import Models, options  # noqa: E402
from fourth.features import state_frame  # noqa: E402
from fourth.wp import WinProb  # noqa: E402

RAW = ROOT / "data" / "raw"
OUT = ROOT / "web" / "data"
PBP_URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{season}.parquet"
FIT_FROM, FIT_TO, KICK_FROM = 2010, 2022, 2015
GRADE_FROM = 2016
LATE_SECONDS = 120     # fourth downs with less than this left in the game are not graded
CLEAR = 0.015            # a call is "clear" when the best option beats the next by 1.5 points of win probability
warnings.filterwarnings("ignore")

COLUMNS = [
    "game_id", "season", "week", "season_type", "game_date", "home_team", "away_team", "posteam", "defteam", "qtr",
    "down", "ydstogo", "yardline_100", "game_seconds_remaining", "half_seconds_remaining", "score_differential",
    "posteam_timeouts_remaining", "defteam_timeouts_remaining", "play_type", "yards_gained", "touchdown", "td_team",
    "field_goal_result", "kick_distance", "spread_line", "desc", "time", "qb_kneel", "qb_spike", "penalty",
]


def r(x, d=4):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), d)


def fetch(current):
    for s in range(FIT_FROM, current + 1):
        dest = RAW / f"play_by_play_{s}.parquet"
        if dest.exists() and s != current:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        print(f"  fetch {dest.name}", file=sys.stderr)
        subprocess.run(["curl", "-sSfL", "--retry", "3", "-A", "nfl-fourth-down", "-o", str(dest), PBP_URL.format(season=s)], check=True)


def load(current):
    p = pd.concat([pd.read_parquet(RAW / f"play_by_play_{s}.parquet", columns=COLUMNS) for s in range(FIT_FROM, current + 1)], ignore_index=True)
    first_ko = p[p["play_type"].eq("kickoff")].groupby("game_id")["posteam"].first()
    receiver = p["game_id"].map(first_ko)
    p["receive_2h"] = ((p["qtr"] <= 2) & receiver.notna() & p["posteam"].ne(receiver)).astype(float)
    return p


def histogram(values, lo, hi):
    v = np.clip(np.round(values), lo, hi).astype(int)
    counts = np.bincount(v - lo, minlength=hi - lo + 1).astype(float)
    keep = counts > 0
    return {"yards": [int(y) for y in np.arange(lo, hi + 1)[keep]], "p": [r(c, 5) for c in counts[keep] / counts.sum()]}


def fit_models(p):
    fit = p["season"].between(FIT_FROM, FIT_TO)
    test = p["season"] > FIT_TO
    report = {}

    # ---------------------------------------------------------------- conversion
    att = p[p["down"].isin([3, 4]) & p["play_type"].isin(["pass", "run"]) & p["qb_kneel"].ne(1) & p["qb_spike"].ne(1)
            & p["ydstogo"].between(1, 20) & p["yardline_100"].notna()].copy()
    att["conv"] = ((att["yards_gained"] >= att["ydstogo"]) | (att["touchdown"].eq(1) & att["td_team"].eq(att["posteam"]))).astype(int)
    def cx(a):
        t = a["ydstogo"].clip(1, 20)  # same transform as Models.p_convert
        return np.column_stack([np.log(t), t / 10, (a["ydstogo"] >= a["yardline_100"]), a["yardline_100"] / 100, a["down"].eq(4)])

    tr = att[fit.loc[att.index]]
    lr = LogisticRegression(C=100).fit(cx(tr), tr["conv"])
    b = lr.coef_[0]
    conv_coef = [float(lr.intercept_[0] + b[4]), float(b[0]), float(b[1]), float(b[2]), float(b[3])]

    # ---------------------------------------------------------------- yards gained, by distance
    gains = {}
    for k in range(1, 11):
        g = tr[(tr["ydstogo"].clip(upper=10)) == k]
        succ = g[g["conv"] == 1]
        fail = g[g["conv"] == 0]
        gains[str(k)] = {
            "success": histogram((succ["yards_gained"] - succ["ydstogo"]).clip(lower=0), 0, 40),
            "failure": histogram(fail["yards_gained"].clip(upper=k - 1), -15, k - 1),
        }

    # ---------------------------------------------------------------- field goals
    fgs = p[p["play_type"].eq("field_goal") & p["kick_distance"].notna()].copy()
    fgs["made"] = fgs["field_goal_result"].eq("made").astype(int)
    fx = lambda d: np.column_stack([d / 10, (d / 10) ** 2])  # noqa: E731
    ftr = fgs[fgs["season"].between(KICK_FROM, FIT_TO)]
    flr = LogisticRegression(C=100).fit(fx(ftr["kick_distance"]), ftr["made"])
    fg_coef = [float(flr.intercept_[0]), *map(float, flr.coef_[0])]
    max_dist = int(ftr["kick_distance"].max())

    # ---------------------------------------------------------------- punts: where the other team starts
    p2 = p.reset_index(drop=True)
    nxt = p2.shift(-1)
    punts = p2[p2["play_type"].eq("punt") & nxt["down"].eq(1) & nxt["game_id"].eq(p2["game_id"]) & nxt["posteam"].ne(p2["posteam"])].copy()
    punts["spot"] = nxt.loc[punts.index, "yardline_100"].to_numpy()
    punts = punts[punts["spot"].notna() & punts["yardline_100"].ge(30)]
    ptr = punts[punts["season"].between(KICK_FROM, FIT_TO)]
    x = ptr["yardline_100"] / 100
    pc = np.polyfit(x, ptr["spot"], 2)[::-1]
    punt_coef = [float(v) for v in pc]

    models = {"conversion": {"coef": conv_coef, "fitFrom": FIT_FROM, "fitTo": FIT_TO},
              "fieldGoal": {"coef": fg_coef, "maxDistance": max_dist, "fitFrom": KICK_FROM, "fitTo": FIT_TO},
              "punt": {"coef": punt_coef, "minYardline": 30, "fitFrom": KICK_FROM, "fitTo": FIT_TO}, "gains": gains}
    M = Models(models)

    # ---------------------------------------------------------------- grade the pieces on held-out seasons
    te4 = att[test.loc[att.index] & att["down"].eq(4)]
    pc_pred = M.p_convert(te4["ydstogo"].to_numpy(float), te4["yardline_100"].to_numpy(float))
    base_rate = tr[tr["down"].eq(4)].groupby(tr["ydstogo"].clip(upper=10))["conv"].mean()
    base = te4["ydstogo"].clip(upper=10).map(base_rate).to_numpy()
    yv = te4["conv"].to_numpy()
    fte = fgs[fgs["season"] > FIT_TO]
    fpred = M.p_field_goal(fte["kick_distance"].to_numpy(float) - 18)
    fbase_rate = ftr.groupby((ftr["kick_distance"] // 5) * 5)["made"].mean()
    fbase = ((fte["kick_distance"] // 5) * 5).map(fbase_rate).fillna(ftr["made"].mean()).to_numpy()
    pte = punts[punts["season"] > FIT_TO]
    ppred = M.punt_spot(pte["yardline_100"].to_numpy(float))

    def cal(pred, y, edges):
        out = []
        for lo, hi in zip(edges[:-1], edges[1:]):
            m = (pred >= lo) & (pred < hi)
            if m.sum() >= 25:
                out.append({"lo": r(lo, 2), "hi": r(hi, 2), "n": int(m.sum()), "predicted": r(pred[m].mean()), "actual": r(y[m].mean())})
        return out

    report["pieces"] = {
        "conversion": {"attempts": int(len(te4)), "brier": r(np.mean((pc_pred - yv) ** 2)), "baselineBrier": r(np.mean((base - yv) ** 2)),
                       "rate": r(yv.mean()), "calibration": cal(pc_pred, yv, np.linspace(0.1, 0.9, 9))},
        "fieldGoal": {"attempts": int(len(fte)), "brier": r(np.mean((fpred - fte["made"].to_numpy()) ** 2)),
                      "baselineBrier": r(np.mean((fbase - fte["made"].to_numpy()) ** 2)), "rate": r(fte["made"].mean()),
                      "calibration": cal(fpred, fte["made"].to_numpy(), np.array([0, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1.01]))},
        "punt": {"punts": int(len(pte)), "mae": r(np.mean(np.abs(ppred - pte["spot"])), 2),
                 "baselineMae": r(np.mean(np.abs(ptr["spot"].mean() - pte["spot"])), 2)},
    }
    return models, M, report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    today = dt.date.today()
    current = today.year if today.month >= 8 else today.year - 1
    if not a.no_fetch:
        fetch(current)
    p = load(current)
    models, M, report = fit_models(p)
    print("pieces", {k: {kk: v for kk, v in d.items() if kk != "calibration"} for k, d in report["pieces"].items()}, file=sys.stderr)
    wp = WinProb()

    # ---------------------------------------------------------------- every fourth down since GRADE_FROM
    d = p[p["down"].eq(4) & p["season"].ge(GRADE_FROM) & p["play_type"].isin(["pass", "run", "punt", "field_goal"])
          & p["qb_kneel"].ne(1) & p["yardline_100"].notna() & p["half_seconds_remaining"].notna()
          # overtime has its own rules, and in the last two minutes clock management decides more than this model knows
          & p["qtr"].le(4) & ~(p["qtr"].eq(4) & p["game_seconds_remaining"].lt(LATE_SECONDS))].reset_index(drop=True)
    st = state_frame(d)
    res = {k: np.empty(len(d)) for k in ("go", "fg", "punt", "pConvert", "pFieldGoal")}
    for season in sorted(d["season"].unique()):
        idx = np.where(d["season"].to_numpy() == season)[0]
        o = options({k: st[k].to_numpy()[idx] for k in st.columns}, M, wp, season=season)
        for k in res:
            res[k][idx] = o[k]
        print(f"  graded {season}: {len(idx)} fourth downs", file=sys.stderr)
    d["wp_go"], d["wp_fg"], d["wp_punt"] = res["go"], res["fg"], res["punt"]
    d["p_conv"], d["p_fg"] = res["pConvert"], res["pFieldGoal"]
    opts = d[["wp_go", "wp_fg", "wp_punt"]].to_numpy()
    filled = np.where(np.isnan(opts), -1, opts)
    order = np.argsort(-filled, axis=1)
    names = np.array(["go", "fg", "punt"])
    d["best"] = names[order[:, 0]]
    best_v = filled[np.arange(len(d)), order[:, 0]]
    second_v = filled[np.arange(len(d)), order[:, 1]]
    d["edge"] = best_v - np.where(second_v < 0, best_v, second_v)
    d["choice"] = d["play_type"].map({"pass": "go", "run": "go", "punt": "punt", "field_goal": "fg"})
    chosen_v = filled[np.arange(len(d)), d["choice"].map({"go": 0, "fg": 1, "punt": 2}).to_numpy()]
    d["lost"] = np.maximum(best_v - np.where(chosen_v < 0, best_v, chosen_v), 0)
    d["clear"] = d["edge"] >= CLEAR

    def summary(g):
        go_clear = g[g["clear"] & g["best"].eq("go")]
        kick_clear = g[g["clear"] & g["best"].ne("go")]
        return {
            "downs": int(len(g)), "agree": r(np.mean(g["best"] == g["choice"])), "goRate": r(np.mean(g["choice"] == "go")),
            "goWhenGo": r(np.mean(go_clear["choice"] == "go")) if len(go_clear) else None, "clearGo": int(len(go_clear)),
            "kickWhenKick": r(np.mean(kick_clear["choice"] != "go")) if len(kick_clear) else None, "clearKick": int(len(kick_clear)),
            "winsLost": r(g["lost"].sum(), 2), "games": int(g["game_id"].nunique()),
        }

    by_season = {int(s): summary(g) for s, g in d.groupby("season")}
    cur = int(d["season"].max())
    teams = {}
    for s in (cur - 1, cur):
        g = d[d["season"] == s]
        rows = []
        for t, gt in g.groupby("posteam"):
            e = summary(gt)
            e["team"] = t
            e["games"] = int(gt["game_id"].nunique())
            rows.append(e)
        rows.sort(key=lambda e: e["winsLost"])
        teams[str(s)] = rows

    def situation(row):
        return {"season": int(row.season), "week": int(row.week), "team": row.posteam, "opp": row.defteam,
                "home": row.posteam == row.home_team, "qtr": int(row.qtr), "clock": row.time, "togo": int(row.ydstogo),
                "yl": int(row.yardline_100), "lead": int(row.score_differential), "choice": row.choice, "best": row.best,
                "wp": {"go": r(row.wp_go), "fg": r(row.wp_fg), "punt": r(row.wp_punt)}, "pConvert": r(row.p_conv),
                "pFieldGoal": r(row.p_fg), "lost": r(row.lost), "desc": row.desc}

    worst = {str(s): [situation(x) for x in d[d["season"] == s].nlargest(12, "lost").itertuples()] for s in (cur - 1, cur)}

    report.update({
        "generated": today.isoformat(), "season": cur, "latestWeek": int(d.loc[d["season"] == cur, "week"].max()),
        "clear": CLEAR, "lateSeconds": LATE_SECONDS, "gradeFrom": GRADE_FROM, "bySeason": by_season, "teams": teams, "worst": worst,
        "all": summary(d[d["season"] < cur]) | {"from": GRADE_FROM, "to": cur - 1},
    })
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "models.json").write_text(json.dumps(models, separators=(",", ":")))
    (OUT / "report.json").write_text(json.dumps(report, separators=(",", ":")))
    for s in sorted(by_season):
        print(s, by_season[s], file=sys.stderr)

    # parity fixture for the browser version
    rng = np.random.default_rng(1)
    pick = rng.choice(np.where(d["season"].to_numpy() == cur)[0], 60, replace=False)
    fx = [{"state": {k: float(st[k].iloc[i]) for k in st.columns}, "season": int(d["season"].iloc[i]),
           "go": float(d["wp_go"].iloc[i]), "fg": None if np.isnan(d["wp_fg"].iloc[i]) else float(d["wp_fg"].iloc[i]),
           "punt": None if np.isnan(d["wp_punt"].iloc[i]) else float(d["wp_punt"].iloc[i])} for i in pick]
    (ROOT / "tests" / "fixture.json").write_text(json.dumps(fx))


if __name__ == "__main__":
    main()
