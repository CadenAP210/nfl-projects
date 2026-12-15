"""Evaluate the nfl_win_probability networks with numpy, from their exported weights.

The same weights run in the browser through web/model.js, so the bot gives the same answer in both.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from .features import ep_features, wp_features

MODEL_PATH = Path(__file__).resolve().parent.parent / "web" / "data" / "wp_model.json"


class WinProb:
    def __init__(self, path: Path = MODEL_PATH):
        m = json.loads(path.read_text())
        self.points = np.array(m["points"])
        self.ep_net = self._prep(m["ep"])
        self.wp_net = self._prep(m["wp"])

    @staticmethod
    def _prep(net):
        return {
            "mean": np.array(net["mean"]), "scale": np.array(net["scale"]), "output": net["output"],
            "nets": [[(np.array(L["W"]), np.array(L["b"])) for L in layers] for layers in net["nets"]],
        }

    @staticmethod
    def _predict(net, X):
        Z = (X - net["mean"]) / net["scale"]
        outs = []
        for layers in net["nets"]:
            h = Z
            for i, (W, b) in enumerate(layers):
                h = h @ W + b
                if i < len(layers) - 1:
                    h = np.maximum(h, 0)
            if net["output"] == "softmax":
                h = np.exp(h - h.max(1, keepdims=True))
                h = h / h.sum(1, keepdims=True)
            else:
                h = 1 / (1 + np.exp(-h))
            outs.append(h)
        return np.mean(outs, axis=0)

    def __call__(self, s: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        """Expected points and win probability for the team with the ball, for each state row."""
        probs = self._predict(self.ep_net, ep_features(s))
        ep = probs @ self.points
        wp = self._predict(self.wp_net, wp_features(s, ep))[:, 0]
        return ep, wp
