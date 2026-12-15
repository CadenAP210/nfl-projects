"""The JavaScript engine must compute the same features and probabilities as the Python fit."""
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from nflsim.features import CALL_FEATURES, FOURTH_FEATURES, PASS_FEATURES, situation

ROOT = Path(__file__).resolve().parent.parent
PARAMS = ROOT / "web" / "data" / "params.json"


def _states():
    rng = np.random.default_rng(0)
    n = 60
    return pd.DataFrame({
        "down": rng.integers(1, 5, n),
        "ydstogo": rng.integers(1, 25, n),
        "yardline_100": rng.integers(1, 100, n),
        "score_differential": rng.integers(-30, 30, n),
        "game_seconds_remaining": rng.integers(0, 3600, n),
        "half_seconds_remaining": rng.integers(0, 1800, n),
    }), rng.integers(0, 2, n).astype(bool)


def _logits(model, x, off, deff, multi):
    coef = np.array(model["coef"])
    z = np.array(model["intercept"]) + coef @ x
    if "off" in model:
        z = z + np.array(model["off"].get(off, 0 if not multi else [0] * len(z)))
        z = z + np.array(model["def"].get(deff, 0 if not multi else [0] * len(z)))
    return z


@pytest.mark.skipif(not PARAMS.exists(), reason="run tools/predict.mjs first")
def test_engine_matches_python(tmp_path):
    params = json.loads(PARAMS.read_text())
    df, home = _states()
    feats = situation(df, home)
    teams = params["teams"]
    rows = []
    for i, r in df.iterrows():
        state = {"down": int(r.down), "togo": int(r.ydstogo), "yl": int(r.yardline_100), "scoreDiff": int(r.score_differential),
                 "gameSec": int(r.game_seconds_remaining), "halfSec": int(r.half_seconds_remaining), "home": bool(home[i])}
        rows.append({"state": state, "off": teams[i % len(teams)], "def": teams[(i * 5 + 1) % len(teams)]})
    f = tmp_path / "in.json"
    f.write_text(json.dumps({"rows": rows, "params": params}))
    js = json.loads(subprocess.run(["node", str(ROOT / "tests" / "parity.mjs"), str(f)], check=True, capture_output=True, text=True).stdout)

    for i, (row, out) in enumerate(zip(rows, js)):
        for name in set(CALL_FEATURES + PASS_FEATURES + FOURTH_FEATURES):
            assert out["features"][name] == pytest.approx(feats.iloc[i][name], abs=1e-9), name
        x = feats.iloc[i]
        z = _logits(params["call"], x[params["call"]["features"]].to_numpy(float), row["off"], row["def"], False)
        assert out["call"] == pytest.approx(1 / (1 + np.exp(-z)), abs=1e-9)
        for key, feat_names in (("pass", params["pass"]["features"]), ("fourth", params["fourth"]["features"])):
            m = params[key]
            z = _logits(m, x[feat_names].to_numpy(float), row["off"], row["def"], True)
            p = np.exp(z - z.max())
            assert out[key] == pytest.approx(list(p / p.sum()), abs=1e-9)
