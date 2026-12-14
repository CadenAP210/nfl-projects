# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: a static site (plain HTML, CSS and ES modules, no build step) hosted on GitHub Pages. Python (`scripts/build.py`) downloads the data, tunes and runs the ratings, and writes one JSON file the page reads. The matchup tool recomputes the Elo arithmetic in the browser.

## Users

Portfolio viewers first: recruiters, engineers and stats-minded readers arriving from a GitHub profile, who decide in a minute or two whether the work is real. Secondary: football fans checking where their team ranks and what the ratings say about this week's games.

## Product Purpose

Elo power ratings for every NFL team, run over every game since 1999, with an adjustment for who starts at quarterback. The ratings give a win probability and a point spread for any game. Success means the out-of-sample record holds up next to the closing Vegas lines and the page shows it honestly.

## Positioning

Second member of a family of NFL statistics projects (the first is the play-by-play game simulator). Where the simulator models every play, this is the simplest model that works: one number per team, updated after each game. Its parameters were tuned only on 2002 to 2015 and every game since 2016 is graded as a true forecast.

## Operating Context

Read on a laptop or phone after following a link from a GitHub profile or README. Updated weekly in season by rerunning `scripts/build.py` and committing `web/data/elo.json`.

## Capabilities and Constraints

- Ratings for all 32 teams after every game since 1999, with relocated franchises kept as one history.
- Rankings for the current season, with movement since last week.
- Rating history chart for any season, any team, with one comparison team.
- Out-of-sample record against the closing moneyline and spread from 2016 on, by season, with calibration.
- Forecasts for the upcoming games, with the listed starting quarterbacks.
- Matchup tool: any two teams, any starting quarterbacks, home or neutral, rest; shows the arithmetic.
- Known limits to state plainly: no injuries beyond the quarterback, no weather, no roster news; quarterback ratings come from box scores only.

## Brand Commitments

- Standing preference (2026-12-12): conventional, clean, polished UIs; craft bar Observable/Distill and Chrome DevTools. No themed visual worlds.
- Shares the NFL family look recorded in DESIGN.md (copied from nfl_game_simulator): light daylight analytics, blue = model, orange = Vegas, Archivo.

## Evidence on Hand

Only what `scripts/build.py` produces in `web/data/elo.json`. No claims beyond those numbers. Never present forecasts as betting advice.

## Product Principles

1. Lead with the track record, including where Vegas does better.
2. Every number on the page comes from generated data; nothing is hand-typed.
3. Show the arithmetic: a rating gap, home field, rest and quarterback add up to a probability anyone can check.
4. Plain football language; explain modelling terms once, briefly.

## Accessibility & Inclusion

WCAG 2.1 AA: text contrast, keyboard access to every control, charts with text equivalents, reduced motion respected.
