"""Two value curves for draft picks: what picks produce on the field, and what teams pay for them in trades.

Both use the same shape, value(pick) = exp(-a * (pick - 1) ** b), scaled so pick 1 = 100.

On the field: fitted to the average approximate value players drafted at each slot gave their drafting teams.
In trades: fitted so the two sides of each pick-for-pick trade come out as even as possible. A pick in a
later draft counts d ** (years ahead) as much as the same slot this year.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.optimize import least_squares, minimize


def curve(pick, a: float, b: float) -> np.ndarray:
    return 100 * np.exp(-a * (np.asarray(pick, float) - 1) ** b)


def fit_field(picks: np.ndarray, value: np.ndarray, max_pick: int = 256) -> tuple[float, float, float]:
    """Least-squares fit of scale * curve to per-player value. Returns (a, b, value at pick 1)."""
    k = picks <= max_pick
    p, v = picks[k].astype(float), value[k].astype(float)

    def res(th):
        s, a, b = np.exp(th)
        return s * np.exp(-a * (p - 1) ** b) - v

    th = least_squares(res, x0=np.log([60.0, 0.1, 0.6])).x
    s, a, b = np.exp(th)
    return float(a), float(b), float(s)


def trade_sides(t: pd.DataFrame) -> list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """For each trade: (picks, years ahead) given by the first team, and the same for the other team."""
    out = []
    for _, g in t.groupby("trade_id"):
        first = g["gave"].iloc[0]
        A, B = g[g["gave"] == first], g[g["gave"] != first]
        out.append((A["pick_number"].to_numpy(float), A["years_ahead"].to_numpy(float), B["pick_number"].to_numpy(float), B["years_ahead"].to_numpy(float)))
    return out


def side_value(picks, years, a, b, d):
    return float(np.sum(curve(picks, a, b) * d ** years))


def fit_market(sides) -> tuple[float, float, float]:
    """Fit (a, b, d) so each trade's two sides are as close to equal as possible on a log scale."""
    def loss(th):
        a, b = np.exp(th[0]), np.exp(th[1])
        d = 1 / (1 + np.exp(-th[2]))
        r = [np.log(side_value(pa, ya, a, b, d)) - np.log(side_value(pb, yb, a, b, d)) for pa, ya, pb, yb in sides]
        return float(np.mean(np.square(r)))

    best = None
    for x0 in ([np.log(0.05), np.log(0.7), 1.0], [np.log(0.2), np.log(0.5), 2.0], [np.log(0.02), np.log(0.9), 0.0]):
        r = minimize(loss, x0, method="Nelder-Mead", options={"xatol": 1e-6, "fatol": 1e-9, "maxiter": 4000})
        if best is None or r.fun < best.fun:
            best = r
    a, b = np.exp(best.x[0]), np.exp(best.x[1])
    d = 1 / (1 + np.exp(-best.x[2]))
    return float(a), float(b), float(d)


def picks_to_match(target_pick: float, a: float, b: float, other: float) -> float:
    """How many copies of pick `other` equal one `target_pick` under this curve."""
    return float(curve(target_pick, a, b) / curve(other, a, b))
