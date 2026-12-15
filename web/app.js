// Page logic for NFL player projections.
const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const int = (x) => Math.round(x).toLocaleString("en-US");
const pct = (p) => `${Math.round(p * 100)}%`;
const num = (x, d = 1) => (x == null ? "–" : x.toFixed(d));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const COUNT = new Set(["pass_td", "td"]);
const ORDER = ["pass_yds", "rush_yds", "rec_yds", "rec", "td", "pass_td"];
const SHORT = { pass_yds: "Pass yds", rush_yds: "Rush yds", rec_yds: "Rec yds", rec: "Receptions", td: "TDs", pass_td: "Pass TDs" };
const fmt = (stat, x) => (x == null ? "–" : stat.endsWith("yds") ? int(x) : num(x, 1));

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
  if (!w || w >= 420) return;
  const size = `${Math.round((13 * viewWidth) / w)}px`;
  svg.querySelectorAll("text").forEach((t) => (t.style.fontSize = size));
}

let D;
const state = { stat: "rec_yds", pos: "all", team: "all", all: false, player: null };
const homeOf = {};

// ------------------------------------------------------------------ report card

function renderScorecard() {
  const S = D.stats;
  const games = S.rec_yds.games + S.pass_yds.games + S.rush_yds.games;
  fill("scope").textContent = `Every game from ${D.testFrom} to week ${D.latestWeek} of ${D.season}; settings tuned on ${D.train[0]} to ${D.train[1]}`;
  fill("scorecard").innerHTML = ORDER.map((k) => {
    const s = S[k];
    const better = s.rmse.model <= s.rmse.seasonAvg;
    const cover = COUNT.has(k) ? `${pct(s.anyPredicted)} vs ${pct(s.anyRate.actual)}` : pct(s.cover80);
    return `<tr><td>${s.label}<small>${s.positions.join(", ")}; ${int(s.games)} games</small></td>` +
      `<td class="${better ? "better" : "worse"}">${num(s.rmse.model, k.endsWith("yds") ? 1 : 2)}</td><td class="${better ? "worse" : "better"}">${num(s.rmse.seasonAvg, k.endsWith("yds") ? 1 : 2)}</td><td>${cover}</td></tr>`;
  }).join("");
  const gains = ORDER.map((k) => 1 - S[k].rmse.model / S[k].rmse.seasonAvg);
  fill("scorecard-note").textContent =
    `Typical miss (root mean squared error) in the stat's own units; lower is better. The model's miss is ${pct(Math.min(...gains))} to ${pct(Math.max(...gains))} smaller than the season average's, and smaller in ` +
    `${Math.min(...ORDER.map((k) => S[k].seasonsBetter))} or more of ${S.rec_yds.seasons} test seasons for every stat. For touchdowns the last column compares the average predicted chance of scoring with how often it happened.`;
  fill("lede").textContent =
    `Projections for every active quarterback, running back, receiver and tight end's next game, each with the range it lands in 80% of the time. ` +
    `Tested on every game since ${D.testFrom}, they miss by less than the player's season average does, and the ranges hold up.`;
}

// ------------------------------------------------------------------ next week

function setupWeek() {
  for (const g of D.nextGames) {
    homeOf[g.home] = true;
    homeOf[g.away] = false;
  }
  fill("week-title").textContent = `Week ${D.nextWeek} projections`;
  $("#stat-pick").innerHTML = ORDER.map((k) => `<label><input type="radio" name="stat" value="${k}"${k === state.stat ? " checked" : ""}><span>${SHORT[k]}</span></label>`).join("");
  $("#stat-pick").addEventListener("change", (e) => {
    state.stat = e.target.value;
    state.pos = "all";
    state.all = false;
    fillPos();
    renderWeek();
  });
  const teams = [...new Set(Object.values(D.players).map((p) => p.team))].sort();
  $("#team-pick").innerHTML = `<option value="all">All teams</option>` + teams.map((t) => `<option>${t}</option>`).join("");
  $("#team-pick").addEventListener("change", (e) => {
    state.team = e.target.value;
    renderWeek();
  });
  $("#pos-pick").addEventListener("change", (e) => {
    state.pos = e.target.value;
    renderWeek();
  });
  fillPos();
  renderWeek();
}

function fillPos() {
  const ps = D.stats[state.stat].positions;
  $("#pos-pick").innerHTML = (ps.length > 1 ? `<option value="all">All</option>` : "") + ps.map((p) => `<option>${p}</option>`).join("");
  state.pos = ps.length > 1 ? "all" : ps[0];
}

function renderWeek() {
  const k = state.stat, count = COUNT.has(k);
  let rows = D.upcoming[k].filter((x) => (state.pos === "all" || D.players[x.id].pos === state.pos) && (state.team === "all" || D.players[x.id].team === state.team));
  rows.sort((a, b) => (count ? b.p - a.p : b.q[1] - a.q[1] || b.mu - a.mu));
  const total = rows.length;
  const limit = state.team === "all" && !state.all ? 40 : Infinity;
  rows = rows.slice(0, limit);
  const lo = count ? 0 : Math.min(0, ...rows.map((x) => x.q[0]));
  const hi = count ? 1 : Math.max(...rows.map((x) => x.q[2]), 1) * 1.04;
  const pos = (v) => `${((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100}%`;
  const step = count ? 0.25 : [10, 20, 25, 50, 100].find((s) => (hi - lo) / s <= 8);
  const ticks = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(Math.round(t * 100) / 100);
  const label = count ? "Chance of scoring" : `${D.stats[k].label}, 80% range`;
  const box = $("#week-table");
  box.innerHTML =
    `<div class="f-head" role="row"><span class="h-rank" role="columnheader">#</span><span class="h-name" role="columnheader">Player</span><span class="h-game" role="columnheader">Game</span>` +
    `<span class="h-track" role="columnheader">${label}</span><span class="num h-val" role="columnheader">${count ? "Chance" : "Median"}</span><span class="num h-range" role="columnheader">80% range</span></div>` +
    rows.map((x, i) => {
      const p = D.players[x.id];
      const game = `${p.team} ${homeOf[p.team] ? "vs" : "at"} ${p.opp}`;
      const bar = count
        ? `<span class="f-band" style="left:0;width:${pos(x.p)}"></span>`
        : `<span class="f-band" style="left:${pos(x.q[0])};width:calc(${pos(x.q[2])} - ${pos(x.q[0])})"></span><span class="f-dot" style="left:${pos(x.q[1])}"></span>`;
      return `<div class="f-row${x.id === state.player ? " sel" : ""}" role="row" tabindex="0" data-id="${x.id}"><span class="f-rank" role="cell">${i + 1}</span>` +
        `<span class="f-name" role="cell">${esc(p.name)}<small>${p.pos}</small></span><span class="f-game" role="cell">${game}</span>` +
        `<span class="f-track" role="cell">${ticks.map((t) => `<span class="f-grid" style="left:${pos(t)}"></span>`).join("")}${bar}</span>` +
        `<span class="num f-val" role="cell">${count ? pct(x.p) : fmt(k, x.q[1])}</span><span class="num f-range" role="cell">${fmt(k, x.q[0])}–${fmt(k, x.q[2])}</span></div>`;
    }).join("") +
    `<div class="f-head f-foot" aria-hidden="true"><span class="h-rank"></span><span class="h-name"></span><span class="h-game"></span><span class="f-axis">${ticks.map((t) => `<span style="left:${pos(t)}">${count ? pct(t) : t}</span>`).join("")}</span><span class="h-val"></span><span class="h-range"></span></div>` +
    (total > rows.length ? `<div class="f-more"><button class="text-link" type="button" id="show-all">Show all ${total}</button></div>` : "");
  $("#show-all")?.addEventListener("click", () => {
    state.all = true;
    renderWeek();
  });
  box.querySelectorAll(".f-row").forEach((r) => {
    const x = rows.find((q) => q.id === r.dataset.id), p = D.players[x.id];
    r.addEventListener("pointermove", (e) =>
      showTip(e, `<b>${esc(p.name)}, ${p.team}</b><br>Projected average ${fmt(k, x.mu)}<br>${count ? `Chance of at least one: ${pct(x.p)}<br>` : ""}Median ${fmt(k, x.q[1])}, 80% range ${fmt(k, x.q[0])} to ${fmt(k, x.q[2])}<br>` +
        `${p.opp} defence: ${x.f >= 1 ? "+" : "−"}${Math.abs(Math.round((x.f - 1) * 100))}% vs league`));
    r.addEventListener("pointerleave", hideTip);
    const pick = () => {
      state.player = x.id;
      $("#player-pick").value = x.id;
      renderWeek();
      renderPlayer();
      $("#player").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };
    r.addEventListener("click", pick);
    r.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick()));
  });
  fill("week-note").textContent = `${total} players${state.team === "all" ? "" : ` on ${state.team}`}. Defence factors and full numbers are in each row's tooltip; click a row for his season so far.`;
}

// ------------------------------------------------------------------ one player

function setupPlayer() {
  const ids = Object.keys(D.history).sort((a, b) => D.players[a].name.localeCompare(D.players[b].name));
  $("#player-pick").innerHTML = ids.map((id) => `<option value="${id}">${esc(D.players[id].name)} (${D.players[id].pos}, ${D.players[id].team})</option>`).join("");
  const top = D.upcoming.rec_yds.slice().sort((a, b) => b.q[1] - a.q[1])[0];
  state.player = top?.id ?? ids[0];
  $("#player-pick").value = state.player;
  $("#player-pick").addEventListener("change", (e) => {
    state.player = e.target.value;
    renderWeek();
    renderPlayer();
  });
  renderPlayer();
}

function renderPlayer() {
  const id = state.player, p = D.players[id], H = D.history[id] || {};
  fill("player-title").textContent = `${p.name}, ${p.pos}, ${p.team}`;
  const stats = ORDER.filter((k) => D.stats[k].positions.includes(p.pos) && H[k]);
  const wrap = $("#player-charts");
  wrap.innerHTML = stats.map((k) => `<figure class="panel"><figcaption><h3>${D.stats[k].label}</h3><p data-next="${k}"></p></figcaption><div class="chart" data-chart="${k}" role="img"></div></figure>`).join("");
  let inside = 0, games = 0;
  for (const k of stats) {
    const rows = H[k];
    const up = D.upcoming[k].find((x) => x.id === id);
    $(`[data-next="${k}"]`).textContent = up ? (COUNT.has(k) ? `Week ${D.nextWeek}: ${pct(up.p)} chance of at least one.` : `Week ${D.nextWeek}: median ${fmt(k, up.q[1])}, 80% range ${fmt(k, up.q[0])} to ${fmt(k, up.q[2])}.`) : "";
    const box = $(`[data-chart="${k}"]`);
    const W = 360, Hh = 230, m = { l: 40, r: 10, t: 10, b: 28 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${Hh}`, "aria-hidden": "true" });
    const w0 = Math.min(...rows.map((r) => r[0])), w1 = Math.max(...rows.map((r) => r[0]), (up ? D.nextWeek : 0));
    const vmax = Math.max(...rows.map((r) => Math.max(r[1], r[4])), up ? up.q[2] : 0, 1) * 1.08;
    const vmin = Math.min(0, ...rows.map((r) => Math.min(r[1], r[3])));
    const x = (w) => m.l + ((w - w0 + 0.5) / (w1 - w0 + 1)) * (W - m.l - m.r);
    const y = (v) => Hh - m.b - ((v - vmin) / (vmax - vmin)) * (Hh - m.t - m.b);
    const step = [0.5, 1, 2, 5, 10, 20, 25, 50, 100].find((s) => (vmax - vmin) / s <= 5);
    for (let t = Math.ceil(vmin / step) * step; t <= vmax; t += step) {
      el("line", { class: t === 0 ? "zero" : "grid", x1: m.l, x2: W - m.r, y1: y(t), y2: y(t) }, svg);
      el("text", { x: m.l - 6, y: y(t) + 4, "text-anchor": "end" }, svg).textContent = Math.round(t * 10) / 10;
    }
    const bw = Math.max(4, Math.min(14, ((W - m.l - m.r) / (w1 - w0 + 1)) * 0.45));
    const all = up ? [...rows, [D.nextWeek, null, up.mu, up.q[0], up.q[2]]] : rows;
    for (const [w, act, mu, q10, q90] of all) {
      el("rect", { x: x(w) - bw / 2, y: y(q90), width: bw, height: Math.max(1, y(q10) - y(q90)), rx: bw / 2, fill: "#bcd6f5", opacity: act == null ? 0.55 : 1 }, svg);
      el("line", { x1: x(w) - bw / 2 - 2, x2: x(w) + bw / 2 + 2, y1: y(mu), y2: y(mu), stroke: "var(--sim)", "stroke-width": 2.5 }, svg);
      if (act != null) {
        el("circle", { cx: x(w), cy: y(act), r: 4.5, fill: "var(--ink)", stroke: "var(--panel)", "stroke-width": 1.5 }, svg);
        if (!COUNT.has(k)) {
          games++;
          if (act >= q10 && act <= q90) inside++;
        }
      }
      const hit = el("rect", { x: x(w) - 12, y: m.t, width: 24, height: Hh - m.t - m.b, fill: "transparent" }, svg);
      hit.addEventListener("pointermove", (e) => showTip(e, `<b>Week ${w}${act == null ? " (next)" : ""}</b><br>Projected ${fmt(k, mu)}, 80% range ${fmt(k, q10)} to ${fmt(k, q90)}${act == null ? "" : `<br>Actual ${fmt(k, act)}`}`));
      hit.addEventListener("pointerleave", hideTip);
    }
    const wstep = w1 - w0 > 10 ? 3 : w1 - w0 > 5 ? 2 : 1;
    for (let w = w0; w <= w1; w += wstep) el("text", { x: x(w), y: Hh - m.b + 18, "text-anchor": "middle" }, svg).textContent = w === D.nextWeek && up ? `${w}*` : w;
    box.replaceChildren(svg);
    readableText(svg, box, W);
    box.setAttribute("aria-label", `${p.name}'s ${D.stats[k].label.toLowerCase()} by week this season against his projections.`);
  }
  fill("player-lede").textContent =
    `Each chart shows this season's games: the projection going into the game (blue line) and its 80% range, then what happened (black dot). The faded bar marked * is next week.` +
    (games >= 6 ? ` This season ${inside} of ${games} of his yardage and reception results landed inside the range.` : "");
}

// ------------------------------------------------------------------ calibration

function renderCalibration() {
  const L = D.levels;
  fill("ranges-lede").textContent =
    `If the ranges are honest, a player should finish below his 10th-percentile projection 10% of the time, below the median half the time, and so on. ` +
    `Each chart plots those shares for games since ${D.testFrom}; dots on the diagonal are perfect. Touchdowns are counted with a standard correction for whole numbers.`;
  $("#calib").innerHTML = ORDER.map((k) => `<figure class="panel"><figcaption><h3>${D.stats[k].label}</h3><p>${COUNT.has(k) ? `Predicted chance of scoring ${pct(D.stats[k].anyPredicted)}, actual ${pct(D.stats[k].anyRate.actual)}.` : `80% ranges caught ${pct(D.stats[k].cover80)} of results.`}</p></figcaption><div class="chart" data-cal="${k}" role="img"></div></figure>`).join("");
  for (const k of ORDER) {
    const P = D.stats[k].pit;
    const W = 300, H = 230, m = { l: 40, r: 10, t: 10, b: 32 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
    const x = (v) => m.l + v * (W - m.l - m.r), y = (v) => H - m.b - v * (H - m.t - m.b);
    for (const v of [0, 0.5, 1]) {
      el("line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
      el("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = pct(v);
      el("text", { x: x(v), y: H - m.b + 16, "text-anchor": "middle" }, svg).textContent = pct(v);
    }
    el("line", { x1: x(0), y1: y(0), x2: x(1), y2: y(1), stroke: "var(--rule-strong)", "stroke-width": 1.5, "stroke-dasharray": "4 4" }, svg);
    el("polyline", { points: L.map((lv, i) => `${x(lv)},${y(P[i])}`).join(" "), fill: "none", stroke: "var(--sim)", "stroke-width": 2 }, svg);
    L.forEach((lv, i) => {
      const c = el("circle", { cx: x(lv), cy: y(P[i]), r: 4.5, fill: "var(--sim)", stroke: "var(--panel)", "stroke-width": 1.5 }, svg);
      c.addEventListener("pointermove", (e) => showTip(e, `<b>${pct(lv)} quantile</b><br>Results at or below it: ${pct(P[i])}`));
      c.addEventListener("pointerleave", hideTip);
    });
    const box = $(`[data-cal="${k}"]`);
    box.replaceChildren(svg);
    readableText(svg, box, W);
    box.setAttribute("aria-label", `${D.stats[k].label}: share of results below the 10th, 50th and 90th percentile projections were ${pct(P[0])}, ${pct(P[4])} and ${pct(P[8])}.`);
  }
}

function renderMethod() {
  const S = D.stats;
  const r = S.rec_yds.params, py = S.pass_yds.params;
  const gain = Object.fromEntries(ORDER.map((k) => [k, 1 - S[k].rmse.model / S[k].rmse.noDefence]));
  const top = ORDER.reduce((a, b) => (gain[b] > gain[a] ? b : a));
  fill("method-params").textContent =
    `Settings were tuned separately for each stat. For receiving yards each game back counts ${pct(r.decay)} as much as the one after it, and last season's games count ${pct(r.season_decay)} as much again; ` +
    `for passing yards those are ${pct(py.decay)} and ${pct(py.season_decay)}. ` +
    `The defence adjustment turned out to matter little: its biggest effect was on ${S[top].label.toLowerCase()}, where it cut the typical miss by ${(gain[top] * 100).toFixed(1)}%. ` +
    `Most of what a defence allows is already in the players' own numbers.`;
  fill("method-test").textContent =
    `For every game from ${D.testFrom} on in which a player with at least three earlier games appeared, each method projects his stat from the games before it. ` +
    `The baselines are the plain average of his games so far this season (last season's average before his first game) and his last three games. ` +
    `Games a player missed aren't counted, so this measures projections given that he plays. ${D.season} is included through week ${D.latestWeek}.`;
  fill("footer").textContent = `Through week ${D.latestWeek} of the ${D.season} season, built ${D.generated} from nflverse data.`;
}

async function main() {
  try {
    const r = await fetch("data/projections.json");
    if (!r.ok) throw new Error(`data/projections.json: HTTP ${r.status}`);
    D = await r.json();
    renderScorecard();
    setupWeek();
    setupPlayer();
    renderCalibration();
    renderMethod();
  } catch (err) {
    fill("scope").textContent = `The data didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
