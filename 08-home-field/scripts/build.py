"""Measure NFL home-field advantage over time, by team and by circumstance, and write the site data.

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

from hfa.data import fetch, load_games  # noqa: E402
from hfa.model import fit  # noqa: E402

FACTORS = {
    "west_early": "West-coast visitor, early Eastern kickoff",
    "tz_shift": "Each time zone the visitor travels east",
    "travel": "Each 1,000 miles the visitor travels",
    "rest_edge": "Each extra day of rest for the home team",
    "div": "Division game",
    "night": "Night game",
    "dome": "Dome or closed roof",
    "denver": "At Denver (altitude)",
}
SPAN = (2006, 2025)
HALVES = ((2006, 2015), (2016, 2025))
ERAS = [(1999, 2009, "1999–2009"), (2010, 2019, "2010–2019"), (2020, 2020, "2020, mostly empty stadiums"), (2021, None, "2021 on")]


def r(x, n=2):
    if x is None:
        return None
    x = float(x)
    return None if np.isnan(x) else round(x, n)


def with_market(g):
    return g.dropna(subset=["spread_line"])


def scaled(g):
    g = g.copy()
    g["travel"] = g["travel"] / 1000
    return g


def by_season(g):
    out = []
    for s, d in g.groupby("season"):
        a, b = fit(d), fit(with_market(d), "spread_line")
        out.append({"season": int(s), "games": int(len(d)), "home": r(a["home"]), "se": r(a["home_se"]), "market": r(b["home"]),
                    "raw": r(d.loc[~d["neutral"], "margin"].mean())})
    return out


def eras(g, current):
    out = []
    for lo, hi, label in ERAS:
        d = g[g["season"].between(lo, hi or current)]
        a, b = fit(d), fit(with_market(d), "spread_line")
        out.append({"label": label, "from": lo, "to": hi or current, "games": int(len(d)), "home": r(a["home"]), "se": r(a["home_se"]), "market": r(b["home"])})
    return out


def factors(g):
    d = scaled(g[g["season"].between(*SPAN)])
    F = list(FACTORS)
    full = fit(d, extra=F)
    halves = [fit(d[d["season"].between(*h)], extra=F) for h in HALVES]
    market = fit(with_market(d), "spread_line", extra=F)
    # Does the market already price each factor? Regress what happened beyond the spread on the factors.
    def beyond(m):
        X = np.column_stack([np.ones(len(m)), m[F].fillna(0).to_numpy()])
        y = (m["margin"] - m["spread_line"]).to_numpy()
        beta, *_ = np.linalg.lstsq(X, y, rcond=None)
        res = y - X @ beta
        cov = (res @ res / (len(y) - X.shape[1])) * np.linalg.inv(X.T @ X)
        return beta, np.sqrt(np.diag(cov))
    m = with_market(d)
    beta, se = beyond(m)
    b1, s1 = beyond(m[m["season"].between(*HALVES[0])])
    b2, s2 = beyond(m[m["season"].between(*HALVES[1])])
    counts = {c: int((d[c].fillna(0) != 0).sum()) for c in F}
    rows = []
    for j, c in enumerate(F):
        est, s = full["factors"][c]
        rows.append({"key": c, "label": FACTORS[c], "games": counts[c], "est": r(est), "se": r(s),
                     "first": r(halves[0]["factors"][c][0]), "firstSe": r(halves[0]["factors"][c][1]),
                     "second": r(halves[1]["factors"][c][0]), "secondSe": r(halves[1]["factors"][c][1]),
                     "market": r(market["factors"][c][0]), "beyond": r(beta[j + 1]), "beyondSe": r(se[j + 1]),
                     "beyondFirst": r(b1[j + 1]), "beyondFirstSe": r(s1[j + 1]), "beyondSecond": r(b2[j + 1]), "beyondSecondSe": r(s2[j + 1])})
    print("factors", [(x["key"], x["est"], x["se"], x["first"], x["second"], x["market"], x["beyond"], x["beyondFirst"], x["beyondSecond"], x["beyondSecondSe"]) for x in rows], file=sys.stderr)
    return {"span": list(SPAN), "halves": [list(h) for h in HALVES], "home": r(full["home"]), "rows": rows}


def forecast_test(g):
    """Train a factor adjustment to the spread on 2006-2015 and see whether it helps on 2016 onward."""
    d = scaled(with_market(g))
    F = list(FACTORS)
    tr, te = d[d["season"].between(*HALVES[0])], d[d["season"] >= HALVES[1][0]]
    X = lambda x: np.column_stack([np.ones(len(x)), x[F].fillna(0).to_numpy()])
    beta, *_ = np.linalg.lstsq(X(tr), (tr["margin"] - tr["spread_line"]).to_numpy(), rcond=None)
    adj = te["spread_line"].to_numpy() + X(te) @ beta
    flat = te["spread_line"].to_numpy()
    y = te["margin"].to_numpy()
    out = {"games": int(len(te)), "from": HALVES[1][0], "to": int(te["season"].max()),
           "spread": {"mae": r(np.mean(np.abs(y - flat)), 3), "rmse": r(np.sqrt(np.mean((y - flat) ** 2)), 3)},
           "adjusted": {"mae": r(np.mean(np.abs(y - adj)), 3), "rmse": r(np.sqrt(np.mean((y - adj) ** 2)), 3)}}
    # Single factor version: only the early-kickoff effect.
    j = F.index("west_early") + 1
    bw = np.linalg.lstsq(X(tr)[:, [0, j]], (tr["margin"] - tr["spread_line"]).to_numpy(), rcond=None)[0]
    adj1 = flat + X(te)[:, [0, j]] @ bw
    out["westOnly"] = {"mae": r(np.mean(np.abs(y - adj1)), 3), "rmse": r(np.sqrt(np.mean((y - adj1) ** 2)), 3), "coef": r(bw[1])}
    print("forecast", out, file=sys.stderr)
    return out


def teams(g):
    """Team-specific home edges: are they real? Check odd against even seasons, then shrink."""
    d = g[g["season"].between(*SPAN)]
    tiny = 0.5
    odd = fit(d[d["season"] % 2 == 1], team_home=tiny)["team_home"]
    even = fit(d[d["season"] % 2 == 0], team_home=tiny)["team_home"]
    both = odd.join(even, lsuffix="_odd", rsuffix="_even").dropna()
    split_r = float(np.corrcoef(both["edge_odd"], both["edge_even"])[0, 1])
    full = fit(d, team_home=tiny)
    raw = full["team_home"]
    # Empirical Bayes: true spread of team edges = observed spread - sampling noise.
    var_obs = float(raw["edge"].var())
    noise = float((raw["se"] ** 2).mean())
    var_true = max(var_obs - noise, 0.0)
    w = var_true / (var_true + raw["se"] ** 2)
    shrunk = w * raw["edge"]
    sd = np.sqrt(w) * raw["se"]
    market = fit(with_market(d), "spread_line", team_home=tiny)["team_home"]
    mo = fit(with_market(d[d["season"] % 2 == 1]), "spread_line", team_home=tiny)["team_home"]
    me = fit(with_market(d[d["season"] % 2 == 0]), "spread_line", team_home=tiny)["team_home"]
    mb = mo.join(me, lsuffix="_odd", rsuffix="_even").dropna()
    market_split = float(np.corrcoef(mb["edge_odd"], mb["edge_even"])[0, 1])
    rows = [{"team": t, "raw": r(full["home"] + raw.loc[t, "edge"]), "rawSe": r(raw.loc[t, "se"]), "shrunk": r(full["home"] + shrunk[t]),
             "sd": r(sd[t]), "market": r(market.loc[t, "edge"] + fit(with_market(d), "spread_line")["home"]) if t in market.index else None}
            for t in raw.index]
    rows.sort(key=lambda x: -x["raw"])
    out = {"span": list(SPAN), "splitCorr": r(split_r, 3), "marketSplitCorr": r(market_split, 3), "trueSd": r(np.sqrt(var_true)), "noiseSd": r(np.sqrt(noise)), "common": r(full["home"]), "rows": rows}
    print("teams", {k: v for k, v in out.items() if k != "rows"}, file=sys.stderr)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    if not a.no_fetch:
        fetch()
    g = load_games()
    current = int(g["season"].max())
    neutral = g[g["neutral"]]
    nf = fit(g[g["season"] >= 2006], extra=[])
    out = {
        "generated": dt.date.today().isoformat(), "season": current,
        "latestWeek": int(g[(g["season"] == current) & ~g["playoff"]]["week"].max()),
        "seasons": by_season(g), "eras": eras(g, current), "factors": factors(g), "forecast": forecast_test(g), "teams": teams(g),
        "neutralGames": int(len(neutral)), "sigma": r(nf["sigma"], 1),
    }
    path = ROOT / "web" / "data" / "hfa.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path} ({path.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
