# NFL fourth-down bot

Go for it, kick, or punt? For any fourth down, this works out the offence's chance of winning after each choice and picks the highest. It then grades every NFL fourth down since 2016 against that call.

**Live page:** https://cadenap210.github.io/nfl-projects/04-fourth-down/web/

## How it decides

Each option becomes a set of possible next situations with a chance on each. The win probability model from [nfl_win_probability](https://github.com/CadenAP210/nfl-projects/tree/main/03-win-probability) rates every one, and when the other team gets the ball the situation is flipped and rated from its side.

- **Go for it:** a logistic model gives the chance of converting from the distance and field position. Where the play ends, whether it converts or fails, comes from the yards gained on third and fourth downs at that distance, 2010–2022. A touchdown counts as 7 points and a kickoff.
- **Field goal:** a curve in kick distance fitted on 2015–2022 attempts. A make adds 3 points and a kickoff. A miss gives the other team the ball at the spot of the kick, or its own 20.
- **Punt:** a curve for where the receiving team starts, return included. There is no punting from inside the opponent's 30.
- Kickoffs start at the receiving team's 31 from 2024 on, after the new kickoff rule, and at its 25.5 before.

A call is **clear** when the best option beats the next by 1.5 points of win probability or more.

## The ingredients, graded on 2023–2026

All three are fitted on earlier seasons and scored on plays they never saw.

| Piece | Bot | Simple average |
|---|---|---|
| Conversion chance, Brier (3,132 fourth-down tries) | **0.2231** | 0.2255 (league rate by distance) |
| Field goal chance, Brier (4,286 kicks) | 0.1136 | **0.1130** (rate by 5-yard bucket) |
| Punt landing spot, mean miss in yards (7,873 punts) | **7.1** | 11.2 (average spot) |

The field-goal curve loses narrowly to plain buckets. Kickers since 2023 have made long kicks more often than the 2015–2022 data predicts: about 66–74% where the curve says 55–65%. So the bot leans a little against kicking from 50 yards and out.

## Coaches against the bot, 2016–2025

The grading covers 37,076 fourth downs where the offence ran a play, punted or kicked a field goal. Overtime and the last two minutes of the fourth quarter are left out. In those spots the clock and timeouts matter more than the win probability model can see.

- Teams made the bot's call 70% of the time.
- When kicking was clearly right, they kicked 99% of the time.
- When going for it was clearly right, they went for it 47% of the time. That share rose from 32% in 2016 to 58% in 2025.
- The win probability given up on calls that differed from the bot's adds up to about 13 wins a season across the league.

These are the model's numbers, not truth. It ignores who is playing, the weather and the chance of a fake or a block. A coach who knows their kicker or their offensive line can be right to disagree.

## What it leaves out

- Who is on the field. The pre-game spread is the only measure of the two teams.
- Wind and weather.
- Turnovers on the play itself, penalties, fakes and blocked kicks, beyond what is already in the averages.

## Run it

```sh
pip install pandas numpy scikit-learn pyarrow
python3 scripts/build.py            # downloads nflverse play-by-play into data/raw, fits, grades, writes web/data
python3 -m http.server -d web 8000
python3 -m pytest -q tests && node --test tests/*.mjs
```

`web/fourth.js` recomputes every decision in the browser. A test checks it against the Python grading on 60 real fourth downs.

Data: [nflverse](https://github.com/nflverse/nflverse-data) play-by-play. For interest only; not betting advice.
