// node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildModel, simulateGame, simulateMany, rng, withPlayersOut } from "../web/engine.js";

const P = JSON.parse(fs.readFileSync(new URL("../web/data/params.json", import.meta.url)));
const model = buildModel(P);
const [A, B] = [P.teams[0], P.teams[1]];

test("same seed, same game", () => {
  const a = simulateGame(model, A, B, { seed: 7 });
  const b = simulateGame(model, A, B, { seed: 7 });
  assert.deepEqual([a.home, a.away, a.plays], [b.home, b.away, b.plays]);
});

test("scores are reachable football scores and games end", () => {
  for (let s = 0; s < 300; s++) {
    const g = simulateGame(model, A, B, { seed: s });
    assert.ok(g.home >= 0 && g.away >= 0 && g.home !== 1 && g.away !== 1);
    assert.ok(g.plays < 400, "game ran away");
  }
});

test("playoff games never tie", () => {
  const r = rng(3);
  for (let s = 0; s < 300; s++) {
    const g = simulateGame(model, A, B, { rand: r, playoff: true });
    assert.notEqual(g.home, g.away);
  }
});

test("league averages are in a realistic range", () => {
  let pts = 0;
  const n = 400;
  for (let s = 0; s < n; s++) {
    const g = simulateGame(model, P.teams[s % 32], P.teams[(s + 11) % 32], { seed: 1000 + s });
    pts += g.home + g.away;
  }
  const ppg = pts / n;
  assert.ok(ppg > 36 && ppg < 52, `points per game ${ppg}`);
});

test("probabilities sum to one and home field helps", () => {
  const r = simulateMany(model, A, B, 2000, { seed: 1 });
  const n = simulateMany(model, A, B, 2000, { seed: 1, neutral: true });
  assert.ok(r.homeWin >= 0 && r.homeWin <= 1);
  assert.equal(r.margins.counts.reduce((a, b) => a + b, 0), 2000);
  assert.ok(r.homeWin > n.homeWin - 0.03);
});

test("a player marked out gets no stats", () => {
  const qbless = model.rosters[A].targets[0];
  const m = withPlayersOut(model, new Set([qbless.id]));
  const r = simulateMany(m, A, B, 200, { seed: 2 });
  assert.ok(!r.players.some((p) => p.id === qbless.id && p.recYds.mean > 0));
});

// ------------------------------------------------ what-if scenarios
import { applyScenario, fieldGoalProb, weatherVector } from "../web/engine.js";

const HAS_ADJUST = !!P.adjust?.weather && !!P.adjust?.qb;

test("an empty scenario is the default model, so forecasts are unchanged", () => {
  assert.equal(applyScenario(model, {}), model);
  assert.equal(applyScenario(model, { out: [], qb: { [A]: model.rosters[A].qb?.id }, weather: null }), model);
});

test("weather columns match the Python definition", () => {
  assert.deepEqual(weatherVector({ indoor: true, wind: 30, temp: 10 }), [1, 0, 0, 0, 0]);
  assert.deepEqual(weatherVector({ indoor: false, wind: 20, temp: 30, precip: "snow" }), [0, 2, 2, 0, 1]);
  assert.deepEqual(weatherVector({ indoor: false, wind: 0, temp: 75, precip: "rain" }), [0, 0, 0, 1, 0]);
});

test("wind and rain lower scoring and field-goal odds", { skip: !HAS_ADJUST }, () => {
  const storm = applyScenario(model, { weather: { indoor: false, temp: 35, wind: 25, precip: "rain" } });
  const dome = applyScenario(model, { weather: { indoor: true } });
  assert.ok(fieldGoalProb(P, 32, storm.adj.fg) < fieldGoalProb(P, 32) - 0.03);
  let s = 0;
  let d = 0;
  for (let i = 0; i < 6; i++) {
    s += simulateMany(storm, P.teams[i], P.teams[i + 10], 600, { seed: 5 + i }).totalMean;
    d += simulateMany(dome, P.teams[i], P.teams[i + 10], 600, { seed: 5 + i }).totalMean;
  }
  assert.ok(s < d - 6, `storm ${s / 6} vs dome ${d / 6}`);
});

test("benching the starter for an unlisted backup hurts the team", { skip: !HAS_ADJUST }, () => {
  // the team whose starter rates best against the backup column
  const list = P.adjust.qb.list;
  const team = P.teams.find((t) => list[model.rosters[t].qb?.id]?.dropbacks > 1500) || A;
  const opp = team === A ? B : A;
  const base = simulateMany(model, team, opp, 3000, { seed: 9 });
  const m = applyScenario(model, { qb: { [team]: "backup" } });
  const r = simulateMany(m, team, opp, 3000, { seed: 9 });
  assert.ok(r.homeWin < base.homeWin - 0.03, `${team}: ${base.homeWin} -> ${r.homeWin}`);
  assert.equal(m.rosters[team].qb.name, "Backup QB");
  const starter = model.rosters[team].qb.id;
  assert.ok(!m.rosters[team].rushes.some((p) => p.id === starter), "the benched starter keeps no carries");
});
