# NFL Elo ratings

Elo power ratings for every NFL team, run over every game since 1999, with an adjustment for who starts at quarterback. The settings were tuned on 2002–2015 only, so every game from 2016 on is graded as a true forecast against the closing Vegas lines.

Part of a family of NFL statistics projects; the first is [nfl_game_simulator](https://github.com/CadenAP210/nfl-projects/tree/main/01-game-simulator), a play-by-play simulator. This one is the simplest model that works: one number per team, updated after each game.

**Live page:** https://cadenap210.github.io/nfl-projects/02-elo/web/

## Results (2016 through week 14 of 2026, 2,956 games)

| | Picked the winner | Brier score | Log loss | Margin error (pts) |
|---|---|---|---|---|
| Elo, no quarterback adjustment | 64.2% | 0.2205 | 0.631 | 10.13 |
| Elo with quarterbacks | 65.6% | 0.2177 | 0.625 | 10.05 |
| Vegas closing line | **66.6%** | **0.2105** | **0.609** | **9.75** |

Vegas wins on every measure, which is expected: the closing line also knows about injuries, weather and news. The quarterback adjustment closes about 30% of the Brier gap overall. In the 722 games where a starter's rating was 50+ Elo points away from his team's norm (backups, rookies, stars returning), it matters most:

| 722 quarterback-change games | Picked the winner | Brier score | Margin error |
|---|---|---|---|
| Elo, no quarterback adjustment | 63.7% | 0.2270 | 10.61 |
| Elo with quarterbacks | 66.8% | 0.2162 | 10.35 |
| Vegas | 67.5% | 0.2061 | 9.94 |

## How it works

- **Win probability:** `1 / (1 + 10^(-d/400))`, where `d` is the home rating minus the away rating, plus home field, plus 30 for a team coming off a bye (13+ days of rest), plus the quarterback adjustments.
- **Update:** after each game the winner takes `K × MOV × (result − probability)` from the loser, with K = 20 and FiveThirtyEight's margin-of-victory multiplier `ln(|margin| + 1) × 2.2 / (0.001 × winner's Elo edge + 2.2)`.
- **Home field** is the league's average home margin over the previous three regular seasons, at 20 Elo per point. It has fallen from about 3 points to 2.2.
- **Between seasons** every rating is pulled 45% of the way back to 1500.
- **Quarterbacks:** each start gets a box-score score after FiveThirtyEight's QB "VALUE" (`−2.2 att + 3.7 cmp + yds/5 + 11.3 TD − 14.1 INT − 8 sacks − 1.1 rush att + 0.6 rush yds + 15.9 rush TD`). A quarterback's rating and his team's norm are slow moving averages (weight 0.05 per start). The team gets 3 Elo per point the starter is above or below the norm. First-time starters begin at the average of all earlier debuts.
- **Tuning:** a grid of 4,800 settings, scored by Brier over 2002–2015 (1999–2001 are burn-in). Nothing after 2015 was used.
- **Spread:** one Elo point is worth 0.047 points of final margin, fitted on the training seasons.

Relocated franchises (St. Louis/LA Rams, San Diego/LA Chargers, Oakland/Las Vegas Raiders) keep one history.

## The page

- Report card against Vegas, then rankings with movement since last week.
- Rating history for any team in any season since 1999, with a comparison team and hover details for every game.
- Track record: calibration for Elo and Vegas, season-by-season table, and the quarterback-change games.
- Forecasts for the upcoming games with the listed starters.
- Matchup tool: any two teams, any starting quarterbacks, home/neutral and rest, with the arithmetic shown step by step.

## Run it

```sh
pip install pandas numpy pyarrow pytest
python3 scripts/build.py          # downloads data, tunes (about a minute), writes web/data/elo.json
python3 -m http.server -d web 8000
python3 -m pytest -q tests
```

Data from [nflverse](https://github.com/nflverse): `nfldata` schedules (results, closing lines, starting quarterbacks) and `nflverse-data` player stats. Raw files are cached in `data/raw/` and not committed. Re-run `scripts/build.py` weekly in season and commit `web/data/elo.json`.

## Limits

- No injuries beyond the quarterback, no weather, no roster news.
- Quarterback scores come from box scores and aren't adjusted for the defence faced.
- Upcoming forecasts use the starters listed in the nflverse schedule, which can be out of date.

Forecasts are for interest, not betting advice.
