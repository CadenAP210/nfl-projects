# NFL player projections, with honest ranges

These are next-game projections for every active NFL quarterback, running back, receiver and tight end. Each comes with the range it lands in 80% of the time, and both the projections and the ranges are tested on every game since 2019.

**Live page:** https://cadenap210.github.io/nfl-projects/07-player-projections/web/

## The test

For every game from 2019 through week 14 of 2026 played by someone with at least three earlier games, each method projects his stat from the games before it. Settings were tuned on 2012–2018. Each method's typical miss is shown as root mean squared error:

| Stat | Games | Model | Season average so far | Last 3 games | 80% range caught |
|---|---|---|---|---|---|
| Passing yards (QB) | 4,881 | **85.1** | 90.2 | 91.6 | 79% |
| Rushing yards (QB, RB) | 15,372 | **25.9** | 27.1 | 27.9 | 80% |
| Receiving yards (RB, WR, TE) | 35,619 | **25.4** | 26.9 | 27.9 | 78% |
| Receptions | 35,619 | **1.83** | 1.93 | 1.99 | 78% |
| Rushing + receiving TDs | 35,619 | **0.52** | 0.56 | 0.58 | predicted 24% score, actual 22% |
| Passing TDs | 4,881 | **1.09** | 1.17 | 1.20 | predicted 70% throw one, actual 69% |

- **Better than the baselines in every test season.** The model's miss is 5–7% smaller than the player's season average, and smaller in all 8 test seasons for every stat.
- **Honest ranges.** A result should fall below the projected 10th percentile 10% of the time, below the median 50%, and so on. Across all six stats those shares land within about 3 points of their targets. The page shows the full calibration.
- **Opponents barely matter.** The defence adjustment cut the typical miss by at most 0.4% (rushing yards). Most of what a defence allows is already reflected in the players' own numbers.

The test only scores games a player actually played. It measures projections given that he plays, and doesn't account for injuries or benchings.

## How it works

- **Projected average.** A weighted average of the player's past games. Each game back counts less, by a factor tuned per stat: 0.85 for passing yards, 0.94 for receiving yards. Last season's games are discounted again, by about half. A game or two at his position's average is mixed in. The result is multiplied by how much the opposing defence has allowed to his position relative to the league, a factor that is itself pulled toward 1.
- **Ranges for yards and receptions.** Quantiles of actual ÷ projected, taken from 2012–2018 in bins of projection size.
- **Ranges for touchdowns.** A Poisson distribution around the projected average. The chance of scoring at least once is 1 − e^(−average).
- **Ties at zero.** Many players finish at exactly 0, which is also their low quantile. The calibration check counts those ties as half in, half out.

## What it doesn't know

- Injuries, inactive lists, snap counts and players leaving games early.
- Role changes and trades, until they show up in the box scores.
- Game script, weather and the betting total.

## Run it

```sh
pip install pandas numpy scipy pyarrow
python3 scripts/build.py            # downloads nflverse stats into data/raw, tunes (~15 min), tests, writes web/data/projections.json
python3 -m http.server -d web 8000
python3 -m pytest -q tests
```

Data: [nflverse](https://github.com/nflverse) weekly player stats and schedules. For interest only; not betting advice.
