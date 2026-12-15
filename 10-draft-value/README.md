# What is an NFL draft pick worth?

This builds two value curves for NFL draft picks: what players at each slot have produced on the field, and what teams pay for each slot in trades. It checks them against 240 real draft-day trades and includes a trade calculator.

**Live page:** https://cadenap210.github.io/nfl-projects/10-draft-value/web/

## Findings

How many of a later pick equal the first overall pick:

| Later pick | On the field | In trades |
|---|---|---|
| 10 | 1.3 | 1.6 |
| 32 | 1.8 | 3.4 |
| 64 | 2.7 | 8.0 |
| 100 | 4.1 | 19 |

- **Teams pay too much to move up.** The trade market's curve falls far faster than on-field value:
  - Pick 64 is priced at 13% of the first pick but has produced 37% as much.
  - A mid-fifth-rounder is close to worthless in trades but has produced about a sixth of a first pick.
- **Real trades confirm it.** These are 240 draft-day trades made only of that day's picks, 2002–2016:
  - The team trading down got players worth 26.7 approximate value (AV) to the trading-up team's 19.2. The gap is +7.5 AV per trade, 95% range 3.6 to 11.6.
  - The market curve rated these trades as even (1.02). The field curve expected the down side to get 1.34× as much, and it got 1.39×.
- **Single trades are mostly luck.** Trading down won 58% of individual trades, so the edge only appears across many.
- **Future picks are discounted steeply.** Next year's pick trades at 50% (95% range 46–54%) of the same slot this year, roughly a round lower.
- **The market hasn't learned.** It priced pick 32 at 32 (out of 100) in 2002–2013 and at 26 in 2014–2025, moving further from the field curve, not closer.

## How it works

- **On the field.** Pro Football Reference's approximate value for the drafting team (nflverse `dr_av`), averaged by slot for the 2002–2016 classes (3,821 players). Players who never played count as zero.
  - Fitted curve: value = exp(−a × (pick − 1)^b), scaled so pick 1 = 100.
  - The 95% band comes from resampling whole draft classes.
- **In trades.** The same curve shape, fitted to 581 two-team, pick-only, unconditional trades (2002–2025), chosen so each trade's two sides are as close to even as possible on a log scale.
  - A future pick counts a fitted fraction per year of wait.
  - The 95% band comes from resampling whole trades.
  - The curve balances 67% of trades within 10%, and 90% within 25%.
- **Real trades.** The team trading up is the one that received the earliest pick. Each side is credited with what its drafted players did for it.

## What it leaves out

- **Rookie salaries.** Top picks cost more, so counting salary would make them look worse still.
- **Approximate value is crude and position-blind.**
- **Team-specific targets.** A team trading up may want one specific player it rates above the slot average.

## Run it

```sh
pip install pandas numpy scipy
python3 scripts/build.py            # downloads nflverse draft picks and trades into data/raw, fits and bootstraps (~6 min), writes web/data/draft.json
python3 -m http.server -d web 8000
python3 -m pytest -q tests
```

Data: [nflverse](https://github.com/nflverse) draft picks and trades. For interest only; not betting advice.
