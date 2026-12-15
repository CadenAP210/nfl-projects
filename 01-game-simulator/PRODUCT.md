# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: a static site (plain HTML, CSS and ES modules, no build step) so it can be hosted on GitHub Pages. Python fits the models offline; one JavaScript engine (`web/engine.js`) runs the simulations both in Node for the backtest and weekly forecasts and in the browser for the matchup tool.

## Users

Portfolio viewers first: recruiters, engineers and stats-minded readers who arrive from a GitHub profile and decide in a minute or two whether the work is real. They want to see how accurate the simulator has been before anything else. Secondary: football fans checking this week's forecasts or running a matchup of their own.

## Product Purpose

A play-by-play NFL game simulator. Every play's call, outcome, yardage, clock use and fourth-down decision is drawn from models fitted to nflverse play-by-play, weighted toward recent weeks. Thousands of simulated games give win probabilities, score distributions and player stat ranges. Success means the walk-forward backtest holds up next to the closing Vegas lines, and the page shows that honestly.

## Positioning

It simulates the game play by play instead of fitting a rating to final scores, so the same simulations that give a win probability also give player stat ranges, and anyone can rerun them in the browser. Every past forecast was made using only data available before kickoff.

## Operating Context

Read on a laptop or phone after following a link from a GitHub profile or README. Updated weekly in season by a refresh script (`scripts/refresh.sh`) that downloads new data, fits the current week, reruns the backtest and forecasts, then commits the generated JSON.

## Capabilities and Constraints

- Backtest: every game from the 2023 season onward, each simulated with parameters fitted only on plays before its week, graded against results and closing moneylines, spreads and totals.
- Weekly forecasts: win probability, score and margin distributions, and player projections (10th/50th/90th percentile) for the current week.
- Matchup tool: pick any two teams (home, away or neutral site) and run simulations in the browser in a Web Worker.
- Data: nflverse play-by-play 2016 onward and the nflverse schedule with lines. Raw data stays out of the repository.
- Known limits to state plainly: no injury or roster news beyond each team's recent usage, no weather, and the starting QB is whoever took the most dropbacks in the team's latest game.

## Brand Commitments

- Standing preference (2026-12-12): conventional, clean, polished UIs; craft bar Observable/Distill and Chrome DevTools. No themed visual worlds.
- This is the first of a family of NFL statistics projects that share one look, distinct from the author's other projects (dark workbench). DESIGN.md records the family rules.

## Evidence on Hand

Only what the backtest produces (`web/data/backtest.json`) and the weekly forecast (`web/data/week.json`). No testimonials, betting results or claims beyond those numbers. Never present the simulator as betting advice.

## Product Principles

1. Lead with the track record, including where Vegas does better.
2. Every number on the page traces back to generated data; nothing is hand-typed.
3. Show uncertainty as ranges and distributions, not single picks.
4. Plain football language; explain modelling terms once, briefly.

## Accessibility & Inclusion

WCAG 2.1 AA: text contrast, keyboard access to the matchup tool, charts with text equivalents, reduced motion respected.
