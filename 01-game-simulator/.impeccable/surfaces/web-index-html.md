---
version: 1
slug: "web-index-html"
primary_target: "web/index.html"
related_targets: []
---

# Surface: web/index.html

Mode: Read (track record, forecasts, method) with one Operate section (matchup tool).
Audience: portfolio viewers first, fans second (see PRODUCT.md).
Job: show how accurate the simulator has been against Vegas, then this week's forecasts, then let the visitor run any matchup.
Proof: web/data/backtest.json, web/data/week.json only.

## Direction contract

THESIS: A forecast page that opens with its own report card, Vegas comparison included. It refuses both the sportsbook picks grid and the dark terminal look of the author's other projects.

OWN-WORLD: Light analytics page in daylight: cool off-white ground #f5f6f8, white panels with 1px #dde2e8 rules, ink #121820, secondary #586271. Blue #257de0 always means the simulator, orange #f47230 always means Vegas. One family, Archivo: semi-condensed bold for headings and figures, normal width for body, tabular numerals everywhere. Team names as three-letter abbreviations, no logos.

STORY: The visitor reads the scorecard (simulator vs Vegas on the same games), checks calibration, scans this week's games with sim and Vegas side by side, opens a game for player ranges, runs a matchup of their own, and reads how it works and its limits.

FIRST VIEWPORT: Narrow header bar (name, section links). Below, a two-column band: left, the title and a two-sentence description, plus a "Run a matchup" button; right, the scorecard table with simulator and Vegas columns for win-pick accuracy, Brier score, and spread error over all backtest games. The calibration chart starts below the fold.

FORM: seed: none (pinned) "these projects should have a similar vibe different then the others"; the user's standing preference "conventional for all" (Observable/Distill and DevTools craft bar) pins the canon world, and the confirmed interview answer "Portfolio viewers" with the page to "lead with past accuracy" pins the first surface: report card first, then forecasts, matchup and method.

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
