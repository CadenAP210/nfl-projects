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
