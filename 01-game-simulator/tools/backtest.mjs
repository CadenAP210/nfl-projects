// Walk-forward backtest: every game from --from on is simulated with parameters fitted only on
// plays before its week, then graded against the result and the closing Vegas lines.
//
//   node tools/backtest.mjs --from 2023 --sims 2000
//
// Writes web/data/backtest.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { applyScenario, buildModel, simulateMany } from "../web/engine.js";
import { calibratePace } from "./calibrate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PARAMS = path.join(ROOT, "data", "params");

export function cutoffFor(schedule, season, week) {
  if (week > 1) return [season, week - 1];
  return [season - 1, Math.max(...schedule.filter((r) => r.season === season - 1).map((r) => r.week))];
}

export function paramsPath(season, week) {
  return path.join(PARAMS, `${season}_${String(week).padStart(2, "0")}.json`);
}

export function loadModel(file) {
  const P = JSON.parse(fs.readFileSync(file, "utf8"));
  calibratePace(P);
  return { P, model: buildModel(P) };
}

// American odds to probability, with the bookmaker's margin removed.
export function vegasProb(homeMl, awayMl) {
  if (homeMl == null || awayMl == null) return null;
  const p = (ml) => (ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100));
  const h = p(homeMl);
  const a = p(awayMl);
  return h / (h + a);
}

// What the game would have looked like had the real starting quarterbacks and the weather been
// entered in the what-if controls. Only facts known at kickoff are used.
export function informedScenario(model, info) {
  if (!info) return null;
  const qb = {};
  for (const [team, starter] of Object.entries(info.qb || {})) {
    if (model.rosters[team] && starter.id !== model.rosters[team].qb?.id) qb[team] = starter.id;
  }
  return { qb, weather: info.weather };
}

const playerRanges = (r) =>
  r.players.map((p) => ({
    id: p.id,
    name: p.name,
    team: p.team,
    passYds: [p.passYds.p10, p.passYds.p90],
    rushYds: [p.rushYds.p10, p.rushYds.p90],
    recYds: [p.recYds.p10, p.recYds.p90],
    mean: [p.passYds.mean, p.rushYds.mean, p.recYds.mean],
  }));

function simulateGames(job) {
  const { model } = loadModel(job.file);
  return job.games.map((g) => {
    const opts = { seed: hash(g.game_id), neutral: g.location === "Neutral", playoff: g.game_type !== "REG" };
    const r = simulateMany(model, g.home_team, g.away_team, job.sims, opts);
    const sc = informedScenario(model, job.info?.[g.game_id]);
    const scModel = sc && model.P.adjust ? applyScenario(model, sc) : null;
    const ir = scModel && scModel !== model ? simulateMany(scModel, g.home_team, g.away_team, job.sims, opts) : r;
    return {
      id: g.game_id,
      season: g.season,
      week: g.week,
      type: g.game_type,
      home: g.home_team,
      away: g.away_team,
      homeScore: g.home_score,
      awayScore: g.away_score,
      simWin: +r.homeWin.toFixed(4),
      simMargin: +r.marginMean.toFixed(2),
      simTotal: +r.totalMean.toFixed(2),
      simHome: +r.homeMean.toFixed(2),
      simAway: +r.awayMean.toFixed(2),
      vegasWin: vegasProb(g.home_moneyline, g.away_moneyline),
      spread: g.spread_line,
      total: g.total_line,
      players: playerRanges(r),
      informed: {
        qbChanged: Object.keys(sc?.qb || {}),
        weather: sc?.weather || null,
        simWin: +ir.homeWin.toFixed(4),
        simMargin: +ir.marginMean.toFixed(2),
        simTotal: +ir.totalMean.toFixed(2),
        players: ir === r ? null : playerRanges(ir),
      },
    };
  });
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ------------------------------------------------------------------ grading

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const clampP = (p) => Math.min(0.995, Math.max(0.005, p));

export function grade(rows, actuals) {
  const decided = rows.filter((r) => r.homeScore !== r.awayScore);
  const outcome = (r) => (r.homeScore > r.awayScore ? 1 : 0);
  const brier = (key) => mean(decided.map((r) => (r[key] - outcome(r)) ** 2));
  const logloss = (key) => mean(decided.map((r) => -Math.log(outcome(r) ? clampP(r[key]) : 1 - clampP(r[key]))));
  const hit = (key) => mean(decided.map((r) => ((r[key] > 0.5) === (outcome(r) === 1) ? 1 : 0)));
  const withLines = decided.filter((r) => r.vegasWin != null);
  const subset = (key, list) => ({
    brier: mean(list.map((r) => (r[key] - outcome(r)) ** 2)),
    logloss: mean(list.map((r) => -Math.log(outcome(r) ? clampP(r[key]) : 1 - clampP(r[key])))),
    accuracy: mean(list.map((r) => ((r[key] > 0.5) === (outcome(r) === 1) ? 1 : 0))),
  });
  const lined = rows.filter((r) => r.spread != null && r.total != null);
  const margin = (r) => r.homeScore - r.awayScore;
  const total = (r) => r.homeScore + r.awayScore;

  // Calibration: games grouped by the simulator's home win probability.
  const bins = [];
  for (let b = 0; b < 10; b++) {
    const lo = b / 10;
    const inBin = decided.filter((r) => r.simWin >= lo && (r.simWin < lo + 0.1 || (b === 9 && r.simWin <= 1)));
    if (inBin.length) bins.push({ lo, hi: lo + 0.1, n: inBin.length, predicted: mean(inBin.map((r) => r.simWin)), actual: mean(inBin.map(outcome)) });
  }

  // Player ranges: how often the real stat landed inside the simulated 10th-90th percentile range.
  const coverage = { passYds: [0, 0], rushYds: [0, 0], recYds: [0, 0] };
  for (const r of rows) {
    const box = actuals[r.id];
    if (!box) continue;
    for (const p of r.players) {
      const line = box[p.id] || [0, 0, 0];
      const checks = [["passYds", 0, p.mean[0] > 100], ["rushYds", 1, p.mean[1] > 25], ["recYds", 2, p.mean[2] > 25]];
      for (const [k, i, relevant] of checks) {
        if (!relevant || !box[p.id]) continue; // only players who appeared, in their main role
        coverage[k][1]++;
        if (line[i] >= p[k][0] && line[i] <= p[k][1]) coverage[k][0]++;
      }
    }
  }

  return {
    games: rows.length,
    decided: decided.length,
    sim: { brier: brier("simWin"), logloss: logloss("simWin"), accuracy: hit("simWin") },
    head: {
      games: withLines.length,
      sim: subset("simWin", withLines),
      vegas: subset("vegasWin", withLines),
    },
    spread: {
      games: lined.length,
      simMae: mean(lined.map((r) => Math.abs(r.simMargin - margin(r)))),
      vegasMae: mean(lined.map((r) => Math.abs(r.spread - margin(r)))),
      // Against the spread: did the side the simulator preferred cover? Pushes excluded.
      ats: (() => {
        const bets = lined.filter((r) => margin(r) !== r.spread && r.simMargin !== r.spread);
        const wins = bets.filter((r) => (r.simMargin > r.spread) === (margin(r) > r.spread)).length;
        return { n: bets.length, wins };
      })(),
    },
    totals: {
      simMae: mean(lined.map((r) => Math.abs(r.simTotal - total(r)))),
      vegasMae: mean(lined.map((r) => Math.abs(r.total - total(r)))),
      simBias: mean(lined.map((r) => r.simTotal - total(r))),
      vegasBias: mean(lined.map((r) => r.total - total(r))),
    },
    calibration: bins,
    coverage: Object.fromEntries(Object.entries(coverage).map(([k, [hitN, n]]) => [k, { n, rate: n ? hitN / n : null }])),
  };
}

// ------------------------------------------------------------------ main

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map((s) => s.trim().split(/\s+/)));
  const from = +(args.from || 2023);
  const sims = +(args.sims || 2000);
  const schedule = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "schedule.json"), "utf8"));
  const actuals = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "actuals.json"), "utf8"));
  const infoFile = path.join(ROOT, "data", "gameinfo.json");
  const info = fs.existsSync(infoFile) ? JSON.parse(fs.readFileSync(infoFile, "utf8")) : {};
  const played = schedule.filter((g) => g.season >= from && g.home_score != null);

  const jobs = new Map();
  for (const g of played) {
    const [s, w] = cutoffFor(schedule, g.season, g.week);
    const file = paramsPath(s, w);
    if (!fs.existsSync(file)) throw new Error(`missing ${file}: run scripts/fit_week.py --backtest ${from}`);
    if (!jobs.has(file)) jobs.set(file, { file, sims, games: [], info: {} });
    jobs.get(file).games.push(g);
    jobs.get(file).info[g.game_id] = info[g.game_id] || null;
  }
  const queue = [...jobs.values()];
  const threads = Math.max(1, Math.min(os.cpus().length - 1, 8));
  const rows = [];
  const t0 = Date.now();
  let done = 0;
  await Promise.all(
    Array.from({ length: threads }, async () => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { worker: true } });
      for (let job = queue.shift(); job; job = queue.shift()) {
        const out = await new Promise((resolve, reject) => {
          worker.once("message", resolve);
          worker.once("error", reject);
          worker.postMessage(job);
        });
        rows.push(...out);
        done += job.games.length;
        process.stderr.write(`\r  ${done}/${played.length} games  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
      }
      await worker.terminate();
    }),
  );
  process.stderr.write("\n");
  rows.sort((a, b) => a.season - b.season || a.week - b.week || a.id.localeCompare(b.id));

  const seasons = [...new Set(rows.map((r) => r.season))];
  const summary = {
    generated: new Date().toISOString().slice(0, 10),
    sims,
    overall: grade(rows, actuals),
    bySeason: Object.fromEntries(seasons.map((s) => [s, grade(rows.filter((r) => r.season === s), actuals)])),
  };
  // The same games with the real starting quarterbacks and weather filled in.
  const inf = rows.map((r) => ({ ...r, ...r.informed, players: r.informed.players || r.players }));
  const qbGames = (list) => list.filter((r) => r.informed.qbChanged.length);
  const wx = (r) => r.informed.weather && !r.informed.weather.indoor && ((r.informed.weather.wind ?? 0) >= 15 || r.informed.weather.precip !== "none");
  const pair = (list) => {
    const ids = new Set(list.map((r) => r.id));
    return { default: grade(list, actuals), informed: grade(inf.filter((r) => ids.has(r.id)), actuals) };
  };
  summary.informed = {
    all: pair(rows),
    qbChanged: pair(qbGames(rows)),
    badWeather: pair(rows.filter(wx)),
  };
  const slim = rows.map(({ players, informed, ...r }) => ({
    ...r,
    inf: { win: informed.simWin, margin: informed.simMargin, total: informed.simTotal, qb: informed.qbChanged },
  }));
  const outDir = path.join(ROOT, "web", "data");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "backtest.json"), JSON.stringify({ summary, games: slim }));
  const line = (label, g) =>
    `${label.padEnd(26)} n=${String(g.default.games).padStart(4)}  brier ${g.default.sim.brier.toFixed(4)} -> ${g.informed.sim.brier.toFixed(4)}` +
    `  acc ${(g.default.sim.accuracy * 100).toFixed(1)} -> ${(g.informed.sim.accuracy * 100).toFixed(1)}` +
    `  marginMAE ${g.default.spread.simMae.toFixed(2)} -> ${g.informed.spread.simMae.toFixed(2)}` +
    `  totalMAE ${g.default.totals.simMae.toFixed(2)} -> ${g.informed.totals.simMae.toFixed(2)}  totalBias ${g.default.totals.simBias.toFixed(2)} -> ${g.informed.totals.simBias.toFixed(2)}`;
  console.log(JSON.stringify(summary.overall, null, 2));
  console.log(line("all games", summary.informed.all));
  console.log(line("starting QB differed", summary.informed.qbChanged));
  console.log(line("wind 15+ or rain/snow", summary.informed.badWeather));
}

if (!isMainThread && workerData?.worker) {
  parentPort.on("message", (job) => parentPort.postMessage(simulateGames(job)));
} else if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
