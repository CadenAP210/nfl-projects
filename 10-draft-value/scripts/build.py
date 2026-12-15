"""Compare what NFL draft picks produce on the field with what teams pay for them in trades.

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

from draft.data import fetch, load_pick_trades, load_picks  # noqa: E402
from draft.model import curve, fit_field, fit_market, side_value, trade_sides  # noqa: E402

FIELD = (2002, 2016)   # draft classes with careers mostly played out
BOOT = 300
MARKS = [1, 5, 10, 16, 32, 48, 64, 96, 100, 128, 160, 192, 224, 256]


def r(x, n=3):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), n)


def boot_field(x, col, rng):
    classes = x["season"].unique()
    out = []
    for _ in range(BOOT):
        pick = rng.choice(classes, len(classes))
        s = pd.concat([x[x["season"] == c] for c in pick])
        out.append(fit_field(s["pick"].to_numpy(), s[col].to_numpy())[:2])
    return np.array(out)


def boot_market(sides, rng):
    out = []
    for _ in range(BOOT // 3):
        idx = rng.integers(0, len(sides), len(sides))
        out.append(fit_market([sides[i] for i in idx]))
    return np.array(out)


def band(params, picks):
    vals = np.array([curve(picks, a, b) for a, b in params[:, :2]])
    return np.percentile(vals, 2.5, axis=0), np.percentile(vals, 97.5, axis=0)


def realized(t, picks):
    """Draft-day pick swaps in drafts whose careers are mostly done: did the team trading down get more?"""
    av = picks.set_index(["season", "pick"])["dr_av"]
    rows = []
    same = t.groupby("trade_id")["draft_day"].transform("all")  # every pick in the trade is in that day's draft
    for tid, g in t[same & t["season"].between(*FIELD)].groupby("trade_id"):
        teams = g["gave"].unique()
        # The team trading up is the one that received the earliest pick.
        earliest = g.loc[g["pick_number"].idxmin()]
        up = earliest["received"]
        down = [tm for tm in teams if tm != up][0]
        got_up = g[g["received"] == up]
        got_down = g[g["received"] == down]
        val = lambda rows_: float(sum(av.get((int(s), int(p)), 0.0) for s, p in zip(rows_["pick_season"], rows_["pick_number"])))
        rows.append({"trade_id": int(tid), "season": int(g["season"].iloc[0]), "up": up, "down": down,
                     "upPicks": sorted(got_up["pick_number"].tolist()), "downPicks": sorted(got_down["pick_number"].tolist()),
                     "upAv": val(got_up), "downAv": val(got_down)})
    return pd.DataFrame(rows)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    if not a.no_fetch:
        fetch()
    rng = np.random.default_rng(7)
    picks = load_picks()
    trades = load_pick_trades()
    x = picks[picks["season"].between(*FIELD) & (picks["pick"] <= 256)]

    fa, fb, fs = fit_field(x["pick"].to_numpy(), x["dr_av"].to_numpy())
    wa, wb, ws = fit_field(x["pick"].to_numpy(), x["w_av"].to_numpy())
    sides = trade_sides(trades)
    ma, mb, md = fit_market(sides)
    print("field", fa, fb, fs, "career", wa, wb, "market", ma, mb, md, file=sys.stderr)
    fboot = boot_field(x, "dr_av", rng)
    mboot = boot_market(sides, rng)
    grid = np.arange(1, 257)
    flo, fhi = band(fboot, grid)
    mlo, mhi = band(mboot, grid)

    # How well the market curve explains trades.
    ratios = np.array([side_value(pa, ya, ma, mb, md) / side_value(pb, yb, ma, mb, md) for pa, ya, pb, yb in sides])
    lr = np.abs(np.log(ratios))
    fit_q = {"within10": r(np.mean(lr < np.log(1.1))), "within25": r(np.mean(lr < np.log(1.25))), "trades": len(sides)}

    # Has the market changed? Fit each half.
    tid_season = trades.groupby("trade_id")["season"].first()
    order = list(trades.groupby("trade_id").groups.keys())
    seasons_of = np.array([tid_season[t] for t in order])
    halves = []
    for lo, hi in ((2002, 2013), (2014, int(trades["season"].max()))):
        sub = [s for s, ss in zip(sides, seasons_of) if lo <= ss <= hi]
        ha, hb, hd = fit_market(sub)
        halves.append({"from": lo, "to": hi, "trades": len(sub), "p32": r(curve(32, ha, hb), 1), "p64": r(curve(64, ha, hb), 1), "p100": r(curve(100, ha, hb), 1), "discount": r(hd)})
    print("halves", halves, file=sys.stderr)

    # Discount uncertainty.
    d_lo, d_hi = np.percentile(mboot[:, 2], [2.5, 97.5])

    # Realized draft-day trades.
    rz = realized(trades, picks)
    diff = rz["downAv"] - rz["upAv"]
    bs = [diff.sample(len(diff), replace=True, random_state=i).mean() for i in range(2000)]
    # What each curve expected for these trades: value ratio of down side over up side.
    exp_field = np.mean([np.log(sum(curve(p, fa, fb) for p in d_) / sum(curve(p, fa, fb) for p in u_)) for d_, u_ in zip(rz["downPicks"], rz["upPicks"])])
    exp_mkt = np.mean([np.log(sum(curve(p, ma, mb) for p in d_) / sum(curve(p, ma, mb) for p in u_)) for d_, u_ in zip(rz["downPicks"], rz["upPicks"])])
    real = {"trades": int(len(rz)), "downWon": r(np.mean(diff > 0)), "tie": r(np.mean(diff == 0)), "meanDiff": r(diff.mean(), 1),
            "lo": r(np.percentile(bs, 2.5), 1), "hi": r(np.percentile(bs, 97.5), 1), "downAv": r(rz["downAv"].mean(), 1), "upAv": r(rz["upAv"].mean(), 1),
            "expFieldRatio": r(np.exp(exp_field)), "expMarketRatio": r(np.exp(exp_mkt)), "realRatio": r(rz["downAv"].sum() / rz["upAv"].sum())}
    print("realized", real, file=sys.stderr)
    examples = rz.assign(diff=diff).sort_values("diff")
    names = picks.set_index(["season", "pick"])["pfr_player_name"]
    def ex(row):
        nm = lambda ps: [{"pick": int(p), "name": names.get((row.season, int(p)), "")} for p in ps]
        return {"season": row.season, "up": row.up, "down": row.down, "upPicks": nm(row.upPicks), "downPicks": nm(row.downPicks), "upAv": r(row.upAv, 0), "downAv": r(row.downAv, 0)}

    # Outcomes by round, same classes.
    rounds = []
    for rd, g in x.groupby("round"):
        if rd > 7:
            continue
        rounds.append({"round": int(rd), "picks": int(len(g)), "neverPlayed": r((g["games"].fillna(0) == 0).mean()), "starter": r(g["starter"].mean()),
                       "probowl": r(g["probowl"].mean()), "allpro": r((g["allpro"].fillna(0) > 0).mean()), "drAv": r(g["dr_av"].mean(), 1), "medianAv": r(g["dr_av"].median(), 1)})

    # Raw averages by slot for the chart, smoothed over 5 neighbouring picks and scaled like the field curve.
    by_pick = x.groupby("pick")["dr_av"].mean().reindex(grid)
    smooth = by_pick.rolling(5, center=True, min_periods=1).mean()
    raw = [r(100 * v / fs, 1) for v in smooth]

    out = {
        "generated": dt.date.today().isoformat(), "fieldClasses": list(FIELD), "players": int(len(x)),
        "field": {"a": fa, "b": fb, "pick1Av": r(fs, 1), "lo": [r(v, 2) for v in flo], "hi": [r(v, 2) for v in fhi], "raw": raw},
        "career": {"a": wa, "b": wb, "pick1Av": r(ws, 1)},
        "market": {"a": ma, "b": mb, "discount": r(md), "discountLo": r(d_lo), "discountHi": r(d_hi), "lo": [r(v, 2) for v in mlo], "hi": [r(v, 2) for v in mhi],
                   "fit": fit_q, "from": int(trades["season"].min()), "to": int(trades["season"].max())},
        "halves": halves, "realized": real, "examples": {"bestDown": [ex(rw) for rw in examples.tail(3).iloc[::-1].itertuples()], "bestUp": [ex(rw) for rw in examples.head(3).itertuples()]},
        "rounds": rounds,
        "marks": [{"pick": p, "field": r(curve(p, fa, fb), 1), "market": r(curve(p, ma, mb), 1)} for p in MARKS],
    }
    path = ROOT / "web" / "data" / "draft.json"
    path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {path} ({path.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
