"""Train the expected points and win probability models, grade them on held-out seasons and export
everything the page needs.

Usage: python3 scripts/build.py [--no-fetch]
Writes web/data/model.json (network weights), web/data/report.json (test results) and
web/data/games-<season>.json (win probability through every game of the test seasons shown on the page).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from epwp.data import CLASSES, FIRST_SEASON, NFLFASTR_PROBS, POINTS, fetch, load, scrimmage  # noqa: E402
from epwp.features import EP_NAMES, WP_NAMES, ep_features, state_frame, wp_features  # noqa: E402

TRAIN_FROM, TRAIN_TO = 1999, 2022
GAME_SEASONS = 2          # how many recent seasons get play-by-play charts on the page
OUT = ROOT / "web" / "data"
warnings.filterwarnings("ignore", category=UserWarning)


def r(x, d=4):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), d)


SEEDS = (0, 1, 2)   # three networks per model; their probabilities are averaged


class Ensemble:
    def __init__(self, sc, nets):
        self.sc, self.nets = sc, nets

    def predict_proba(self, X):
        Z = self.sc.transform(X)
        return np.mean([m.predict_proba(Z) for m in self.nets], axis=0)


def fit_mlp(X, y):
    sc = StandardScaler().fit(X)
    nets = [MLPClassifier((48, 24), alpha=1e-4, batch_size=2048, max_iter=80, early_stopping=True, n_iter_no_change=6,
                          random_state=seed).fit(sc.transform(X), y) for seed in SEEDS]
    return Ensemble(sc, nets)


def export(ens, names, out):
    return {
        "inputs": names, "mean": [r(v, 6) for v in ens.sc.mean_], "scale": [r(v, 6) for v in ens.sc.scale_], "output": out,
        "nets": [[{"W": [[r(v, 6) for v in row] for row in W], "b": [r(v, 6) for v in b]} for W, b in zip(m.coefs_, m.intercepts_)]
                 for m in ens.nets],
    }


def log_loss_multi(P, y):
    return float(-np.mean(np.log(np.clip(P[np.arange(len(y)), y], 1e-9, 1))))


def log_loss_bin(q, w):
    q = np.clip(q, 1e-6, 1 - 1e-6)
    return float(-np.mean(w * np.log(q) + (1 - w) * np.log(1 - q)))


def calibration(q, w, edges=np.linspace(0, 1, 11)):
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (q >= lo) & (q < hi if hi < 1 else q <= hi)
        if m.sum() >= 30:
            out.append({"lo": r(lo, 2), "hi": r(hi, 2), "n": int(m.sum()), "predicted": r(q[m].mean()), "actual": r(w[m].mean())})
    return out


def ep_calibration(ep, pts, edges=np.arange(-3, 7.01, 1.0)):
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (ep >= lo) & (ep < hi)
        if m.sum() >= 200:
            out.append({"lo": r(lo, 1), "hi": r(hi, 1), "n": int(m.sum()), "predicted": r(ep[m].mean(), 3), "actual": r(pts[m].mean(), 3)})
    return out


def elapsed(qtr, gsr, season_type):
    ot_len = np.where(season_type == "REG", 600, 900)
    return np.where(qtr <= 4, 3600 - gsr, 3600 + (qtr - 5) * 900 + (ot_len - gsr))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    a = ap.parse_args()
    today = dt.date.today()
    current = today.year if today.month >= 8 else today.year - 1
    seasons = list(range(TRAIN_FROM, current + 1))
    if not a.no_fetch:
        fetch(seasons, current)

    p = scrimmage(load(seasons))
    s = state_frame(p)
    train = (p["season"] <= TRAIN_TO).to_numpy()
    test = ~train
    y = p["next_score"].to_numpy()
    w = p["won"].to_numpy()

    print(f"fitting EP on {train.sum():,} plays…", file=sys.stderr)
    Xe = ep_features(s)
    m_e = fit_mlp(Xe[train], y[train])
    P = m_e.predict_proba(Xe)
    ep = P @ POINTS
    Xw = wp_features(s, ep)
    tw = train & ~np.isnan(w)
    print(f"fitting WP on {tw.sum():,} plays…", file=sys.stderr)
    m_w = fit_mlp(Xw[tw], w[tw])
    q = m_w.predict_proba(Xw)[:, 1]

    # ---------------------------------------------------------------- grading on held-out seasons
    nf = p[NFLFASTR_PROBS].to_numpy()
    nf = nf / nf.sum(1, keepdims=True)
    te_ep = test & ~np.isnan(nf).any(1)
    nf_wp = p["vegas_wp"].to_numpy()
    te_wp = test & ~np.isnan(w) & ~np.isnan(nf_wp)
    pts = POINTS[y]

    def wp_block(mask):
        return {"plays": int(mask.sum()),
                "ours": {"brier": r(np.mean((q[mask] - w[mask]) ** 2), 5), "logLoss": r(log_loss_bin(q[mask], w[mask]), 4)},
                "nflfastr": {"brier": r(np.mean((nf_wp[mask] - w[mask]) ** 2), 5), "logLoss": r(log_loss_bin(nf_wp[mask], w[mask]), 4)}}

    qtr = p["qtr"].to_numpy()
    close_late = te_wp & (qtr == 4) & (np.abs(s["score_diff"].to_numpy()) <= 8)
    report = {
        "generated": today.isoformat(),
        "train": {"from": TRAIN_FROM, "to": TRAIN_TO, "plays": int(train.sum()), "wpPlays": int(tw.sum())},
        "test": {"from": TRAIN_TO + 1, "to": int(p["season"].max()), "games": int(p.loc[te_wp, "game_id"].nunique())},
        "ep": {
            "plays": int(te_ep.sum()),
            "ours": {"logLoss": r(log_loss_multi(P[te_ep], y[te_ep]), 4), "mae": r(np.mean(np.abs(ep[te_ep] - pts[te_ep])), 3)},
            "nflfastr": {"logLoss": r(log_loss_multi(nf[te_ep], y[te_ep]), 4), "mae": r(np.mean(np.abs(p["ep"].to_numpy()[te_ep] - pts[te_ep])), 3)},
            "calibration": {"ours": ep_calibration(ep[te_ep], pts[te_ep]), "nflfastr": ep_calibration(p["ep"].to_numpy()[te_ep], pts[te_ep])},
            "classShare": {c: r(np.mean(y[te_ep] == i), 4) for i, c in enumerate(CLASSES)},
        },
        "wp": {
            "overall": wp_block(te_wp),
            "byQuarter": {str(k): wp_block(te_wp & (qtr == k)) for k in (1, 2, 3, 4)},
            "overtime": wp_block(te_wp & (qtr >= 5)),
            "closeLate": wp_block(close_late),
            "calibration": {"ours": calibration(q[te_wp], w[te_wp]), "nflfastr": calibration(nf_wp[te_wp], w[te_wp])},
        },
    }
    o = report["wp"]["overall"]
    print("WP", o, file=sys.stderr)
    print("EP", report["ep"]["ours"], report["ep"]["nflfastr"], file=sys.stderr)

    OUT.mkdir(parents=True, exist_ok=True)
    model = {"classes": CLASSES, "points": POINTS.tolist(), "train": report["train"],
             "ep": export(m_e, EP_NAMES, "softmax"), "wp": export(m_w, WP_NAMES, "logistic")}
    (OUT / "model.json").write_text(json.dumps(model, separators=(",", ":")))

    # ---------------------------------------------------------------- per-game charts
    p["q"], p["ep_ours"] = q, ep
    home_off = p["posteam"].eq(p["home_team"]).to_numpy()
    p["home_wp"] = np.where(home_off, q, 1 - q)
    p["t"] = elapsed(p["qtr"].to_numpy(), p["game_seconds_remaining"].to_numpy(), p["season_type"].to_numpy())
    index = []
    for season in range(int(p["season"].max()) - GAME_SEASONS + 1, int(p["season"].max()) + 1):
        games = []
        sp = p[p["season"] == season]
        for gid, g in sp.groupby("game_id", sort=False):
            g = g.sort_values("t", kind="stable")
            hw = g["home_wp"].to_numpy()
            final = g["result"].iloc[0]
            done = not pd.isna(final)
            end = None if not done else (1.0 if final > 0 else 0.0 if final < 0 else 0.5)
            nxt = np.append(hw[1:], end if done else hw[-1])
            swing = nxt - hw
            top = np.argsort(-np.abs(swing))[:5]
            games.append({
                "id": gid, "week": int(g["week"].iloc[0]), "type": g["season_type"].iloc[0], "date": g["game_date"].iloc[0],
                "home": g["home_team"].iloc[0], "away": g["away_team"].iloc[0],
                "homeScore": int(g["home_score"].iloc[0]), "awayScore": int(g["away_score"].iloc[0]), "final": done,
                "spread": r(g["spread_line"].iloc[0], 1),
                "t": g["t"].astype(int).tolist(),
                "wp": [int(round(v * 1000)) for v in hw],
                "nf": [None if np.isnan(v) else int(round(v * 1000)) for v in g["vegas_home_wp"].to_numpy()],
                "qtr": g["qtr"].astype(int).tolist(), "clock": g["time"].fillna("").tolist(),
                "down": g["down"].astype(int).tolist(), "togo": g["ydstogo"].astype(int).tolist(),
                "yl": g["yardline_100"].astype(int).tolist(), "off": [1 if v else 0 for v in (g["posteam"] == g["home_team"])],
                "hs": g["total_home_score"].astype(int).tolist(), "as": g["total_away_score"].astype(int).tolist(),
                "swings": [{"i": int(i), "wpa": r(swing[i], 3), "desc": g["desc"].iloc[i]} for i in sorted(top, key=lambda i: -abs(swing[i]))],
            })
        games.sort(key=lambda x: (x["week"], x["date"], x["id"]))
        (OUT / f"games-{season}.json").write_text(json.dumps(games, separators=(",", ":")))
        index.append(season)
        print(f"games-{season}.json: {len(games)} games", file=sys.stderr)
    report["gameSeasons"] = index
    (OUT / "report.json").write_text(json.dumps(report, separators=(",", ":")))

    # ---------------------------------------------------------------- parity fixture for the JS tests
    rng = np.random.default_rng(0)
    pick = rng.choice(np.where(test)[0], 300, replace=False)
    fx = [{"state": {k: float(v) for k, v in s.iloc[i].items()}, "ep": float(ep[i]), "wp": float(q[i]),
           "probs": [float(v) for v in P[i]]} for i in pick]
    (ROOT / "tests" / "fixture.json").write_text(json.dumps(fx))


if __name__ == "__main__":
    main()
