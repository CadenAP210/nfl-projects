"""Effects for the "what if" controls: who starts at quarterback, and the weather.

Both are fitted as shifts on top of the main models in fit.py, so a forecast with no changes is
exactly the default forecast. The engine applies the difference between the chosen setting and the
default one:

* Quarterbacks. The pass-outcome and completion-yards regressions are refitted with a column for
  each quarterback beside the team columns. Swapping quarterbacks shifts the team's logits by the
  difference between the two quarterbacks' coefficients. Passers with too few dropbacks share one
  column, which stands in for an unknown backup.
* Weather. The same regressions, plus the play-call and field-goal models, are refitted on every
  earlier season with weather columns and a team-season column for each offence and defence (so a
  cold-weather team's quality is not read as a cold-weather effect). The engine adds
  coefficient x (chosen weather - average weather) to each model.
"""
from __future__ import annotations

import re

import numpy as np
import pandas as pd
from scipy import sparse
from sklearn.linear_model import LogisticRegression, Ridge

from .features import CALL_FEATURES, PASS_CLASSES, PASS_FEATURES, situation

SIT_SCALE = 10.0
WEATHER_FEATURES = ["indoor", "wind", "cold", "rain", "snow"]
QB_MIN_DROPBACKS = 150   # fewer than this in the fitting window: pooled into the backup column
BACKUP = "backup"

_HEDGE = re.compile(r"chance|threat|possible|expected|forecast", re.I)
_RAIN = re.compile(r"rain|shower|drizzle|thunder", re.I)
_SNOW = re.compile(r"snow|flurr|sleet", re.I)


# ---------------------------------------------------------------- weather

def game_weather(p: pd.DataFrame) -> pd.DataFrame:
    """One row per game: indoor, temperature (F), wind (mph) and precipitation, from nflverse's
    roof/temp/wind columns, falling back to the free-text weather report."""
    g = p.drop_duplicates("game_id").set_index("game_id")
    text = g["weather"].fillna("")
    temp = pd.to_numeric(g["temp"], errors="coerce")
    wind = pd.to_numeric(g["wind"], errors="coerce")
    temp = temp.fillna(pd.to_numeric(text.str.extract(r"Temp:\s*(-?\d+)")[0], errors="coerce"))
    wind = wind.fillna(pd.to_numeric(text.str.extract(r"Wind:\s*\D*?(\d+)\s*mph", flags=re.I)[0], errors="coerce"))
    wind = wind.where(~text.str.contains(r"calm", case=False), wind.fillna(0))
    sky = text.str.split("Temp:").str[0]
    sure = ~sky.str.contains(_HEDGE)
    indoor = g["roof"].isin(["dome", "closed"])
    out = pd.DataFrame({
        "indoor": indoor,
        "temp": temp.where(~indoor),
        "wind": wind.where(~indoor),
        "rain": ~indoor & sure & sky.str.contains(_RAIN) & ~sky.str.contains(_SNOW),
        "snow": ~indoor & sure & sky.str.contains(_SNOW),
    })
    out["known"] = indoor | (out["temp"].notna() & out["wind"].notna())
    return out


def weather_features(indoor, temp, wind, rain, snow) -> np.ndarray:
    """Model columns. Must match `weatherVector` in web/engine.js."""
    indoor = np.asarray(indoor, dtype=bool)
    out = np.column_stack([
        indoor.astype(float),
        np.where(indoor, 0.0, np.nan_to_num(np.asarray(wind, dtype=float)) / 10.0),
        np.where(indoor, 0.0, np.clip((50.0 - np.nan_to_num(np.asarray(temp, dtype=float), nan=50.0)) / 10.0, 0, None)),
        np.where(indoor, 0.0, np.asarray(rain, dtype=float)),
        np.where(indoor, 0.0, np.asarray(snow, dtype=float)),
    ])
    return out


def _play_weather(d: pd.DataFrame, gw: pd.DataFrame) -> np.ndarray:
    x = gw.loc[d["game_id"]]
    return weather_features(x["indoor"], x["temp"], x["wind"], x["rain"], x["snow"])


def _team_season_onehots(d: pd.DataFrame):
    """Sparse offence and defence indicators, one column per team per season."""
    off_key = d["posteam"].astype(str) + d["season"].astype(str)
    def_key = d["defteam"].astype(str) + d["season"].astype(str)
    keys = sorted(set(off_key) | set(def_key))
    idx = {k: i for i, k in enumerate(keys)}
    n, k = len(d), len(keys)
    rows = np.arange(n)
    off = sparse.csr_matrix((np.ones(n), (rows, off_key.map(idx).to_numpy())), shape=(n, k))
    dfn = sparse.csr_matrix((np.ones(n), (rows, def_key.map(idx).to_numpy())), shape=(n, k))
    return sparse.hstack([off, dfn]).tocsr()


def _weather_design(d, feats, wx):
    sit = situation(d, d["is_home"].to_numpy())[feats].to_numpy() * SIT_SCALE
    dense = np.hstack([sit, wx * SIT_SCALE])
    return sparse.hstack([sparse.csr_matrix(dense), _team_season_onehots(d)]).tocsr(), sit.shape[1]


def fit_weather(p: pd.DataFrame, through_season: int, reg: dict) -> dict:
    """Weather effects from every season up to and including `through_season`."""
    p = p[p["season"] <= through_season]
    gw = game_weather(p)
    known = gw.index[gw["known"]]
    p = p[p["game_id"].isin(known)]
    sc = p[p["scrimmage"]]
    nW = len(WEATHER_FEATURES)
    out = {"features": WEATHER_FEATURES, "through": int(through_season)}

    d = sc[sc["down"] <= 3]
    wx = _play_weather(d, gw)
    X, ns = _weather_design(d, CALL_FEATURES, wx)
    m = LogisticRegression(C=reg["call_C"], max_iter=3000).fit(X, d["dropback"].astype(int).to_numpy())
    out["call"] = (m.coef_[0, ns:ns + nW] * SIT_SCALE).round(5).tolist()
    out["mean"] = wx.mean(axis=0).round(5).tolist()

    d = sc[sc["dropback"] & (sc["pass_class"] != "")]
    wx = _play_weather(d, gw)
    X, ns = _weather_design(d, PASS_FEATURES, wx)
    y = d["pass_class"].map({c: i for i, c in enumerate(PASS_CLASSES)}).to_numpy()
    m = LogisticRegression(C=reg["pass_C"], max_iter=4000).fit(X, y)
    out["pass"] = (m.coef_[:, ns:ns + nW] * SIT_SCALE).round(5).tolist()

    for kind, mask in (("comp", sc["pass_class"] == "comp"), ("run", sc["designed_run"])):
        d = sc[mask & (sc["yardline_100"] >= 25)]
        wx = _play_weather(d, gw)
        X, ns = _weather_design(d, ["home"], wx)
        r = Ridge(alpha=reg["yards_alpha"]).fit(X, d["yards_gained"].clip(-15, 60).to_numpy(dtype=float))
        out[kind] = (r.coef_[ns:ns + nW] * SIT_SCALE).round(4).tolist()

    fg = p[p["field_goal_attempt"].fillna(0) == 1].dropna(subset=["kick_distance"])
    wx = _play_weather(fg, gw)
    X = np.column_stack([fg["kick_distance"].to_numpy(dtype=float), wx])
    m = LogisticRegression(C=100.0, max_iter=2000).fit(X, (fg["field_goal_result"] == "made").astype(int))
    out["fg"] = {"coef": m.coef_[0, 1:].round(5).tolist(), "mean": wx.mean(axis=0).round(5).tolist()}

    # Lost fumbles per ball-carrying play, wet games against all games.
    carry = sc[(sc["pass_class"].isin(["comp", "sack", "scramble"])) | sc["designed_run"]]
    g = gw.loc[carry["game_id"]]
    lost = carry["fumble_lost"].fillna(0).to_numpy()
    base = lost.mean()
    out["fumble"] = {
        "rain": round(float(lost[g["rain"].to_numpy()].mean() / base), 3),
        "snow": round(float(lost[g["snow"].to_numpy()].mean() / base), 3),
    }
    out["games"] = int(len(known))
    kg = gw.loc[known]
    out["rainGames"] = int(kg["rain"].sum())
    out["snowGames"] = int(kg["snow"].sum())
    return out


# ---------------------------------------------------------------- quarterbacks

def _qb_ids(d: pd.DataFrame) -> pd.Series:
    """The quarterback on each dropback (scrambles list him as the rusher)."""
    return d["passer_player_id"].fillna(d["rusher_player_id"])


def _qb_names(d: pd.DataFrame) -> pd.Series:
    return d["passer_player_name"].fillna(d["rusher_player_name"])


def fit_qbs(sc: pd.DataFrame, teams: list[str], w: pd.Series, cutoff_gw: int, reg: dict) -> dict:
    """Quarterback effects on pass outcomes and completion yards, beside the team effects."""
    db = sc[sc["dropback"] & (sc["pass_class"] != "")]
    qid = _qb_ids(db)
    counts = qid.value_counts()
    named = sorted(counts[counts >= QB_MIN_DROPBACKS].index)
    cols = named + [BACKUP]
    cidx = {q: i for i, q in enumerate(cols)}
    tidx = {t: i for i, t in enumerate(teams)}
    k = len(teams)

    def design(d, feats):
        q = _qb_ids(d).map(lambda x: cidx.get(x, cidx[BACKUP])).to_numpy()
        sit = situation(d, d["is_home"].to_numpy())[feats].to_numpy() * SIT_SCALE
        n = len(d)
        Z = np.zeros((n, 2 * k + len(cols)))
        Z[np.arange(n), d["posteam"].map(tidx).to_numpy()] = 1
        Z[np.arange(n), k + d["defteam"].map(tidx).to_numpy()] = 1
        Z[np.arange(n), 2 * k + q] = 1
        return np.hstack([sit, Z]), sit.shape[1]

    X, ns = design(db, PASS_FEATURES)
    y = db["pass_class"].map({c: i for i, c in enumerate(PASS_CLASSES)}).to_numpy()
    m = LogisticRegression(C=reg["pass_C"], max_iter=3000).fit(X, y, sample_weight=w[db.index])
    qpass = m.coef_[:, ns + 2 * k:]

    comp = db[(db["pass_class"] == "comp") & (db["yardline_100"] >= 25)]
    X, ns = design(comp, ["home"])
    r = Ridge(alpha=reg["yards_alpha"]).fit(X, comp["yards_gained"].clip(-15, 60).to_numpy(dtype=float), sample_weight=w[comp.index])
    qcomp = r.coef_[ns + 2 * k:]

    # Each quarterback's latest team and name, for the menus.
    recent = db.assign(qid=qid, qname=_qb_names(db)).sort_values(["gw", "game_id"])
    last = recent.groupby("qid").tail(1).set_index("qid")
    out = {}
    for q in named:
        i = cidx[q]
        out[q] = {
            "name": last.at[q, "qname"],
            "team": last.at[q, "posteam"],
            "dropbacks": int(counts[q]),
            "lastWeek": int(cutoff_gw - last.at[q, "gw"]),
            "pass": qpass[:, i].round(4).tolist(),
            "comp": round(float(qcomp[i]), 3),
        }
    b = cidx[BACKUP]
    return {"list": out, "backup": {"pass": qpass[:, b].round(4).tolist(), "comp": round(float(qcomp[b]), 3)}}


def starting_qbs(p: pd.DataFrame) -> dict:
    """Who actually started at quarterback in each game: most dropbacks, per team."""
    db = p[p["dropback"]].assign(qid=lambda d: _qb_ids(d), qname=lambda d: _qb_names(d)).dropna(subset=["qid"])
    n = db.groupby(["game_id", "posteam", "qid", "qname"]).size().reset_index(name="n")
    top = n.sort_values("n").groupby(["game_id", "posteam"]).tail(1)
    out: dict[str, dict] = {}
    for r in top.itertuples():
        out.setdefault(r.game_id, {})[r.posteam] = {"id": r.qid, "name": r.qname}
    return out


def weather_season(cutoff_season: int, cutoff_week: int) -> int:
    """Weather fits use only complete earlier seasons."""
    return cutoff_season - 1

