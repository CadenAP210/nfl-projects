// Play-by-play NFL game simulator.
//
// Every probability comes from the fitted parameter file (see nflsim/fit.py). This module has no
// dependencies so the same code runs the backtest in Node and the matchup tool in the browser.

export const PASS_CLASSES = ["sack", "scramble", "int", "inc", "comp"];

// ---------------------------------------------------------------- random numbers

export function rng(seed) {
  // mulberry32: small, fast, and good enough for Monte Carlo of this size.
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Draw from a 101-point quantile table by linear interpolation.
function fromQuantiles(q, u) {
  const x = u * (q.length - 1);
  const i = Math.min(q.length - 2, Math.floor(x));
  return q[i] + (q[i + 1] - q[i]) * (x - i);
}

// Yards for a completion or run: zone tables near the goal line, the open-field table elsewhere.
function drawYards(P, kind, yl, togo, down, u) {
  if (yl >= 91) return { y: fromQuantiles(P.tables.backedUp[kind], u), zone: false };
  if (yl <= 30) {
    const z = P.tables.zones[kind];
    const key = yl <= 20 ? String(yl) : yl <= 25 ? "25" : "30";
    return { y: fromQuantiles(z[key], u), zone: true };
  }
  const t = P.tables.byTogo[kind];
  const key = (down >= 3 ? "l" : "e") + (togo <= 2 ? "2" : togo <= 6 ? "6" : togo <= 10 ? "10" : "99");
  return { y: fromQuantiles(t[key], u), zone: false };
}

function pick(rows, u) {
  return rows[Math.min(rows.length - 1, Math.floor(u * rows.length))];
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

function softmax(z) {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

function choose(probs, u) {
  let acc = 0;
  for (let i = 0; i < probs.length; i++) {
    acc += probs[i];
    if (u < acc) return i;
  }
  return probs.length - 1;
}

// ---------------------------------------------------------------- situation features

// Mirrors nflsim/features.py `situation`. `s` is the state from the offence's point of view.
export function situationFeatures(s) {
  const togo = Math.max(1, s.togo);
  const sd = Math.max(-21, Math.min(21, s.scoreDiff)) / 7;
  const late = Math.max(0, Math.min(1, 1 - s.gameSec / 1800));
  return {
    down2: s.down === 2 ? 1 : 0,
    down3: s.down === 3 ? 1 : 0,
    ln_togo: Math.log(togo),
    yl: s.yl / 100,
    yl2: (s.yl / 100) ** 2,
    red: s.yl <= 20 ? 1 : 0,
    in5: s.yl <= 5 ? 1 : 0,
    goal: togo >= s.yl ? 1 : 0,
    sd,
    late,
    sd_late: sd * late,
    two_min: s.halfSec <= 120 ? 1 : 0,
    home: s.home ? 1 : 0,
  };
}

function dot(coef, names, f) {
  let z = 0;
  for (let i = 0; i < names.length; i++) z += coef[i] * f[names[i]];
  return z;
}

// `extra` is a shift from a what-if scenario (see applyScenario); without one these are the fitted models.
export function passCallProb(P, s, off, def, extra = 0) {
  const f = situationFeatures(s);
  const c = P.call;
  return sigmoid(c.intercept + dot(c.coef, c.features, f) + (c.off[off] || 0) + (c.def[def] || 0) + extra);
}

export function passOutcomeProbs(P, s, off, def, extra = null) {
  const f = situationFeatures(s);
  const m = P.pass;
  const o = m.off[off];
  const d = m.def[def];
  return softmax(m.classes.map((_, k) => m.intercept[k] + dot(m.coef[k], m.features, f) + (o ? o[k] : 0) + (d ? d[k] : 0) + (extra ? extra[k] : 0)));
}

export function fourthDownProbs(P, s) {
  const f = situationFeatures(s);
  const m = P.fourth;
  return softmax(m.classes.map((_, k) => m.intercept[k] + dot(m.coef[k], m.features, f)));
}

export function fieldGoalProb(P, yl, extra = 0) {
  return sigmoid(P.kick.fg.a + P.kick.fg.b * (yl + 18) + extra);
}

// ---------------------------------------------------------------- model wrapper

export function buildModel(P) {
  const cumShares = (list) => {
    let acc = 0;
    return list.map((x) => (acc += x.share));
  };
  const rosters = {};
  for (const t of P.teams) {
    const r = P.players[t] || { qb: null, targets: [], rushes: [] };
    rosters[t] = { ...r, targetCum: cumShares(r.targets), rushCum: cumShares(r.rushes) };
  }
  return { P, rosters };
}

// Players can be marked out: their usage is shared among the rest of the roster.
export function withPlayersOut(model, out) {
  return applyScenario(model, { out });
}

// ---------------------------------------------------------------- what-if scenarios

// Weather columns. Mirrors nflsim/adjust.py `weather_features`.
export function weatherVector(w) {
  if (w.indoor) return [1, 0, 0, 0, 0];
  return [0, (w.wind || 0) / 10, Math.max(0, (50 - (w.temp ?? 50)) / 10), w.precip === "rain" ? 1 : 0, w.precip === "snow" ? 1 : 0];
}

// The quarterback the parameters treat as each team's starter, and the effect of any quarterback.
export function qbEffect(P, id) {
  const q = P.adjust?.qb;
  if (!q) return null;
  return q.list[id] || q.backup;
}

// A scenario changes who plays and the conditions:
//   out:     player ids that miss the game (their targets and carries go to teammates)
//   qb:      { TEAM: quarterback id, or "backup" } to change a team's starter
//   weather: { indoor, temp (F), wind (mph), precip: "none" | "rain" | "snow" }, or null for average conditions
// Effects are differences from the default, so an empty scenario returns the model unchanged.
export function applyScenario(model, sc = {}) {
  const P = model.P;
  const out = new Set(sc.out || []);
  const qbs = Object.entries(sc.qb || {}).filter(([t, id]) => id && model.rosters[t] && id !== model.rosters[t].qb?.id);
  const weather = sc.weather && P.adjust?.weather ? sc.weather : null;
  if (!out.size && !qbs.length && !weather) return model;

  const adj = { call: 0, pass: {}, comp: {}, run: 0, fg: 0, fumble: 1 };
  const removed = {};
  for (const t of P.teams) removed[t] = new Set(out);
  for (const [t, id] of qbs) {
    const r = model.rosters[t];
    const from = qbEffect(P, r.qb?.id);
    const to = qbEffect(P, id);
    if (from && to) {
      adj.pass[t] = to.pass.map((v, k) => v - from.pass[k]);
      adj.comp[t] = to.comp - from.comp;
    }
    if (r.qb) removed[t].add(r.qb.id); // the old starter is not playing
    for (const u of P.teams) if (u !== t) removed[u].add(id); // a quarterback plays for one team
  }
  if (weather) {
    const W = P.adjust.weather;
    const v = weatherVector(weather);
    const d = v.map((x, i) => x - W.mean[i]);
    const lin = (coef) => coef.reduce((a, c, i) => a + c * d[i], 0);
    adj.call = lin(W.call);
    adj.run = lin(W.run);
    const passW = W.pass.map(lin);
    const compW = lin(W.comp);
    for (const t of P.teams) {
      adj.pass[t] = (adj.pass[t] || [0, 0, 0, 0, 0]).map((x, k) => x + passW[k]);
      adj.comp[t] = (adj.comp[t] || 0) + compW;
    }
    adj.fg = W.fg.coef.reduce((a, c, i) => a + c * (v[i] - W.fg.mean[i]), 0);
    adj.fumble = weather.indoor ? 1 : weather.precip === "rain" ? W.fumble.rain : weather.precip === "snow" ? W.fumble.snow : 1;
  }

  const rosters = {};
  for (const [t, r] of Object.entries(model.rosters)) {
    const gone = removed[t];
    const norm = (list) => {
      const keep = list.filter((x) => !gone.has(x.id));
      const tot = keep.reduce((a, x) => a + x.share, 0) || 1;
      return keep.map((x) => ({ ...x, share: x.share / tot }));
    };
    const targets = norm(r.targets);
    const rushes = norm(r.rushes);
    let a1 = 0;
    let a2 = 0;
    const pickQb = qbs.find(([u]) => u === t);
    let qb = r.qb;
    if (pickQb) {
      const id = pickQb[1];
      qb = id === "backup" ? { id: `backup:${t}`, name: "Backup QB" } : { id, name: P.adjust?.qb?.list[id]?.name || id };
    }
    rosters[t] = { ...r, qb, targets, rushes, targetCum: targets.map((x) => (a1 += x.share)), rushCum: rushes.map((x) => (a2 += x.share)) };
  }
  return { ...model, rosters, adj };
}

function pickPlayer(list, cum, u) {
  if (!list.length) return null;
  for (let i = 0; i < cum.length; i++) if (u < cum[i]) return list[i];
  return list[list.length - 1];
}

// ---------------------------------------------------------------- one game

const XP_TWO_DIFFS = new Set([-2, -5, -10, 1, 5]);

export function simulateGame(model, home, away, opts = {}) {
  const P = model.P;
  const adj = model.adj || null;
  const fumble = adj ? Object.fromEntries(Object.entries(P.tables.fumble).map(([k, v]) => [k, v * adj.fumble])) : P.tables.fumble;
  const xpProb = adj?.fg ? sigmoid(Math.log(P.kick.xp / (1 - P.kick.xp)) + adj.fg) : P.kick.xp;
  const R = opts.rand || rng(opts.seed ?? 1);
  const neutral = !!opts.neutral;
  const playoff = !!opts.playoff;
  const log = opts.log ? [] : null;
  const stats = opts.stats ? new Map() : null;

  const score = { [home]: 0, [away]: 0 };
  const other = (t) => (t === home ? away : home);
  const firstReceiver = R() < 0.5 ? home : away;
  let timeouts = { [home]: 3, [away]: 3 };

  let gameSec = 3600; // seconds left in regulation; overtime counts down from otSec
  let inOT = false;
  let otSec = 0;
  let otStarted = false;
  let otFinished = new Set(); // teams that have completed an overtime possession
  let half = 1;
  let off = firstReceiver;
  let yl = 70;
  let down = 1;
  let togo = 10;
  let plays = 0;
  let over = false;
  let snapDown = 0;
  let inRedZone = false;

  const stat = (p, key, v = 1) => {
    if (!stats || !p) return;
    let s = stats.get(p.id);
    if (!s) stats.set(p.id, (s = { name: p.name }));
    s[key] = (s[key] || 0) + v;
  };
  const teamStat = (t, key, v = 1) => {
    if (!stats) return;
    const id = "team:" + t;
    let s = stats.get(id);
    if (!s) stats.set(id, (s = { name: t }));
    s[key] = (s[key] || 0) + v;
  };

  const halfSec = () => (inOT ? otSec : gameSec > 1800 ? gameSec - 1800 : gameSec);
  const clockLeft = () => (inOT ? otSec : gameSec);
  const qtr = () => (inOT ? 5 : 4 - Math.floor((gameSec - 1) / 900));
  // The log shows each play with the situation before the snap and the score after it.
  let pre = null;
  const note = (text, extra = {}) => {
    if (!log) return;
    const last = log[log.length - 1];
    if (!pre && last && last.snap === plays && extra.kind && ["td", "safety"].includes(extra.kind)) {
      // a score on the play just logged: mark that entry rather than adding a second one
      last.kind = extra.kind;
      last.text += extra.kind === "td" ? ". Touchdown" : ". Safety";
      last.home = score[home];
      last.away = score[away];
      return;
    }
    const at = pre || { qtr: qtr(), clock: Math.round(halfClock()), off, yl, down, togo };
    log.push({ ...at, snap: pre ? plays : -1, text, home: score[home], away: score[away], ...extra });
    pre = null;
  };
  function halfClock() {
    const s = inOT ? otSec : ((gameSec - 1) % 900) + 1;
    return gameSec <= 0 && !inOT ? 0 : s;
  }

  function startPossession(team, newYl) {
    if (inOT && otStarted && team !== off) {
      otFinished.add(off);
      // Each side gets a possession; after that, any lead ends it.
      if (otFinished.size >= 2 && score[home] !== score[away]) over = true;
    }
    off = team;
    inRedZone = false;
    yl = Math.max(1, Math.min(99, Math.round(newYl)));
    down = 1;
    togo = Math.min(10, yl);
  }

  function kickoff(receiver, freeKick = false) {
    runClock(5);
    let start = fromQuantiles(P.special.kickoff, R());
    if (freeKick) start = Math.max(1, start - 10);
    if (start <= 0) {
      // return touchdown
      startPossession(receiver, 50);
      note("Kickoff returned for a touchdown", { kind: "td" });
      touchdown(receiver, null);
      return;
    }
    startPossession(receiver, start);
  }

  function runClock(seconds) {
    if (inOT) {
      otSec = Math.max(0, otSec - seconds);
      return;
    }
    const before = gameSec;
    let after = Math.max(0, before - seconds);
    // two-minute warnings stop the clock
    for (const w of [1800 + 120, 120]) if (before > w && after < w) after = w;
    gameSec = after;
  }

  function hurrying() {
    const diff = score[off] - score[other(off)];
    const hs = halfSec();
    return diff < 0 && (hs <= 120 || (qtr() === 4 && gameSec <= 300)) || (half === 1 && !inOT && hs <= 120);
  }

  const pace = P.clock.pace || 1;
  const playClock = (key) => fromQuantiles(P.clock[key], R()) * pace;

  function clockAfter(kind) {
    // kind: "stop" | "oob" | "inbounds"
    const hurry = hurrying();
    let sec = playClock(`${kind}_${hurry ? "hurry" : "normal"}`);
    // Out of bounds only stops the clock late in halves.
    if (kind === "oob" && !(halfSec() <= 120 || (qtr() === 4 && gameSec <= 300))) {
      sec = playClock("oob_normal");
    }
    if (kind === "inbounds" && halfSec() <= 180) {
      // A trailing side spends timeouts to stop the clock.
      const trailingOff = score[off] < score[other(off)];
      const trailingDef = score[other(off)] < score[off];
      const late = halfSec() <= 120 || (qtr() === 4 && !inOT);
      if (late && trailingOff && timeouts[off] > 0) {
        timeouts[off]--;
        sec = Math.min(sec, 6);
      } else if (late && trailingDef && timeouts[other(off)] > 0 && qtr() === 4) {
        timeouts[other(off)]--;
        sec = Math.min(sec, 6);
      }
    }
    runClock(sec);
  }

  function score6(team) {
    score[team] += 6;
  }

  function touchdown(team, scorer) {
    if (inRedZone && team === off) teamStat(team, "rzTd");
    score6(team);
    teamStat(team, "td");
    // conversion
    const diff = score[team] - score[other(team)];
    const goForTwo = !inOT && qtr() === 4 && XP_TWO_DIFFS.has(diff);
    if (goForTwo) {
      if (R() < P.kick.two) score[team] += 2;
    } else if (R() < xpProb) {
      score[team] += 1;
    }
    note(scorer ? `Touchdown, ${scorer}` : "Touchdown", { kind: "td" });
    afterScore(team);
  }

  function afterScore(scoringTeam) {
    kickoff(other(scoringTeam));
  }

  function turnover(newOff, newYl) {
    startPossession(newOff, newYl);
  }

  function safety() {
    const def = other(off);
    score[def] += 2;
    note("Safety", { kind: "safety" });
    if (inOT) {
      over = true;
      return;
    }
    kickoff(def, true);
  }

  function fieldGoal() {
    const dist = yl + 18;
    const made = R() < fieldGoalProb(P, yl, adj ? adj.fg : 0);
    teamStat(off, "fga");
    runClock(5);
    if (made) {
      score[off] += 3;
      teamStat(off, "fg");
      note(`Field goal good from ${Math.round(dist)}`, { kind: "fg" });
      afterScore(off);
    } else {
      note(`Field goal missed from ${Math.round(dist)}`, { kind: "miss" });
      const spot = Math.min(80, 100 - (yl + 8));
      turnover(other(off), spot);
    }
  }

  function punt() {
    const bucket = String(Math.max(30, Math.min(90, Math.floor(yl / 10) * 10)));
    const recv = fromQuantiles(P.special.punt[bucket], R());
    runClock(8);
    teamStat(off, "punts");
    note("Punt", { kind: "punt" });
    if (recv <= 0) {
      startPossession(other(off), 50);
      touchdown(off === home ? away : home, "punt return");
      return;
    }
    turnover(other(off), recv);
  }

  function scaledYards(base, shift, factor) {
    // Team and player effects stretch gains; losses stay as drawn. A draw that already reaches the
    // end zone stays a touchdown, so scaling never shaves the goal-line point mass.
    if (base <= 0) return base;
    if (base >= yl) return yl;
    return base * shift * factor;
  }

  function advance(gain, player, kindOfPlay) {
    // returns true if the possession continues with the same offence
    const newYl = yl - gain;
    if ((newYl <= 0 || gain >= togo) && snapDown >= 3) teamStat(off, snapDown === 3 ? "thirdConv" : "fourthConv");
    snapDown = 0;
    if (newYl <= 0) {
      if (kindOfPlay === "pass") {
        stat(player.receiver, "recTd");
        stat(player.qb, "passTd");
      } else if (player) {
        stat(player, "rushTd");
      }
      touchdown(off, player?.receiver?.name || player?.name || null);
      return false;
    }
    if (newYl >= 100) {
      safety();
      return false;
    }
    const madeFirst = gain >= togo;
    yl = newYl;
    if (madeFirst) {
      down = 1;
      togo = Math.min(10, yl);
      teamStat(off, "firstDowns");
    } else {
      down += 1;
      togo -= gain;
      if (down > 4) {
        note("Turnover on downs", { kind: "downs" });
        turnover(other(off), 100 - yl);
        return false;
      }
    }
    return true;
  }

  function lostFumble(spotYl) {
    // spotYl is from the old offence's view; defence returns it some distance
    const [ret, td] = pick(P.tables.fumbleReturn, R());
    const def = other(off);
    teamStat(off, "turnovers");
    note("Fumble lost", { kind: "turnover" });
    let newYl = 100 - spotYl - ret;
    if (td || newYl <= 0) {
      startPossession(def, 50);
      touchdown(def, "fumble return");
      return;
    }
    turnover(def, Math.min(99, newYl));
  }

  function snap() {
    plays++;
    const def = other(off);
    if (log) pre = { qtr: qtr(), clock: Math.round(halfClock()), off, yl, down, togo };
    if (yl <= 20 && !inRedZone) {
      inRedZone = true;
      teamStat(off, "rzTrips");
    }
    const isHome = !neutral && off === home;
    const s = { down, togo, yl, scoreDiff: score[off] - score[def], gameSec: inOT ? 0 : gameSec, halfSec: halfSec(), home: isHome };
    const roster = model.rosters[off];
    const diff = s.scoreDiff;

    // Victory formation: leading, and kneeling runs out the clock.
    const downsLeft = 5 - down;
    const defTO = timeouts[def];
    const burn = 40 * Math.max(0, downsLeft - defTO) + 2 * downsLeft;
    if (diff > 0 && (inOT ? false : qtr() === 4) && gameSec <= burn) {
      note("Kneel", { kind: "kneel" });
      down++;
      yl = Math.min(99, yl + 1);
      togo += 1;
      if (timeouts[def] > 0) {
        timeouts[def]--;
        runClock(2);
      } else runClock(40);
      if (down > 4 && clockLeft() > 0) turnover(def, 100 - yl);
      return;
    }
    // End of first half deep in own territory: kneel.
    if (!inOT && half === 1 && halfSec() <= 30 && yl >= 70) {
      note("Kneel", { kind: "kneel" });
      runClock(halfSec());
      return;
    }

    // Final seconds of a half: kick if in range.
    if (halfSec() <= 8 && yl <= 40 && (half === 1 || diff >= -3 || inOT)) {
      fieldGoal();
      return;
    }

    if (down === 4) {
      let choice;
      const lateTrailing = !inOT && qtr() === 4 && diff < 0;
      if (lateTrailing && gameSec <= 120 && (diff < -3 || yl > 40)) choice = 0;
      else if (lateTrailing && gameSec <= 120 && diff >= -3 && yl <= 40) choice = 2;
      else choice = choose(fourthDownProbs(P, s), R());
      if (choice === 1 && yl < 40) choice = yl <= 38 ? 2 : 1;
      if (choice === 2 && yl > 45) choice = 1;
      if (choice === 1) return punt();
      if (choice === 2) return fieldGoal();
    }

    // Penalty that wipes out the play.
    if (R() < P.tables.penalty.rate) {
      const [onOff, rawYds, first] = pick(P.tables.penalty.table, R());
      const yds = Math.round(rawYds);
      runClock(fromQuantiles(P.clock.penalty, R()));
      if (onOff) {
        const back = Math.min(yds, Math.floor((100 - yl) / 2));
        yl = Math.min(99, yl + back);
        togo += back;
        note(`Penalty on offence, ${back} yards`, { kind: "penalty" });
      } else {
        const fwd = Math.min(yds, Math.floor(yl / 2) || 1);
        yl = Math.max(1, yl - fwd);
        if (first || fwd >= togo) {
          down = 1;
          togo = Math.min(10, yl);
        } else togo -= fwd;
        note(`Penalty on defence, ${fwd} yards`, { kind: "penalty" });
      }
      return;
    }

    const passing = R() < passCallProb(P, s, off, def, adj ? adj.call : 0);
    teamStat(off, passing ? "dropbacks" : "runs");
    snapDown = down;
    if (down >= 3) teamStat(off, down === 3 ? "thirdAtt" : "fourthAtt");
    if (passing) {
      const probs = passOutcomeProbs(P, s, off, def, adj ? adj.pass[off] : null);
      const target = pickPlayer(roster.targets, roster.targetCum, R());
      if (target) {
        // A receiver's catch rate shifts the complete/incomplete split.
        const ci = probs[3] + probs[4];
        const pc = Math.min(0.97, (probs[4] / ci) * target.catch);
        probs[4] = ci * pc;
        probs[3] = ci * (1 - pc);
      }
      const cls = PASS_CLASSES[choose(probs, R())];
      const qb = roster.qb;
      if (cls === "sack") {
        const loss = fromQuantiles(yl >= 91 ? P.tables.backedUp.sack : P.tables.sack, R());
        stat(qb, "sacked");
        teamStat(off, "sacks");
        if (R() < fumble.sack) {
          runClock(playClock("stop_normal"));
          return lostFumble(yl - loss);
        }
        note(`Sacked for ${Math.round(-loss)}`, { kind: "sack" });
        clockAfter("inbounds");
        advance(Math.round(loss), null, "sack");
        return;
      }
      if (cls === "scramble") {
        const gain = Math.round(fromQuantiles(P.tables.scramble, R()));
        stat(qb, "rushAtt");
        stat(qb, "rushYds", Math.min(gain, yl));
        teamStat(off, "rushYds", Math.min(gain, yl));
        if (R() < fumble.run) {
          runClock(playClock("stop_normal"));
          return lostFumble(yl - gain);
        }
        note(`${qb ? qb.name : "QB"} scrambles for ${Math.min(gain, yl)}`, { kind: "run" });
        const cont = advance(gain, qb, "run");
        if (cont) clockAfter(R() < P.tables.oob.run ? "oob" : "inbounds");
        return;
      }
      stat(qb, "passAtt");
      stat(target, "targets");
      if (cls === "int") {
        stat(qb, "int");
        teamStat(off, "turnovers");
        const [air, ret, td] = pick(P.tables.int, R());
        runClock(playClock("stop_normal"));
        note(`Intercepted${target ? `, intended for ${target.name}` : ""}`, { kind: "turnover" });
        const spot = yl - air; // distance from the goal the offence was attacking
        if (spot <= 0) return turnover(def, 80);
        const newYl = 100 - spot - ret;
        if (td || newYl <= 0) {
          startPossession(def, 50);
          return touchdown(def, "interception return");
        }
        return turnover(def, Math.min(99, newYl));
      }
      if (cls === "inc") {
        note(`Incomplete${target ? ` to ${target.name}` : ""}`, { kind: "pass" });
        runClock(playClock("stop_normal"));
        advance(0, null, "pass");
        return;
      }
      // completion
      const y = P.yards.comp;
      const extraC = adj ? adj.comp[off] || 0 : 0;
      const shift = (y.mean + (y.off[off] || 0) + (y.def[def] || 0) + (isHome ? y.home : 0) + extraC) / y.mean;
      const d = drawYards(P, "comp", yl, togo, down, R());
      let gain = Math.round(scaledYards(d.y, shift, target ? target.ypr : 1));
      gain = Math.min(gain, yl);
      stat(qb, "passComp");
      stat(qb, "passYds", gain);
      stat(target, "rec");
      stat(target, "recYds", gain);
      teamStat(off, "passYds", gain);
      if (gain < yl && R() < fumble.comp) {
        runClock(playClock("stop_normal"));
        return lostFumble(yl - gain);
      }
      note(`${qb ? qb.name : "QB"} to ${target ? target.name : "receiver"} for ${gain}`, { kind: "pass" });
      const cont = advance(gain, { qb, receiver: target }, "pass");
      if (cont) clockAfter(R() < P.tables.oob.comp ? "oob" : "inbounds");
      return;
    }

    // designed run
    const rusher = pickPlayer(roster.rushes, roster.rushCum, R());
    const y = P.yards.run;
    const shift = (y.mean + (y.off[off] || 0) + (y.def[def] || 0) + (isHome ? y.home : 0) + (adj ? adj.run : 0)) / y.mean;
    const d = drawYards(P, "run", yl, togo, down, R());
    let gain = Math.round(scaledYards(d.y, shift, rusher ? rusher.ypc : 1));
    gain = Math.min(gain, yl);
    stat(rusher, "rushAtt");
    stat(rusher, "rushYds", gain);
    teamStat(off, "rushYds", gain);
    if (R() < fumble.run) {
      runClock(playClock("stop_normal"));
      return lostFumble(yl - gain);
    }
    note(`${rusher ? rusher.name : "Run"} for ${gain}`, { kind: "run" });
    const cont = advance(gain, rusher, "run");
    if (cont) clockAfter(R() < P.tables.oob.run ? "oob" : "inbounds");
  }

  // ------------------------------------------------ main loop
  kickoff(firstReceiver);
  while (!over && plays < 400) {
    if (!inOT && gameSec <= 0) {
      if (score[home] !== score[away]) break;
      // overtime
      inOT = true;
      otSec = playoff ? 900 : 600;
      otFinished = new Set();
      otStarted = false;
      timeouts = { [home]: 2, [away]: 2 };
      note("Overtime");
      const receiver = R() < 0.5 ? home : away;
      off = other(receiver);
      kickoff(receiver);
      otStarted = true;
      continue;
    }
    if (inOT && otSec <= 0) {
      if (playoff && score[home] === score[away]) {
        otSec = 900; // playoffs keep going
        continue;
      }
      break;
    }
    const wasFirstHalf = !inOT && gameSec > 1800;
    snap();
    if (!inOT && wasFirstHalf && gameSec <= 1800) {
      gameSec = 1800;
      half = 2;
      timeouts = { [home]: 3, [away]: 3 };
      note("Halftime");
      kickoff(other(firstReceiver));
    }
  }

  return { home: score[home], away: score[away], plays, overtime: inOT, log, stats };
}

// ---------------------------------------------------------------- many games

const PLAYER_KEYS = ["passYds", "passTd", "int", "passComp", "passAtt", "rushYds", "rushTd", "rushAtt", "rec", "recYds", "recTd", "targets"];

function percentile(sorted, q) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i];
}

export function simulateMany(model, home, away, n, opts = {}) {
  const R = rng(opts.seed ?? 12345);
  let homeWins = 0;
  let ties = 0;
  const margins = new Int16Array(n);
  const totals = new Int16Array(n);
  const homeScores = new Int16Array(n);
  const awayScores = new Int16Array(n);
  const tracked = new Map();
  for (const t of [home, away]) {
    const r = model.rosters[t];
    const list = [r.qb, ...r.targets.slice(0, 6), ...r.rushes.slice(0, 3)].filter(Boolean);
    for (const p of list) if (!tracked.has(p.id)) tracked.set(p.id, { id: p.id, name: p.name, team: t, values: {} });
  }
  for (const p of tracked.values()) for (const k of PLAYER_KEYS) p.values[k] = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const g = simulateGame(model, home, away, { rand: R, neutral: opts.neutral, playoff: opts.playoff, stats: true });
    homeScores[i] = g.home;
    awayScores[i] = g.away;
    margins[i] = g.home - g.away;
    totals[i] = g.home + g.away;
    if (g.home > g.away) homeWins++;
    else if (g.home === g.away) ties++;
    for (const p of tracked.values()) {
      const s = g.stats.get(p.id);
      if (s) for (const k of PLAYER_KEYS) p.values[k][i] = s[k] || 0;
    }
  }

  const sortedM = Array.from(margins).sort((a, b) => a - b);
  const sortedT = Array.from(totals).sort((a, b) => a - b);
  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const players = [];
  for (const p of tracked.values()) {
    const summary = { id: p.id, name: p.name, team: p.team };
    for (const k of PLAYER_KEYS) {
      const v = Array.from(p.values[k]).sort((a, b) => a - b);
      summary[k] = { mean: +mean(v).toFixed(2), p10: percentile(v, 0.1), p50: percentile(v, 0.5), p90: percentile(v, 0.9) };
    }
    const tds = p.values.recTd.map((x, i) => x + p.values.rushTd[i]);
    summary.anyTd = +(tds.filter((x) => x > 0).length / n).toFixed(3);
    players.push(summary);
  }

  return {
    home,
    away,
    n,
    homeWin: (homeWins + ties / 2) / n,
    tie: ties / n,
    homeMean: mean(homeScores),
    awayMean: mean(awayScores),
    marginMean: mean(margins),
    marginMedian: percentile(sortedM, 0.5),
    totalMean: mean(totals),
    totalMedian: percentile(sortedT, 0.5),
    margins: histogram(margins, -45, 45),
    players,
  };
}

function histogram(values, lo, hi) {
  const counts = new Array(hi - lo + 1).fill(0);
  for (const v of values) counts[Math.max(lo, Math.min(hi, v)) - lo]++;
  return { lo, hi, counts };
}
