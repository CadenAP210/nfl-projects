// Forecast the current week: the earliest week of the latest season with an unplayed game.
//
//   node tools/predict.mjs --sims 10000
//
// Writes web/data/week.json (forecasts) and web/data/params.json (the fitted, pace-calibrated
// parameters the in-browser matchup tool runs on).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { simulateMany } from "../web/engine.js";
import { cutoffFor, loadModel, paramsPath, vegasProb } from "./backtest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map((s) => s.trim().split(/\s+/)));
const sims = +(args.sims || 10000);
const schedule = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "schedule.json"), "utf8"));
const latest = Math.max(...schedule.map((r) => r.season));
const open = schedule.filter((r) => r.season === latest && r.home_score == null);
const week = Math.min(...open.map((r) => r.week));
const games = schedule.filter((r) => r.season === latest && r.week === week);
const [cs, cw] = cutoffFor(schedule, latest, week);
const { P, model } = loadModel(paramsPath(cs, cw));

const out = [];
for (const g of games) {
  const t = Date.now();
  const r = simulateMany(model, g.home_team, g.away_team, sims, {
    seed: hash(g.game_id),
    neutral: g.location === "Neutral",
    playoff: g.game_type !== "REG",
  });
  const keep = (p) => ({
    id: p.id,
    name: p.name,
    team: p.team,
    passYds: p.passYds,
    passTd: p.passTd,
    int: p.int,
    rushYds: p.rushYds,
    recYds: p.recYds,
    rec: p.rec,
    anyTd: p.anyTd,
  });
  out.push({
    id: g.game_id,
    gameday: g.gameday,
    home: g.home_team,
    away: g.away_team,
    played: g.home_score != null,
    homeScore: g.home_score,
    awayScore: g.away_score,
    neutral: g.location === "Neutral",
    roof: g.roof ?? null,
    homeQb: P.players[g.home_team]?.qb?.name ?? null,
    awayQb: P.players[g.away_team]?.qb?.name ?? null,
    homeWin: +r.homeWin.toFixed(4),
    tie: +r.tie.toFixed(4),
    homeMean: +r.homeMean.toFixed(1),
    awayMean: +r.awayMean.toFixed(1),
    marginMean: +r.marginMean.toFixed(1),
    totalMean: +r.totalMean.toFixed(1),
    margins: r.margins,
    vegas: { win: vegasProb(g.home_moneyline, g.away_moneyline), spread: g.spread_line, total: g.total_line },
    players: r.players.map(keep),
  });
  process.stderr.write(`  ${g.away_team} @ ${g.home_team}  ${(r.homeWin * 100).toFixed(0)}%  ${Date.now() - t}ms\n`);
}

const dir = path.join(ROOT, "web", "data");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(
  path.join(dir, "week.json"),
  JSON.stringify({ season: latest, week, fittedThrough: { season: cs, week: cw }, sims, generated: new Date().toISOString().slice(0, 10), games: out }),
);
fs.writeFileSync(path.join(dir, "params.json"), JSON.stringify(P));
console.log(`week ${week}: ${out.length} games`);
