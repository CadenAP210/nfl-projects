"""Download nflverse play-by-play for 2016 through the current season, plus the schedule."""
import argparse
import datetime as dt
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from nflsim.data import FIRST_SEASON, fetch  # noqa: E402

if __name__ == "__main__":
    today = dt.date.today()
    current = today.year if today.month >= 9 else today.year - 1
    ap = argparse.ArgumentParser()
    ap.add_argument("--through", type=int, default=current)
    a = ap.parse_args()
    fetch(list(range(FIRST_SEASON, a.through + 1)))
