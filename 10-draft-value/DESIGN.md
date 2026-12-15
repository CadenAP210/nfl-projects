---
name: NFL statistics family (from nfl_game_simulator)
description: Light analytics family look for the NFL statistics projects, copied from nfl_game_simulator. Here blue is this model; nflfastR, the reference model, is drawn in ink.
colors:
  ground: "#f5f6f8"
  panel: "#ffffff"
  rule: "#dde2e8"
  rule-strong: "#c5ccd5"
  track: "#e6e9ee"
  ink: "#121820"
  ink-hover: "#2a3440"
  ink-2: "#4f5967"
  ink-3: "#626b77"
  sim: "#257de0"
  sim-ink: "#1b64be"
  sim-wash: "#e8f1fc"
  sim-select: "#cfe2f9"
  vegas: "#f47230"
  error: "#b42318"
typography:
  display:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "clamp(2.2rem, 4.2vw, 3.4rem)"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 82"
  headline:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 82"
  title:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.12rem"
    fontWeight: 650
    lineHeight: 1.12
    fontVariation: "'wdth' 82"
  figure:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 650
    fontFeature: "'tnum' 1"
    fontVariation: "'wdth' 82"
  body:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
    fontFeature: "'tnum' 1"
  label:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "0.85rem"
    fontWeight: 600
    fontFeature: "'tnum' 1"
rounded:
  pill: "4px"
  tip: "5px"
  radius: "6px"
spacing:
  wrap: "1160px"
  gutter: "24px"
  gutter-sm: "16px"
  panel-pad: "22px 24px"
  grid-gap: "28px"
  section: "72px"
  band: "64px"
components:
  button:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
    rounded: "{rounded.radius}"
    padding: "11px 18px"
    height: "44px"
  button-hover:
    backgroundColor: "{colors.ink-hover}"
  button-disabled:
    backgroundColor: "{colors.ink-3}"
  panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.radius}"
    padding: "{spacing.panel-pad}"
  scorecard:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.radius}"
    padding: "22px 24px 18px"
  select:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius}"
    padding: "9px 34px 9px 12px"
    height: "44px"
  pick-right:
    backgroundColor: "{colors.sim-wash}"
    textColor: "{colors.sim-ink}"
    rounded: "{rounded.pill}"
    padding: "1px 6px"
  pick-wrong:
    backgroundColor: "{colors.track}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "1px 6px"
  tooltip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
    rounded: "{rounded.tip}"
    padding: "7px 10px"
---

# Design System: NFL statistics family

## Overview

**Creative North Star: "The Daylight Report Card"**

This is the shared family look for a series of NFL statistics projects, and this simulator is its first member. Each project in the family opens with its own report card: a plain table that grades the model against the market on the same games, including the rows where the market wins. Everything after that (charts, this week's games, tools, method) is evidence for or against that table.

The world is a light analytics page in daylight: a cool off-white ground, white panels separated by hairline rules, near-black ink, and two signal colors that never change meaning across the family. Blue is the model. Orange is Vegas. One typeface, Archivo, carries everything; it narrows to a semi-condensed bold for headings and figures and stays at normal width for reading. Numerals are tabular everywhere so columns of figures line up without effort.

The family deliberately departs from the author's other projects, which use a dark workbench look. It also refuses the sportsbook picks grid: no odds-board colors, no team logos, no hype. Teams appear as three-letter abbreviations.

**Key Characteristics:**
- Light cool ground (#f5f6f8) with white panels and 1px rules; depth comes from rules, not shadows.
- Blue #257de0 is the model or simulator, orange #f47230 is Vegas or the market, in every project.
- Archivo variable, semi-condensed (wdth 82) bold for headings and figures, normal width for body.
- Tabular numerals on the root, inherited by every table, chart label and figure.
- Report card first: the first viewport pairs the title with a model-versus-market scorecard.
- Honest comparison: the better value is full ink, the worse value is grey, whichever side it falls on.

## Colors

A neutral daylight palette of cool greys carries the page; exactly two hues carry meaning, and each means one thing.

### Primary
- **Simulator Blue** (#257de0): the model. Chart lines and dots, distribution bars, win-probability fills, coverage fills, the scorecard's simulator key. Never decorative and never used for the market.
- **Simulator Ink** (#1b64be): the readable text-weight form of the blue for links, summary toggles, the focus ring, checkbox accent and the "Simulator right" pick label.
- **Simulator Wash** (#e8f1fc): background for the "Simulator right" pick label. Selection highlight uses a slightly deeper wash (#cfe2f9).

### Secondary
- **Vegas Orange** (#f47230): the market. Vegas spread lines in histograms, the Vegas marker on win-probability bars (ringed by a 2px panel-white halo), the scorecard's Vegas key. Used only as a mark or line, never as text or a fill area.

### Neutral
- **Daylight Ground** (#f5f6f8): page background and the matchup form's inset field.
- **Panel White** (#ffffff): panels, scorecard, game cards, header bar and full-width bands.
- **Hairline Rule** (#dde2e8): every border, table row rule and chart gridline.
- **Strong Rule** (#c5ccd5): table header underlines, totals rules, the calibration diagonal, select borders, the dashed empty state.
- **Track Grey** (#e6e9ee): empty part of bars and meters; the "Simulator wrong" pick label.
- **Ink** (#121820): text, primary button, tooltip, the final-score line in charts. Button hover is #2a3440.
- **Ink 2** (#4f5967): ledes, secondary text, nav links, table headers.
- **Ink 3** (#626b77): captions, notes, axis text, the worse value in a comparison, the underdog percentage.
- **Error Red** (#b42318): form error text only.

### Named Rules
**The Two Signals Rule.** Blue is always the model and orange is always the market, in every project in the family. No other hue encodes data; a third series is drawn in ink or grey.

**The Honest Comparison Rule.** When two values compete, the better one is full ink at the regular weight and the worse one drops to Ink 3 at weight 500, decided per row from the data, never fixed to a side. The simulator does not get the ink when Vegas did better.

## Typography

**Display, Body and Label Font:** Archivo (self-hosted variable woff2, wdth 62 to 125, wght 100 to 900), fallback system-ui, sans-serif. One family for the whole page: semi-condensed for anything that is a heading or a figure, normal width for reading. Tabular numerals are set on the root.

### Hierarchy
- **Display** (700, clamp(2.2rem, 4.2vw, 3.4rem), 1.12, -0.02em, wdth 82, max 14ch, balanced): the page title, once.
- **Headline** (700, 2rem, 1.12, -0.01em, wdth 82): section headings.
- **Title** (650, 1.12rem, 1.12, wdth 82): panel and method sub-headings; card titles at 1rem; the scorecard title at 700, 1.35rem.
- **Figure** (650, 1.5rem, wdth 82; 1.25rem under 640px): scorecard values. Team pairs in game rows at 650, 1.22rem, wdth 82; headline result figures at 700, 2.5rem, wdth 82.
- **Body** (400, 16px, 1.55): prose capped at 54 to 70ch; ledes at 1.08rem in Ink 2.
- **Label** (600, 0.84 to 0.85rem, Ink 2): table and form headers. Notes and captions at 0.84 to 0.93rem in Ink 3; chart text 12px (17px under 640px, since SVGs scale down).

**The Narrow Figures Rule.** Headings and numbers that are read as figures use `font-stretch: 82%`; labels and body beside them reset to `font-stretch: 100%`.

## Layout

Single centered column (max 1160px, 24px side padding, 16px under 640px). The page alternates ground-colored sections (72px vertical padding) with full-width white bands (64px, ruled top and bottom), so the rhythm reads as alternating sheets rather than stacked cards.

The first viewport is a two-column intro (1fr / 1.05fr, 56px gap): title, two-sentence lede and one primary action on the left; the scorecard on the right. Below it come the track record (calibration and seasons in a 2-up grid, 28px gap), this week's games as a list of expandable rows, the matchup tool, and a two-column method section (48px gap).

A sticky 56px white header with the brand and section links stays at the top; anchor scrolling is padded 72px (100px under 640px).

Breakpoints: 980px collapses every grid to one column and restacks game rows into teams / win bar / line and total; 640px tightens padding, wraps the header, and makes form fields full width.

## Elevation & Depth

Flat by default. Panels, bands, cards and the header separate from the ground with 1px rules and the white-on-grey tone step, not shadows.

**Shadow Vocabulary**
- `0 1px 2px rgba(18,24,32,0.04), 0 8px 24px -12px rgba(18,24,32,0.12)`: the scorecard only, lifting the report card a hair above the intro.
- `0 4px 14px rgba(18,24,32,0.25)`: the floating chart tooltip.
- `0 0 0 2px #ffffff`: the halo that separates the Vegas marker from the blue fill beneath it.

**The One Lifted Card Rule.** Only the report card casts an ambient shadow; everything else sits flat on rules.

## Shapes

One gentle radius (6px) for panels, cards, buttons, selects and nav hover states. Smaller radii for small things: 4px pick labels, 5px tooltip, 3px focus ring corners. Bars and tracks round their ends to half their height (10px track at 5px, 12px track at 6px). Legend keys are 10px circles; chart legend swatches are 14 by 3px strokes. The only icon is a stroked chevron (1.6px stroke, round caps) that rotates 180 degrees when its row or table opens.

## Components

**Primary Button.** Solid ink, quiet and certain. Ink background, white 600-weight text at 0.98rem, 6px radius, 11px 18px padding, 44px minimum height; hover lightens to #2a3440 over 150ms; disabled goes to Ink 3 with a progress cursor. One per view. The secondary action is a plain text link in Simulator Ink beside it.

**Scorecard (signature).** A white figure with the one ambient shadow: title (700, 1.35rem, condensed), a grey scope line, then a three-column table (measure, Simulator, Vegas) with colored keys in the header. Measure names stay normal width with a small grey hint ("lower is better"); values are condensed 1.5rem figures styled by the Honest Comparison Rule. A grey note follows.

**Panel.** White, 1px rule, 6px radius, 22px 24px padding (18px 16px on small screens). A condensed title, a short Ink 2 explanation, then a chart and a "Show as a table" disclosure in Simulator Ink with a rotating chevron.

**Data Table.** Collapsed borders, right-aligned numbers, left-aligned first column, 1px hairline rows, a strong rule under the header, nowrap cells inside a horizontal scroller. Totals rows go to 650 weight with a strong top rule.

**Game Row.** A full-width button inside a white ruled card: date, condensed team pair with a grey "at", the win-probability bar, line and total columns, and a chevron. Hover tints to #f2f5f9. Opening it reveals a ruled detail area with the score distribution and player ranges.

**Win-Probability Bar.** A 12px track grey bar filled in Simulator Blue from the favorite's side, a white center tick, and a 3px orange Vegas marker with a white halo. Percentages flank it: the favorite in ink, the underdog in Ink 3.

**Pick Label.** A 0.78rem 600-weight inline label, 4px radius: "Simulator right" in Simulator Ink on Simulator Wash, "Simulator wrong" in Ink 2 on Track Grey.

**Select and Form.** The matchup form is an inset ground-colored field with a 1px rule. Selects are white, 1px Strong Rule border (Ink 3 on hover), 6px radius, 44px tall, with a drawn chevron. Labels sit above in 600-weight Ink 2. Checkboxes take the Simulator Ink accent. Status text sits below in Ink 2, error in Error Red.

**Tooltip.** Ink background, white 0.84rem text, 5px radius, 7px 10px padding, 240px max width.

Focus everywhere is a 2px Simulator Ink outline offset 2px. Reduced motion removes all transitions.

## Do's and Don'ts

### Do:
- **Do** use #257de0 for the model and #f47230 for Vegas or the market in every NFL statistics project, and nothing else for data color.
- **Do** open each project with a report card that grades the model against the market on the same games, in the first viewport.
- **Do** style comparisons by the data: better value in Ink (#121820), worse value in Ink 3 (#626b77) at weight 500.
- **Do** set `font-variant-numeric: tabular-nums` on the root and set headings and figures at `font-stretch: 82%`.
- **Do** keep the ground #f5f6f8 with white panels on 1px #dde2e8 rules.
- **Do** pair every chart with a text table behind a "Show as a table" disclosure.
- **Do** keep touch targets at 44px minimum for buttons, selects and checkbox labels.

### Don't:
- **Don't** use the dark workbench look of the author's other projects; this family is light.
- **Don't** use team logos, team colors or sportsbook styling; teams are three-letter abbreviations.
- **Don't** render orange as text or a filled area; it is a marker or line.
- **Don't** add a second family or a system display face; Archivo carries every role.
- **Don't** add shadows to panels or cards; the scorecard and tooltip are the only shadowed elements.
- **Don't** pin the ink to the simulator's column; the Vegas value gets the ink when it is better.
