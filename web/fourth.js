// The fourth-down decision, in the browser. Mirrors fourth/decide.py; tests check they agree.
import { evaluate } from "./model.js";

const PLAY_SECONDS = 6;
const TD_POINTS = 7;
const FG_POINTS = 3;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export const kickoffSpot = (season) => (season >= 2024 ? 69 : 74.5);

export function pConvert(M, togo, yl) {
  const c = M.conversion.coef;
  const t = clamp(togo, 1, 20);
  return 1 / (1 + Math.exp(-(c[0] + c[1] * Math.log(t) + c[2] * (t / 10) + c[3] * (togo >= yl ? 1 : 0) + c[4] * (yl / 100))));
}

export function pFieldGoal(M, yl) {
  const d = yl + 18;
  if (d > M.fieldGoal.maxDistance) return 0;
  const c = M.fieldGoal.coef;
  return 1 / (1 + Math.exp(-(c[0] + c[1] * (d / 10) + c[2] * (d / 10) ** 2)));
}

export function puntSpot(M, yl) {
  const c = M.punt.coef;
  const x = yl / 100;
  return clamp(c[0] + c[1] * x + c[2] * x * x, 1, 99);
}

function flip(s, yl, add = 0) {
  return {
    down: 1, ydstogo: Math.min(10, yl), yardline_100: yl, half_seconds: s.half_seconds, game_seconds: s.game_seconds, qtr: s.qtr,
    score_diff: -(s.score_diff + add), pos_to: s.def_to, def_to: s.pos_to, home: 1 - s.home,
    receive_2h: s.qtr <= 2 ? 1 - s.receive_2h : 0, spread: -s.spread,
  };
}
const ours = (s, yl) => ({ ...s, down: 1, yardline_100: yl, ydstogo: Math.min(10, yl) });

// Win probability of each option (null when it isn't on the table) plus the pieces behind them.
export function options(W, M, s, season = 2026) {
  const after = { ...s, half_seconds: Math.max(s.half_seconds - PLAY_SECONDS, 0), game_seconds: Math.max(s.game_seconds - PLAY_SECONDS, 0) };
  const yl = s.yardline_100, togo = s.ydstogo;
  const ko = kickoffSpot(season);
  const our = (st) => evaluate(W, st).wp;
  const opp = (st) => 1 - evaluate(W, st).wp;

  const pc = pConvert(M, togo, yl);
  const g = M.gains[String(clamp(Math.round(togo), 1, 10))];
  let succ = 0, tdChance = 0;
  g.success.yards.forEach((y, i) => {
    const gain = togo + y;
    const p = g.success.p[i];
    if (gain >= yl) {
      succ += p * opp(flip(after, ko, TD_POINTS));
      tdChance += p;
    } else succ += p * our(ours(after, clamp(yl - gain, 1, 99)));
  });
  let fail = 0;
  g.failure.yards.forEach((y, i) => {
    const end = clamp(yl - Math.min(y, togo - 1), 1, 99);
    fail += g.failure.p[i] * opp(flip(after, 100 - end));
  });
  const go = pc * succ + (1 - pc) * fail;

  let fg = null;
  const pf = pFieldGoal(M, yl);
  if (yl + 18 <= M.fieldGoal.maxDistance) {
    fg = pf * opp(flip(after, ko, FG_POINTS)) + (1 - pf) * opp(flip(after, Math.min(80, 100 - (yl + 7))));
  }
  const spot = puntSpot(M, yl);
  const punt = yl >= M.punt.minYardline ? opp(flip(after, spot)) : null;
  return { go, fg, punt, pConvert: pc, pFieldGoal: pf, puntSpot: spot, tdIfConvert: tdChance, wpIfConvert: succ, wpIfFail: fail };
}

export function best(o) {
  const list = [["go", o.go], ["fg", o.fg], ["punt", o.punt]].filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
  return { choice: list[0][0], edge: list.length > 1 ? list[0][1] - list[1][1] : 0, runnerUp: list[1]?.[0] ?? null };
}
