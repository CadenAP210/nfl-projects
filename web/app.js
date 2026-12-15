// Page logic for the NFL home-field study.
const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const Z = 1.96;
const signed = (x, d = 1) => (x == null ? "–" : `${x < 0 ? "−" : x > 0 ? "+" : ""}${Math.abs(x).toFixed(d)}`);
const pts = (x, d = 1) => (x == null ? "–" : `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`);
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
function hover(node, html) {
  node.addEventListener("pointermove", (e) => showTip(e, html));
  node.addEventListener("pointerleave", hideTip);
}

let D;

// ------------------------------------------------------------------ intro

function renderIntro() {
  const E = D.eras, first = E[0], last = E[E.length - 1], covid = E.find((e) => e.from === 2020);
  fill("scope").textContent = `${D.seasons.reduce((a, s) => a + s.games, 0).toLocaleString("en-US")} games, ${D.seasons[0].season} to week ${D.latestWeek} of ${D.season}`;
  fill("scorecard").innerHTML = E.map((e) => `<tr><td>${e.label}<small>${e.games.toLocaleString("en-US")} games</small></td><td>${pts(e.home)}</td><td class="worse">${pts(e.market)}</td></tr>`).join("");
  fill("scorecard-note").textContent =
    `On the field: how much more the home team won by than the two teams' strength that season predicts. In the spread: the same model fitted to the closing line. ` +
    `Each era's figure is uncertain by about ±${(Z * Math.max(first.se, last.se)).toFixed(1)} points (±${(Z * covid.se).toFixed(1)} for 2020).`;
  fill("lede").textContent =
    `Home teams beat the score their strength predicts by about ${pts(first.home)} points a game in ${first.label}. Since 2021 it's been about ${pts(last.home)}, and in 2020, ` +
    `with mostly empty stands, it all but disappeared (${pts(covid.home)}). Every team gets roughly the same edge, and of the travel and schedule effects people talk about, only two clearly hold up.`;
}

// ------------------------------------------------------------------ over time

function renderTime() {
  const S = D.seasons, E = D.eras;
  const pre = E[0], covid = E.find((e) => e.from === 2020), post = E[E.length - 1];
  fill("time-lede").textContent =
    `The edge drifted down through the 2010s, vanished in the 2020 season played mostly without fans, and came back smaller. ` +
    `The betting market moved with it, and has priced about ${pts(post.market)} points since 2021, against ${pts(post.home)} on the field: a gap well inside the noise.`;
  fill("time-note").textContent = `One season has about ${Math.round(S[S.length - 2].games)} games, so each year's figure is uncertain by roughly ±1.5 points; the bars show the 95% range. ${D.season} runs through week ${D.latestWeek}.`;

  const box = $("#time-chart");
  const narrow = box.clientWidth < 520;
  const W = 1000, H = narrow ? 860 : 380, m = { l: narrow ? 80 : 44, r: 14, t: narrow ? 40 : 16, b: narrow ? 56 : 30 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}` });
  const s0 = S[0].season, s1 = S[S.length - 1].season;
  const lo = -2, hi = 6;
  const x = (s) => m.l + ((s - s0 + 0.5) / (s1 - s0 + 1)) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * (H - m.t - m.b);
  for (let t = lo; t <= hi; t += 2) {
    el("line", { class: t === 0 ? "zero" : "grid", x1: m.l, x2: W - m.r, y1: y(t), y2: y(t) }, svg);
    if (t > lo) el("text", { x: m.l - 8, y: y(t) + 4, "text-anchor": "end" }, svg).textContent = t === 0 ? "0" : signed(t, 0);
  }
  const every = narrow ? 5 : 3;
  for (const s of S) if ((s.season - s0) % every === 0 || (s.season === s1 && (s1 - s0) % every >= every / 2)) el("text", { x: x(s.season), y: H - m.b + (narrow ? 30 : 20), "text-anchor": "middle" }, svg).textContent = s.season;
  el("polyline", { class: "line-vegas", points: S.map((s) => `${x(s.season)},${y(s.market)}`).join(" ") }, svg);
  for (const s of S) {
    el("line", { class: "whisk", x1: x(s.season), x2: x(s.season), y1: y(s.home - Z * s.se), y2: y(s.home + Z * s.se) }, svg);
    el("circle", { class: "pt", cx: x(s.season), cy: y(s.home), r: narrow ? 8 : 5.5 }, svg);
  }
  const c = S.find((s) => s.season === 2020);
  if (c) el("text", { class: "note", x: x(2020), y: m.t - (narrow ? 12 : -4), "text-anchor": "middle" }, svg).textContent = narrow ? "2020" : "2020: empty stands";
  const bw = (W - m.l - m.r) / (s1 - s0 + 1);
  for (const s of S) {
    const hit = el("rect", { x: x(s.season) - bw / 2, y: m.t, width: bw, height: H - m.t - m.b, fill: "transparent" }, svg);
    hover(hit, `<b>${s.season}</b> (${s.games} games)<br>On the field: ${signed(s.home)} points, 95% range ${signed(s.home - Z * s.se)} to ${signed(s.home + Z * s.se)}<br>In the spread: ${signed(s.market)}<br>Plain average home margin: ${signed(s.raw)}`);
  }
  box.replaceChildren(svg);
  readableText(svg, box, W);
  box.setAttribute("aria-label", `Home edge by season. About ${pts(pre.home)} points in ${pre.label}, ${pts(covid.home)} in 2020, ${pts(post.home)} since 2021; the spread priced ${pts(pre.market)}, ${pts(covid.market)} and ${pts(post.market)}.`);
  fill("time-table").innerHTML =
    `<table class="data"><thead><tr><th scope="col">Season</th><th scope="col">Games</th><th scope="col">On the field</th><th scope="col">95% range</th><th scope="col">In the spread</th><th scope="col">Plain home margin</th></tr></thead><tbody>` +
    S.map((s) => `<tr><td>${s.season}</td><td>${s.games}</td><td>${signed(s.home)}</td><td class="muted">${signed(s.home - Z * s.se)} to ${signed(s.home + Z * s.se)}</td><td>${signed(s.market)}</td><td class="muted">${signed(s.raw)}</td></tr>`).join("") +
    `</tbody></table>`;
}

// ------------------------------------------------------------------ forest helper

function forest(box, { lo, hi, step, head, rows, labelW }) {
  const pos = (v) => `${((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100}%`;
  const ticks = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) ticks.push(Math.round(t * 10) / 10);
  const grid = ticks.map((t) => `<span class="g${t === 0 ? " z" : ""}" style="left:${pos(t)}"></span>`).join("");
  box.style.setProperty("--label", labelW[0]);
  box.style.setProperty("--label-sm", labelW[1]);
  box.innerHTML =
    `<div class="fr head" role="row">${head.map((h) => `<span role="columnheader"${h.cls ? ` class="${h.cls}"` : ""}>${h.text}</span>`).join("")}</div>` +
    rows.map((r) => `<div class="fr" role="row" tabindex="0"><span class="lab" role="cell">${r.label}</span><span class="track" role="cell">${grid}${r.marks(pos)}</span>${r.cells.map((c) => `<span role="cell" class="${c.cls}">${c.text}</span>`).join("")}</div>`).join("") +
    `<div class="fr foot" aria-hidden="true"><span></span><span class="axis">${ticks.map((t) => `<span style="left:${pos(t)}">${t === 0 ? "0" : signed(t, 0)}</span>`).join("")}</span></div>`;
  box.querySelectorAll(".fr:not(.head):not(.foot)").forEach((n, i) => hover(n, rows[i].tip));
}

// ------------------------------------------------------------------ by team

function renderTeams() {
  const T = D.teams, R = T.rows;
  const best = R[0], worst = R[R.length - 1];
  fill("teams-title").textContent = `Home edge by team, ${T.span[0]} to ${T.span[1]}`;
  fill("teams-lede").textContent =
    `Taken at face value, ${best.team}'s home field was worth ${pts(best.raw)} points and ${worst.team}'s ${pts(worst.raw)}. ` +
    `But a team's edge in odd-numbered seasons says nothing about its edge in even-numbered ones (correlation ${T.splitCorr.toFixed(2)}), ` +
    `which is what noise looks like. Twenty seasons of home games pin each team down only to about ±${(Z * T.noiseSd).toFixed(1)} points, and the differences between teams are no bigger than that.`;
  fill("teams-note").textContent =
    `After allowing for that noise, the real spread between teams is about ${pts(T.trueSd, 2)} points, so every team's best estimate sits near the league's ${pts(T.common)}. ` +
    `The spread does treat teams differently, and consistently so (correlation ${T.marketSplitCorr.toFixed(2)} between odd and even seasons), for differences the results don't show.`;
  const lo = Math.min(-4, ...R.map((r) => r.raw - Z * r.rawSe)), hi = Math.max(6, ...R.map((r) => r.raw + Z * r.rawSe));
  forest($("#team-forest"), {
    lo: Math.floor(lo / 2) * 2, hi: Math.ceil(hi / 2) * 2, step: 2, labelW: ["3.4rem", "2.8rem"],
    head: [{ text: "Team" }, { text: "Points per home game" }, { text: "Raw", cls: "num wide-only" }, { text: "Best", cls: "num" }],
    rows: R.map((r) => ({
      label: r.team,
      marks: (pos) => `<span class="rng" style="left:${pos(r.raw - Z * r.rawSe)};width:calc(${pos(r.raw + Z * r.rawSe)} - ${pos(r.raw - Z * r.rawSe)})"></span>` +
        (r.market != null ? `<span class="d vegas" style="left:${pos(r.market)}"></span>` : "") + `<span class="d sim" style="left:${pos(r.shrunk)}"></span>`,
      cells: [{ text: pts(r.raw), cls: "num m wide-only" }, { text: pts(r.shrunk), cls: "num v" }],
      tip: `<b>${r.team}</b><br>Raw estimate ${signed(r.raw)}, 95% range ${signed(r.raw - Z * r.rawSe)} to ${signed(r.raw + Z * r.rawSe)}<br>Best estimate ${signed(r.shrunk)}<br>In the spread ${signed(r.market)}`,
    })),
  });
}

// ------------------------------------------------------------------ factors

function renderFactors() {
  const F = D.factors, R = F.rows, fc = D.forecast;
  const we = R.find((r) => r.key === "west_early"), rest = R.find((r) => r.key === "rest_edge");
  fill("factors-lede").textContent =
    `All eight were estimated together on ${F.span[0]} to ${F.span[1]}, on top of the base edge (${pts(F.home)} points over that span) and each team's strength. ` +
    `The clearest effect is the oldest folk wisdom: western teams playing a 1pm Eastern kickoff lose by ${pts(we.est)} points more than otherwise, and the effect showed up in both decades. ` +
    `Rest is real but small (${signed(rest.est, 2)} a day). Longer trips and division games probably shave a little off, though neither is certain, and the night, dome and altitude effects can't be told from zero.`;
  fill("factors-note").textContent = `Bars are 95% ranges; a bar that crosses zero means the data can't rule out no effect. The ticks are each half of the span fitted on its own (${F.halves[0][0]}–${F.halves[0][1]} and ${F.halves[1][0]}–${F.halves[1][1]}).`;
  const lo = Math.min(...R.map((r) => r.est - Z * r.se), -3), hi = Math.max(...R.map((r) => r.est + Z * r.se), 5);
  forest($("#factor-forest"), {
    lo: Math.floor(lo), hi: Math.ceil(hi), step: 1, labelW: ["15rem", "8.5rem"],
    head: [{ text: "Situation" }, { text: "Points for the home team" }, { text: "Estimate", cls: "num" }, { text: "In spread", cls: "num wide-only" }],
    rows: R.map((r) => ({
      label: `${esc(r.label)}<small>${r.games.toLocaleString("en-US")} games</small>`,
      marks: (pos) => `<span class="rng" style="left:${pos(r.est - Z * r.se)};width:calc(${pos(r.est + Z * r.se)} - ${pos(r.est - Z * r.se)})"></span>` +
        `<span class="t" style="left:${pos(r.first)}"></span><span class="t" style="left:${pos(r.second)}"></span>` +
        `<span class="d vegas" style="left:${pos(r.market)}"></span><span class="d sim" style="left:${pos(r.est)}"></span>`,
      cells: [{ text: signed(r.est, 2), cls: "num v" }, { text: signed(r.market, 2), cls: "num m wide-only" }],
      tip: `<b>${esc(r.label)}</b><br>${signed(r.est, 2)} points, 95% range ${signed(r.est - Z * r.se, 2)} to ${signed(r.est + Z * r.se, 2)}<br>` +
        `${F.halves[0][0]}–${F.halves[0][1]}: ${signed(r.first, 2)}; ${F.halves[1][0]}–${F.halves[1][1]}: ${signed(r.second, 2)}<br>Priced into the spread: ${signed(r.market, 2)}<br>` +
        `Beyond the spread: ${signed(r.beyond, 2)} ± ${(Z * r.beyondSe).toFixed(2)}`,
    })),
  });
  fill("forecast").textContent =
    `The spread hardly prices the early-kickoff effect (${signed(we.market, 2)}), so is it free money? Probably not. Beyond the spread it was ${signed(we.beyondFirst, 1)} points in ${F.halves[0][0]}–${F.halves[0][1]} ` +
    `and ${signed(we.beyondSecond, 1)} ± ${(Z * we.beyondSecondSe).toFixed(1)} after, and adjusting the spread with factors fitted on ${F.halves[0][0]}–${F.halves[0][1]} didn't improve forecasts of ` +
    `${fc.games.toLocaleString("en-US")} later games: the average miss was ${fc.adjusted.mae.toFixed(2)} points with all eight, ${fc.westOnly.mae.toFixed(2)} with the kickoff effect alone, and ${fc.spread.mae.toFixed(2)} with the plain spread.`;
}

function renderMethod() {
  const T = D.teams;
  fill("method-model").textContent =
    `Every game's margin is modelled as the home team's rating minus the away team's, plus a home edge for games not at a neutral site, plus the factors. ` +
    `Each team gets a separate rating each season, lightly pulled toward average so short seasons stay stable. The edge is what's left once both teams' strength is accounted for, ` +
    `so a good team that happens to have more home games doesn't inflate it. A plain average of home margins mixes the two. Fitting the same model to the closing spread gives the market's version. ` +
    `${D.neutralGames} neutral-site games, including London and Super Bowls, count for team strength only.`;
  fill("method-teams").textContent =
    `Each team's own edge is estimated on ${T.span[0]}–${T.span[1]} alongside the shared one. Raw estimates differ from team to team by a standard deviation of about ${pts(Math.sqrt(T.trueSd ** 2 + T.noiseSd ** 2), 1)} points, ` +
    `and the sampling noise from a team's ~170 home games alone accounts for ${pts(T.noiseSd, 1)} of it. The best estimate pulls each raw figure toward the league by the share that's noise, the standard empirical Bayes correction.`;
  fill("method-factors").textContent =
    `Travel is the great-circle distance between home stadiums, time zones are counted from where the visitor is based, and an early West-coast kickoff means a visitor from two or more zones west in a game starting before 2pm Eastern. ` +
    `Rest is the home team's days since its last game minus the visitor's, capped at a week. Night games start at 7pm Eastern or later. The model's typical miss on a single game is ${D.sigma} points, which is why a season's worth of games pins the edge down only roughly.`;
  fill("footer").textContent = `Through week ${D.latestWeek} of the ${D.season} season, built ${D.generated} from nflverse data.`;
}

async function main() {
  try {
    const r = await fetch("data/hfa.json");
    if (!r.ok) throw new Error(`data/hfa.json: HTTP ${r.status}`);
    D = await r.json();
    renderIntro();
    renderTime();
    renderTeams();
    renderFactors();
    renderMethod();
  } catch (err) {
    fill("scope").textContent = `The data didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
