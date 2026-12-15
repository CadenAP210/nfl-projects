# What is home field worth in the NFL?

This measures NFL home-field advantage in every season since 1999, with both teams' strength held fixed. It asks how the edge has changed, what empty stadiums did to it, whether some teams really have more of it, and which travel and schedule effects are real. Each figure sits beside what the closing point spread priced in.

**Live page:** https://cadenap210.github.io/nfl-projects/08-home-field/web/

## Findings

Points a home team gains per game:

| Seasons | Games | On the field | In the spread |
|---|---|---|---|
| 1999–2009 | 2,913 | 2.6 ± 0.5 | 2.6 |
| 2010–2019 | 2,670 | 2.2 ± 0.5 | 2.3 |
| 2020 (mostly empty stadiums) | 269 | 0.1 ± 1.5 | 1.1 |
| 2021 through week 14 of 2026 | 1,631 | 2.0 ± 0.6 | 1.6 |

(± is a 95% range.)

- **The edge shrank, then disappeared without crowds.** In 2020 it fell to about zero and came back smaller. The market followed, and has priced a little less than the field has shown since 2021, but the gap is within noise.
- **No team has a reliably bigger home field.** Raw 2006–2025 estimates run from Pittsburgh's 4.6 down to Washington's −1.0, but most of that is noise:
  - A team's edge in odd-numbered seasons is unrelated to its edge in even-numbered ones (correlation 0.02).
  - After accounting for noise, the true spread between teams is about 0.2 points, so every team's best estimate is about 2.0–2.1.
  - The spread does give teams consistent individual edges (odd/even correlation 0.40), for differences the results don't support.
- **Travel and schedule effects, 2006–2025.** Each was estimated together with the others:
  - **West-coast teams in early Eastern kickoffs:** −2.6 ± 1.9 points for the visitor. It shows up in both decades (2.9 and 2.4), and the spread barely prices it.
  - **Rest:** each extra day of rest for the home team is worth +0.19 ± 0.14 points.
  - **Travel and division games:** longer trips (−0.6 per 1,000 miles) and division games (−0.7) probably reduce the edge, but neither is certain.
  - **Night games, domes and Denver's altitude:** none can be told from zero.
- **None of it beats the spread.** Adjusting the spread for these factors, using 2006–2015 fits, didn't improve forecasts of 2,968 later games. The average miss was 9.78 points with all eight factors, 9.76 with the kickoff effect alone, and 9.75 with the plain spread.

## How it works

- **The model.** Every game's margin = home team rating − away team rating + home edge (non-neutral sites) + factor effects + noise. Each team has its own rating every season, lightly pulled toward average.
- **Why not a plain average.** That way a good team that happens to have more home games doesn't inflate the edge, which a plain average of home margins would. Fitting the same model to the closing spread gives the market's version.
- **Team edges.** Estimated alongside a shared edge, then shrunk with an empirical Bayes correction: each raw figure is pulled toward the league by the share of its variation that's sampling noise.
- **Data.** Rest days, roofs, division flags, kickoff times and spreads come from nflverse. Travel uses great-circle distance between home-stadium cities, including the Rams, Chargers and Raiders' old homes.

## Run it

```sh
pip install pandas numpy
python3 scripts/build.py            # downloads nflverse games.csv into data/raw, writes web/data/hfa.json (a few seconds)
python3 -m http.server -d web 8000
python3 -m pytest -q tests
```

Data: [nflverse](https://github.com/nflverse/nfldata). For interest only; not betting advice.
