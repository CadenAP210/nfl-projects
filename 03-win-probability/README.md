# NFL win probability

Expected points and win probability models trained from scratch on NFL play-by-play since 1999, graded on held-out seasons against [nflfastR](https://github.com/nflverse/nflfastR), the standard public model. The page has a game-state calculator and play-by-play win probability charts for every game of the last two seasons; both models run in the browser.

Third in a family of NFL statistics projects, after [nfl_game_simulator](https://github.com/CadenAP210/nfl-projects/tree/main/01-game-simulator) and [nfl_elo](https://github.com/CadenAP210/nfl-projects/tree/main/02-elo).

**Live page:** https://cadenap210.github.io/nfl-projects/03-win-probability/web/

## Results

Trained on 954,923 snaps from 1999–2022. Graded on 2023 through week 14 of 2026 (1,060 games), which the models never saw.

| Measure (lower is better) | This model | nflfastR |
|---|---|---|
| Win probability, Brier score (154,083 snaps) | 0.1502 | **0.1492** |
| Win probability, log loss | 0.453 | **0.450** |
| Next score, log loss (154,424 snaps) | 1.282 | **1.268** |
| Expected points, average miss vs the actual next score | **3.61** | 3.69 |
| 4th quarter within 8 points, Brier (21,084 snaps) | 0.1647 | **0.1631** |

nflfastR is slightly ahead on the probability measures, in every quarter, by about 0.001 Brier. Both are well calibrated. This model's expected points sit a little closer to the real next score on average.

## How it works

- **Labels.** Each snap gets the next score in the same half from the offence's side (its touchdown, field goal or safety, the same for the other team, or none) and whether the offence won the game.
- **Expected points.** A network with hidden layers of 48 and 24 units predicts the seven next-score chances from down, distance, field position, time left in the half, timeouts and home field. Expected points weights 7, 3, 2, 0, −2, −3, −7 by those chances.
- **Win probability.** A second network of the same shape uses the snap's expected points, score, clock, overtime, timeouts, down and distance, home field, who gets the second-half kickoff, and the pre-game spread. The spread fades with time remaining. Two inputs scale the lead by the time left, which is what lets a 10-point lead with a minute to go read as 99.7%. A last input counts the seconds a leading team could kneel off, given the down and the defence's timeouts. Without it, a 1-point lead with the ball and under a minute left came out at about 75%; teams in that spot almost always win.
- **Ensemble.** Each model averages three networks trained from different random starts.
- **Browser.** `web/model.js` reimplements the features and the forward pass. `tests/model.test.mjs` checks it against the Python model on 300 held-out snaps.

nflfastR's numbers are the `vegas_wp` and next-score probabilities published in nflverse play-by-play, which also use the spread.

## Run it

```sh
pip install pandas numpy pyarrow scikit-learn pytest
python3 scripts/build.py              # downloads ~500 MB of play-by-play, trains (about a minute), writes web/data/
python3 -m http.server -d web 8000
python3 -m pytest -q tests && node --test tests/
```

`scripts/build.py` writes `web/data/model.json` (network weights), `web/data/report.json` (test results), `web/data/games-<season>.json` (win probability for each snap of the last two seasons) and `tests/fixture.json`. Raw play-by-play is cached in `data/raw/` and not committed.

## Limits

- Team strength enters only through the pre-game spread. There's nothing about the players, the weather, injuries during the game, or the kickers.
- Only snaps are rated; the charts skip kickoffs and extra points.
- The same models are used for every season from 1999 on. There's no era adjustment, because adding one made validation worse.

Probabilities are for interest, not betting advice.
