// Page logic for NFL luck vs skill.
const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const int = (x) => Math.round(x).toLocaleString("en-US");
const pct = (p) => `${Math.round(p * 100)}%`;
const num = (x, d = 1) => (x == null ? "–" : x.toFixed(d));
const signed = (x, d = 1) => (x == null ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`);
const rec = (w, l) => `${Number.isInteger(w) ? w : w.toFixed(1)}–${Number.isInteger(l) ? l : l.toFixed(1)}`;

const tip = $("#tip");
function showTip(evt, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = evt.clientX + 14, y = evt.clientY - r.height - 10;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - 14;
  if (y < 8) y = evt.clientY + 16;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
const hideTip = () => (tip.hidden = true);
function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
function readableText(svg, box, viewWidth) {
  const w = box.clientWidth;
  if (!w || w >= 520) return;
  const size = `${Math.round((13 * viewWidth) / w)}px`;
  svg.querySelectorAll("text").forEach((t) => (t.style.fontSize = size));
}

let D;

function renderScorecard() {
  const T = D.test, M = T.methods;
  fill("scope").textContent = `${int(T.games)} second-half games, ${T.seasons[0]} to ${T.seasons[1]}; fitted on ${D.train[0]} to ${D.train[1]}`;
  const rows = [
    ["clean", "Points, fumble luck removed", "Luck-free record", "key-sim"],
    ["pyth", "Points scored and allowed", "Pythagorean record", null],
    ["record", "Win-loss record", "What the standings say", null],
    ["home", "Home team always", "The home win rate, every game", null],
    ["vegas", "Vegas", "Closing point spread", "key-vegas"],
  ];
  const best = Math.min(...rows.filter(([k]) => k !== "vegas").map(([k]) => M[k].brier));
  fill("scorecard").innerHTML = rows
    .map(([k, label, sub, key]) => `<tr${k === "vegas" ? ' class="sc-ref"' : ""}><td>${key ? `<span class="key ${key}" aria-hidden="true"></span>` : ""}${label}<small>${sub}</small></td>` +
      `<td class="${M[k].brier === best ? "better" : "worse"}">${M[k].brier.toFixed(4)}</td><td>${pct(M[k].accuracy)}</td></tr>`)
    .join("");
  const b = T.boot;
  const pr = b.pythVsRecord.hi < 0 ? "beat" : "edge out";
  fill("scorecard-note").textContent =
    `Lower Brier is better. Judging teams by points instead of wins ${pr} the standings` +
    (b.pythVsRecord.hi < 0 ? "" : ", though the gap is small enough that it could be chance") + `. ` +
    `Taking out fumble luck helps ${b.cleanVsPyth.hi < 0 ? "a little more" : "by a hair, within the noise"}. ` +
    `Vegas is far ahead of all of them: it knows about injuries, quarterbacks and everything else this page ignores. The point is how much signal is in the record, not to beat the market.`;
}

function renderNow() {
  const C = D.current.slice();
  fill("now-title").textContent = `${D.season} through week ${D.latestWeek}`;
  const lucky = C[0], unlucky = C.at(-1);
  fill("now-lede").textContent =
    `${lucky.team} is ${rec(lucky.w, lucky.l)}, but its points and fumbles say it has played like a ${num(lucky.cleanW, 1)}-win team so far, ${num(lucky.luck, 1)} wins of luck. ` +
    `${unlucky.team} is ${rec(unlucky.w, unlucky.l)}, about ${num(-unlucky.luck, 1)} wins worse than it has played.`;
  const lo = 0, hi = Math.max(...C.map((x) => Math.max(x.w, x.cleanW))) + 0.5;
  const pos = (v) => `${((v - lo) / (hi - lo)) * 100}%`;
  const ticks = [];
  for (let t = 0; t <= hi; t += 2) ticks.push(t);
  const box = $("#dumbbell");
  box.innerHTML =
    `<div class="d-head" role="row"><span role="columnheader">Team</span><span role="columnheader">Record</span><span role="columnheader">Wins</span><span class="num" role="columnheader" style="text-align:right">Luck</span></div>` +
    C.map((x) => {
      const a = Math.min(x.w, x.cleanW), b = Math.max(x.w, x.cleanW);
      return `<div class="d-row" role="row" data-team="${x.team}"><span class="d-team" role="cell">${x.team}</span><span class="d-rec" role="cell">${rec(x.w, x.l)}</span>` +
        `<span class="d-track" role="cell" aria-label="${x.w} wins, ${num(x.cleanW, 1)} luck-free">${ticks.map((t) => `<span class="d-grid" style="left:${pos(t)}"></span>`).join("")}` +
        `<span class="d-line" style="left:${pos(a)};width:calc(${pos(b)} - ${pos(a)})"></span><span class="d-dot clean" style="left:${pos(x.cleanW)}"></span><span class="d-dot act" style="left:${pos(x.w)}"></span></span>` +
        `<span class="d-luck" role="cell">${signed(x.luck)}</span></div>`;
    }).join("") +
    `<div class="d-head" aria-hidden="true" style="border:0"><span></span><span></span><span class="d-axis">${ticks.map((t) => `<span style="left:${pos(t)}">${t}</span>`).join("")}</span><span></span></div>`;
  box.querySelectorAll(".d-row").forEach((r) => {
    const x = C.find((c) => c.team === r.dataset.team);
    r.addEventListener("pointermove", (e) =>
      showTip(e, `<b>${x.team}, ${rec(x.w, x.l)}</b><br>Points ${x.pf}–${x.pa}: a ${num(x.pythW, 1)}-win pace<br>One-score games: ${rec(x.closeW, x.closeN - x.closeW)}<br>` +
        `Fumbles: ${signed(x.fumExtra, 1)} recoveries vs average<br>Close-game luck ${signed(x.closeLuck, 2)}, fumble luck ${signed(x.fumLuck, 2)}<br>` +
        `Projected final wins: ${num(x.projClean, 1)} (from luck-free play), ${num(x.projRecord, 1)} (from record)`));
    r.addEventListener("pointerleave", hideTip);
  });
  fill("now-table").innerHTML =
    `<table class="data"><thead><tr><th>Team</th><th>Record</th><th>Points</th><th>Pythagorean wins</th><th>One-score games</th><th>Fumble recoveries vs average</th>` +
    `<th>Close-game luck</th><th>Fumble luck</th><th>Luck-free wins</th><th>Projected final wins</th></tr></thead><tbody>` +
    C.map((x) => `<tr><td><b>${x.team}</b></td><td>${rec(x.w, x.l)}</td><td>${x.pf}–${x.pa}</td><td>${num(x.pythW)}</td><td>${rec(x.closeW, x.closeN - x.closeW)}</td>` +
      `<td>${signed(x.fumExtra)}</td><td>${signed(x.closeLuck)}</td><td>${signed(x.fumLuck, 2)}</td><td>${num(x.cleanW)}</td><td>${num(x.projClean)}</td></tr>`).join("") +
    `</tbody></table>`;
}

function renderLasts() {
  const P = D.persistence;
  fill("lasts-lede").textContent =
    `Across ${int(P.pairs)} pairs of seasons since 1999, teams with two or more wins of luck (${P.lucky.n} of them) won ${num(-P.lucky.change, 1)} fewer games the next year on average. ` +
    `Teams with two or more wins of bad luck (${P.unlucky.n}) won ${num(P.unlucky.change, 1)} more. ` +
    `Predicting next season's wins, each luck-free win this season is worth ${num(P.carry.skill, 2)} wins next season; each win of luck is worth ${signed(P.carry.luck, 2)}. ` +
    `Neither kind repeats: a team's close-game luck one season correlates ${num(P.repeat.close, 2)} with the next, and its fumble recoveries ${num(P.repeat.fumbles, 2)}.`;
  fill("scatter-note").textContent = `Each dot is a team-season, in wins per 17 games. A slope of −1 would mean luck vanishes completely; the fitted slope is ${signed(P.slope, 2)}.`;
  const pts = P.points;
  const narrow = $("#scatter").clientWidth < 420;
  const W = 520, H = narrow ? 400 : 340, m = { l: narrow ? 78 : 48, r: 14, t: 14, b: narrow ? 70 : 44 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  const x0 = -5, x1 = 5, y0 = -10, y1 = 10;
  const x = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r), y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  for (const v of [-10, -5, 0, 5, 10]) {
    el("line", { class: v === 0 ? "zero" : "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = signed(v, 0);
  }
  for (const v of [-4, -2, 0, 2, 4]) {
    el("line", { class: v === 0 ? "zero" : "grid", x1: x(v), x2: x(v), y1: m.t, y2: H - m.b }, svg);
    el("text", { x: x(v), y: H - m.b + (narrow ? 28 : 18), "text-anchor": "middle" }, svg).textContent = signed(v, 0);
  }
  el("text", { class: "axis-title", x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = "Wins of luck this season";
  el("text", { class: "axis-title", x: 12, y: (m.t + H - m.b) / 2, "text-anchor": "middle", transform: `rotate(-90 12 ${(m.t + H - m.b) / 2})` }, svg).textContent = "Change in wins next season";
  for (const [s, team, l, c] of pts) {
    if (l < x0 || l > x1 || c < y0 || c > y1) continue;
    const d = el("circle", { cx: x(l), cy: y(c), r: 3.2, fill: "var(--ink-3)", "fill-opacity": 0.35 }, svg);
    d.addEventListener("pointermove", (e) => showTip(e, `<b>${team} ${s}</b><br>Luck ${signed(l, 1)} wins<br>Next season ${signed(c, 1)} wins`));
    d.addEventListener("pointerleave", hideTip);
  }
  el("line", { x1: x(x0), x2: x(x1), y1: y(P.intercept + P.slope * x0), y2: y(P.intercept + P.slope * x1), stroke: "var(--sim)", "stroke-width": 2.5 }, svg);
  el("text", { class: "label", x: x(2.6), y: y(P.intercept + P.slope * 2.6) - 12, "text-anchor": "start" }, svg).textContent = `slope ${signed(P.slope, 2)}`;
  const box = $("#scatter");
  box.replaceChildren(svg);
  readableText(svg, box, W);
  box.setAttribute("aria-label", `Scatter of luck against next season's change in wins; the fitted slope is ${signed(P.slope, 2)}, so luck reverses almost entirely.`);

  const E = D.eras;
  const avg = E.reduce((a, e) => a + e.equalAt, 0) / E.length;
  fill("eras-note").textContent =
    `Records spread out more than coin flips alone would make them; the extra is skill. ` +
    `In a 17-game season the spread in wins is about ${num(E.at(-1).obsSd, 1)} wins (one standard deviation): ${num(E.at(-1).skillSd, 1)} from skill and ${num(E.at(-1).luckSd, 1)} from luck. ` +
    `Skill and luck count equally after about ${Math.round(avg)} games.`;
  fill("eras").innerHTML = E.map((e) =>
    `<div class="era"><span>${e.from}–${e.to}</span><div class="era-bar" role="img" aria-label="${pct(e.skillShare)} skill"><span class="skill" style="width:${e.skillShare * 100}%"></span><span class="luck" style="flex:1"></span></div><span class="era-val">${pct(e.skillShare)}</span></div>`).join("") +
    `<p class="legend"><span><i class="sw sw-model"></i>Share of the spread in records from skill</span><span><i class="sw" style="background:#c9d0d8"></i>From luck</span></p>`;
}

function renderHistory() {
  const H = D.history.map((x) => ({ ...x, l17: (x.luck * 17) / x.n }));
  const sorted = H.slice().sort((a, b) => b.l17 - a.l17);
  const table = (rows) =>
    `<table class="data seasons"><thead><tr><th>Season</th><th>Team</th><th>Record</th><th class="wide-only">Luck-free wins</th><th>Luck</th><th>Next season</th></tr></thead><tbody>` +
    rows.map((x) => `<tr><td>${x.s}</td><td><b>${x.team}</b></td><td>${rec(x.w, x.n - x.w)}</td><td class="wide-only">${num(x.cleanW)}</td><td>${signed(x.luck)}</td>` +
      `<td>${x.nextW == null ? "–" : rec(x.nextW, x.nextN - x.nextW)}</td></tr>`).join("") + `</tbody></table>`;
  const top = sorted.slice(0, 12), bottom = sorted.slice(-12).reverse();
  fill("lucky").innerHTML = table(top);
  fill("unlucky").innerHTML = table(bottom);
  const dn = top.filter((x) => x.nextW != null);
  const drop = dn.reduce((a, x) => a + (x.w * 17) / x.n - (x.nextW * 17) / x.nextN, 0) / dn.length;
  const up = bottom.filter((x) => x.nextW != null);
  const rise = up.reduce((a, x) => a + (x.nextW * 17) / x.nextN - (x.w * 17) / x.n, 0) / up.length;
  fill("hist-lede").textContent = `Every complete season from 1999 to ${D.season - 1}. The 12 luckiest won ${num(drop, 1)} fewer games the next season on average; the 12 unluckiest won ${num(rise, 1)} more.`;
}

function renderMethod() {
  fill("lede").textContent =
    `About a third of the spread in NFL records is luck. Each team's record here is split into what its scoring earned and what bounced its way: close games that went its way, and fumbles that bounced back to it. ` +
    `The luck almost entirely disappears the next season.`;
  fill("method-close").textContent =
    `Close-game luck is a team's wins minus the wins its points scored and allowed usually produce. That expectation is the Pythagorean formula, points for to the power ${D.exponent} over the sum of both raised to that power, with the exponent fitted on ${D.train[0]} to ${D.train[1]}. ` +
    `A team that wins most of its one-score games while barely outscoring opponents lands well above its expectation.`;
  fill("method-fumble").textContent =
    `Fumble luck: the team that fumbles keeps the ball about ${pct(D.recoveryRate)} of the time, close to a coin flip, and a team's recoveries above average one season correlate only ${num(D.persistence.repeat.fumbles, 2)} with the next. ` +
    `Each recovery above or below the league rate, on its own fumbles or its opponents', is worth ${D.recoveryValue} points, the gap in expected points between keeping and losing the ball. ` +
    `Those points are removed before the Pythagorean formula runs again; the result is the luck-free record. With about ${num(D.fumblesPerTeamGame, 1)} fumbles a game involving each team, this luck is usually a few tenths of a win, far smaller than close-game luck.`;
  fill("method-spread").textContent =
    `If every game were a coin flip, records after n games would spread out with a standard deviation of √(0.25/n) in win percentage. The real spread is larger; the excess is the spread of true team quality. ` +
    `Skill and luck are equal when n games have passed such that the coin-flip spread matches the talent spread.`;
  const T = D.test;
  fill("method-test").textContent =
    `For every season, each team's first half (by week) is summed into a strength: its win percentage, its Pythagorean record, or its luck-free record, pulled toward .500 by a fitted amount. ` +
    `Every second-half game is then forecast from the two teams' strengths plus home field, with the settings fitted on ${D.train[0]} to ${D.train[1]} and scored on ${T.seasons[0]} to ${T.seasons[1]}. ` +
    `Vegas is the closing point spread turned into a win chance with a spread of ${T.spreadSigma} points.`;
  fill("close-repeat").textContent = num(D.persistence.repeat.close, 2);
  fill("footer").textContent = `Through week ${D.latestWeek} of the ${D.season} season, built ${D.generated} from nflverse data.`;
}

async function main() {
  try {
    const r = await fetch("data/luck.json");
    if (!r.ok) throw new Error(`data/luck.json: HTTP ${r.status}`);
    D = await r.json();
    renderScorecard();
    renderNow();
    renderLasts();
    renderHistory();
    renderMethod();
  } catch (err) {
    fill("scope").textContent = `The data didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
