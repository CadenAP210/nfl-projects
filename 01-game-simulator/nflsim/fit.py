"""Fit every model the simulator needs, using only plays before a cutoff week.

The result is a plain dict (JSON-ready) read by web/engine.js. Team strength enters as offence and
defence one-hot columns in regularised regressions, weighted so recent weeks count most.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression, Ridge

from .adjust import fit_qbs
from .features import (
    CALL_FEATURES, FOURTH_CLASSES, FOURTH_FEATURES, PASS_CLASSES, PASS_FEATURES, global_week, situation,
)

TEAM_ALIASES = {"OAK": "LV", "SD": "LAC", "STL": "LA"}
HALF_LIFE = 12.0         # weeks for team-strength recency weighting
# Regularisation strengths for the team effects (tuned on 2021-2022, before the backtest window).
REG = {"call_C": 0.15, "pass_C": 0.09, "yards_alpha": 250.0}
PLAYER_HALF_LIFE = 4.0   # usage shares follow the depth chart much faster
SIT_SCALE = 10.0         # situation columns are scaled up so the L2 penalty barely touches them
Q = np.linspace(0, 1, 101)
RNG = np.random.default_rng(7)


def normalise_teams(p: pd.DataFrame, cols=("posteam", "defteam", "home_team", "away_team", "penalty_team", "td_team")):
    for c in cols:
        if c in p:
            p[c] = p[c].replace(TEAM_ALIASES)
    return p


def _weights(gw: np.ndarray, cutoff_gw: int, half_life: float) -> np.ndarray:
    return 0.5 ** ((cutoff_gw - gw) / half_life)


def _design(df, feats, teams, home):
    """[situation * SIT_SCALE | offence one-hot | defence one-hot]."""
    sit = situation(df, home)[feats].to_numpy() * SIT_SCALE
    idx = {t: i for i, t in enumerate(teams)}
    n, k = len(df), len(teams)
    off = np.zeros((n, k))
    dfn = np.zeros((n, k))
    off[np.arange(n), df["posteam"].map(idx).to_numpy()] = 1
    dfn[np.arange(n), df["defteam"].map(idx).to_numpy()] = 1
    return np.hstack([sit, off, dfn])


def _split(coef, nfeat, k):
    """Undo SIT_SCALE and split coefficients into (situation, offence, defence)."""
    coef = np.atleast_2d(coef)
    sit = coef[:, :nfeat] * SIT_SCALE
    off = coef[:, nfeat:nfeat + k]
    dfn = coef[:, nfeat + k:nfeat + 2 * k]
    # Centre team effects so the intercept carries the league average.
    off_c = off - off.mean(axis=1, keepdims=True)
    dfn_c = dfn - dfn.mean(axis=1, keepdims=True)
    shift = off.mean(axis=1) + dfn.mean(axis=1)
    return sit, off_c, dfn_c, shift


def _quantiles(x) -> list[float]:
    x = np.asarray(x, dtype=float)
    return [round(float(v), 2) for v in np.quantile(x, Q)]


def _sample_rows(df: pd.DataFrame, cols, n=400):
    if len(df) > n:
        df = df.sample(n, random_state=7)
    return df[cols].round(1).to_numpy().tolist()


def fit_call_model(sc, teams, w, cutoff_gw):
    d = sc[sc["down"] <= 3]
    wd = w[d.index]
    X = _design(d, CALL_FEATURES, teams, d["is_home"].to_numpy())
    y = d["dropback"].to_numpy().astype(int)
    m = LogisticRegression(C=REG["call_C"], max_iter=2000)
    m.fit(X, y, sample_weight=wd)
    sit, off, dfn, shift = _split(m.coef_, len(CALL_FEATURES), len(teams))
    return {
        "features": CALL_FEATURES,
        "coef": sit[0].round(5).tolist(),
        "intercept": round(float(m.intercept_[0] + shift[0]), 5),
        "off": dict(zip(teams, off[0].round(4).tolist())),
        "def": dict(zip(teams, dfn[0].round(4).tolist())),
    }


def fit_pass_model(sc, teams, w):
    d = sc[sc["dropback"] & (sc["pass_class"] != "")]
    X = _design(d, PASS_FEATURES, teams, d["is_home"].to_numpy())
    y = d["pass_class"].map({c: i for i, c in enumerate(PASS_CLASSES)}).to_numpy()
    m = LogisticRegression(C=REG["pass_C"], max_iter=3000)
    m.fit(X, y, sample_weight=w[d.index])
    sit, off, dfn, shift = _split(m.coef_, len(PASS_FEATURES), len(teams))
    return {
        "classes": PASS_CLASSES,
        "features": PASS_FEATURES,
        "coef": sit.round(5).tolist(),
        "intercept": (m.intercept_ + shift).round(5).tolist(),
        "off": {t: off[:, i].round(4).tolist() for i, t in enumerate(teams)},
        "def": {t: dfn[:, i].round(4).tolist() for i, t in enumerate(teams)},
    }


def fit_yard_shift(d, teams, w, alpha=None):
    """Additive team effects on yards per play (offence, defence), from a ridge regression."""
    X = _design(d, ["home"], teams, d["is_home"].to_numpy())
    y = d["yards_gained"].clip(-15, 60).to_numpy(dtype=float)
    m = Ridge(alpha=REG["yards_alpha"] if alpha is None else alpha)
    m.fit(X, y, sample_weight=w[d.index])
    sit, off, dfn, _ = _split(m.coef_, 1, len(teams))
    return {
        "mean": round(float(np.average(y, weights=w[d.index])), 3),
        "home": round(float(sit[0, 0]), 3),
        "off": dict(zip(teams, off[0].round(3).tolist())),
        "def": dict(zip(teams, dfn[0].round(3).tolist())),
    }


def fit_fourth_model(p, w):
    d = p[(p["down"] == 4) & p["play_type"].isin(["pass", "run", "punt", "field_goal"])
          & (p["two_point_attempt"].fillna(0) == 0) & (p["qb_kneel"].fillna(0) == 0)]
    lab = np.where(d["play_type"] == "punt", 1, np.where(d["play_type"] == "field_goal", 2, 0))
    X = situation(d, d["is_home"].to_numpy())[FOURTH_FEATURES].to_numpy()
    # Distance-to-go and field position drive almost everything; these interactions matter.
    m = LogisticRegression(C=10.0, max_iter=3000)
    m.fit(X, lab, sample_weight=w[d.index])
    return {
        "classes": FOURTH_CLASSES,
        "features": FOURTH_FEATURES,
        "coef": m.coef_.round(5).tolist(),
        "intercept": m.intercept_.round(5).tolist(),
    }


def fit_kicking(p, cutoff_gw):
    recent = p[p["gw"] > cutoff_gw - 3 * 30]
    fg = recent[recent["field_goal_attempt"].fillna(0) == 1].dropna(subset=["kick_distance"])
    made = (fg["field_goal_result"] == "made").astype(int).to_numpy()
    m = LogisticRegression(C=100.0, max_iter=1000)
    m.fit(fg[["kick_distance"]].to_numpy(dtype=float), made)
    xp = recent[recent["play_type"] == "extra_point"]
    two = recent[recent["two_point_attempt"].fillna(0) == 1]
    return {
        "fg": {"a": round(float(m.intercept_[0]), 4), "b": round(float(m.coef_[0, 0]), 5)},
        "xp": round(float((xp["extra_point_result"] == "good").mean()), 4),
        "two": round(float((two["two_point_conv_result"] == "success").mean()), 4),
    }


def _next_scrimmage(p: pd.DataFrame, rows: pd.DataFrame) -> pd.DataFrame:
    """For each row (a kick), the next play of the same game that starts a possession."""
    nxt = p[p["play_type"].isin(["pass", "run", "punt", "field_goal", "extra_point", "qb_kneel", "qb_spike"])]
    nxt = nxt[["game_id", "play_id", "posteam", "yardline_100", "play_type"]].sort_values("play_id")
    rows = rows.sort_values("play_id")
    merged = pd.merge_asof(
        rows[["game_id", "play_id", "posteam", "yardline_100"]].rename(columns={"posteam": "kicker", "yardline_100": "kick_yl"}),
        nxt.rename(columns={"play_id": "next_id"}), left_on="play_id", right_on="next_id", by="game_id",
        direction="forward", allow_exact_matches=False,
    )
    return merged.dropna(subset=["posteam"])


def fit_kicks(p, cutoff_gw):
    """Empirical tables: where the receiving team starts after kickoffs and punts."""
    recent = p[(p["gw"] <= cutoff_gw) & (p["gw"] > cutoff_gw - 40)]
    ko = _next_scrimmage(recent, recent[recent["play_type"] == "kickoff"])
    # nflverse lists the receiving team as posteam on kickoff rows, so "kicker" here is the receiver.
    ko = ko[ko["posteam"] == ko["kicker"]]
    ko_td = ko["play_type"] == "extra_point"
    start = np.where(ko_td, 0, ko["yardline_100"].to_numpy())
    pt = _next_scrimmage(recent, recent[recent["play_type"] == "punt"])
    pt = pt[pt["posteam"] != pt["kicker"]].copy()
    pt["recv_yl"] = np.where(pt["play_type"] == "extra_point", 0, pt["yardline_100"])
    punts = {}
    for b in range(30, 100, 10):
        sub = pt[(pt["kick_yl"] >= b) & (pt["kick_yl"] < b + 10)]
        if len(sub) < 30:
            sub = pt[(pt["kick_yl"] >= b - 10) & (pt["kick_yl"] < b + 20)]
        punts[str(b)] = _quantiles(sub["recv_yl"])
    return {"kickoff": _quantiles(start), "punt": punts}


def fit_clock(p, cutoff_gw):
    """Seconds run off per play, by how the play ended and whether the offence is hurrying."""
    recent = p[(p["gw"] <= cutoff_gw) & (p["gw"] > cutoff_gw - 60)].sort_values(["game_id", "play_id"])
    nxt = recent.groupby("game_id")["game_seconds_remaining"].shift(-1)
    same_q = recent.groupby("game_id")["qtr"].shift(-1) == recent["qtr"]
    nxt_to = recent.groupby("game_id")["timeout"].shift(-1).fillna(0) == 0
    el = (recent["game_seconds_remaining"] - nxt).where(same_q & nxt_to)
    pen = recent[(recent["play_type"] == "no_play") & (recent["penalty"].fillna(0) == 1)]
    pen_el = el[pen.index].dropna()
    pen_el = pen_el[(pen_el >= 0) & (pen_el <= 45)]
    sc = recent[recent["scrimmage"]].copy()
    sc["el"] = el[sc.index]
    sc = sc.dropna(subset=["el"])
    sc = sc[(sc["el"] >= 0) & (sc["el"] <= 60)]
    trailing = sc["score_differential"] < 0
    hurry = trailing & ((sc["half_seconds_remaining"] <= 120) | ((sc["qtr"] == 4) & (sc["game_seconds_remaining"] <= 300)))
    oob = sc["out_of_bounds"].fillna(0) == 1
    stop = (sc["pass_class"] == "inc") | (sc["pass_class"] == "int") | (sc["fumble_lost"].fillna(0) == 1) | (sc["touchdown"].fillna(0) == 1)
    cat = np.where(stop, "stop", np.where(oob, "oob", "inbounds"))
    out = {}
    for c in ["stop", "oob", "inbounds"]:
        for h, name in [(False, "normal"), (True, "hurry")]:
            sub = sc[(cat == c) & (hurry == h)]["el"]
            out[f"{c}_{name}"] = _quantiles(sub if len(sub) > 30 else sc[cat == c]["el"])
    out["penalty"] = _quantiles(pen_el)
    return out


def fit_tables(sc, p):
    """League distributions of yards for each play outcome, from plays far enough from the goal line
    that the end zone does not truncate them."""
    long = sc[sc["yardline_100"] >= 50]
    comp = long[long["pass_class"] == "comp"]
    run = long[long["designed_run"]]
    # Close to the goal line the field compresses: separate tables by distance to the end zone.
    zones = {}
    for name, cls_mask in [("comp", sc["pass_class"] == "comp"), ("run", sc["designed_run"])]:
        zones[name] = {}
        for lo, hi in [(y, y) for y in range(1, 21)] + [(21, 25), (26, 30)]:
            sub = sc[cls_mask & (sc["yardline_100"] >= lo) & (sc["yardline_100"] <= hi)]
            zones[name][str(hi)] = _quantiles(sub["yards_gained"])
    # In the open field, gains depend on what the offence needs: sneaks on short yardage,
    # throws past the sticks on long yardage.
    # Third and fourth downs get their own tables: offences throw to the sticks.
    mid = sc[(sc["yardline_100"] >= 35) & (sc["yardline_100"] <= 90)]
    late_down = mid["down"] >= 3
    by_togo = {}
    for name, cls_mask in [("comp", mid["pass_class"] == "comp"), ("run", mid["designed_run"])]:
        by_togo[name] = {}
        for group, gmask in [("e", ~late_down), ("l", late_down)]:
            for lo, hi in [(1, 2), (3, 6), (7, 10), (11, 99)]:
                sub = mid[cls_mask & gmask & (mid["ydstogo"] >= lo) & (mid["ydstogo"] <= hi)]
                by_togo[name][f"{group}{hi}"] = _quantiles(sub["yards_gained"])
    # Backed up against the offence's own goal line, losses are smaller (and a safety is rare).
    own = sc[sc["yardline_100"] >= 91]
    backed_up = {
        "comp": _quantiles(own[own["pass_class"] == "comp"]["yards_gained"]),
        "run": _quantiles(own[own["designed_run"]]["yards_gained"]),
        "sack": _quantiles(own[own["pass_class"] == "sack"]["yards_gained"]),
    }
    out = {
        "byTogo": by_togo,
        "backedUp": backed_up,
        "zones": zones,
        "comp": _quantiles(comp["yards_gained"]),
        "run": _quantiles(run["yards_gained"]),
        "scramble": _quantiles(long[long["pass_class"] == "scramble"]["yards_gained"]),
        "sack": _quantiles(sc[sc["pass_class"] == "sack"]["yards_gained"]),
        "fumble": {
            "comp": round(float(sc[sc["pass_class"] == "comp"]["fumble_lost"].fillna(0).mean()), 4),
            "sack": round(float(sc[sc["pass_class"] == "sack"]["fumble_lost"].fillna(0).mean()), 4),
            "run": round(float(sc[sc["designed_run"] | (sc["pass_class"] == "scramble")]["fumble_lost"].fillna(0).mean()), 4),
        },
    }
    oob = sc["out_of_bounds"].fillna(0) == 1
    out["oob"] = {
        "comp": round(float(oob[sc["pass_class"] == "comp"].mean()), 4),
        "run": round(float(oob[sc["designed_run"] | (sc["pass_class"] == "scramble")].mean()), 4),
    }
    ints = sc[sc["pass_class"] == "int"].copy()
    ints["air"] = ints["air_yards"].fillna(10).clip(-5, 60)
    ints["ret"] = ints["return_yards"].fillna(0).clip(0, 100)
    ints["td"] = (ints["td_team"] == ints["defteam"]).astype(float)
    out["int"] = _sample_rows(ints, ["air", "ret", "td"])
    fum = sc[sc["fumble_lost"].fillna(0) == 1].copy()
    fum["ret"] = fum["return_yards"].fillna(0).clip(0, 100)
    fum["td"] = (fum["td_team"] == fum["defteam"]).astype(float)
    out["fumbleReturn"] = _sample_rows(fum, ["ret", "td"])
    # Accepted penalties that wipe out the play (nflverse play_type "no_play").
    pen = p[(p["play_type"] == "no_play") & (p["penalty"].fillna(0) == 1) & p["down"].notna()
            & (p["two_point_attempt"].fillna(0) == 0)].copy()
    pen["on_off"] = (pen["penalty_team"] == pen["posteam"]).astype(float)
    pen["yds"] = pen["penalty_yards"].fillna(0).clip(0, 50)
    pen["first"] = pen["first_down"].fillna(0)
    n_snaps = len(sc) + len(pen)
    out["penalty"] = {"rate": round(len(pen) / max(n_snaps, 1), 4), "table": _sample_rows(pen, ["on_off", "yds", "first"])}
    return out


def _normalise_shares(rows: list[dict], floor: float = 0.01) -> list[dict]:
    """Drop players under the floor, then rescale so the remaining shares sum to one."""
    tot = sum(x["share"] for x in rows) or 1
    rows = [x for x in rows if x["share"] / tot >= floor]
    tot = sum(x["share"] for x in rows) or 1
    for x in rows:
        x["share"] = round(x["share"] / tot, 4)
    return sorted(rows, key=lambda x: -x["share"])


def fit_players(sc, teams, cutoff_gw):
    """Usage shares and shrunk efficiency for each team's current skill players."""
    out = {}
    recent = sc[sc["gw"] > cutoff_gw - 40]
    for t in teams:
        d = recent[recent["posteam"] == t]
        if d.empty:
            out[t] = {"qb": None, "targets": [], "rushes": []}
            continue
        w = _weights(d["gw"].to_numpy(), cutoff_gw, PLAYER_HALF_LIFE)
        d = d.assign(w=w)
        last_games = d["game_id"].drop_duplicates().tail(3)
        active = d[d["game_id"].isin(last_games)]
        # Starting QB: most dropbacks in the team's latest game.
        latest = d[d["game_id"] == last_games.iloc[-1]]
        qb_counts = latest[latest["dropback"]].groupby(["passer_player_id", "passer_player_name"]).size()
        qb = None
        if len(qb_counts):
            (qid, qname), _ = max(qb_counts.items(), key=lambda kv: kv[1])
            qb = {"id": qid, "name": qname}

        tg = d[d["pass_class"].isin(["comp", "inc", "int"])].dropna(subset=["receiver_player_id"])
        tg_active = set(active["receiver_player_id"].dropna())
        team_comp = (tg["pass_class"] == "comp").mean() if len(tg) else 0.65
        team_ypr = tg.loc[tg["pass_class"] == "comp", "yards_gained"].mean() if len(tg) else 11.0
        targets = []
        for (pid, name), g in tg.groupby(["receiver_player_id", "receiver_player_name"]):
            if pid not in tg_active:
                continue
            n = len(g)
            comp = (g["pass_class"] == "comp").sum()
            yds = g.loc[g["pass_class"] == "comp", "yards_gained"].sum()
            catch = (comp + 40 * team_comp) / (n + 40) / team_comp
            ypr = (yds + 30 * team_ypr) / (comp + 30) / team_ypr
            targets.append({"id": pid, "name": name, "share": float(g["w"].sum()), "catch": round(catch, 3), "ypr": round(ypr, 3)})
        targets = _normalise_shares(targets)

        ru = d[d["designed_run"]].dropna(subset=["rusher_player_id"])
        ru_active = set(active["rusher_player_id"].dropna())
        team_ypc = ru["yards_gained"].mean() if len(ru) else 4.2
        rushes = []
        for (pid, name), g in ru.groupby(["rusher_player_id", "rusher_player_name"]):
            if pid not in ru_active:
                continue
            ypc = (g["yards_gained"].clip(-10, 40).sum() + 60 * team_ypc) / (len(g) + 60) / team_ypc
            rushes.append({"id": pid, "name": name, "share": float(g["w"].sum()), "ypc": round(ypc, 3)})
        rushes = _normalise_shares(rushes)
        out[t] = {"qb": qb, "targets": targets, "rushes": rushes}
    return out


def fit_params(pbp: pd.DataFrame, season: int, week: int, half_life: float = HALF_LIFE, weather: dict | None = None) -> dict:
    """Fit on all plays up to and including (season, week). Predicts week+1 onwards.

    `weather` is a fit from nflsim.adjust.fit_weather (on earlier seasons only), passed in because
    it is shared by every cutoff in a season."""
    cutoff_gw = int(global_week(season, week))
    p = pbp[(pbp["gw"] <= cutoff_gw) & (pbp["gw"] > cutoff_gw - 3 * 30)]
    w = pd.Series(_weights(p["gw"].to_numpy(), cutoff_gw, half_life), index=p.index)
    sc = p[p["scrimmage"]]
    teams = sorted(set(sc.loc[sc["gw"] > cutoff_gw - 30, "posteam"].dropna()))
    sc = sc[sc["posteam"].isin(teams) & sc["defteam"].isin(teams)]

    comp = sc[(sc["pass_class"] == "comp") & (sc["yardline_100"] >= 25)]
    runs = sc[(sc["designed_run"]) & (sc["yardline_100"] >= 25)]
    last = sc[(sc["gw"] > cutoff_gw - 30)]
    team_games = last.groupby(["game_id", "posteam"]).ngroups
    target = {"scrimmagePerTeamGame": round(len(last) / max(team_games, 1), 2)}
    return {
        "meta": {"season": season, "week": week, "half_life": half_life, "plays": int(len(sc)), "target": target},
        "teams": teams,
        "call": fit_call_model(sc, teams, w, cutoff_gw),
        "pass": fit_pass_model(sc, teams, w),
        "yards": {"comp": fit_yard_shift(comp, teams, w), "run": fit_yard_shift(runs, teams, w)},
        "fourth": fit_fourth_model(p, w),
        "kick": fit_kicking(p, cutoff_gw),
        "special": fit_kicks(p, cutoff_gw),
        "clock": fit_clock(p, cutoff_gw),
        "tables": fit_tables(sc, p),
        "players": fit_players(sc, teams, cutoff_gw),
        "adjust": fit_adjust(pbp, season, week, half_life, weather),
    }


def fit_adjust(pbp: pd.DataFrame, season: int, week: int, half_life: float = HALF_LIFE, weather: dict | None = None) -> dict:
    """Quarterback and weather effects for the what-if controls (see nflsim/adjust.py)."""
    cutoff_gw = int(global_week(season, week))
    p = pbp[(pbp["gw"] <= cutoff_gw) & (pbp["gw"] > cutoff_gw - 3 * 30)]
    w = pd.Series(_weights(p["gw"].to_numpy(), cutoff_gw, half_life), index=p.index)
    sc = p[p["scrimmage"]]
    teams = sorted(set(sc.loc[sc["gw"] > cutoff_gw - 30, "posteam"].dropna()))
    sc = sc[sc["posteam"].isin(teams) & sc["defteam"].isin(teams)]
    out = {"qb": fit_qbs(sc, teams, w, cutoff_gw, REG)}
    if weather is not None:
        out["weather"] = weather
    return out
