# NFL game simulator

A play-by-play NFL simulator. Every snap's play call, outcome, yardage, clock use and fourth-down decision is drawn from models fitted to [nflverse](https://github.com/nflverse) play-by-play, weighted toward recent weeks. Thousands of simulated games give win probabilities, score distributions and player stat ranges.

The site leads with a walk-forward backtest against the closing Vegas lines, shows this week's forecasts, and has a matchup tool that runs the same simulator in your browser.

## Track record

Every game from the 2023 season through the week 14 games played so far in 2026 (1,061 games), each simulated 2,000 times with parameters fitted only on plays from before its week:

| Measure | Simulator | Vegas close |
|---|---|---|
| Picked the winner | 63.6% | 68.0% |
| Brier score (lower is better; 0.25 is a coin flip) | 0.222 | 0.210 |
| Log loss | 0.635 | 0.608 |
| Average error in final margin | 10.2 pts | 9.7 pts |
| Average error in total points | 10.6 pts | 10.2 pts |
| Side it preferred covered the spread | 496 of 1,034 (48.0%) | |
| Real player yards inside the simulated 80% range | passing 71%, rushing 72%, receiving 79% | |

The simulator's average total was 0.2 points below the real one.

Vegas is better on every measure, which is expected: the closing line prices in injuries, weather and news that the simulator never sees. The page shows the full breakdown by season, a calibration chart, and how often player stat ranges contain the real total.

## Lineups and weather

The matchup tool can rule receivers and runners out (their targets and carries go to teammates), change a team's starting quarterback (to a teammate, an unlisted backup, or a quarterback from another team) and set the weather (indoors, or outdoors with temperature, wind and rain or snow). It simulates the default lineup on the same random numbers and shows the difference.

Quarterback effects come from the pass models refitted with a column per quarterback; weather effects come from every earlier season with team-season columns so geography isn't mistaken for weather (`nflsim/adjust.py`). To test them, the backtest runs every game a second time with its real starting quarterbacks and kickoff weather filled in:

| Games | Brier score | Winner picked | Total points error |
|---|---|---|---|
| All 1,061 | 0.222 → 0.220 | 63.6% → 65.1% | 10.61 → 10.40 |
| 268 with a different starting QB than the default | 0.235 → 0.222 | 59.9% → 64.8% | 10.26 → 9.91 |
| 115 with wind of 15 mph or more, rain or snow | 0.221 → 0.217 | 64.3% → 65.2% | 11.75 → 10.54 |

The quarterback effects are on the conservative side: benching a starter for an unlisted backup moves the margin by about 3 to 7 points, less than markets usually move for an elite quarterback, because the regularised fit shares credit between the quarterback and his team.

## How it works

**Fitting (Python, `nflsim/`).** Each weekly cutoff fits on the last three seasons of plays, each weighted by `0.5 ** (weeks_ago / 12)`:

- Play call: a logistic regression for P(dropback) on downs 1 to 3, with situation features (down, distance, field position, score, time) and an offence and defence effect for every team.
- Pass outcome: a multinomial regression over sack, scramble, interception, incompletion and completion, with the same team effects.
- Yardage: league quantile tables by distance to go and by distance to the goal line (one table per yard inside the 20), stretched by ridge-regression team effects on completion and run yards.
- Fourth downs: a multinomial model of go / punt / field goal from game situation.
- Kicking, kickoffs, punts, returns, turnovers, penalties and clock runoff: league tables and rates from recent seasons.
- Players: target and carry shares from recent games (half-life four weeks), with catch rate, yards per reception and yards per carry shrunk toward the team average. The starting QB is whoever took the most dropbacks in the team's latest game.

**Simulating (JavaScript, `web/engine.js`).** One engine with no dependencies runs in Node for the backtest and forecasts and in a browser Web Worker for the matchup tool. A game starts with a coin toss and runs snap by snap under current rules: two-minute warnings, timeouts, kneel-downs, two-point decisions, safeties and overtime (regular-season ties possible, playoffs play until there is a winner). The play clock is scaled once per fit so plays per game match the league; everything else comes straight from the fitted parameters.

A parity test checks that the JavaScript features and probabilities match the Python fit to 1e-9.

## Limits

- The weekly forecasts know no injury news beyond recent usage and assume average weather; the matchup tool can set both. No defensive or offensive-line injuries, travel or rest.
- Week 1 forecasts use the previous season's rosters and usage.
- Team effects are regularised; strengths are tuned on 2021 and 2022, before the backtest window.

## Running it

Python 3.11+ with pandas, pyarrow, scikit-learn and numpy; Node 20+.

```sh
python scripts/fetch.py                       # nflverse play-by-play 2016 onward + schedule (about 225 MB, kept in data/raw/)
python scripts/fit_week.py --backtest 2023    # one parameter file per weekly cutoff (data/params/)
node tools/backtest.mjs --from 2023 --sims 2000   # web/data/backtest.json
node tools/predict.mjs --sims 10000           # web/data/week.json and web/data/params.json
python -m http.server -d web 8000             # then open http://localhost:8000
```

`scripts/refresh.sh` runs all four steps for the weekly update; only new weeks are refitted.

Tests: `python -m pytest tests` (fitting, and the Python/JS parity check) and `node --test tests/*.test.mjs` (engine).

## Credits

Data from nflverse (play-by-play via nflfastR, schedules and lines from nfldata). Typeface: Archivo by Omnibus-Type, SIL Open Font License. Forecasts are for interest only and are not betting advice.
