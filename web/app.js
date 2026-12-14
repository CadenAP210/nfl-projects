// Page logic: renders the backtest, this week's forecasts and the matchup tool from generated JSON.

const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";

const pct = (p, d = 0) => `${(p * 100).toFixed(d)}%`;
const num = (x, d = 1) => (x == null ? "–" : x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const int = (x) => Math.round(x).toLocaleString("en-US");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const TEAM_NAMES = {
  ARI: "Arizona", ATL: "Atlanta", BAL: "Baltimore", BUF: "Buffalo", CAR: "Carolina", CHI: "Chicago", CIN: "Cincinnati",
  CLE: "Cleveland", DAL: "Dallas", DEN: "Denver", DET: "Detroit", GB: "Green Bay", HOU: "Houston", IND: "Indianapolis",
  JAX: "Jacksonville", KC: "Kansas City", LA: "LA Rams", LAC: "LA Chargers", LV: "Las Vegas", MIA: "Miami", MIN: "Minnesota",
  NE: "New England", NO: "New Orleans", NYG: "NY Giants", NYJ: "NY Jets", PHI: "Philadelphia", PIT: "Pittsburgh",
  SEA: "Seattle", SF: "San Francisco", TB: "Tampa Bay", TEN: "Tennessee", WAS: "Washington",
};
const teamName = (t) => TEAM_NAMES[t] || t;

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

// "GB by 3.5" style, from a home-minus-away number.
function sideBy(home, away, margin, d = 1) {
  if (margin == null) return "–";
  if (Math.abs(margin) < 0.05) return "Even";
  return `${margin > 0 ? home : away} by ${num(Math.abs(margin), d)}`;
}

// ------------------------------------------------------------------ tooltip

const tip = $("#tip");
function showTip(evt, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = evt.clientX + 14;
  let y = evt.clientY - r.height - 10;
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

// ------------------------------------------------------------------ track record

function renderScorecard(bt) {
  const o = bt.summary.overall;
  const h = o.head;
  const seasons = Object.keys(bt.summary.bySeason);
  const last = bt.games[bt.games.length - 1];
  fill("scope").textContent = `${int(h.games)} games with a closing line, ${seasons[0]} season to week ${last.week} of ${last.season}`;
  const rows = [
    ["Picked the winner", "share of games", h.sim.accuracy, h.vegas.accuracy, (x) => pct(x, 1), true],
    ["Brier score", "lower is better", h.sim.brier, h.vegas.brier, (x) => num(x, 3), false],
    ["Margin error", "average, in points", o.spread.simMae, o.spread.vegasMae, (x) => num(x, 2), false],
    ["Total points error", "average, in points", o.totals.simMae, o.totals.vegasMae, (x) => num(x, 2), false],
  ];
  let simWins = 0;
  fill("scorecard").innerHTML = rows
    .map(([label, sub, s, v, f, higher]) => {
      const simBetter = higher ? s > v : s < v;
      if (simBetter) simWins++;
      return `<tr><td>${label}<small>${sub}</small></td><td class="${simBetter ? "better" : "worse"}">${f(s)}</td><td class="${simBetter ? "worse" : "better"}">${f(v)}</td></tr>`;
    })
    .join("");
  fill("scorecard-note").textContent =
    simWins === 0
      ? "Vegas is ahead on every measure. The closing line also prices in injuries, weather and news, which the simulator never sees."
      : simWins === rows.length
        ? "The simulator is ahead on every measure over this stretch."
        : `The simulator is ahead on ${simWins} of ${rows.length} measures. The closing line also prices in injuries, weather and news, which the simulator never sees.`;

  const ats = o.spread.ats;
  fill("record-lede").textContent =
    `Across ${int(o.games)} games the simulator picked the winner ${pct(o.sim.accuracy, 1)} of the time. ` +
    `Its average total was ${num(Math.abs(o.totals.simBias), 1)} points ${o.totals.simBias < 0 ? "below" : "above"} the real one. ` +
    `Against the closing spread, the side it preferred covered in ${int(ats.wins)} of ${int(ats.n)} games (${pct(ats.wins / ats.n, 1)}); 52.4% is the break-even rate at standard odds.`;
  fill("bt-sims").textContent = int(bt.summary.sims);
}

function renderCalibration(bins) {
  const box = $("#calibration");
  const W = 520, H = 400, m = { l: 64, r: 14, t: 12, b: 46 };
  const x = (p) => m.l + p * (W - m.l - m.r);
  const y = (p) => H - m.b - p * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (let t = 0; t <= 1.0001; t += 0.2) {
    el("line", { class: "grid", x1: x(0), x2: x(1), y1: y(t), y2: y(t) }, svg);
    el("line", { class: "grid", x1: x(t), x2: x(t), y1: y(0), y2: y(1) }, svg);
    if (t > 0.01) el("text", { x: m.l - 8, y: y(t) + 4, "text-anchor": "end" }, svg).textContent = pct(t);
    el("text", { x: x(t), y: H - m.b + 18, "text-anchor": "middle" }, svg).textContent = pct(t);
  }
  el("line", { class: "diag", x1: x(0), y1: y(0), x2: x(1), y2: y(1) }, svg);
  el("text", { class: "axis-title", x: (x(0) + x(1)) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = "Simulator's home win probability";
  el("text", { class: "axis-title", x: 12, y: (y(0) + y(1)) / 2, "text-anchor": "middle", transform: `rotate(-90 12 ${(y(0) + y(1)) / 2})` }, svg).textContent = "Home teams that won";
  const maxN = Math.max(...bins.map((b) => b.n));
  const pts = bins.map((b) => [x(b.predicted), y(b.actual)]);
  el("polyline", { points: pts.map((p) => p.join(",")).join(" "), fill: "none", stroke: "var(--sim)", "stroke-width": 2, "stroke-linejoin": "round" }, svg);
  bins.forEach((b, i) => {
    const r = 4 + 8 * Math.sqrt(b.n / maxN);
    const c = el("circle", { cx: pts[i][0], cy: pts[i][1], r, fill: "var(--sim)", stroke: "var(--panel)", "stroke-width": 2 }, svg);
    const hit = el("circle", { cx: pts[i][0], cy: pts[i][1], r: Math.max(r + 6, 14), fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) =>
      showTip(e, `<b>${pct(b.lo)} to ${pct(b.hi)}</b><br>${int(b.n)} games<br>Predicted ${pct(b.predicted, 1)}, won ${pct(b.actual, 1)}`),
    );
    hit.addEventListener("pointerleave", hideTip);
    c.setAttribute("pointer-events", "none");
  });
  box.replaceChildren(svg);
  box.setAttribute("aria-label", "Calibration: " + bins.map((b) => `${pct(b.predicted)} predicted, ${pct(b.actual)} won (${b.n} games)`).join("; "));
  fill("calibration-table").innerHTML =
    `<table class="data"><thead><tr><th>Simulator said</th><th>Games</th><th>Average prediction</th><th>Home team won</th></tr></thead><tbody>` +
    bins.map((b) => `<tr><td>${pct(b.lo)} to ${pct(b.hi)}</td><td>${b.n}</td><td>${pct(b.predicted, 1)}</td><td>${pct(b.actual, 1)}</td></tr>`).join("") +
    `</tbody></table>`;
}

function renderSeasons(bt) {
  const row = (label, g, cls = "") => {
    const h = g.head;
    const cell = (s, v, f, higher) => {
      const better = higher ? s > v : s < v;
      return `<td class="${better ? "" : "muted"}">${f(s)}</td><td class="${better ? "muted" : ""}">${f(v)}</td>`;
    };
    return `<tr class="${cls}"><td>${label}</td><td>${int(g.games)}</td>${cell(h.sim.accuracy, h.vegas.accuracy, (x) => pct(x, 1), true)}${cell(h.sim.brier, h.vegas.brier, (x) => num(x, 3), false)}${cell(g.spread.simMae, g.spread.vegasMae, (x) => num(x, 1), false)}</tr>`;
  };
  const s = bt.summary.bySeason;
  fill("seasons").innerHTML =
    `<table class="data seasons"><thead><tr><th rowspan="2">Season</th><th rowspan="2">Games</th><th colspan="2">Winner picked</th><th colspan="2">Brier score</th><th colspan="2">Margin error</th></tr>` +
    `<tr><th><span class="key key-sim"></span>Sim</th><th><span class="key key-vegas"></span>Vegas</th><th><span class="key key-sim"></span>Sim</th><th><span class="key key-vegas"></span>Vegas</th><th><span class="key key-sim"></span>Sim</th><th><span class="key key-vegas"></span>Vegas</th></tr></thead><tbody>` +
    Object.keys(s).map((k) => row(k === String(new Date().getFullYear()) || +k === Math.max(...Object.keys(s).map(Number)) ? `${k} so far` : k, s[k])).join("") +
    row("All", bt.summary.overall, "total") +
    `</tbody></table><p class="table-note">Winner and Brier columns cover the ${int(bt.summary.overall.head.games)} games with a closing moneyline; ties are left out.</p>`;
}

// The backtest rerun with each game's real starting quarterbacks and weather filled in.
function renderInformed(inf) {
  const node = fill("informed-test");
  if (!inf) {
    node.remove();
    return;
  }
  const change = (a, b, d) => (a.toFixed(d) === b.toFixed(d) ? `stayed at ${a.toFixed(d)}` : `went from ${a.toFixed(d)} to ${b.toFixed(d)}`);
  const q = inf.qbChanged;
  const w = inf.badWeather;
  node.textContent =
    `To test these controls, the backtest was run a second time with each game's real starting quarterbacks and kickoff weather filled in. ` +
    `Across all ${int(inf.all.default.games)} games the Brier score ${change(inf.all.default.sim.brier, inf.all.informed.sim.brier, 3)}. ` +
    `In the ${int(q.default.games)} games where a team started a different quarterback from the default, it ${change(q.default.sim.brier, q.informed.sim.brier, 3)}, ` +
    `and the margin error ${change(q.default.spread.simMae, q.informed.spread.simMae, 2)} points. ` +
    `In the ${int(w.default.games)} games with wind of 15 mph or more, rain or snow, the total-points error ${change(w.default.totals.simMae, w.informed.totals.simMae, 2)} points ` +
    `and the average total ${change(w.default.totals.simBias, w.informed.totals.simBias, 1)} points against the real one.`;
}

function renderCoverage(cov) {
  const items = [["Passing yards", cov.passYds], ["Rushing yards", cov.rushYds], ["Receiving yards", cov.recYds]];
  fill("coverage").innerHTML =
    `<div class="coverage">` +
    items
      .map(
        ([label, c]) =>
          `<div class="cov-row"><span>${label}</span><div class="cov-track" title="${int(c.n)} player-games"><div class="cov-fill" style="width:${(c.rate * 100).toFixed(1)}%"></div><div class="cov-target" style="left:80%"></div></div><span class="cov-val">${pct(c.rate)}</span></div>`,
      )
      .join("") +
    `<p class="cov-legend">The black tick marks 80%. Based on ${int(items.reduce((a, [, c]) => a + c.n, 0))} player-games.</p></div>`;
}

// ------------------------------------------------------------------ margin histogram

function marginChart(res, opts = {}) {
  const { lo, counts } = res.margins;
  const span = 35;
  const W = 560, H = 210, m = { l: 8, r: 8, t: 14, b: 40 };
  const vals = [];
  for (let v = -span; v <= span; v++) vals.push([v, counts[v - lo] || 0]);
  // fold the tails into the end bars
  vals[0][1] = counts.slice(0, -span - lo + 1).reduce((a, b) => a + b, 0);
  vals[vals.length - 1][1] = counts.slice(span - lo).reduce((a, b) => a + b, 0);
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(...vals.map((v) => v[1]));
  const bw = (W - m.l - m.r) / vals.length;
  const x = (v) => m.l + (v + span) * bw;
  const y = (c) => H - m.b - (c / max) * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  el("line", { class: "grid", x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b }, svg);
  for (const [v, c] of vals) {
    if (!c) continue;
    const top = y(c);
    const w = Math.max(1, bw - 2);
    const hgt = H - m.b - top;
    const r = Math.min(2, w / 2, hgt);
    const x0 = x(v) + 1;
    el("path", { d: `M${x0},${H - m.b}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + w - r}Q${x0 + w},${top} ${x0 + w},${top + r}V${H - m.b}Z`, fill: v === 0 ? "var(--ink-3)" : "var(--sim)" }, svg);
  }
  for (let v = -30; v <= 30; v += 10) {
    el("text", { x: x(v) + bw / 2, y: H - m.b + 16, "text-anchor": "middle" }, svg).textContent = v === 0 ? "Tie" : String(Math.abs(v));
  }
  el("text", { class: "axis-title", x: m.l, y: H - 6 }, svg).textContent = `← ${opts.away} wins by`;
  el("text", { class: "axis-title", x: W - m.r, y: H - 6, "text-anchor": "end" }, svg).textContent = `${opts.home} wins by →`;
  if (opts.spread != null) {
    const sx = x(Math.max(-span, Math.min(span, opts.spread))) + bw / 2;
    el("line", { x1: sx, x2: sx, y1: m.t - 6, y2: H - m.b, stroke: "var(--vegas)", "stroke-width": 2 }, svg);
  }
  if (opts.actual != null) {
    const ax = x(Math.max(-span, Math.min(span, opts.actual))) + bw / 2;
    el("line", { x1: ax, x2: ax, y1: m.t - 6, y2: H - m.b, stroke: "var(--ink)", "stroke-width": 2 }, svg);
  }
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (e) => {
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const v = Math.max(-span, Math.min(span, Math.round((sx - m.l) / bw - span - 0.5)));
    const c = vals[v + span][1];
    const label = v === 0 ? "Tie" : `${v > 0 ? opts.home : opts.away} by ${Math.abs(v)}${Math.abs(v) === span ? " or more" : ""}`;
    showTip(e, `<b>${label}</b><br>${pct(c / total, 1)} of games`);
  });
  hit.addEventListener("pointerleave", hideTip);
  const wrap = document.createElement("div");
  wrap.className = "chart";
  wrap.setAttribute("role", "img");
  wrap.setAttribute("aria-label", `Distribution of the final margin. Average: ${sideBy(opts.home, opts.away, res.marginMean ?? res.simMargin)}.`);
  wrap.appendChild(svg);
  return wrap;
}

// ------------------------------------------------------------------ players

function playerTable(players, home, away) {
  const role = (p) => (p.passYds.mean > 100 ? "pass" : p.recYds.mean >= p.rushYds.mean ? "rec" : "rush");
  const stat = { pass: "passYds", rush: "rushYds", rec: "recYds" };
  const label = { pass: "pass yds", rush: "rush yds", rec: "rec yds" };
  const rows = (team) =>
    players
      .filter((p) => p.team === team)
      .map((p) => ({ p, r: role(p) }))
      .filter(({ p, r }) => p[stat[r]].mean >= 12)
      .sort((a, b) => ["pass", "rush", "rec"].indexOf(a.r) - ["pass", "rush", "rec"].indexOf(b.r) || b.p[stat[b.r]].mean - a.p[stat[a.r]].mean)
      .slice(0, 7)
      .map(({ p, r }) => {
        const s = p[stat[r]];
        return `<tr><td class="name">${esc(p.name)}</td><td>${int(s.p50)} <small>${label[r]}</small></td><td><span class="range">${int(s.p10)} to ${int(s.p90)}</span></td><td>${r === "pass" ? "–" : pct(p.anyTd)}</td></tr>`;
      })
      .join("");
  return (
    `<table class="data players"><thead><tr><th>Player</th><th>Median</th><th>80% range</th><th>Scores a TD</th></tr></thead><tbody>` +
    `<tr class="group"><th colspan="4">${esc(teamName(away))}</th></tr>${rows(away)}` +
    `<tr class="group"><th colspan="4">${esc(teamName(home))}</th></tr>${rows(home)}` +
    `</tbody></table>`
  );
}

// ------------------------------------------------------------------ this week

const CHEV = `<svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function wpBar(g) {
  const h = g.homeWin;
  const fav = h >= 0.5 ? "home" : "away";
  const share = fav === "home" ? h : 1 - h;
  const vegas = g.vegas.win;
  return `<div class="wp" aria-label="Simulator: ${g.away} ${pct(1 - h)}, ${g.home} ${pct(h)}${vegas != null ? `. Vegas: ${g.home} ${pct(vegas)}` : ""}">
    <span class="wp-pct ${fav === "away" ? "fav" : "dog"}">${pct(1 - h)}</span>
    <div class="wp-track"><div class="wp-fill ${fav}" style="width:${(share * 100).toFixed(1)}%"></div>${vegas != null ? `<div class="wp-vegas" style="left:${((1 - vegas) * 100).toFixed(1)}%"></div>` : ""}</div>
    <span class="wp-pct ${fav === "home" ? "fav" : "dog"}">${pct(h)}</span>
  </div>`;
}

function pickMark(g) {
  if (g.homeScore === g.awayScore) return "";
  const right = (g.homeWin >= 0.5) === (g.homeScore > g.awayScore);
  return `<span class="pick ${right ? "right" : "wrong"}">${right ? "Simulator right" : "Simulator wrong"}</span>`;
}

function renderWeek(wk) {
  fill("week-title").textContent = `Week ${wk.week} forecasts`;
  fill("week-lede").innerHTML =
    `Each game simulated ${int(wk.sims)} times with parameters fitted through week ${wk.fittedThrough.week} of ${wk.fittedThrough.season}. ` +
    `The blue bar is the simulator's win probability; the <span class="key key-vegas" aria-hidden="true"></span>orange mark is the Vegas moneyline. Open a game for its score distribution and player ranges.`;
  const games = [...wk.games].sort((a, b) => (a.gameday || "").localeCompare(b.gameday || "") || a.id.localeCompare(b.id));
  fill("games").innerHTML = games
    .map(
      (g, i) => `<article class="game" id="g-${esc(g.id)}">
      <button class="game-row" type="button" aria-expanded="false" aria-controls="gd-${i}">
        <span class="g-date">${formatDate(g.gameday)}${g.neutral ? "<br>Neutral site" : ""}</span>
        <span class="g-teams">${esc(g.away)}<span class="at">at</span>${esc(g.home)}
          <small>${esc(g.awayQb || "")}${g.awayQb && g.homeQb ? " vs " : ""}${esc(g.homeQb || "")}</small>
          <small class="g-meta">${formatDate(g.gameday)}${g.neutral ? ", neutral site" : ""}</small>
          ${g.played ? `<span class="g-final">Final: ${esc(g.away)} ${g.awayScore}, ${esc(g.home)} ${g.homeScore}${pickMark(g)}</span>` : ""}</span>
        ${wpBar(g)}
        <span class="g-line"><span class="g-col-h">Margin</span><span class="g-num">${sideBy(g.home, g.away, g.marginMean)}</span><br><small class="g-num"><small>Vegas ${sideBy(g.home, g.away, g.vegas.spread)}</small></small></span>
        <span class="g-total"><span class="g-col-h">Total points</span><span class="g-num">${num(g.totalMean, 1)}</span><br><small class="g-num"><small>Vegas ${num(g.vegas.total, 1)}</small></small></span>
        ${CHEV}
      </button>
      <div class="game-detail" id="gd-${i}" hidden></div>
    </article>`,
    )
    .join("");
  fill("games").querySelectorAll(".game").forEach((node, i) => {
    const g = games[i];
    const btn = $(".game-row", node);
    const detail = $(".game-detail", node);
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") === "true";
      btn.setAttribute("aria-expanded", String(!open));
      node.toggleAttribute("data-open", !open);
      detail.hidden = open;
      if (!open && !detail.childElementCount) {
        const left = document.createElement("div");
        left.innerHTML = `<h4>Final margin</h4><p class="detail-note">Average score ${esc(g.away)} ${num(g.awayMean)}, ${esc(g.home)} ${num(g.homeMean)}. Ties in ${pct(g.tie, 1)} of games.</p>`;
        left.appendChild(marginChart(g, { home: g.home, away: g.away, spread: g.vegas.spread, actual: g.played ? g.homeScore - g.awayScore : null }));
        left.insertAdjacentHTML(
          "beforeend",
          `<p class="legend"><span><i style="background:var(--sim)"></i>Simulated games</span>${g.vegas.spread != null ? `<span><i style="background:var(--vegas)"></i>Vegas spread</span>` : ""}${g.played ? `<span><i style="background:var(--ink)"></i>Final score</span>` : ""}</p>`,
        );
        const right = document.createElement("div");
        right.innerHTML = `<h4>Player projections</h4><p class="detail-note">Median and 10th to 90th percentile across the simulations.</p>${playerTable(g.players, g.home, g.away)}` +
          `<p class="detail-actions"><button type="button" class="link-button">Change lineups or weather for this game</button></p>`;
        $(".detail-actions button", right).addEventListener("click", () => window.adjustGame?.(g));
        detail.append(left, right);
      }
    });
  });
}

// ------------------------------------------------------------------ matchup

// What-if state: players ruled out (by team), changed starting quarterbacks, and the weather.
const whatIf = { out: {}, qb: {}, weather: null };
let PARAMS = null;

const usageText = (p) =>
  [p.tg >= 0.01 ? `${pct(p.tg)} of targets` : "", p.ru >= 0.01 ? `${pct(p.ru)} of carries` : ""].filter(Boolean).join(", ");

function skillPlayers(team) {
  const r = PARAMS?.players?.[team];
  if (!r) return [];
  const byId = new Map();
  for (const t of r.targets) byId.set(t.id, { id: t.id, name: t.name, tg: t.share, ru: 0 });
  for (const x of r.rushes) {
    const p = byId.get(x.id) || { id: x.id, name: x.name, tg: 0, ru: 0 };
    p.ru = x.share;
    byId.set(x.id, p);
  }
  return [...byId.values()]
    .filter((p) => p.id !== r.qb?.id && Math.max(p.tg, p.ru) >= 0.03)
    .sort((a, b) => Math.max(b.tg, b.ru) - Math.max(a.tg, a.ru))
    .slice(0, 9);
}

function qbOptions(team) {
  const list = PARAMS?.adjust?.qb?.list || {};
  const starter = PARAMS?.players?.[team]?.qb;
  const own = Object.entries(list)
    .filter(([id, q]) => q.team === team && id !== starter?.id)
    .sort((a, b) => b[1].dropbacks - a[1].dropbacks);
  const others = Object.entries(list)
    .filter(([id, q]) => q.team !== team && id !== starter?.id && q.lastWeek <= 45)
    .sort((a, b) => a[1].team.localeCompare(b[1].team) || a[1].name.localeCompare(b[1].name));
  const opt = (id, label) => `<option value="${esc(id)}">${esc(label)}</option>`;
  return (
    (starter ? opt(starter.id, `${starter.name} (starter)`) : "") +
    own.map(([id, q]) => opt(id, q.name)).join("") +
    opt("backup", "Unlisted backup") +
    (others.length ? `<optgroup label="Other teams">${others.map(([id, q]) => opt(id, `${q.name}, ${q.team}`)).join("")}</optgroup>` : "")
  );
}

function renderLineup(side, team) {
  const box = $(`#lineup-${side}`);
  const out = (whatIf.out[team] ||= new Set());
  const players = skillPlayers(team);
  const hasQb = !!PARAMS?.adjust?.qb;
  box.innerHTML =
    `<legend>${esc(teamName(team))} <small>${side === "home" ? "Home" : "Away"} lineup</small></legend>` +
    (hasQb ? `<label class="field">Starting quarterback <select class="qb-select" data-team="${team}">${qbOptions(team)}</select></label>` : "") +
    `<p class="plist-h">Playing<small>Uncheck anyone who is out. Their targets and carries go to teammates.</small></p>` +
    `<div class="plist">` +
    players
      .map(
        (p) =>
          `<label class="player${out.has(p.id) ? " is-out" : ""}"><input type="checkbox" data-id="${esc(p.id)}" ${out.has(p.id) ? "" : "checked"}>` +
          `<span class="p-name">${esc(p.name)}</span><span class="use">${out.has(p.id) ? "Out" : usageText(p)}</span></label>`,
      )
      .join("") +
    `</div>`;
  const sel = $(".qb-select", box);
  if (sel) {
    sel.value = whatIf.qb[team] || PARAMS.players[team]?.qb?.id || "backup";
    sel.addEventListener("change", () => {
      const starter = PARAMS.players[team]?.qb?.id;
      if (sel.value === starter) delete whatIf.qb[team];
      else whatIf.qb[team] = sel.value;
      updateCount();
    });
  }
  box.querySelectorAll(".player input").forEach((cb) => {
    cb.addEventListener("change", () => {
      const row = cb.closest(".player");
      const p = players.find((x) => x.id === cb.dataset.id);
      if (cb.checked) out.delete(p.id);
      else out.add(p.id);
      row.classList.toggle("is-out", !cb.checked);
      $(".use", row).textContent = cb.checked ? usageText(p) : "Out";
      updateCount();
    });
  });
}

function readWeather() {
  const roof = $('input[name="roof"]:checked').value;
  $("#outdoor").hidden = roof !== "outdoor";
  $("#temp-out").textContent = `${$("#temp").value}°F`;
  $("#wind-out").textContent = `${$("#wind").value} mph`;
  if (roof === "average") whatIf.weather = null;
  else if (roof === "indoor") whatIf.weather = { indoor: true };
  else whatIf.weather = { indoor: false, temp: +$("#temp").value, wind: +$("#wind").value, precip: $('input[name="precip"]:checked').value };
  const W = PARAMS?.adjust?.weather;
  $("#cond-note").textContent = !W
    ? "Weather effects are not in this parameter file."
    : roof === "average"
      ? `Average applies no weather effect: the forecast uses the mix of conditions the models were fitted on. Weather effects come from ${int(W.games)} games since 2016.`
      : `Weather effects come from ${int(W.games)} games since 2016, ${int(W.rainGames)} of them in rain and ${int(W.snowGames)} in snow, so the snow effect is a rough one.`;
  updateCount();
}

function changeCount() {
  const outs = Object.values(whatIf.out).reduce((a, s) => a + s.size, 0);
  return outs + Object.keys(whatIf.qb).length + (whatIf.weather ? 1 : 0);
}

function updateCount() {
  const n = changeCount();
  $("#whatif-count").textContent = n ? `${n} change${n === 1 ? "" : "s"}` : "";
}

function describeChanges(home, away) {
  const lines = [];
  for (const t of [away, home]) {
    const qb = whatIf.qb[t];
    if (qb) lines.push(`${t} starts ${qb === "backup" ? "an unlisted backup" : PARAMS.adjust.qb.list[qb]?.name || qb} at quarterback`);
    const out = [...(whatIf.out[t] || [])].map((id) => skillPlayers(t).find((p) => p.id === id)?.name).filter(Boolean);
    if (out.length) lines.push(`${t} without ${out.join(", ")}`);
  }
  const w = whatIf.weather;
  if (w) lines.push(w.indoor ? "Indoors" : `Outdoors, ${w.temp}°F, ${w.wind} mph wind${w.precip === "none" ? "" : `, ${w.precip}`}`);
  return lines;
}

function setupMatchup(wk) {
  const teams = Object.keys(TEAM_NAMES);
  const home = $("#home");
  const away = $("#away");
  const opts = teams.map((t) => `<option value="${t}">${t}  ${teamName(t)}</option>`).join("");
  home.innerHTML = opts;
  away.innerHTML = opts;
  const first = wk?.games?.find((g) => !g.played) || wk?.games?.[0];
  home.value = first ? first.home : "KC";
  away.value = first ? first.away : "BUF";
  if (first?.neutral) $("#neutral").checked = true;

  const resetTeam = (t) => {
    delete whatIf.out[t];
    delete whatIf.qb[t];
  };
  let current = { home: home.value, away: away.value };
  const teamsChanged = () => {
    for (const side of ["home", "away"]) {
      const t = (side === "home" ? home : away).value;
      if (t !== current[side]) {
        if (current[side] !== (side === "home" ? away : home).value) resetTeam(current[side]);
        current[side] = t;
      }
      renderLineup(side, t);
    }
    updateCount();
  };
  home.addEventListener("change", teamsChanged);
  away.addEventListener("change", teamsChanged);
  $("#conditions").addEventListener("input", readWeather);
  $("#whatif-reset").addEventListener("click", () => {
    whatIf.out = {};
    whatIf.qb = {};
    $('input[name="roof"][value="average"]').checked = true;
    $('input[name="precip"][value="none"]').checked = true;
    $("#temp").value = 50;
    $("#wind").value = 5;
    readWeather();
    teamsChanged();
  });
  teamsChanged();
  readWeather();

  // "Change lineups or weather" on a forecast opens the tool on that game.
  window.adjustGame = (g) => {
    home.value = g.home;
    away.value = g.away;
    $("#neutral").checked = !!g.neutral;
    teamsChanged();
    if (g.roof === "dome" || g.roof === "closed") $('input[name="roof"][value="indoor"]').checked = true;
    readWeather();
    $("#whatif").open = true;
    $("#matchup").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    $("#whatif summary").focus({ preventScroll: true });
  };

  let worker = null;
  const status = $("#matchup-status");
  const run = $("#run");
  $("#matchup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const h = home.value;
    const a = away.value;
    if (h === a) {
      status.textContent = "Pick two different teams.";
      status.classList.add("error");
      return;
    }
    status.classList.remove("error");
    if (!worker) worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    const sims = +$("#sims").value;
    const scenario = {
      out: [...(whatIf.out[h] || []), ...(whatIf.out[a] || [])],
      qb: Object.fromEntries(Object.entries(whatIf.qb).filter(([t]) => t === h || t === a)),
      weather: whatIf.weather,
    };
    const changes = describeChanges(h, a);
    const label = changes.length ? `Simulating ${int(sims)} games with your changes, and ${int(sims)} without them for comparison…` : `Simulating ${int(sims)} games…`;
    run.disabled = true;
    status.textContent = label;
    const t0 = performance.now();
    worker.onmessage = (msg) => {
      const d = msg.data;
      if (d.progress != null) {
        status.textContent = `${label} ${pct(d.progress)}`;
        return;
      }
      run.disabled = false;
      if (d.error) {
        status.textContent = `The simulation could not run: ${d.error}. Reload the page and try again.`;
        status.classList.add("error");
        return;
      }
      status.textContent = `${int(sims)} games simulated in ${((performance.now() - t0) / 1000).toFixed(1)} seconds.`;
      renderMatchup(d.result, h, a, d.baseline, changes);
    };
    worker.postMessage({ home: h, away: a, neutral: $("#neutral").checked, sims, seed: (Math.random() * 1e9) | 0, scenario });
  });
}

function renderMatchup(r, home, away, base, changes) {
  const out = $("#matchup-result");
  const fav = r.homeWin >= 0.5 ? home : away;
  const favP = r.homeWin >= 0.5 ? r.homeWin : 1 - r.homeWin;
  let wasWin = "";
  let wasScore = "";
  if (base) {
    const bp = fav === home ? base.homeWin : 1 - base.homeWin;
    const diff = Math.round((favP - bp) * 100);
    wasWin = `<span class="mr-was">${pct(bp)} with the default lineups and weather (${diff === 0 ? "no change" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} points`})</span>`;
    wasScore = `<span class="mr-was">${num(base.awayMean)}–${num(base.homeMean)} by default</span>`;
  }
  out.innerHTML = `<div>
      ${changes.length ? `<p class="mr-changes"><b>Your changes:</b> ${changes.map(esc).join("; ")}.</p>` : ""}
      <div class="mr-head">
        <div class="mr-fig"><b>${pct(favP)}</b><span>${esc(teamName(fav))} win probability</span>${wasWin}</div>
        <div class="mr-fig"><b>${num(r.awayMean)}–${num(r.homeMean)}</b><span>Average score, ${esc(away)}–${esc(home)}</span>${wasScore}</div>
      </div>
      <h4>Final margin</h4><p class="detail-note">${sideBy(home, away, r.marginMean)} on average${base ? ` (${sideBy(home, away, base.marginMean)} by default)` : ""}. Ties in ${pct(r.tie, 1)} of games.</p>
    </div>
    <div><h4>Player projections</h4><p class="detail-note">Median and 10th to 90th percentile.</p>${playerTable(r.players, home, away)}</div>`;
  out.firstElementChild.appendChild(marginChart(r, { home, away }));
  out.hidden = false;
}

// ------------------------------------------------------------------ boot

async function getJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

const [bt, wk, params] = await Promise.allSettled([getJSON("data/backtest.json"), getJSON("data/week.json"), getJSON("data/params.json")]);
if (params.status === "fulfilled") PARAMS = params.value;
if (bt.status === "fulfilled") {
  renderScorecard(bt.value);
  renderCalibration(bt.value.summary.overall.calibration);
  renderSeasons(bt.value);
  renderCoverage(bt.value.summary.overall.coverage);
  renderInformed(bt.value.summary.informed);
} else {
  fill("scope").textContent = "The backtest file did not load. Run tools/backtest.mjs to generate it.";
}
if (wk.status === "fulfilled") {
  renderWeek(wk.value);
  fill("footer").textContent = `Forecasts generated ${wk.value.generated}. Data from nflverse.`;
} else {
  fill("games").innerHTML = `<p class="empty">No forecasts yet. Run scripts/refresh.sh to fit the current week and simulate its games.</p>`;
}
setupMatchup(wk.status === "fulfilled" ? wk.value : null);
