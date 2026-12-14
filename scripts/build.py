"""Tune the quarterback model on 2006-2016, test it on 2017 onward, and write the site's data.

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

from qbrank.data import fetch, load_dropbacks  # noqa: E402
from qbrank.evaluate import fit_rating_map, halves, score  # noqa: E402
from qbrank.model import Params, Ratings, solve  # noqa: E402

TRAIN = range(2006, 2017)
TEST_FROM = 2017
MIN_LIST = 100          # dropbacks for a quarterback-season to be listed
GRID = dict(rho=[0.5, 0.65, 0.8, 0.9], omega=[0.03, 0.05, 0.06, 0.07, 0.09], vet_mean=[-0.03, 0.0, 0.03, 0.06],
            new_mean=[-0.08, -0.04, 0.0, 0.03], new_sd=[0.09, 0.12, 0.15, 0.2], def_sd=[0.02, 0.04, 0.06, 0.08])
SHRINK_SD = [0.06, 0.08, 0.1, 0.12, 0.15]


def r(x, n=4):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), n)


def tune(d):
    best = Params()
    cur = score(halves(d, best, TRAIN))["excess"]
    for _ in range(3):
        moved = False
        for k, vals in GRID.items():
            for v in vals:
                p = Params(**{**best.as_dict(), k: v})
                e = score(halves(d, p, TRAIN))["excess"]
                if e < cur - 1e-7:
                    cur, best, moved = e, p, True
        if not moved:
            break
    shrink = min(SHRINK_SD, key=lambda sd: score(halves(d, Params(opponents=False, history=False, new_mean=0, new_sd=sd), TRAIN))["excess"])
    print(f"tuned {best} train excess {cur:.5f}; shrink-only sd {shrink}", file=sys.stderr)
    return best, shrink


def summary(h, col, extra=None):
    s = score(h, col)
    out = {"n": s["n"], "excess": r(s["excess"], 6), "miss": r(np.sqrt(max(s["excess"], 0)), 4)}
    if "coverage80" in s:
        out["coverage80"] = r(s["coverage80"], 3)
    return out


def test(d, p, shrink_sd, current):
    seasons = range(TEST_FROM, current + 1)
    train_rows = halves(d, p, TRAIN)
    a, b = fit_rating_map(train_rows)
    h = halves(d, p, seasons)
    hs = halves(d, Params(opponents=False, history=False, new_mean=0, new_sd=shrink_sd), seasons)
    h["shrink"] = hs.set_index(["season", "qb"])["pred"].reindex(pd.MultiIndex.from_frame(h[["season", "qb"]])).to_numpy()
    h["passer"] = h["league"] + a + b * h["rating"]
    h["avg"] = h["league"]
    methods = {"model": "pred", "shrink": "shrink", "raw": "raw", "passer": "passer", "league": "avg"}
    res = {k: summary(h, c) for k, c in methods.items()}
    # Where it matters: split by first-half sample size.
    buckets = []
    for lo, hi in [(20, 150), (150, 250), (250, 400)]:
        sub = h[(h["n1"] >= lo) & (h["n1"] < hi)]
        buckets.append({"lo": lo, "hi": hi, **{k: summary(sub, c)["miss"] for k, c in methods.items()}, "n": int(len(sub))})
    res["bySample"] = buckets
    # Is the gap to plain shrinkage real? Resample quarterback-seasons.
    rng = np.random.default_rng(0)
    w = h["n2"].to_numpy(float)
    e_m = (h["pred"] - h["target"]).to_numpy() ** 2
    e_s = (h["shrink"] - h["target"]).to_numpy() ** 2
    e_p = (h["passer"] - h["target"]).to_numpy() ** 2
    diffs_s, diffs_p = [], []
    for _ in range(2000):
        i = rng.integers(0, len(h), len(h))
        diffs_s.append(np.sum(w[i] * (e_m[i] - e_s[i])) / w[i].sum())
        diffs_p.append(np.sum(w[i] * (e_m[i] - e_p[i])) / w[i].sum())
    res["vsShrink"] = {"diff": r(np.mean(e_m * w) / w.mean() - np.mean(e_s * w) / w.mean(), 6),
                       "lo": r(np.percentile(diffs_s, 5), 6), "hi": r(np.percentile(diffs_s, 95), 6)}
    res["vsPasser"] = {"lo": r(np.percentile(diffs_p, 5), 6), "hi": r(np.percentile(diffs_p, 95), 6)}
    res["passerMap"] = {"a": r(a, 5), "b": r(b, 6)}
    res["seasons"] = [TEST_FROM, current]
    # Scatter for the page: first half raw vs model vs what happened.
    res["points"] = [{"s": int(x.season), "name": x.name, "n1": x.n1, "n2": x.n2, "raw": r(x.raw - x.league), "pred": r(x.pred - x.league),
                      "out": r(x.target - x.league)} for x in h.itertuples()]
    print("test", {k: v for k, v in res.items() if k in methods}, file=sys.stderr)
    return res


def team_of(d):
    return d.groupby("qb")["team"].agg(lambda s: s.value_counts().index[0])


def final(d, p, current):
    R = Ratings(d, p).run()
    seasons = {}
    for s, fit in R.fits.items():
        ds = d[d["season"] == s]
        names = ds.groupby("qb")["name"].agg(lambda x: x.mode().iat[0])
        teams = team_of(ds)
        q = fit.qb[fit.qb["n"] >= (40 if s == current else MIN_LIST)].copy()
        q = q.sort_values("mean", ascending=False)
        seasons[str(s)] = [{"id": i, "name": names[i], "team": teams[i], "n": int(x["n"]), "raw": r(x["raw"]), "mean": r(x["mean"]),
                            "sd": r(np.sqrt(x["var"])), "prior": r(x["prior_mean"]), "priorSd": r(np.sqrt(x["prior_var"]))}
                           for i, x in q.iterrows()]
    # Week by week through the current season.
    cur = d[d["season"] == current]
    weeks = sorted(cur["week"].unique())
    listed = {x["id"] for x in seasons[str(current)]}
    weekly = {i: [] for i in listed}
    pm, pv = R.priors[current]
    for w in weeks:
        part = cur[cur["week"] <= w]
        fit = solve(part, pm.reindex(part["qb"].unique()), pv.reindex(part["qb"].unique()), p)
        for i in listed:
            if i in fit.qb.index:
                x = fit.qb.loc[i]
                weekly[i].append([int(w), int(x["n"]), r(x["raw"]), r(x["mean"]), r(np.sqrt(x["var"]))])
    defence = R.fits[current].defence.sort_values()
    return seasons, weekly, {k: r(v) for k, v in defence.items()}, R.fits[current]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    today = dt.date.today()
    current = today.year if today.month >= 9 else today.year - 1
    if not a.no_fetch:
        fetch(current)
    d = load_dropbacks()
    current = int(d["season"].max())
    p, shrink_sd = tune(d)
    res = test(d, p, shrink_sd, current)
    seasons, weekly, defence, fit = final(d, p, current)
    latest = int(d[d["season"] == current]["week"].max())
    out = {
        "generated": today.isoformat(), "season": current, "latestWeek": latest, "params": p.as_dict(), "shrinkSd": shrink_sd,
        "sigma2": r(fit.sigma2), "train": [TRAIN.start, TRAIN.stop - 1], "minList": MIN_LIST,
        "dropbacksPerGame": r(d[~d["post"]].groupby(["game_id", "team"]).size().mean(), 1),
        "test": res, "seasons": seasons, "weekly": weekly, "defence": defence,
    }
    path = ROOT / "web" / "data" / "qb.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path} ({path.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
