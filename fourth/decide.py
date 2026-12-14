"""Win probability of going for it, kicking a field goal and punting on a fourth down.

Every option is a set of possible next states, each with a probability. The win probability network
rates each next state; when the other team gets the ball, the state is flipped to its side and the
answer is one minus its win probability. web/fourth.js does the same arithmetic in the browser.

A state is a dict of equal-length numpy arrays (or scalars) with the fields of features.state_frame:
down, ydstogo, yardline_100, half_seconds, game_seconds, qtr, score_diff, pos_to, def_to, home,
receive_2h, spread. Down is 4 for every row here.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

PLAY_SECONDS = 6.0          # clock used by the fourth-down play itself
TD_POINTS = 7.0             # touchdown plus a near-certain extra point
FG_POINTS = 3.0


def tick(s: dict, secs: float) -> dict:
    """Run the clock. Crossing half time is ignored: a play that ends a half is a rounding error here."""
    out = dict(s)
    out["half_seconds"] = np.maximum(s["half_seconds"] - secs, 0)
    out["game_seconds"] = np.maximum(s["game_seconds"] - secs, 0)
    return out


def flip(s: dict, yardline_100, add_points=0.0) -> dict:
    """The other team's first and ten at yardline_100 (from its side), after we add add_points."""
    yl = np.asarray(yardline_100, dtype=float)
    z = 0 * yl
    return {
        "down": 1 + z, "ydstogo": np.minimum(10.0, yl), "yardline_100": yl,
        "half_seconds": s["half_seconds"] + z, "game_seconds": s["game_seconds"] + z, "qtr": s["qtr"] + z,
        "score_diff": -(s["score_diff"] + add_points) + z, "pos_to": s["def_to"] + z, "def_to": s["pos_to"] + z,
        "home": 1 - s["home"] + z, "receive_2h": np.where(s["qtr"] <= 2, 1 - s["receive_2h"], 0) + z,
        "spread": -s["spread"] + z,
    }


def ours(s: dict, yardline_100) -> dict:
    """Our own first down at yardline_100."""
    yl = np.asarray(yardline_100, dtype=float)
    out = {k: (v + 0 * yl) for k, v in s.items()}
    out["down"] = 1 + 0 * yl
    out["yardline_100"] = yl
    out["ydstogo"] = np.minimum(10.0, yl)
    return out


class Models:
    """The three kicking and conversion pieces, as fitted by scripts/build.py (see Models.to_json)."""

    def __init__(self, d: dict):
        self.d = d
        self.conv = d["conversion"]
        self.fg = d["fieldGoal"]
        self.punt = d["punt"]
        self.gains = d["gains"]

    def p_convert(self, togo, yl):
        c = self.conv["coef"]
        t = np.clip(togo, 1, 20)
        z = c[0] + c[1] * np.log(t) + c[2] * t / 10 + c[3] * (togo >= yl) + c[4] * yl / 100
        return 1 / (1 + np.exp(-z))

    def p_field_goal(self, yl):
        dist = yl + 18
        c = self.fg["coef"]
        z = c[0] + c[1] * dist / 10 + c[2] * (dist / 10) ** 2
        return np.where(dist > self.fg["maxDistance"], 0.0, 1 / (1 + np.exp(-z)))

    def punt_spot(self, yl):
        """Expected yardline_100 for the receiving team after a punt from our yardline_100."""
        c = self.punt["coef"]
        x = yl / 100
        return np.clip(c[0] + c[1] * x + c[2] * x * x, 1, 99)

    def gain_table(self, togo):
        """For this distance: extra yards past the line to gain on success, and yards gained on failure."""
        b = str(int(min(max(round(togo), 1), 10)))
        return self.gains[b]


def kickoff_spot(season):
    return np.where(np.asarray(season) >= 2024, 69.0, 74.5)


def options(s: dict, M: Models, wp, season=2026):
    """Return dict of option -> (win probability, details) for arrays of fourth-down states."""
    shape = np.broadcast_shapes((1,), *(np.shape(v) for v in s.values()))
    s = {k: np.array(np.broadcast_to(np.asarray(v, dtype=float), shape)) for k, v in s.items()}
    after = tick(s, PLAY_SECONDS)
    yl, togo = s["yardline_100"], s["ydstogo"]
    ko = kickoff_spot(season) + 0 * yl

    def our_wp(state):
        shape = np.shape(state["yardline_100"])
        frame = pd.DataFrame({k: np.broadcast_to(v, shape).ravel() for k, v in state.items()})
        return wp(frame)[1].reshape(shape)

    def opp_wp(state):
        return 1 - our_wp(state)

    # --- go for it
    p_conv = M.p_convert(togo, yl)
    go = np.zeros_like(yl)
    # work row by row through the gain tables (they depend on distance), vectorised within a row group
    for t in np.unique(np.clip(np.round(togo), 1, 10)):
        rows = np.where(np.clip(np.round(togo), 1, 10) == t)[0]
        g = M.gain_table(t)
        sub = {k: v[rows] for k, v in after.items()}
        ylr, pc = yl[rows], p_conv[rows]
        # success: the distance plus some extra yards; a gain to the end zone is a touchdown
        ys, ps = np.array(g["success"]["yards"], float), np.array(g["success"]["p"], float)
        gain = togo[rows][:, None] + ys[None, :]
        td = gain >= ylr[:, None]
        new_yl = np.clip(ylr[:, None] - gain, 1, 99)
        sub2 = {k: v[:, None] for k, v in sub.items()}
        w_first = our_wp(ours(sub2, new_yl))
        w_td = opp_wp(flip(sub2, ko[rows][:, None], TD_POINTS))
        succ = (ps[None, :] * np.where(td, w_td, w_first)).sum(1)
        # failure: other team takes over where the play ended
        yf, pf = np.array(g["failure"]["yards"], float), np.array(g["failure"]["p"], float)
        end = np.clip(ylr[:, None] - np.minimum(yf[None, :], togo[rows][:, None] - 1), 1, 99)
        fail = (pf[None, :] * opp_wp(flip(sub2, 100 - end))).sum(1)
        go[rows] = pc * succ + (1 - pc) * fail

    # --- field goal
    p_fg = M.p_field_goal(yl)
    made = opp_wp(flip(after, ko, FG_POINTS))
    miss = opp_wp(flip(after, np.minimum(80.0, 100 - (yl + 7))))
    fg = p_fg * made + (1 - p_fg) * miss

    # --- punt (not from inside the opponent's 35, where nobody punts and the curve has no data)
    spot = M.punt_spot(yl)
    punt = np.where(yl >= M.punt["minYardline"], opp_wp(flip(after, spot)), np.nan)

    return {
        "go": go, "fg": np.where(yl + 18 <= M.fg["maxDistance"], fg, np.nan), "punt": punt,
        "pConvert": p_conv, "pFieldGoal": p_fg, "puntSpot": spot,
    }
