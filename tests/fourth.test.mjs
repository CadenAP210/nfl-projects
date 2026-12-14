import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { options, best } from "../web/fourth.js";

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const W = load("../web/data/wp_model.json");
const M = load("../web/data/models.json");
const fixture = load("./fixture.json");

test("browser decisions match the Python grading on 60 real fourth downs", () => {
  for (const f of fixture) {
    const o = options(W, M, f.state, f.season);
    assert.ok(Math.abs(o.go - f.go) < 2e-3, `go ${o.go} vs ${f.go}`);
    if (f.fg == null) assert.equal(o.fg, null);
    else assert.ok(Math.abs(o.fg - f.fg) < 2e-3, `fg ${o.fg} vs ${f.fg}`);
    if (f.punt == null) assert.equal(o.punt, null);
    else assert.ok(Math.abs(o.punt - f.punt) < 2e-3, `punt ${o.punt} vs ${f.punt}`);
  }
});

const base = { down: 4, half_seconds: 1500, game_seconds: 3300, qtr: 1, score_diff: 0, pos_to: 3, def_to: 3, home: 1, receive_2h: 0, spread: 0 };

test("textbook calls", () => {
  assert.equal(best(options(W, M, { ...base, ydstogo: 10, yardline_100: 75 })).choice, "punt");
  assert.equal(best(options(W, M, { ...base, ydstogo: 1, yardline_100: 50 })).choice, "go");
  assert.equal(best(options(W, M, { ...base, ydstogo: 9, yardline_100: 12 })).choice, "fg");
  // trailing by 4 with a minute left: a field goal doesn't help
  const late = options(W, M, { ...base, qtr: 4, half_seconds: 60, game_seconds: 60, score_diff: -4, ydstogo: 8, yardline_100: 20 });
  assert.equal(best(late).choice, "go");
});
