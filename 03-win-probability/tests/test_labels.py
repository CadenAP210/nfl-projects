import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from epwp.data import CLASSES, add_labels  # noqa: E402
from epwp.features import EP_NAMES, WP_NAMES, ep_features, state_frame, wp_features  # noqa: E402


def play(**kw):
    base = dict(game_id="g", game_half="Half1", posteam="A", defteam="B", home_team="A", td_team=None,
                field_goal_result=None, safety=0, result=7, play_type="pass", qtr=1)
    base.update(kw)
    return base


def test_next_score_is_seen_from_each_offence():
    p = pd.DataFrame([
        play(play_type="kickoff", posteam="B", defteam="A"),   # B receives the opening kickoff
        play(),                                                 # A has it; next score is B's field goal
        play(posteam="B", defteam="A"),
        play(posteam="B", defteam="A", field_goal_result="made"),
        play(posteam="A", td_team="A"),                         # A's touchdown
        play(posteam="B", defteam="A", game_half="Half2", qtr=3),  # nothing more in the second half
    ])
    out = add_labels(p)
    names = [CLASSES[i] for i in out["next_score"]]
    assert names == ["fg", "opp_fg", "fg", "fg", "td", "none"]
    assert out["won"].tolist() == [0.0, 1.0, 0.0, 0.0, 1.0, 0.0]
    # A didn't receive the opening kickoff, so it gets the ball after half time
    assert out["receive_2h"].tolist() == [0.0, 1.0, 0.0, 0.0, 1.0, 0.0]


def test_safety_counts_for_the_defence_and_ties_have_no_winner():
    p = pd.DataFrame([play(result=0), play(safety=1, result=0)])
    out = add_labels(p)
    assert [CLASSES[i] for i in out["next_score"]] == ["opp_safety", "opp_safety"]
    assert out["won"].isna().all()


def test_feature_widths_match_their_names():
    raw = pd.DataFrame([{
        "down": 3, "ydstogo": 7, "yardline_100": 42, "half_seconds_remaining": 600, "game_seconds_remaining": 600,
        "qtr": 4, "score_differential": -3, "posteam_timeouts_remaining": 2, "defteam_timeouts_remaining": 1,
        "posteam": "A", "home_team": "B", "receive_2h": 0, "spread_line": 3.5,
    }])
    s = state_frame(raw)
    assert s["spread"].iloc[0] == -3.5      # away offence, home favoured by 3.5
    e = ep_features(s)
    assert e.shape == (1, len(EP_NAMES))
    assert wp_features(s, np.array([1.2])).shape == (1, len(WP_NAMES))
