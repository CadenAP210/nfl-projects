"""Measure luck in NFL records, test whether stripping it out predicts better, and write the site data.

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

from luck.data import fetch, load_fumbles, load_games, team_games  # noqa: E402
from luck.model import (fit_exponent, fit_game_model, fit_spread_sigma, predict, recovery_rate, scores,  # noqa: E402
                        team_table, true_spread)

TRAIN = (2002, 2015)
TEST_FROM = 2016
METHODS = {"record": "Win-loss record", "pyth": "Points (Pythagorean)", "clean": "Points, fumble luck removed"}


def r(x, n=4):
    if x is None:
        return None
    x = float(x)
    return None if np.isnan(x) else round(x, n)


def half_rows(g, tg, f, x, value, s):
    """Second-half games of season s with each side's first-half numbers."""
    gs = g[g["season"] == s]
    cut = int(gs["week"].max()) // 2
    first = tg[(tg["season"] == s) & (tg["week"] <= cut)]
    if first.empty:
        return None
    t = team_table(first, f, recovery_rate(f, s), value, x)
    t["record"] = t["w"] / t["n"]
    later = gs[(gs["week"] > cut) & gs["played"]].copy()
    later = later[later["home_score"] != later["away_score"]]
    for side, col in (("h", "home_team"), ("a", "away_team")):
        for k in ("record", "pyth", "clean", "n"):
            later[f"{side}_{k}"] = t[k].reindex(later[col]).to_numpy()
    later["home_win"] = (later["home_score"] > later["away_score"]).astype(float)
    later["neutral"] = later["neutral"].astype(float)
    return later.dropna(subset=["h_n", "a_n"])


def game_test(g, tg, f, x, value, current):
    rows = pd.concat([h for s in range(TRAIN[0], current + 1) if (h := half_rows(g, tg, f, x, value, s)) is not None], ignore_index=True)
    train = rows[rows["season"].between(*TRAIN)]
    test = rows[rows["season"] >= TEST_FROM].dropna(subset=["spread_line"]).copy()
    fitted = {m: fit_game_model(train, m) for m in METHODS}
    for m in METHODS:
        test[m] = predict(test, m, fitted[m])
    sigma = fit_spread_sigma(train.dropna(subset=["spread_line"]))
    from scipy.stats import norm
    test["vegas"] = norm.cdf(test["spread_line"] / sigma)
    home_rate = float(train["home_win"].mean())
    test["home"] = np.where(test["neutral"] > 0, 0.5, home_rate)
    res = {m: {k: r(v) for k, v in scores(test["home_win"], test[m]).items()} for m in [*METHODS, "vegas", "home"]}
    # Bootstrap over games: is "points" really better than "record"?
    rng = np.random.default_rng(0)
    y = test["home_win"].to_numpy()
    b = {m: (test[m].to_numpy() - y) ** 2 for m in [*METHODS, "vegas"]}
    pairs = {"pythVsRecord": ("pyth", "record"), "cleanVsPyth": ("clean", "pyth"), "cleanVsVegas": ("clean", "vegas")}
    boot = {}
    for name, (a, c) in pairs.items():
        d = []
        for _ in range(2000):
            i = rng.integers(0, len(y), len(y))
            d.append(np.mean(b[a][i] - b[c][i]))
        boot[name] = {"diff": r(np.mean(b[a] - b[c]), 5), "lo": r(np.percentile(d, 5), 5), "hi": r(np.percentile(d, 95), 5)}
    out = {"games": int(len(test)), "seasons": [TEST_FROM, current], "methods": res, "boot": boot,
           "fitted": {m: {k: r(v, 3) for k, v in fitted[m].items()} for m in METHODS}, "spreadSigma": r(sigma, 2)}
    print("game test", {m: v["brier"] for m, v in res.items()}, boot, file=sys.stderr)
    return out, fitted


def seasons_table(tg, f, x, value, current):
    out = []
    for s in sorted(tg["season"].unique()):
        t = team_table(tg[tg["season"] == s], f, recovery_rate(f, s), value, x)
        t["season"] = s
        out.append(t.reset_index())
    return pd.concat(out, ignore_index=True)


def persistence(st, current):
    """Does this season's luck carry into next season? Does the luck-free record predict better?"""
    full = st[st["season"] < current].copy()
    full["per17"] = 17 / full["n"]
    nxt = full[["season", "team", "w", "n", "fum_extra", "close_luck"]].copy()
    nxt["season"] -= 1
    m = full.merge(nxt, on=["season", "team"], suffixes=("", "_next"))
    m["w17"], m["next17"] = m["w"] * m["per17"], m["w_next"] * 17 / m["n_next"]
    m["luck17"], m["clean17"] = m["luck"] * m["per17"], m["clean_w"] * m["per17"]
    m["change"] = m["next17"] - m["w17"]
    slope, intercept = np.polyfit(m["luck17"], m["change"], 1)
    corr = {k: r(np.corrcoef(m[k], m["next17"])[0, 1], 3) for k in ("w17", "clean17")}
    # How much of this season's luck shows up next season: regress next-season wins on skill and luck separately.
    X = np.column_stack([np.ones(len(m)), m["clean17"], m["luck17"]])
    coef = np.linalg.lstsq(X, m["next17"], rcond=None)[0]
    lucky = m[m["luck17"] >= 2]
    unlucky = m[m["luck17"] <= -2]
    points = [[int(a.season), a.team, r(a.luck17, 2), r(a.change, 2)] for a in m.itertuples()]
    repeat = {"fumbles": r(np.corrcoef(m["fum_extra"], m["fum_extra_next"])[0, 1], 3),
              "close": r(np.corrcoef(m["close_luck"], m["close_luck_next"])[0, 1], 3)}
    res = {"pairs": int(len(m)), "repeat": repeat, "slope": r(slope, 3), "intercept": r(intercept, 3), "corr": corr,
           "carry": {"skill": r(coef[1], 3), "luck": r(coef[2], 3)},
           "lucky": {"n": int(len(lucky)), "change": r(lucky["change"].mean(), 2), "luck": r(lucky["luck17"].mean(), 2)},
           "unlucky": {"n": int(len(unlucky)), "change": r(unlucky["change"].mean(), 2), "luck": r(unlucky["luck17"].mean(), 2)},
           "points": points}
    print("persistence", {k: v for k, v in res.items() if k != "points"}, file=sys.stderr)
    return res


def spread_by_era(st, current):
    full = st[st["season"] < current]
    eras = []
    for lo, hi in [(1999, 2005), (2006, 2012), (2013, 2019), (2020, current - 1)]:
        e = full[full["season"].between(lo, hi)]
        vals = [true_spread((x["w"] / x["n"]).to_numpy(), float(x["n"].mean())) for _, x in e.groupby("season")]
        var_true = float(np.mean([v[0] for v in vals]))
        n = float(e["n"].mean())
        obs = float(np.mean([np.var(x["w"] / x["n"], ddof=1) for _, x in e.groupby("season")]))
        eras.append({"from": lo, "to": hi, "games": r(n, 1), "obsSd": r(np.sqrt(obs) * 17, 2), "skillSd": r(np.sqrt(var_true) * 17, 2),
                     "luckSd": r(np.sqrt(max(obs - var_true, 0)) * 17, 2), "skillShare": r(var_true / obs, 3),
                     "equalAt": r((0.25 - var_true) / var_true, 1)})
    print("eras", eras, file=sys.stderr)
    return eras


def current_view(g, st, tg, fitted, current):
    t = st[st["season"] == current].set_index("team")
    m = fitted["clean"]
    remaining = g[(g["season"] == current) & ~g["played"]]
    proj = {}
    for team in t.index:
        rest = remaining[(remaining["home_team"] == team) | (remaining["away_team"] == team)]
        exp, exp_rec = 0.0, 0.0
        for gm in rest.itertuples():
            home = gm.home_team == team
            me, them = team, (gm.away_team if home else gm.home_team)
            from luck.model import game_prob, shrunk
            for key, acc in (("clean", "c"), ("record", "r")):
                fm = fitted[key]
                col = "clean" if key == "clean" else None
                mine = t.loc[me, "clean"] if key == "clean" else t.loc[me, "w"] / t.loc[me, "n"]
                theirs = t.loc[them, "clean"] if key == "clean" else t.loc[them, "w"] / t.loc[them, "n"]
                sm, st_ = shrunk(mine, t.loc[me, "n"], fm["k"]), shrunk(theirs, t.loc[them, "n"], fm["k"])
                hs = 0.0 if gm.neutral else fm["h"]
                p = 1 / (1 + np.exp(-(fm["c"] * (np.log(sm / (1 - sm)) - np.log(st_ / (1 - st_))) + (hs if home else -hs))))
                if acc == "c":
                    exp += p
                else:
                    exp_rec += p
        proj[team] = (len(rest), exp, exp_rec)
    rows = []
    for team, x in t.iterrows():
        left, e, er = proj[team]
        rows.append({"team": team, "n": int(x["n"]), "w": r(x["w"], 1), "l": r(x["n"] - x["w"], 1), "pf": int(x["pf"]), "pa": int(x["pa"]),
                     "pythW": r(x["pyth_w"], 2), "cleanW": r(x["clean_w"], 2), "closeW": r(x["close_w"], 1), "closeN": int(x["close_n"]),
                     "fumN": int(x["fum_n"]), "fumExtra": r(x["fum_extra"], 2), "closeLuck": r(x["close_luck"], 2), "fumLuck": r(x["fum_luck"], 2),
                     "luck": r(x["luck"], 2), "left": int(left), "projClean": r(x["w"] + e, 2), "projRecord": r(x["w"] + er, 2)})
    rows.sort(key=lambda z: -z["luck"])
    return rows


def history(st, current):
    full = st[st["season"] < current].copy()
    nxt = full.set_index(["season", "team"])
    out = []
    for a in full.itertuples():
        k = (a.season + 1, a.team)
        nw = nxt.loc[k] if k in nxt.index else None
        out.append({"s": int(a.season), "team": a.team, "n": int(a.n), "w": r(a.w, 1), "cleanW": r(a.clean_w, 2), "closeLuck": r(a.close_luck, 2),
                    "fumLuck": r(a.fum_luck, 2), "luck": r(a.luck, 2), "nextW": r(nw["w"], 1) if nw is not None else None,
                    "nextN": int(nw["n"]) if nw is not None else None})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    today = dt.date.today()
    current = today.year if today.month >= 9 else today.year - 1
    if not a.no_fetch:
        fetch(current)
    g = load_games()
    tg = team_games(g)
    f = load_fumbles()
    current = int(tg["season"].max())
    seasons_full = tg[tg["season"].between(*TRAIN)].groupby(["season", "team"]).agg(n=("win", "size"), w=("win", "sum"), pf=("pf", "sum"), pa=("pa", "sum"))
    x = fit_exponent(seasons_full)
    tr = f[f["season"].between(*TRAIN)]
    value = float(tr.loc[tr["kept"] == 1, "epa_fumbler"].mean() - tr.loc[tr["kept"] == 0, "epa_fumbler"].mean())
    print(f"exponent {x:.3f}, recovery worth {value:.2f} points", file=sys.stderr)
    test, fitted = game_test(g, tg, f, x, value, current)
    st = seasons_table(tg, f, x, value, current)
    out = {
        "generated": today.isoformat(), "season": current, "latestWeek": int(tg[tg["season"] == current]["week"].max()),
        "train": list(TRAIN), "exponent": r(x, 3), "recoveryValue": r(value, 2), "recoveryRate": r(recovery_rate(f, current), 3),
        "fumblesPerTeamGame": r(len(f) * 2 / len(tg), 2),
        "test": test, "persistence": persistence(st, current), "eras": spread_by_era(st, current),
        "current": current_view(g, st, tg, fitted, current), "history": history(st, current), "methods": METHODS,
    }
    path = ROOT / "web" / "data" / "luck.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path} ({path.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
