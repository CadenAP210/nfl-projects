# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: a static site (plain HTML, CSS and ES modules, no build step) hosted on GitHub Pages. Python (`scripts/build.py`) trains the networks with scikit-learn and exports their weights; `web/model.js` evaluates them in the browser.

## Users

Portfolio viewers first: recruiters, engineers and stats-minded readers from a GitHub profile. Secondary: football fans who want to know what a game situation is worth or replay how a game swung.

## Product Purpose

Expected points and win probability models trained from scratch on NFL play-by-play since 1999, graded on held-out seasons against nflfastR. A game-state calculator and play-by-play win probability charts run the models in the browser. Success means the held-out results sit close to nflfastR and the page reports them honestly.

## Positioning

Third member of the NFL statistics family (after the game simulator and Elo ratings). The reference model here is nflfastR rather than Vegas. These models will also drive the planned fourth-down decision project.

## Capabilities and Constraints

- Report card against nflfastR on held-out seasons.
- Calculator: down, distance, field position, quarter and clock, score, timeouts, home, second-half kickoff, pre-game spread.
- Charts for every game of the last two seasons, with the biggest swings.
- Calibration for both models and Brier score by part of the game.

## Brand Commitments

- Standing preference: conventional, clean, polished UIs; craft bar Observable/Distill and Chrome DevTools.
- Shares the NFL family look in DESIGN.md. Blue is this model; the reference model (nflfastR) is drawn in ink, since orange is reserved for Vegas.

## Evidence on Hand

Only what `scripts/build.py` writes to `web/data/`. Never present probabilities as betting advice.

## Product Principles

1. Lead with the track record, including where the reference model is better.
2. Every number on the page comes from generated data.
3. Let people poke the model directly.
4. Plain football language.

## Accessibility & Inclusion

WCAG 2.1 AA: contrast, keyboard access, charts with text equivalents, reduced motion respected.
