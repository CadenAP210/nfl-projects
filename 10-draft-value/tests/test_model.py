import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from draft.model import curve, fit_field, fit_market, side_value  # noqa: E402


def test_curve_shape():
    assert curve(1, 0.1, 0.7) == 100
    v = curve(np.arange(1, 257), 0.1, 0.7)
    assert np.all(np.diff(v) < 0) and v[-1] > 0


def test_field_fit_recovers_a_known_curve():
    rng = np.random.default_rng(0)
    picks = np.repeat(np.arange(1, 257), 40)
    value = 50 * np.exp(-0.05 * (picks - 1) ** 0.75) * rng.gamma(2, 0.5, len(picks))  # noisy, mean on the curve
    a, b, s = fit_field(picks, value)
    grid = np.array([1, 32, 64, 128, 256])
    assert np.allclose(curve(grid, a, b), curve(grid, 0.05, 0.75), atol=4)
    assert abs(s - 50) < 5


def test_market_fit_recovers_how_trades_were_priced():
    rng = np.random.default_rng(1)
    a0, b0, d0 = 0.09, 0.75, 0.5
    sides = []
    for _ in range(300):
        up = rng.integers(1, 120)
        years = float(rng.random() < 0.3)
        target = curve(up, a0, b0) * d0 ** years
        # The other side: a pick plus whichever later pick makes it even.
        first = up + rng.integers(3, 30)
        rest = target - curve(first, a0, b0)
        if rest <= curve(256, a0, b0):
            continue
        cand = np.arange(first + 1, 1000)
        second = cand[np.argmin(np.abs(curve(cand, a0, b0) - rest))]  # nearest slot, so trades are even on average
        sides.append((np.array([up], float), np.array([years]), np.array([first, second], float), np.zeros(2)))
    a, b, d = fit_market(sides)
    assert np.allclose(curve([32, 64, 128], a, b), curve([32, 64, 128], a0, b0), rtol=0.15)
    assert abs(d - d0) < 0.08
    # Discounting applies per year ahead.
    assert np.isclose(side_value(np.array([10.0]), np.array([1.0]), a, b, d), d * curve(10, a, b))
