import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../web/model.js";

const model = JSON.parse(readFileSync(new URL("../web/data/model.json", import.meta.url)));
const fixture = JSON.parse(readFileSync(new URL("./fixture.json", import.meta.url)));

test("browser model matches the Python model on 300 held-out plays", () => {
  for (const f of fixture) {
    const r = evaluate(model, f.state);
    assert.ok(Math.abs(r.ep - f.ep) < 1e-3, `ep ${r.ep} vs ${f.ep}`);
    assert.ok(Math.abs(r.wp - f.wp) < 1e-3, `wp ${r.wp} vs ${f.wp}`);
    r.probs.forEach((p, i) => assert.ok(Math.abs(p - f.probs[i]) < 1e-3));
  }
});

const base = { down: 1, ydstogo: 10, yardline_100: 75, half_seconds: 1800, game_seconds: 3600, qtr: 1, score_diff: 0, pos_to: 3, def_to: 3, home: 1, receive_2h: 0, spread: 0 };

test("expected points rise as the offence nears the goal line", () => {
  const own = evaluate(model, base).ep;
  const mid = evaluate(model, { ...base, yardline_100: 50 }).ep;
  const red = evaluate(model, { ...base, yardline_100: 10, ydstogo: 10 }).ep;
  assert.ok(own < mid && mid < red);
});

test("a late lead is nearly safe and a favourite starts ahead", () => {
  const late = evaluate(model, { ...base, qtr: 4, game_seconds: 60, half_seconds: 60, score_diff: 10 }).wp;
  assert.ok(late > 0.97);
  const fav = evaluate(model, { ...base, spread: 7 }).wp;
  const dog = evaluate(model, { ...base, spread: -7 }).wp;
  assert.ok(fav > 0.6 && dog < 0.4);
});

test("a leader with the ball can run out the clock", () => {
  const s = { ...base, qtr: 4, game_seconds: 54, half_seconds: 54, score_diff: 1, yardline_100: 69, home: 0 };
  assert.ok(evaluate(model, { ...s, def_to: 0 }).wp > 0.97);
  assert.ok(evaluate(model, { ...s, def_to: 3 }).wp > 0.9);
});
