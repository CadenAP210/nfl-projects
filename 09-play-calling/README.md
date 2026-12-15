# How predictable is NFL play calling?

This measures how often a model that sees what a defence sees before the snap can guess run or pass. It also shows which offences are easiest to read and whether being predictable costs them anything. It covers every call from 2014 through week 14 of 2026.

**Live page:** https://cadenap210.github.io/nfl-projects/09-play-calling/web/

## Guessing the call

There are 436,433 calls, each guessed by a model trained only on the four seasons before it. Each row knows everything in the rows above:

| What the guesser knows | Guessed right | Log loss |
|---|---|---|
| Nothing (always guess pass) | 61.1% | 0.668 |
| Down, distance, field position | 65.6% | 0.588 |
| Plus score, clock, timeouts, pregame favourite | 71.2% | 0.524 |
| **Plus shotgun and no-huddle** | **74.7%** | **0.498** |
| Plus the offence's own habits | 74.6% | 0.499 |

- **Formation is the biggest single tell.** In 2023–2026, teams passed 74% of the time from shotgun and 31% from under centre.
- **Knowing the team adds nothing once the formation is known.** A team's tendencies already show up in how often it lines up in shotgun.

## Findings

- **Some offences are consistently easier to read.** In 2026 the guesser reads New Orleans right on 80% of calls and Kansas City on 69%. A team's predictability correlates 0.43 from one season to the next, about as strongly as its pass rate over expected (0.45).
- **Being predictable doesn't measurably hurt.** Across 384 team-seasons from 2014 to 2025:
  - More predictable offences scored only slightly worse (correlation −0.11, 95% range −0.21 to −0.01).
  - Holding game script fixed (share of calls made while trailing by 9+), 5 points more predictability goes with −0.003 ± 0.008 expected points per play, which is nothing.
  - Predictability says nothing about next season's scoring (−0.07).
- **Surprise does show up play by play.** Passes thrown when the guesser expected a run (under 40%) averaged +0.12 expected points. Passes when a pass was all but certain (80%+) averaged −0.00. Runs hovered around −0.04 whatever was expected.
- **Those groups aren't like for like.** Surprise passes are mostly early-down play-action, and expected passes are mostly third-and-long. So this shows where surprise happens, not proof that surprise causes the gain.

## How it works

- **The guesser.** Gradient-boosted trees (scikit-learn `HistGradientBoostingClassifier`) give the chance a call is a pass.
- **What counts as a pass.** Dropbacks, including sacks and scrambles. Kneels and spikes are excluded.
- **Team habits.** The offence's pass rate over expected so far that season and the season before, using earlier games only. It's shrunk toward average by 150 calls.
- **Out-of-sample testing.** Each season is predicted by a model trained on the four seasons before it. Shotgun is recorded reliably from 2006, so scoring starts in 2014.
- **The explorer.** The page's situation explorer uses a formation-level model fitted on 2023–2026.

## What it doesn't see

- **Personnel, motion and receiver alignment.** Defences read these too, so the real defensive guess is better than 74.7%.
- **Run-pass options.** These are scored as whatever the quarterback did.

## Run it

```sh
pip install pandas numpy scikit-learn pyarrow
python3 scripts/build.py            # downloads nflverse play-by-play into data/raw (~500 MB), fits ~70 models (~10 min), writes web/data/calls.json
python3 -m http.server -d web 8000
python3 -m pytest -q tests
```

Data: [nflverse](https://github.com/nflverse/nflverse-data) play-by-play. For interest only; not betting advice.
