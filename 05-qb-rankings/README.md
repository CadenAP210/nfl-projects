# NFL quarterback rankings, with the noise taken out

A few hundred dropbacks is a small sample. This rates every NFL quarterback on EPA per dropback, adjusted for the defences he faced. Each rating is pulled toward what his history says, by as much as the sample size warrants, and comes with an honest range. It is tested on a simple question: from the first half of a season, how well does it predict each quarterback's second half?

**Live page:** https://cadenap210.github.io/nfl-projects/05-qb-rankings/web/

## The test

The test covers every quarterback with 20+ first-half dropbacks and 50+ in the second half of a regular season, 2017–2026: 346 quarterback-seasons. Settings were tuned on 2006–2016 only. A second-half average is itself noisy, so the part of each method's error that comes from play-to-play noise is subtracted. "Typical miss" is what's left, in EPA per dropback.

| Method, using the first half | Typical miss |
|---|---|
| This model: opponent-adjusted, shrunk toward his history | 0.063 |
| Plain shrinkage: first-half EPA pulled toward the league average | **0.062** |
| Passer rating, mapped to EPA by a line fitted on 2006–2016 | 0.074 |
| Everyone is average | 0.087 |
| Raw first-half EPA per dropback | 0.116 |

The model and plain shrinkage are a **statistical tie** on the test years. A bootstrap over quarterback-seasons puts the gap in their squared error between −0.0005 and +0.0008 (90%). The model is better on small samples: a miss of 0.061 against 0.067 under 150 dropbacks, and 0.051 against 0.056 at 150–249. It is worse on full half-seasons: 0.067 against 0.062 at 250+. On the 2006–2016 training years the model was ahead at every sample size, so the history part either helps less in recent seasons or this is noise.

Both are clearly better than passer rating; the bootstrap interval for that gap excludes zero. Raw EPA is the worst predictor of all, worse than calling everyone average, because small samples swing so much.

The model's 80% ranges contained the second-half result 81% of the time.

## How it works

- **The measure.** Each dropback (passes, sacks and scrambles, but not spikes) is worth nflfastR's `qb_epa`. A rating is EPA per dropback above that season's league average, at a neutral site against an average defence.
- **Within a season.** Each dropback's EPA = league average + home edge + quarterback effect + opposing defence effect + noise, solved as one ridge regression. Each quarterback's effect is pulled toward his prior, harder when the prior is surer. Defence effects are pulled toward zero.
- **Between seasons.** Ratings carry over like a Kalman filter. 80% of a quarterback's distance from the veteran average is kept, and the uncertainty grows by 0.06 each season, so gaps widen it further. A quarterback with no history starts at the league average with a spread of 0.15.
- **What a sample is worth.** A newcomer's own numbers make up half his rating after about 70 dropbacks, two games. A long-time starter needs about 330, nine games, because his past already says a lot.

## What it can't separate

- The quarterback from his line, receivers and play-caller. EPA per dropback is a team passing number with the quarterback at the centre.
- Injuries and partial games, beyond what they do to the numbers.
- Garbage time, which counts like any other snap.

## Run it

```sh
pip install pandas numpy pyarrow
python3 scripts/build.py            # downloads nflverse play-by-play into data/raw, tunes, tests, writes web/data/qb.json
python3 -m http.server -d web 8000
python3 -m pytest -q tests
```

Data: [nflverse](https://github.com/nflverse/nflverse-data) play-by-play, 1999 onward. For interest only; not betting advice.
