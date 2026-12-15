# NFL statistics projects

Ten NFL models and studies built on [nflverse](https://github.com/nflverse) play-by-play and schedules. Each is tested on games it never saw, and most are graded against the closing Vegas line or nflfastR. They measure forecast accuracy and are not betting advice.

**Live site:** https://cadenap210.github.io/nfl-projects/

| | Project | Question |
|---|---|---|
| 01 | [Game simulator](01-game-simulator) | Can a snap-by-snap simulation forecast games and player stats? |
| 02 | [Elo ratings](02-elo) | How far does one rating per team, plus the starting quarterback, get you? |
| 03 | [Win probability](03-win-probability) | What are expected points and win chances in any game state? |
| 04 | [Fourth-down bot](04-fourth-down) | Go for it, kick or punt, and how often do coaches get it right? |
| 05 | [Quarterback rankings](05-qb-rankings) | Who is good once defences and small samples are accounted for? |
| 06 | [Luck vs skill](06-luck) | How much of a team's record is luck, and does it last? |
| 07 | [Player projections](07-player-projections) | What will each player do next game, and how sure can we be? |
| 08 | [Home-field advantage](08-home-field) | What is playing at home worth, and has it changed? |
| 09 | [Play-calling predictability](09-play-calling) | How often can run or pass be guessed before the snap? |
| 10 | [Draft pick value](10-draft-value) | What is each pick worth on the field and in trades? |

Each folder is self-contained, with its own README, Python package, tests, build scripts and `web/` page. Raw nflverse downloads go in each project's `data/raw/` and are not committed.

## Viewing the site locally

```bash
python3 serve.py           # then open http://127.0.0.1:8766/
```

`index.html` is the hub. Each project's page is at `NN-name/web/`.
