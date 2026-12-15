#!/usr/bin/env bash
# Weekly refresh: download new data, fit any new weekly cutoffs, rerun the backtest and this week's
# forecasts. Commit web/data/ afterwards to publish.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 scripts/fetch.py
python3 scripts/fit_week.py --backtest 2023
node tools/backtest.mjs --from 2023 --sims 2000
node tools/predict.mjs --sims 10000
