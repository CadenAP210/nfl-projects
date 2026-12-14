// Page logic: renders rankings, rating history, the track record, upcoming games and the matchup tool
// from web/data/elo.json.

const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";

const pct = (p, d = 0) => `${(p * 100).toFixed(d)}%`;
const num = (x, d = 1) => (x == null ? "–" : x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const int = (x) => Math.round(x).toLocaleString("en-US");
const signed = (x, d = 0) => (Math.abs(x) < 0.5 * 10 ** -d ? (0).toFixed(d) : `${x > 0 ? "+" : "−"}${num(Math.abs(x), d)}`);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const TEAM_NAMES = {
  ARI: "Arizona", ATL: "Atlanta", BAL: "Baltimore", BUF: "Buffalo", CAR: "Carolina", CHI: "Chicago", CIN: "Cincinnati",
  CLE: "Cleveland", DAL: "Dallas", DEN: "Denver", DET: "Detroit", GB: "Green Bay", HOU: "Houston", IND: "Indianapolis",
  JAX: "Jacksonville", KC: "Kansas City", LA: "LA Rams", LAC: "LA Chargers", LV: "Las Vegas", MIA: "Miami", MIN: "Minnesota",
  NE: "New England", NO: "New Orleans", NYG: "NY Giants", NYJ: "NY Jets", PHI: "Philadelphia", PIT: "Pittsburgh",
  SEA: "Seattle", SF: "San Francisco", TB: "Tampa Bay", TEN: "Tennessee", WAS: "Washington",
};
const teamName = (t) => TEAM_NAMES[t] || t;
const winProb = (d) => 1 / (1 + 10 ** (-d / 400));

function formatDate(iso, time) {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00`);
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  if (!time) return day;
  const [h, m] = time.split(":").map(Number);
  return `${day}<br>${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h >= 12 ? "pm" : "am"} ET`;
}

function sideBy(home, away, margin, d = 1) {
  if (margin == null) return "–";
  if (Math.abs(margin) < 0.05) return "Even";
  return `${margin > 0 ? home : away} by ${num(Math.abs(margin), d)}`;
}

// ------------------------------------------------------------------ tooltip and svg helpers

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

const ARROW_UP = `<svg class="arrow" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5L9 7.5H1z" fill="currentColor"/></svg>`;
const ARROW_DOWN = `<svg class="arrow" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 8.5L1 2.5h8z" fill="currentColor"/></svg>`;

// ------------------------------------------------------------------ scorecard

function better(a, b, higher) {
  return higher ? a > b : a < b;
}

function renderScorecard(D) {
  const o = D.test.overall;
  fill("scope").textContent = `${int(o.vegas.games)} games, 2016 to week ${D.latestWeek} of ${D.season}, none used for tuning`;
  const rows = [
    ["Picked the winner", "share of games", o.eloQb.accuracy, o.vegas.accuracy, (x) => pct(x, 1), true],
    ["Brier score", "lower is better", o.eloQb.brier, o.vegas.brier, (x) => num(x, 3), false],
    ["Margin error", "average, in points", o.eloQb.spreadMae, o.vegas.spreadMae, (x) => num(x, 2), false],
  ];
  let wins = 0;
  fill("scorecard").innerHTML = rows
    .map(([label, sub, e, v, f, higher]) => {
      const eb = better(e, v, higher);
      if (eb) wins++;
      return `<tr><td>${label}<small>${sub}</small></td><td class="${eb ? "better" : "worse"}">${f(e)}</td><td class="${eb ? "worse" : "better"}">${f(v)}</td></tr>`;
    })
    .join("");
  fill("scorecard-note").textContent =
    wins === 0
      ? "Vegas is ahead on every measure. The closing line also knows about injuries, weather and news; Elo only knows scores and who starts at quarterback."
      : `Elo is ahead on ${wins} of ${rows.length} measures.`;
}

// ------------------------------------------------------------------ rankings

const state = { season: null, team: null, compare: "" };

function renderRankings(D) {
  fill("rankings-title").textContent = `Rankings after week ${D.latestWeek}`;
  const gap100 = 100 * D.params.pointsPerElo;
  fill("rankings-lede").textContent =
    `Ratings for the ${D.season} season after every game through week ${D.latestWeek}. 1500 is an average team. ` +
    `A 100-point edge is worth about ${num(gap100, 1)} points on the scoreboard and a ${pct(winProb(100))} chance of winning on a neutral field.`;
  fill("rankings").innerHTML = D.rankings
    .map((r) => {
      const d = r.rating - r.lastWeek;
      const cls = Math.abs(d) < 0.5 ? "flat" : d > 0 ? "up" : "down";
      const icon = cls === "up" ? ARROW_UP : cls === "down" ? ARROW_DOWN : "";
      const moved = r.rankLastWeek - r.rank;
      const moveText = moved === 0 ? "rank unchanged" : `${moved > 0 ? "up" : "down"} ${Math.abs(moved)} from ${r.rankLastWeek}`;
      const rec = r.record[2] ? `${r.record[0]}–${r.record[1]}–${r.record[2]}` : `${r.record[0]}–${r.record[1]}`;
      return (
        `<tr data-team="${r.team}"><td class="rk">${r.rank}</td>` +
        `<td class="team"><button type="button" data-team="${r.team}" aria-label="Show ${esc(teamName(r.team))} in the chart">${r.team} <small>${esc(teamName(r.team))}</small></button></td>` +
        `<td class="rating">${int(r.rating)}</td>` +
        `<td><span class="delta ${cls}" title="${moveText}">${icon}${cls === "flat" ? "0" : signed(d)}</span></td>` +
        `<td>${rec}</td><td class="col-qb">${esc(r.qb)}</td></tr>`
      );
    })
    .join("");
  fill("rankings").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-team]");
    if (!tr) return;
    if (state.season !== String(D.season)) state.season = String(D.season);
    state.team = tr.dataset.team;
    if (state.compare === state.team) state.compare = "";
    syncHistory(D);
    if (innerWidth <= 980) $("#history").scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

function markRows() {
  for (const tr of document.querySelectorAll(".rank-table tbody tr")) {
    tr.classList.toggle("is-team", tr.dataset.team === state.team);
    tr.classList.toggle("is-compare", tr.dataset.team === state.compare);
  }
}

// ------------------------------------------------------------------ rating history

function setupHistory(D) {
  const seasons = Object.keys(D.history).sort((a, b) => b - a);
  $("#h-season").innerHTML = seasons.map((s) => `<option value="${s}">${s}</option>`).join("");
  state.season = String(D.season);
  state.team = D.rankings[0].team;
  state.compare = D.rankings[1].team;
  $("#h-season").addEventListener("change", (e) => {
    state.season = e.target.value;
    syncHistory(D);
  });
  $("#h-team").addEventListener("change", (e) => {
    state.team = e.target.value;
    if (state.compare === state.team) state.compare = "";
    syncHistory(D);
  });
  $("#h-compare").addEventListener("change", (e) => {
    state.compare = e.target.value;
    syncHistory(D);
  });
  syncHistory(D);
}

function syncHistory(D) {
  const teams = Object.keys(D.history[state.season]).sort();
  if (!teams.includes(state.team)) state.team = teams[0];
  if (state.compare && !teams.includes(state.compare)) state.compare = "";
  const opts = (sel) => teams.map((t) => `<option value="${t}"${t === sel ? " selected" : ""}>${t} ${esc(teamName(t))}</option>`).join("");
  $("#h-season").value = state.season;
  $("#h-team").innerHTML = opts(state.team);
  $("#h-compare").innerHTML = `<option value="">None</option>` + teams.filter((t) => t !== state.team).map((t) => `<option value="${t}"${t === state.compare ? " selected" : ""}>${t} ${esc(teamName(t))}</option>`).join("");
  markRows();
  drawHistory(D);
}

function seriesFor(D, s, t) {
  const pts = [{ week: 0, rating: D.preseason[s][t], game: null }];
  for (const g of D.history[s][t] || []) pts.push({ week: g[0], rating: g[1], game: g });
  return pts;
}

function gameLine(t, g, prev) {
  const [week, rating, opp, pf, pa, home, qb] = g;
  const res = pf > pa ? "Won" : pf < pa ? "Lost" : "Tied";
  const where = home ? "vs" : "at";
  const wk = week > 18 ? playoffName(week) : `Week ${week}`;
  return `<b>${t}</b> ${wk}: ${res} ${pf}–${pa} ${where} ${opp}<br>Rating ${int(rating)} (${signed(rating - prev)})${qb ? `<br>QB ${esc(qb)}` : ""}`;
}

function playoffName(week) {
  return { 19: "Wild card", 20: "Divisional", 21: "Conference", 22: "Super Bowl" }[week] || `Week ${week}`;
}

function drawHistory(D) {
  const s = state.season;
  const box = $("#history");
  const teams = Object.keys(D.history[s]);
  const all = Object.fromEntries(teams.map((t) => [t, seriesFor(D, s, t)]));
  const maxWeek = Math.max(...teams.flatMap((t) => all[t].map((p) => p.week)));
  let lo = Math.min(...teams.flatMap((t) => all[t].map((p) => p.rating)));
  let hi = Math.max(...teams.flatMap((t) => all[t].map((p) => p.rating)));
  lo = Math.floor(lo / 50) * 50;
  hi = Math.ceil(hi / 50) * 50;
  const W = 560, H = 360, m = { l: 48, r: 44, t: 12, b: 40 };
  const x = (w) => m.l + (w / maxWeek) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((v - lo) / (hi - lo)) * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (let v = lo; v <= hi; v += 50) {
    if (v !== 1500) el("line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = v;
  }
  if (lo < 1500 && hi > 1500) el("line", { class: "base", x1: m.l, x2: W - m.r, y1: y(1500), y2: y(1500) }, svg);
  const ticks = maxWeek > 18 ? [1, 5, 9, 13, 18] : [1, 5, 9, 13, Math.min(17, maxWeek)].filter((w) => w <= maxWeek);
  for (const w of ticks) el("text", { x: x(w), y: H - m.b + 18, "text-anchor": "middle" }, svg).textContent = w;
  if (maxWeek > 18) el("text", { x: x(Math.min(maxWeek, 21)), y: H - m.b + 18, "text-anchor": "middle" }, svg).textContent = "Playoffs";
  el("text", { class: "axis-title", x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = `Week of the ${s} season`;

  const path = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.week).toFixed(1)},${y(p.rating).toFixed(1)}`).join("");
  const others = teams.filter((t) => t !== state.team && t !== state.compare).map((t) => path(all[t])).join("");
  el("path", { class: "others", d: others }, svg);
  const highlighted = [[state.compare, "line-compare"], [state.team, "line-team"]].filter(([t]) => t);
  const ends = [];
  for (const [t, cls] of highlighted) {
    el("path", { class: cls, d: path(all[t]) }, svg);
    const last = all[t][all[t].length - 1];
    ends.push({ t, x: x(last.week) + 6, y: y(last.rating) + 4 });
  }
  if (ends.length === 2 && Math.abs(ends[0].y - ends[1].y) < 14) {
    const [a, b] = ends[0].y < ends[1].y ? ends : [ends[1], ends[0]];
    const mid = (a.y + b.y) / 2;
    a.y = mid - 7;
    b.y = mid + 7;
  }
  for (const e of ends) el("text", { class: "end-label", x: e.x, y: e.y }, svg).textContent = e.t;

  // hover: nearest week, crosshair, dots on the highlighted lines
  const cross = el("line", { class: "cross", y1: m.t, y2: H - m.b, visibility: "hidden" }, svg);
  const dots = highlighted.map(([, cls]) => el("circle", { r: 4.5, fill: cls === "line-team" ? "var(--sim)" : "var(--ink)", stroke: "var(--panel)", "stroke-width": 2, visibility: "hidden" }, svg));
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (evt) => {
    const r = svg.getBoundingClientRect();
    const wx = ((evt.clientX - r.left) / r.width) * W;
    const week = Math.round(((wx - m.l) / (W - m.l - m.r)) * maxWeek);
    const lines = [];
    let any = false;
    highlighted.forEach(([t], i) => {
      const pts = all[t];
      const idx = pts.findIndex((p) => p.week === week);
      if (idx > 0) {
        any = true;
        dots[i].setAttribute("cx", x(week));
        dots[i].setAttribute("cy", y(pts[idx].rating));
        dots[i].setAttribute("visibility", "visible");
        lines.push(gameLine(t, pts[idx].game, pts[idx - 1].rating));
      } else {
        dots[i].setAttribute("visibility", "hidden");
        if (week === 0 && idx === 0) {
          any = true;
          lines.push(`<b>${t}</b> preseason rating ${int(pts[0].rating)}`);
        } else lines.push(`<b>${t}</b> ${week > 18 ? playoffName(week) : `week ${week}`}: no game`);
      }
    });
    cross.setAttribute("x1", x(week));
    cross.setAttribute("x2", x(week));
    cross.setAttribute("visibility", "visible");
    if (any) showTip(evt, lines.reverse().join("<br>"));
    else hideTip();
  });
  hit.addEventListener("pointerleave", () => {
    hideTip();
    cross.setAttribute("visibility", "hidden");
    dots.forEach((d) => d.setAttribute("visibility", "hidden"));
  });
  box.replaceChildren(svg);

  const first = all[state.team][0].rating;
  const last = all[state.team][all[state.team].length - 1].rating;
  const peak = all[state.team].reduce((a, p) => (p.rating > a.rating ? p : a));
  box.setAttribute("aria-label", `${teamName(state.team)} in ${s}: started at ${int(first)}, peaked at ${int(peak.rating)}, finished at ${int(last)}.` + (state.compare ? ` ${teamName(state.compare)} finished at ${int(all[state.compare].at(-1).rating)}.` : ""));
  fill("history-title").textContent = `Rating through the ${s} season`;
  fill("history-legend").innerHTML =
    `<span><i class="lk-sim"></i>${esc(teamName(state.team))}</span>` +
    (state.compare ? `<span><i class="lk-ink"></i>${esc(teamName(state.compare))}</span>` : "") +
    `<span><i class="lk-grey"></i>Other teams</span>`;

  const rows = all[state.team].slice(1);
  fill("history-table").innerHTML =
    `<table class="data"><thead><tr><th>${state.team} game</th><th>Opponent</th><th>Result</th><th>Rating after</th><th>Change</th></tr></thead><tbody>` +
    `<tr><td>Preseason</td><td></td><td></td><td>${int(first)}</td><td></td></tr>` +
    rows
      .map((p, i) => {
        const [week, rating, opp, pf, pa, home] = p.game;
        const prev = i === 0 ? first : rows[i - 1].rating;
        return `<tr><td>${week > 18 ? playoffName(week) : `Week ${week}`}</td><td>${home ? "vs" : "at"} ${opp}</td><td>${pf > pa ? "W" : pf < pa ? "L" : "T"} ${pf}–${pa}</td><td>${int(rating)}</td><td>${signed(rating - prev)}</td></tr>`;
      })
      .join("") +
    `</tbody></table>`;
}

// ------------------------------------------------------------------ track record

function renderRecord(D) {
  const o = D.test.overall;
  fill("record-lede").textContent =
    `Every forecast below was made before kickoff with ratings built only from earlier games, and the settings never saw a game after 2015. ` +
    `Without the quarterback adjustment, the same ratings pick ${pct(o.elo.accuracy, 1)} of winners with a Brier score of ${num(o.elo.brier, 3)}; ` +
    `with it, ${pct(o.eloQb.accuracy, 1)} and ${num(o.eloQb.brier, 3)}. The closing line picks ${pct(o.vegas.accuracy, 1)}.`;

  const cell = (e, v, f, higher) => {
    const eb = better(e, v, higher);
    return `<td class="${eb ? "" : "muted"}">${f(e)}</td><td class="${eb ? "muted" : ""}">${f(v)}</td>`;
  };
  const row = (label, b, cls = "") =>
    `<tr class="${cls}"><td>${label}</td><td>${int(b.vegas.games)}</td>${cell(b.eloQb.accuracy, b.vegas.accuracy, (x) => pct(x, 1), true)}` +
    `<td class="muted">${num(b.elo.brier, 3)}</td>${cell(b.eloQb.brier, b.vegas.brier, (x) => num(x, 3), false)}</tr>`;
  const seasons = Object.keys(D.test.bySeason);
  fill("seasons").innerHTML =
    `<table class="data"><thead><tr><th rowspan="2">Season</th><th rowspan="2">Games</th><th colspan="2">Winner picked</th><th colspan="3">Brier score</th></tr>` +
    `<tr><th><span class="key key-sim"></span>Elo</th><th><span class="key key-vegas"></span>Vegas</th><th>Plain</th><th><span class="key key-sim"></span>Elo</th><th><span class="key key-vegas"></span>Vegas</th></tr></thead><tbody>` +
    seasons.map((s) => row(+s === D.season ? `${s} so far` : s, D.test.bySeason[s])).join("") +
    row("All", o, "total") +
    `</tbody></table>`;

  const q = D.test.qbChanged;
  fill("qb-note").textContent =
    `In ${int(q.vegas.games)} games, at least one team started a quarterback whose rating was ${q.threshold}+ Elo points away from his team's norm: a backup, a rookie, or a star returning. ` +
    `These are the games the adjustment is for.`;
  const qrow = (label, f, a, b, c, higher) => {
    const best = higher ? Math.max(b, c) : Math.min(b, c);
    return `<tr><td>${label}</td><td class="muted">${f(a)}</td><td class="${b === best ? "" : "muted"}">${f(b)}</td><td class="${c === best ? "" : "muted"}">${f(c)}</td></tr>`;
  };
  fill("qb-bars").innerHTML =
    `<table class="data"><thead><tr><th>Measure</th><th>Plain</th><th><span class="key key-sim"></span>Elo with QBs</th><th><span class="key key-vegas"></span>Vegas</th></tr></thead><tbody>` +
    qrow("Picked the winner", (x) => pct(x, 1), q.elo.accuracy, q.eloQb.accuracy, q.vegas.accuracy, true) +
    qrow("Brier score", (x) => num(x, 3), q.elo.brier, q.eloQb.brier, q.vegas.brier, false) +
    qrow("Margin error", (x) => num(x, 2), q.elo.spreadMae, q.eloQb.spreadMae, q.vegas.spreadMae, false) +
    `</tbody></table>`;
}

function renderCalibration(cal) {
  const box = $("#calibration");
  const W = 520, H = 400, m = { l: 64, r: 14, t: 12, b: 46 };
  const x = (p) => m.l + p * (W - m.l - m.r);
  const y = (p) => H - m.b - p * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    el("line", { class: "grid", x1: x(0), x2: x(1), y1: y(t), y2: y(t) }, svg);
    el("line", { class: "grid", x1: x(t), x2: x(t), y1: y(0), y2: y(1) }, svg);
    if (i) el("text", { x: m.l - 8, y: y(t) + 4, "text-anchor": "end" }, svg).textContent = pct(t);
    el("text", { x: x(t), y: H - m.b + 18, "text-anchor": "middle" }, svg).textContent = pct(t);
  }
  el("line", { class: "diag", x1: x(0), y1: y(0), x2: x(1), y2: y(1) }, svg);
  el("text", { class: "axis-title", x: (x(0) + x(1)) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = "Forecast home win probability";
  el("text", { class: "axis-title", x: 12, y: (y(0) + y(1)) / 2, "text-anchor": "middle", transform: `rotate(-90 12 ${(y(0) + y(1)) / 2})` }, svg).textContent = "Home teams that won";
  const maxN = Math.max(...cal.eloQb.map((b) => b.n), ...cal.vegas.map((b) => b.n));
  const series = [["vegas", "var(--vegas)", "Vegas"], ["eloQb", "var(--sim)", "Elo"]];
  for (const [key, color, label] of series) {
    const bins = cal[key];
    const pts = bins.map((b) => [x(b.predicted), y(b.actual)]);
    el("polyline", { points: pts.map((p) => p.join(",")).join(" "), fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    bins.forEach((b, i) => {
      const r = 3.5 + 7 * Math.sqrt(b.n / maxN);
      el("circle", { cx: pts[i][0], cy: pts[i][1], r, fill: color, stroke: "var(--panel)", "stroke-width": 2, "pointer-events": "none" }, svg);
      const hit = el("circle", { cx: pts[i][0], cy: pts[i][1], r: Math.max(r + 4, 12), fill: "transparent" }, svg);
      hit.addEventListener("pointermove", (e) => showTip(e, `<b>${label}, ${pct(b.lo)} to ${pct(b.hi)}</b><br>${int(b.n)} games<br>Forecast ${pct(b.predicted, 1)}, home won ${pct(b.actual, 1)}`));
      hit.addEventListener("pointerleave", hideTip);
    });
  }
  box.replaceChildren(svg);
  box.setAttribute("aria-label", "Calibration of Elo: " + cal.eloQb.map((b) => `${pct(b.predicted)} forecast, ${pct(b.actual)} won`).join("; "));
  const table = (key, label) =>
    cal[key].map((b) => `<tr><td>${label}</td><td>${pct(b.lo)} to ${pct(b.hi)}</td><td>${int(b.n)}</td><td>${pct(b.predicted, 1)}</td><td>${pct(b.actual, 1)}</td></tr>`).join("");
  fill("calibration-table").innerHTML =
    `<table class="data"><thead><tr><th>Source</th><th>Forecast range</th><th>Games</th><th>Average forecast</th><th>Home team won</th></tr></thead><tbody>` +
    table("eloQb", "Elo") + table("vegas", "Vegas") + `</tbody></table>`;
}

// ------------------------------------------------------------------ upcoming games

function wpBar(home, away, p, vegasP) {
  const homeFav = p >= 0.5;
  const fav = homeFav ? p : 1 - p;
  return (
    `<div class="wp" aria-label="Elo gives ${homeFav ? home : away} ${pct(fav)}${vegasP != null ? `, Vegas ${pct(homeFav ? vegasP : 1 - vegasP)}` : ""}">` +
    `<span class="wp-pct ${homeFav ? "dog" : "fav"}">${pct(1 - p)}</span>` +
    `<div class="wp-track"><div class="wp-fill ${homeFav ? "home" : "away"}" style="width:${(fav * 100).toFixed(1)}%"></div><div class="wp-mid"></div>` +
    (vegasP != null ? `<div class="wp-vegas" style="left:${((1 - vegasP) * 100).toFixed(1)}%" title="Vegas: ${pct(vegasP)} home"></div>` : "") +
    `</div><span class="wp-pct ${homeFav ? "fav" : "dog"}">${pct(p)}</span></div>`
  );
}

function qbFlag(adj) {
  if (adj == null || Math.abs(adj) < 20) return "";
  return `<span class="qb-flag ${adj > 0 ? "up" : ""}" title="Quarterback adjustment in Elo points">QB ${signed(adj)}</span>`;
}

function renderUpcoming(D) {
  const box = fill("games");
  if (!D.upcoming.length) {
    fill("week-title").textContent = "Upcoming games";
    box.innerHTML = `<p class="empty">No games are scheduled yet. Forecasts appear here once the next week's schedule is out.</p>`;
    return;
  }
  const weeks = [...new Set(D.upcoming.map((g) => g.week))];
  fill("week-title").textContent = weeks.length > 1 ? `Weeks ${weeks.join(" and ")}` : `Week ${weeks[0]}`;
  fill("week-lede").textContent =
    `Forecasts from the ratings after week ${D.latestWeek}'s finished games, with the starting quarterbacks listed in the nflverse schedule. ` +
    `The bar is Elo's win probability; the orange tick is the Vegas moneyline. A QB tag shows a starter's adjustment when it is 20 Elo points or more.`;
  let html = "";
  for (const w of weeks) {
    if (weeks.length > 1) html += `<h3 class="week-h">${w > 18 ? playoffName(w) : `Week ${w}`}</h3>`;
    for (const g of D.upcoming.filter((x) => x.week === w)) {
      html +=
        `<article class="game"><div class="g-date">${formatDate(g.gameday, g.gametime)}</div>` +
        `<div class="g-teams">${g.away}<span class="at">${g.neutral ? "vs" : "at"}</span>${g.home}` +
        `<small>${esc(g.awayQb)} ${qbFlag(g.awayQbAdj)} / ${esc(g.homeQb)} ${qbFlag(g.homeQbAdj)}</small></div>` +
        wpBar(g.home, g.away, g.p, g.vegasP) +
        `<div class="g-elo"><span class="g-col-h"><span class="key key-sim" aria-hidden="true"></span>Elo spread</span><span class="g-num">${sideBy(g.home, g.away, g.spread)}</span></div>` +
        `<div class="g-vegas"><span class="g-col-h"><span class="key key-vegas" aria-hidden="true"></span>Vegas spread</span><span class="g-num">${sideBy(g.home, g.away, g.vegasSpread)}</span></div>` +
        `</article>`;
    }
  }
  box.innerHTML = html;
}

// ------------------------------------------------------------------ matchup

function setupMatchup(D) {
  const teams = D.rankings.map((r) => r.team).sort();
  const opts = teams.map((t) => `<option value="${t}">${t} ${esc(teamName(t))}</option>`).join("");
  $("#m-away").innerHTML = opts;
  $("#m-home").innerHTML = opts;
  const first = D.upcoming[0] || { away: D.rankings[1].team, home: D.rankings[0].team };
  $("#m-away").value = first.away;
  $("#m-home").value = first.home;
  const qbById = Object.fromEntries(D.qbs.map((q) => [q.id, q]));
  const starter = (t) => D.qbs.filter((q) => q.team === t).sort((a, b) => (a.last < b.last ? 1 : -1))[0];
  const fillQbs = (side) => {
    const t = $(`#m-${side}`).value;
    const own = D.qbs.filter((q) => q.team === t).sort((a, b) => b.starts - a.starts);
    const rest = D.qbs.filter((q) => q.team !== t).sort((a, b) => a.name.localeCompare(b.name));
    const s = starter(t);
    $(`#m-${side}-qb`).innerHTML =
      `<optgroup label="${esc(teamName(t))}">` + own.map((q) => `<option value="${q.id}"${q === s ? " selected" : ""}>${esc(q.name)}</option>`).join("") + `</optgroup>` +
      `<optgroup label="Other quarterbacks">` + rest.map((q) => `<option value="${q.id}">${esc(q.name)} (${q.team})</option>`).join("") + `</optgroup>`;
  };
  // A listed upcoming starter, if there is one, replaces the latest starter.
  const presetQb = (side, name) => {
    const q = D.qbs.find((x) => x.name === name);
    if (q) $(`#m-${side}-qb`).value = q.id;
  };
  fillQbs("away");
  fillQbs("home");
  if (D.upcoming[0]) {
    presetQb("away", first.awayQb);
    presetQb("home", first.homeQb);
    $("#m-neutral").checked = first.neutral;
    $("#m-away-bye").checked = first.awayBye;
    $("#m-home-bye").checked = first.homeBye;
  }
  const form = $("#matchup-form");
  form.addEventListener("change", (e) => {
    if (e.target.id === "m-away") fillQbs("away");
    if (e.target.id === "m-home") fillQbs("home");
    renderMatchup(D, qbById);
  });
  form.addEventListener("submit", (e) => e.preventDefault());
  renderMatchup(D, qbById);
}

function renderMatchup(D, qbById) {
  const P = D.params;
  const rating = Object.fromEntries(D.rankings.map((r) => [r.team, r.rating]));
  const away = $("#m-away").value, home = $("#m-home").value;
  const out = $("#matchup-result");
  if (away === home) {
    out.innerHTML = `<p class="empty">Pick two different teams.</p>`;
    return;
  }
  const neutral = $("#m-neutral").checked;
  const qbAdj = (t, id) => {
    const q = qbById[id];
    return q ? P.qb_k * (q.rating - D.teamQb[t]) : 0;
  };
  const gap = rating[home] - rating[away];
  const hfa = neutral ? 0 : P.hfaElo;
  const rest = ($("#m-home-bye").checked ? P.bye : 0) - ($("#m-away-bye").checked ? P.bye : 0);
  const hq = qbAdj(home, $("#m-home-qb").value);
  const aq = qbAdj(away, $("#m-away-qb").value);
  const d = gap + hfa + rest + hq - aq;
  const p = winProb(d);
  const spread = d * P.pointsPerElo;
  const fav = p >= 0.5 ? home : away;
  const pts = (e) => `${signed(e * P.pointsPerElo, 1)}`;
  const qbName = (id) => qbById[id]?.name || "";
  const rows = [
    ["Rating gap", `${home} ${int(rating[home])} minus ${away} ${int(rating[away])}`, gap],
    ["Home field", neutral ? "neutral site" : `league home margin over the last 3 seasons, ${num(P.hfaPoints, 1)} points`, hfa],
    ["Rest", rest ? "a bye before this game" : "neither team off a bye", rest],
    [`${home} quarterback`, `${qbName($("#m-home-qb").value)} against ${home}'s norm`, hq],
    [`${away} quarterback`, `${qbName($("#m-away-qb").value)} against ${away}'s norm, subtracted`, -aq],
  ];
  out.innerHTML =
    `<div><div class="mr-head">` +
    `<div class="mr-fig"><b>${pct(Math.max(p, 1 - p))}</b><span>${esc(teamName(fav))} win probability</span></div>` +
    `<div class="mr-fig"><b>${sideBy(home, away, spread)}</b><span>Elo point spread</span></div></div>` +
    wpBar(home, away, p, null) +
    `<p class="mr-note">${away} on the left, ${home} on the right. A 50% game would split the bar at the white tick.</p></div>` +
    `<div class="table-scroll"><table class="data sum-table"><thead><tr><th>Step</th><th>Elo points</th><th>As points</th></tr></thead><tbody>` +
    rows.map(([a, b, v]) => `<tr><td>${a}<small>${esc(b)}</small></td><td>${signed(v)}</td><td>${pts(v)}</td></tr>`).join("") +
    `<tr class="total"><td>Home edge</td><td>${signed(d)}</td><td>${pts(d)}</td></tr>` +
    `</tbody></table><p class="table-note">Win probability = 1 / (1 + 10<sup>−${int(Math.abs(d))}/400</sup>) = ${pct(Math.max(p, 1 - p), 1)} for ${fav}.</p></div>`;
}

// ------------------------------------------------------------------ method

function renderMethod(D) {
  const P = D.params;
  fill("k").textContent = `K = ${P.k}`;
  fill("qbk").textContent = num(P.qb_k, 0);
  fill("revert").textContent = pct(P.revert);
  fill("method-hfa").textContent =
    `Home field isn't fixed: it is the average home margin over the previous three regular seasons, converted at ${P.hfa_scale} Elo points per point. ` +
    `It has shrunk from about 3 points in the early 2000s to ${num(P.hfaPoints, 1)} now (${int(P.hfaElo)} Elo points). A team coming off 13 or more days of rest gets ${P.bye} points.`;
  fill("method-tuning").textContent =
    `The six settings were chosen together by grid search, minimising the Brier score over ${D.train.from} to ${D.train.to} (1999 to 2001 let the ratings settle first). ` +
    `Nothing from 2016 on was used, so the track record above is out of sample. The table shows how the training score moves when one setting changes and the others stay put; the chosen value is marked.`;
  const names = { k: "K, update size", revert: "Pull back to 1500 each summer", qb_k: "Elo per quarterback point", hfa_scale: "Elo per home-field point" };
  const fmt = { k: (v) => v, revert: (v) => pct(v), qb_k: (v) => v, hfa_scale: (v) => v };
  fill("sensitivity").innerHTML =
    `<table class="data"><thead><tr><th>Setting</th><th>Value</th><th>Training Brier</th></tr></thead><tbody>` +
    Object.entries(D.sensitivity)
      .map(([key, list]) =>
        list
          .map((e, i) => {
            const chosen = Math.abs(e.value - P[key]) < 1e-6;
            return `<tr${chosen ? ' class="chosen"' : ""}><td>${i === 0 ? names[key] : ""}</td><td>${fmt[key](e.value)}${chosen ? " (chosen)" : ""}</td><td class="${chosen ? "" : "muted"}">${num(e.brier, 4)}</td></tr>`;
          })
          .join(""),
      )
      .join("") +
    `</tbody></table>`;
  fill("method-spread").textContent =
    `A rating gap becomes a point spread through one number fitted on the training seasons: each Elo point is worth ${num(P.pointsPerElo, 3)} points of final margin, ` +
    `so 100 Elo points is ${num(100 * P.pointsPerElo, 1)} points. Margin error compares that spread, and the closing Vegas spread, with the real final margin.`;
  fill("footer").textContent = `Ratings through week ${D.latestWeek} of the ${D.season} season, built ${D.generated} from nflverse data.`;
}

// ------------------------------------------------------------------ boot

async function main() {
  try {
    const res = await fetch("data/elo.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const D = await res.json();
    renderScorecard(D);
    renderRankings(D);
    setupHistory(D);
    renderRecord(D);
    renderCalibration(D.test.calibration);
    renderUpcoming(D);
    setupMatchup(D);
    renderMethod(D);
  } catch (err) {
    fill("scope").textContent = `The ratings file didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
