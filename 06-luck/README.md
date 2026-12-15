# How much of an NFL record is luck?

This splits each NFL team's record into what its scoring earned and what bounced its way. It measures how fast that luck disappears, and tests whether removing it predicts games better. Every season since 1999 is covered.

**Live page:** https://cadenap210.github.io/nfl-projects/06-luck/web/

## Findings

- **About a third of the spread in records is luck.** In a 17-game season, team records spread out by about 3.3 wins (one standard deviation). About 2.6 of that comes from real differences in quality and 2.0 from chance, which puts skill at roughly 63% of the variance. Skill and luck count equally after about 9 games, and the share has hardly moved since 1999.
- **Luck doesn't last.** A team's luck one season predicts a change of −1.05 wins the next season per win of luck, so it reverses almost completely. 69 teams had two or more wins of good luck; on average they won 2.8 fewer games the next year. The 60 with two or more wins of bad luck won 2.3 more. Close-game luck correlates 0.01 from one season to the next, and fumble recoveries 0.04.
- **Points beat wins, by a little.** Second-half games from 2016 to 2026 (1,427 games) were forecast from each team's first half:

| Judging teams by | Brier score | Winner picked |
|---|---|---|
| Points, fumble luck removed | 0.2229 | 64% |
| Points scored and allowed | 0.2235 | 64% |
| Win-loss record | 0.2264 | 64% |
| Home team always | 0.2467 | 56% |
| Vegas closing spread | **0.2022** | **69%** |

Points edge out the record, but a bootstrap's 90% interval for the gap just crosses zero (−0.0064 to +0.0005). Removing fumble luck helps by a hair, within the noise. Vegas is far ahead, since it knows about quarterbacks, injuries and everything else this ignores. The point is how much signal is in a record, not to beat the market.

## How luck is measured

- **Close-game luck** = actual wins − Pythagorean wins. The Pythagorean formula is points for^x / (points for^x + points against^x), with x = 2.63 fitted on 2002–2015 seasons. Most of this luck comes from one-score games.
- **Fumble luck.** The fumbling team keeps the ball about 51% of the time. Each recovery above or below the league rate counts against the team or in its favour, whether on its own fumbles or its opponents'. Each one is worth 3.3 points, the gap in expected points between keeping and losing the ball. Those points are removed and the Pythagorean wins recomputed. Fumble luck is usually a few tenths of a win, much smaller than close-game luck.
- **Luck-free wins** = Pythagorean wins on fumble-neutral points.
- **Skill share.** If every game were a coin flip, win percentage after n games would spread out with a standard deviation of √(0.25/n). The extra spread in real records is team quality.

## Limits

- Some teams may be good in close games for real reasons. The year-to-year correlation says it is close to zero on average.
- Injuries and schedule strength aren't counted as luck; they show up in the points.
- Dropped interceptions, missed kicks and penalty calls are luck too, but aren't measured separately.

## Run it

```sh
pip install pandas numpy scipy pyarrow
python3 scripts/build.py            # downloads nflverse data into data/raw, fits, tests, writes web/data/luck.json
python3 -m http.server -d web 8000
python3 -m pytest -q tests
```

Data: [nflverse](https://github.com/nflverse) results, closing spreads and play-by-play. For interest only; not betting advice.
