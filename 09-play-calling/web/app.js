// Page logic for NFL play-calling predictability.
const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const pct = (p, d = 0) => `${(p * 100).toFixed(d)}%`;
const signed = (x, d = 2) => {
  if (x == null) return "–";
  const v = +x.toFixed(d);
  return `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(v).toFixed(d)}`;
};
const rho = (x) => `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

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
function hover(node, html) {
  node.addEventListener("pointermove", (e) => showTip(e, typeof html === "function" ? html() : html));
  node.addEventListener("pointerleave", hideTip);
}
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
const ORD = ["", "1st", "2nd", "3rd", "4th"];

// ------------------------------------------------------------------ intro

function renderIntro() {
  const M = D.models;
  const rows = [
    ["Nothing: always guess pass", M.alwaysPass],
    ["Down, distance and field position", M.downDistance],
    ["Plus score, clock and timeouts", M.situation],
    ["Plus shotgun and no-huddle", M.formation, true],
    ["Plus the offence's own habits", M.team],
  ];
  fill("scope").textContent = `${D.testCalls.toLocaleString("en-US")} calls, ${D.testFrom} to week ${D.latestWeek} of ${D.season}, each guessed by a model trained only on earlier seasons`;
  fill("scorecard").innerHTML = rows.map(([label, m, key]) => `<tr><td>${key ? `<i class="key key-sim"></i>` : ""}${label}</td><td class="${key ? "better" : "worse"}">${pct(m.acc, 1)}</td></tr>`).join("");
  fill("scorecard-note").textContent =
    `Each row knows everything above it. The formation row is roughly what a defence sees before the snap. Knowing which team is calling the plays adds nothing once the formation is known (${pct(M.team.acc, 1)} against ${pct(M.formation.acc, 1)}).`;
  fill("lede").textContent =
    `NFL offences pass on ${pct(M.alwaysPass.acc)} of their calls. A model that knows only the situation and whether the quarterback is in shotgun guesses run or pass right ${pct(M.formation.acc)} of the time, about three calls in four. ` +
    `Some offences are consistently easier to read than others, but being predictable doesn't show up in how well they score.`;
}

// ------------------------------------------------------------------ explorer

const E = { down: 0, dist: 5, field: 1, score: 3, clock: 0 };
function prob(down, dist, field, score, clock, gun) {
  const X = D.explorer;
  const i = (((((down * X.dists.length + dist) * X.fields.length + field) * X.scores.length + score) * X.clocks.length + clock) * 2) + gun;
  return X.p[i] / 1000;
}
const fieldLabel = (f) => (f === 50 ? "Midfield" : f > 50 ? `Own ${100 - f}` : `Opponent's ${f}`);
const scoreLabel = (s) => (s === 0 ? "Tied" : s > 0 ? `Up ${s}` : `Down ${-s}`);

function setupExplorer() {
  const X = D.explorer;
  const seg = (id, name, items, cur) => {
    $(id).innerHTML = items.map((t, i) => `<label><input type="radio" name="${name}" value="${i}"${i === cur ? " checked" : ""}><span>${t}</span></label>`).join("");
    $(id).addEventListener("change", (e) => { E[name] = +e.target.value; renderExplorer(); });
  };
  const sel = (id, name, items, cur) => {
    $(id).innerHTML = items.map((t, i) => `<option value="${i}"${i === cur ? " selected" : ""}>${t}</option>`).join("");
    $(id).addEventListener("change", (e) => { E[name] = +e.target.value; renderExplorer(); });
  };
  seg("#down-pick", "down", X.downs.map((d) => ORD[d]), E.down);
  seg("#dist-pick", "dist", X.dists.map(String), E.dist);
  sel("#field-pick", "field", X.fields.map(fieldLabel), E.field);
  sel("#score-pick", "score", X.scores.map(scoreLabel), E.score);
  sel("#clock-pick", "clock", X.clocks, E.clock);
  fill("guess-lede").textContent =
    `Set a situation to see how often teams passed in it over ${X.seasons[0]} to ${X.seasons[1]}. Formation is the biggest single tell: from shotgun they passed ${pct(D.tell.shotgunPass)} of the time, from under centre ${pct(D.tell.centerPass)}.`;
  renderExplorer();
}

function renderExplorer() {
  const X = D.explorer;
  const field = X.fields[E.field], dist = Math.min(X.dists[E.dist], field);
  const gun = prob(E.down, E.dist, E.field, E.score, E.clock, 1), ctr = prob(E.down, E.dist, E.field, E.score, E.clock, 0);
  const goal = X.dists[E.dist] >= field;
  fill("answer-title").textContent = `${ORD[X.downs[E.down]]} and ${goal ? "goal" : dist} at ${fieldLabel(field).toLowerCase().replace("opponent's", "the opponent's")}, ${scoreLabel(X.scores[E.score]).toLowerCase()}: chance it's a pass`;
  fill("ans-gun").textContent = pct(gun);
  fill("ans-center").textContent = pct(ctr);
  $('[data-meter="gun"]').style.width = pct(gun, 1);
  $('[data-meter="center"]').style.width = pct(ctr, 1);
  const sg = D.explorer.shotgunRate[E.down][E.dist];
  const guess = (p) => (p >= 0.5 ? `pass, right ${pct(p)}` : `run, right ${pct(1 - p)}`);
  fill("ans-note").textContent =
    `A defence's best guess: from shotgun, ${guess(gun)} of the time; under centre, ${guess(ctr)}.` + (sg != null ? ` On ${ORD[X.downs[E.down]]} and ${X.dists[E.dist]}, teams were in shotgun ${pct(sg)} of the time.` : "");
  fill("curve-title").textContent = `${ORD[X.downs[E.down]]} down at ${fieldLabel(field).toLowerCase().replace("opponent's", "the opponent's")}, by yards to go`;

  const box = $("#curve");
  const narrow = box.clientWidth < 520;
  const W = 640, H = narrow ? 420 : 250, m = { l: narrow ? 70 : 44, r: 14, t: 12, b: narrow ? 48 : 32 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}` });
  const n = X.dists.length;
  const x = (i) => m.l + (i / (n - 1)) * (W - m.l - m.r);
  const y = (p) => H - m.b - p * (H - m.t - m.b);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    el("line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = pct(v);
  }
  X.dists.forEach((d, i) => (el("text", { x: x(i), y: H - m.b + (narrow ? 32 : 20), "text-anchor": "middle" }, svg).textContent = d));
  for (const [g, cls] of [[0, "line-run"], [1, "line-pass"]]) {
    el("polyline", { class: cls, points: X.dists.map((_, i) => `${x(i)},${y(prob(E.down, i, E.field, E.score, E.clock, g))}`).join(" ") }, svg);
  }
  X.dists.forEach((d, i) => {
    const pg = prob(E.down, i, E.field, E.score, E.clock, 1), pc = prob(E.down, i, E.field, E.score, E.clock, 0);
    el("circle", { cx: x(i), cy: y(pc), r: (i === E.dist ? 6 : 3.5) * (narrow ? 1.6 : 1), fill: "var(--ink)", stroke: "var(--panel)", "stroke-width": 1.5 }, svg);
    el("circle", { cx: x(i), cy: y(pg), r: (i === E.dist ? 6.5 : 4) * (narrow ? 1.6 : 1), fill: "var(--sim)", stroke: "var(--panel)", "stroke-width": 1.5 }, svg);
    const hit = el("rect", { x: x(i) - (W - m.l - m.r) / (n - 1) / 2, y: m.t, width: (W - m.l - m.r) / (n - 1), height: H - m.t - m.b, fill: "transparent" }, svg);
    hover(hit, `<b>${ORD[X.downs[E.down]]} and ${Math.min(d, field)}</b><br>Shotgun: ${pct(pg)} pass<br>Under centre: ${pct(pc)} pass`);
  });
  box.replaceChildren(svg);
  readableText(svg, box, W);
  box.setAttribute("aria-label", `Pass chance by yards to go on ${ORD[X.downs[E.down]]} down: from ${pct(prob(E.down, 0, E.field, E.score, E.clock, 1))} to ${pct(prob(E.down, n - 1, E.field, E.score, E.clock, 1))} in shotgun, ${pct(prob(E.down, 0, E.field, E.score, E.clock, 0))} to ${pct(prob(E.down, n - 1, E.field, E.score, E.clock, 0))} under centre.`);
}

// ------------------------------------------------------------------ teams

function renderTeams() {
  const T = D.teams.filter((t) => t.season === D.season).sort((a, b) => b.accForm - a.accForm);
  const S = D.stats, most = T[0], least = T[T.length - 1];
  fill("teams-title").textContent = `Easiest and hardest offences to read, ${D.season}`;
  fill("teams-lede").textContent =
    `This season the guesser reads ${most.team} right on ${pct(most.accForm)} of calls and ${least.team} on ${pct(least.accForm)}. ` +
    `It's a lasting trait: a team's predictability one season correlates ${rho(S.accRepeat.r)} with the next, about as strongly as how pass-happy it is (${rho(S.proeRepeat.r)}).`;
  fill("teams-note").textContent =
    `Grey is the share guessed from the situation alone, blue after adding shotgun and no-huddle; the gap is how much the formation gives away. Pass rate over expected compares how often a team passed with how often an average team would in the same situations. Through week ${D.latestWeek}.`;
  const lo = 0.6, hi = 0.85;
  const pos = (v) => `${((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100}%`;
  const ticks = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85];
  const grid = ticks.map((t) => `<span class="g" style="left:${pos(t)}"></span>`).join("");
  const box = $("#team-forest");
  box.style.setProperty("--label", "3.4rem");
  box.style.setProperty("--label-sm", "2.8rem");
  box.classList.add("cols-5");
  box.innerHTML =
    `<div class="fr head" role="row"><span role="columnheader">Team</span><span role="columnheader">Guessed right</span><span role="columnheader" class="num">Right</span><span role="columnheader" class="num wide-only">Pass over exp.</span><span role="columnheader" class="num wide-only">Points/play</span></div>` +
    T.map((t) => `<div class="fr" role="row" tabindex="0"><span class="lab" role="cell">${t.team}</span><span class="track" role="cell">${grid}` +
      `<span class="link" style="left:${pos(Math.min(t.accSit, t.accForm))};width:calc(${pos(Math.max(t.accSit, t.accForm))} - ${pos(Math.min(t.accSit, t.accForm))})"></span>` +
      `<span class="d ink" style="left:${pos(t.accSit)}"></span><span class="d sim" style="left:${pos(t.accForm)}"></span></span>` +
      `<span class="num v" role="cell">${pct(t.accForm)}</span><span class="num m wide-only" role="cell">${signed(t.proe * 100, 1)}</span><span class="num m wide-only" role="cell">${signed(t.epa, 2)}</span></div>`).join("") +
    `<div class="fr foot" aria-hidden="true"><span></span><span class="axis">${ticks.map((t) => `<span style="left:${pos(t)}">${pct(t)}</span>`).join("")}</span></div>`;
  box.querySelectorAll(".fr:not(.head):not(.foot)").forEach((n, i) => {
    const t = T[i];
    hover(n, `<b>${t.team}, ${t.season}</b> (${t.calls} calls)<br>Guessed right: ${pct(t.accForm, 1)} (situation alone ${pct(t.accSit, 1)})<br>Pass rate ${pct(t.passRate)}, ${signed(t.proe * 100, 1)} points over expected<br>Shotgun ${pct(t.shotgun)} of calls<br>Expected points per play ${signed(t.epa)}`);
  });
}

// ------------------------------------------------------------------ cost

function renderCost() {
  const S = D.stats, full = D.teams.filter((t) => t.season < D.season), now = D.teams.filter((t) => t.season === D.season);
  const ctrl = S.epaPerAccControlled;
  fill("cost-lede").textContent =
    `Across ${S.accEpa.n} team-seasons, more predictable offences scored only slightly worse (correlation ${rho(S.accEpa.r)}), and with game script held fixed the link vanishes: ` +
    `5 points more predictable goes with ${signed(ctrl.b, 3)} ± ${(1.96 * ctrl.se).toFixed(3)} expected points per play. Predictability this season says nothing useful about scoring next season (${rho(S.accNextEpa.r)}). ` +
    `Where surprise does show up is in single plays: passes thrown when a run is expected gain more than any other call.`;
  fill("scatter-note").textContent = `Each dot is one offence's season from ${D.testFrom} to ${D.season - 1}; darker dots are ${D.season} so far. The dashed line is the straight-line fit.`;
  fill("surprise-note").textContent =
    `Expected points added per call, grouped by the guesser's pass chance. Passes thrown when a run was expected (under 40%) averaged ${signed(D.passEpaSurprise)}; passes when one was all but certain (80% or more), ${signed(D.passEpaExpected)}. Shaded bands are 95% ranges.`;

  // scatter
  {
    const box = $("#scatter");
    const narrow = box.clientWidth < 520;
    const W = 520, H = narrow ? 460 : 360, m = { l: narrow ? 70 : 52, r: 12, t: 12, b: narrow ? 64 : 44 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}` });
    const all = [...full, ...now];
    const x0 = 0.64, x1 = 0.86, y0 = -0.35, y1 = 0.35;
    const x = (v) => m.l + ((Math.min(Math.max(v, x0), x1) - x0) / (x1 - x0)) * (W - m.l - m.r);
    const y = (v) => H - m.b - ((Math.min(Math.max(v, y0), y1) - y0) / (y1 - y0)) * (H - m.t - m.b);
    for (let v = -0.3; v <= 0.31; v += 0.15) {
      el("line", { class: Math.abs(v) < 1e-9 ? "zero" : "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
      el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = signed(v, 2);
    }
    for (const v of [0.65, 0.7, 0.75, 0.8, 0.85]) el("text", { x: x(v), y: H - m.b + (narrow ? 30 : 18), "text-anchor": "middle" }, svg).textContent = pct(v);
    el("text", { class: "axis-title", x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = "Calls guessed right";
    const mx = full.reduce((a, t) => a + t.accForm, 0) / full.length, my = full.reduce((a, t) => a + t.epa, 0) / full.length;
    const b = full.reduce((a, t) => a + (t.accForm - mx) * (t.epa - my), 0) / full.reduce((a, t) => a + (t.accForm - mx) ** 2, 0);
    for (const t of full) el("circle", { class: "dot-team", cx: x(t.accForm), cy: y(t.epa), r: narrow ? 5 : 3.5 }, svg);
    for (const t of now) el("circle", { class: "dot-now", cx: x(t.accForm), cy: y(t.epa), r: narrow ? 7 : 5 }, svg);
    el("line", { class: "fit", x1: x(x0 + 0.01), x2: x(x1 - 0.01), y1: y(my + b * (x0 + 0.01 - mx)), y2: y(my + b * (x1 - 0.01 - mx)) }, svg);
    const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) => {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const q = pt.matrixTransform(svg.getScreenCTM().inverse());
      let best = null, bd = Infinity;
      for (const t of all) {
        const d = (x(t.accForm) - q.x) ** 2 + (y(t.epa) - q.y) ** 2;
        if (d < bd) { bd = d; best = t; }
      }
      if (bd > 400) return hideTip();
      showTip(e, `<b>${best.team}, ${best.season}</b><br>Guessed right ${pct(best.accForm, 1)}<br>Expected points per play ${signed(best.epa)}`);
    });
    hit.addEventListener("pointerleave", hideTip);
    box.replaceChildren(svg);
    readableText(svg, box, W);
    box.setAttribute("aria-label", `Scatter of ${all.length} team-seasons: predictability against expected points per play. Correlation ${rho(S.accEpa.r)}.`);
  }

  // surprise
  {
    const box = $("#surprise");
    const narrow = box.clientWidth < 520;
    const W = 520, H = narrow ? 460 : 360, m = { l: narrow ? 70 : 52, r: 12, t: 12, b: narrow ? 64 : 44 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}` });
    const B = D.surprise, y0 = -0.2, y1 = 0.2;
    const x = (v) => m.l + v * (W - m.l - m.r);
    const y = (v) => H - m.b - ((Math.min(Math.max(v, y0), y1) - y0) / (y1 - y0)) * (H - m.t - m.b);
    for (let v = -0.2; v <= 0.21; v += 0.1) {
      el("line", { class: Math.abs(v) < 1e-9 ? "zero" : "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
      el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = signed(v, 1);
    }
    for (const v of [0, 0.25, 0.5, 0.75, 1]) el("text", { x: x(v), y: H - m.b + (narrow ? 30 : 18), "text-anchor": "middle" }, svg).textContent = pct(v);
    el("text", { class: "axis-title", x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = "Guesser's chance of a pass";
    for (const [kind, line, band] of [["run", "line-run", "band-run"], ["pass", "line-pass", "band-pass"]]) {
      const pts = B.filter((b) => b[kind].epa != null).map((b) => ({ m: (b.lo + b.hi) / 2, ...b[kind] }));
      el("path", { class: band, d: `M${pts.map((p) => `${x(p.m)},${y(p.epa + 1.96 * p.se)}`).join("L")}L${pts.slice().reverse().map((p) => `${x(p.m)},${y(p.epa - 1.96 * p.se)}`).join("L")}Z` }, svg);
      el("polyline", { class: line, points: pts.map((p) => `${x(p.m)},${y(p.epa)}`).join(" ") }, svg);
      for (const p of pts) {
        const c = el("circle", { cx: x(p.m), cy: y(p.epa), r: narrow ? 6 : 4.5, fill: kind === "pass" ? "var(--sim)" : "var(--ink)", stroke: "var(--panel)", "stroke-width": 1.5 }, svg);
        hover(c, `<b>${kind === "pass" ? "Passes" : "Runs"}, pass chance ${pct(p.m - 0.05)}–${pct(p.m + 0.05)}</b><br>${p.n.toLocaleString("en-US")} calls<br>Expected points per call ${signed(p.epa)}<br>Success rate ${pct(p.success)}`);
      }
    }
    box.replaceChildren(svg);
    readableText(svg, box, W);
    box.setAttribute("aria-label", `Passes thrown when a run was expected averaged ${signed(D.passEpaSurprise)} expected points; passes when a pass was all but certain ${signed(D.passEpaExpected)}. Runs stayed near −0.04 throughout.`);
  }
}

function renderMethod() {
  const M = D.models;
  fill("method-model").textContent =
    `The guesser is a gradient-boosted tree model that gives the chance a call is a pass. It sees down, distance, field position, score, clock, timeouts, the pregame betting favourite, home or away, and for the formation rows whether the quarterback is in shotgun and whether the offence skipped the huddle. ` +
    `The last row adds the offence's pass rate over expected so far that season and the season before. A dropback counts as a pass, including sacks and scrambles; kneels and spikes aren't counted.`;
  fill("method-test").textContent =
    `Each season's calls are guessed by a model trained on the four seasons before it, so nothing it's scored on was in its training data. Scores are from ${D.testFrom}, when every row has four earlier seasons (shotgun is recorded reliably from ${D.first}). ` +
    `On the more demanding log-loss scale the order is the same: ${M.alwaysPass.ll.toFixed(3)} for always guessing the league rate, ${M.situation.ll.toFixed(3)} for the situation and ${M.formation.ll.toFixed(3)} with formation.`;
  fill("method-cost").textContent =
    `Expected points added (nflverse's EPA) measures each play's value. Predictable offences tend to be ones that trail a lot and must pass, so the team comparison also holds fixed the share of calls made while down by nine or more. ` +
    `The pass-versus-run chart compares plays in different situations: passes when a run was expected are mostly early-down play-action, and passes when one was certain are mostly third-and-long, which is hard for anyone. It shows where surprise happens, not proof that surprise causes the gain.`;
  fill("footer").textContent = `Through week ${D.latestWeek} of the ${D.season} season, built ${D.generated} from nflverse data.`;
}

async function main() {
  try {
    const r = await fetch("data/calls.json");
    if (!r.ok) throw new Error(`data/calls.json: HTTP ${r.status}`);
    D = await r.json();
    renderIntro();
    setupExplorer();
    renderTeams();
    renderCost();
    renderMethod();
  } catch (err) {
    fill("scope").textContent = `The data didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
