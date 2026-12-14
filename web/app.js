// Page logic: report card, game-state calculator, play-by-play charts and the track record.
import { evaluate } from "./model.js";

const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const pct = (p, d = 0) => `${(p * 100).toFixed(d)}%`;
const num = (x, d = 1) => (x == null ? "–" : x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const int = (x) => Math.round(x).toLocaleString("en-US");
const signed = (x, d = 1) => `${x >= 0 ? "+" : "−"}${num(Math.abs(x), d)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ordinal = (d) => ["", "1st", "2nd", "3rd", "4th"][d];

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

// "own 25", "midfield", "opp 30" from yards to the opponent's goal line
const spot = (yl) => (yl === 50 ? "midfield" : yl > 50 ? `own ${100 - yl}` : `opp ${yl}`);

// ------------------------------------------------------------------ report card

function better(a, b, higher = false) {
  return higher ? a > b : a < b;
}

function renderScorecard(R) {
  const w = R.wp.overall;
  fill("scope").textContent = `${int(w.plays)} snaps from ${int(R.test.games)} games, ${R.test.from} to ${R.test.to}, none used in training`;
  const rows = [
    ["Win probability", "Brier score, lower is better", w.ours.brier, w.nflfastr.brier, (x) => num(x, 4)],
    ["Win probability", "log loss, lower is better", w.ours.logLoss, w.nflfastr.logLoss, (x) => num(x, 3)],
    ["Next score", "log loss, lower is better", R.ep.ours.logLoss, R.ep.nflfastr.logLoss, (x) => num(x, 3)],
    ["Expected points", "average miss, in points", R.ep.ours.mae, R.ep.nflfastr.mae, (x) => num(x, 2)],
  ];
  let wins = 0;
  fill("scorecard").innerHTML = rows
    .map(([label, sub, a, b, f]) => {
      const ab = better(a, b);
      if (ab) wins++;
      return `<tr><td>${label}<small>${sub}</small></td><td class="${ab ? "better" : "worse"}">${f(a)}</td><td class="${ab ? "worse" : "better"}">${f(b)}</td></tr>`;
    })
    .join("");
  fill("scorecard-note").textContent =
    wins === 0
      ? "nflfastR is ahead on every measure."
      : `nflfastR is ahead on ${rows.length - wins} of ${rows.length} measures, by a small margin. Its expected points are a little further from the real next score on average, while its probabilities are slightly sharper.`;
}

// ------------------------------------------------------------------ calculator

const PRESETS = {
  open: { down: 1, togo: 10, yl: 75, qtr: 1, clock: "15:00", lead: 0, spread: 0, pto: 3, dto: 3, home: true, r2h: false },
  fourth: { down: 4, togo: 1, yl: 50, qtr: 3, clock: "8:00", lead: 0, spread: 0, pto: 3, dto: 3, home: true, r2h: false },
  twominute: { down: 1, togo: 10, yl: 75, qtr: 4, clock: "2:00", lead: -4, spread: 0, pto: 2, dto: 3, home: false, r2h: false },
  redzone: { down: 1, togo: 3, yl: 3, qtr: 2, clock: "5:30", lead: 0, spread: 0, pto: 3, dto: 3, home: true, r2h: false },
};

function readClock() {
  const m = /^(\d{1,2}):(\d{2})$/.exec($("#clock").value.trim());
  const qtr = +$("#qtr").value;
  const max = qtr === 5 ? 10 * 60 : 15 * 60;
  if (!m || +m[2] > 59 || +m[1] * 60 + +m[2] > max) return null;
  return +m[1] * 60 + +m[2];
}

function readState() {
  const q = +$("#qtr").value;
  const secs = readClock();
  const bad = secs == null;
  $("#clock").setAttribute("aria-invalid", bad ? "true" : "false");
  $("#clock-err").hidden = !bad;
  if (bad) return null;
  const down = +document.querySelector('input[name="down"]:checked').value;
  const yl = +$("#yl").value;
  let togo = Math.max(1, Math.min(30, +$("#togo").value || 10));
  if (togo > yl) togo = yl; // can't need more yards than there are to the goal line
  const half = q === 5 ? secs : q === 1 || q === 3 ? secs + 900 : secs;
  const game = q === 5 ? secs : (4 - q) * 900 + secs;
  return {
    down, ydstogo: togo, yardline_100: yl, half_seconds: half, game_seconds: game, qtr: q,
    score_diff: Math.max(-40, Math.min(40, +$("#lead").value || 0)),
    pos_to: +document.querySelector('input[name="pto"]:checked').value,
    def_to: +document.querySelector('input[name="dto"]:checked').value,
    home: $("#home").checked ? 1 : 0, receive_2h: q <= 2 && $("#r2h").checked ? 1 : 0,
    spread: +$("#spread").value || 0,
  };
}

const CLASS_LABELS = {
  td: ["Offence touchdown", "us"], fg: ["Offence field goal", "us"], safety: ["Offence safety", "us"],
  none: ["No score before half time", "none"], opp_safety: ["Defence safety", "them"], opp_fg: ["Defence field goal", "them"], opp_td: ["Defence touchdown", "them"],
};

function setupCalculator(M) {
  const form = $("#calc-form");
  const update = () => {
    $("#yl-out").textContent = spot(+$("#yl").value);
    $("#r2h-wrap").hidden = +$("#qtr").value > 2;
    const s = readState();
    if (!s) return;
    const r = evaluate(M, s);
    fill("c-ep").textContent = signed(r.ep, 2);
    fill("c-wp").textContent = pct(r.wp, 1);
    fill("c-next").innerHTML = M.classes
      .map((c, i) => [c, r.probs[i]])
      .filter(([c, p]) => p >= 0.0005 || !c.includes("safety"))
      .map(([c, p]) => {
        const [label, cls] = CLASS_LABELS[c];
        return `<div class="ns-row"><span>${label}</span><div class="ns-track"><div class="ns-fill ${cls}" style="width:${(p * 100).toFixed(1)}%"></div></div><span class="ns-val">${pct(p, p < 0.1 ? 1 : 0)}</span></div>`;
      })
      .join("");
    drawEpCurve(M, s);
  };
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.addEventListener("submit", (e) => e.preventDefault());
  for (const b of document.querySelectorAll("[data-preset]")) {
    b.addEventListener("click", () => {
      const p = PRESETS[b.dataset.preset];
      document.querySelector(`input[name="down"][value="${p.down}"]`).checked = true;
      document.querySelector(`input[name="pto"][value="${p.pto}"]`).checked = true;
      document.querySelector(`input[name="dto"][value="${p.dto}"]`).checked = true;
      $("#togo").value = p.togo;
      $("#yl").value = p.yl;
      $("#qtr").value = p.qtr;
      $("#clock").value = p.clock;
      $("#lead").value = p.lead;
      $("#spread").value = p.spread;
      $("#home").checked = p.home;
      $("#r2h").checked = p.r2h;
      update();
    });
  }
  update();
}

function drawEpCurve(M, s) {
  const box = $("#ep-curve");
  const W = 560, H = 230, m = { l: 40, r: 12, t: 12, b: 40 };
  const pts = [];
  for (let yl = 1; yl <= 99; yl++) pts.push([yl, evaluate(M, { ...s, yardline_100: yl, ydstogo: Math.min(s.ydstogo, yl) }).ep]);
  const lo = Math.floor(Math.min(-2, ...pts.map((p) => p[1]))), hi = Math.ceil(Math.max(6, ...pts.map((p) => p[1])));
  const x = (yl) => m.l + ((100 - yl) / 100) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((v - lo) / (hi - lo)) * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (let v = lo; v <= hi; v += 2) {
    el("line", { class: v === 0 ? "mid" : "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = v;
  }
  for (const yl of [90, 70, 50, 30, 10]) el("text", { x: x(yl), y: H - m.b + 18, "text-anchor": "middle" }, svg).textContent = spot(yl);
  el("text", { class: "axis-title", x: (m.l + W - m.r) / 2, y: H - 4, "text-anchor": "middle" }, svg).textContent = "Ball on";
  el("path", { class: "line-ours", d: pts.map(([yl, v], i) => `${i ? "L" : "M"}${x(yl).toFixed(1)},${y(v).toFixed(1)}`).join("") }, svg);
  const cur = pts[s.yardline_100 - 1];
  el("circle", { cx: x(cur[0]), cy: y(cur[1]), r: 6, fill: "var(--sim)", stroke: "var(--panel)", "stroke-width": 2.5 }, svg);
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const yl = Math.max(1, Math.min(99, Math.round(100 - (((e.clientX - r.left) / r.width) * W - m.l) / (W - m.l - m.r) * 100)));
    showTip(e, `Ball on ${spot(yl)}<br><b>${signed(pts[yl - 1][1], 2)}</b> expected points`);
  });
  hit.addEventListener("pointerleave", hideTip);
  box.replaceChildren(svg);
  box.setAttribute("aria-label", `Expected points from ${signed(pts[98][1], 1)} at the own 1 to ${signed(pts[0][1], 1)} at the opponent's 1; ${signed(cur[1], 2)} at ${spot(cur[0])}.`);
}

// ------------------------------------------------------------------ games

const gameCache = {};
async function loadSeason(s) {
  if (!gameCache[s]) {
    const res = await fetch(`data/games-${s}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    gameCache[s] = await res.json();
  }
  return gameCache[s];
}
const weekName = (g) => (g.type === "REG" ? `Week ${g.week}` : { 19: "Wild card", 20: "Divisional", 21: "Conference", 22: "Super Bowl" }[g.week] || `Week ${g.week}`);

async function setupGames(R) {
  const seasons = R.gameSeasons.slice().reverse();
  $("#g-season").innerHTML = seasons.map((s) => `<option>${s}</option>`).join("");
  const onSeason = async (pickLatest) => {
    const games = await loadSeason($("#g-season").value);
    const weeks = [...new Set(games.map((g) => g.week))];
    $("#g-week").innerHTML = weeks.map((w) => `<option value="${w}">${weekName(games.find((g) => g.week === w))}</option>`).join("");
    if (pickLatest) $("#g-week").value = String(weeks.at(-1));
    onWeek();
  };
  const onWeek = () => {
    const games = gameCache[$("#g-season").value].filter((g) => g.week === +$("#g-week").value);
    // default to the closest game of the week: the one whose win probability crossed 50% most
    const drama = (g) => g.wp.reduce((a, v, i) => a + (i && (v - 500) * (g.wp[i - 1] - 500) < 0 ? 1 : 0), 0);
    const best = games.reduce((a, g) => (drama(g) > drama(a) ? g : a), games[0]);
    $("#g-game").innerHTML = games.map((g) => `<option value="${g.id}"${g === best ? " selected" : ""}>${g.away} ${g.awayScore} at ${g.home} ${g.homeScore}</option>`).join("");
    drawGame();
  };
  $("#g-season").addEventListener("change", () => onSeason(true));
  $("#g-week").addEventListener("change", onWeek);
  $("#g-game").addEventListener("change", drawGame);
  let lastW = 0;
  addEventListener("resize", () => {
    const w = $("#wp-chart").clientWidth;
    if (Math.abs(w - lastW) > 40 && $("#g-game").value) {
      lastW = w;
      drawGame();
    }
  });
  await onSeason(true);
}

function drawGame() {
  const g = gameCache[$("#g-season").value].find((x) => x.id === $("#g-game").value);
  const winner = g.homeScore > g.awayScore ? g.home : g.homeScore < g.awayScore ? g.away : null;
  fill("g-title").textContent = `${g.away} ${g.awayScore}, ${g.home} ${g.homeScore}${g.final ? "" : " (in progress)"}`;
  fill("g-sub").textContent =
    `${weekName(g)}, ${new Date(`${g.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}. ` +
    `${g.spread == null ? "" : g.spread === 0 ? "Pick'em before kickoff. " : `${g.spread > 0 ? g.home : g.away} favoured by ${num(Math.abs(g.spread), 1)} before kickoff. `}` +
    `Lines show ${g.home}'s chance of winning before each snap; numbers mark the three biggest swings, listed below.`;
  const box = $("#wp-chart");
  const hasOt = g.qtr.some((q) => q >= 5);
  const end = hasOt ? Math.max(3600 + 600, g.t.at(-1) + 30) : 3600;
  const W = Math.max(300, Math.round(box.clientWidth || 1000)), H = W < 600 ? 260 : 340, m = { l: W < 600 ? 40 : 52, r: 12, t: 26, b: 34 };
  const x = (t) => m.l + (t / end) * (W - m.l - m.r);
  const y = (v) => H - m.b - v * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (const v of [0, 0.25, 0.75, 1]) {
    el("line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
  }
  el("line", { class: "mid", x1: m.l, x2: W - m.r, y1: y(0.5), y2: y(0.5) }, svg);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = pct(v);
  el("text", { class: "team", x: m.l + 6, y: m.t - 10 }, svg).textContent = `${g.home} wins`;
  for (let q = 1; q <= 4 + (hasOt ? 1 : 0); q++) {
    const t0 = (q - 1) * 900;
    if (q > 1) el("line", { class: "grid", x1: x(t0), x2: x(t0), y1: m.t, y2: H - m.b }, svg);
    el("text", { class: "qlabel", x: x(Math.min(t0 + 450, (t0 + end) / 2)), y: H - m.b + 20, "text-anchor": "middle" }, svg).textContent = q <= 4 ? `Q${q}` : "OT";
  }
  el("text", { class: "team", x: m.l + 6, y: H - m.b - 8 }, svg).textContent = `${g.away} wins`;
  if (W < 600) for (const t of svg.querySelectorAll("text:not(.team)")) t.textContent = t.textContent.replace(/^(\d+)%$/, (_, n) => (n % 50 ? "" : `${n}%`));
  const ptsOurs = g.t.map((t, i) => [x(t), y(g.wp[i] / 1000)]);
  if (g.final) ptsOurs.push([x(Math.min(end, g.t.at(-1) + 20)), y(winner === g.home ? 1 : winner === g.away ? 0 : 0.5)]);
  const ref = g.t.map((t, i) => (g.nf[i] == null ? null : [x(t), y(g.nf[i] / 1000)])).filter(Boolean);
  el("path", { class: "line-ref", d: ref.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("") }, svg);
  el("path", { class: "line-ours", d: ptsOurs.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("") }, svg);
  g.swings.slice(0, 3).forEach((s, k) => {
    el("circle", { cx: ptsOurs[s.i][0], cy: ptsOurs[s.i][1], r: 4, fill: "var(--panel)", stroke: "var(--sim)", "stroke-width": 2 }, svg);
    el("text", { x: ptsOurs[s.i][0], y: ptsOurs[s.i][1] - 9, "text-anchor": "middle", class: "label" }, svg).textContent = k + 1;
  });
  const cross = el("line", { class: "cross", y1: m.t, y2: H - m.b, visibility: "hidden" }, svg);
  const dot = el("circle", { r: 4.5, fill: "var(--sim)", stroke: "var(--panel)", "stroke-width": 2, visibility: "hidden" }, svg);
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const t = ((((e.clientX - r.left) / r.width) * W - m.l) / (W - m.l - m.r)) * end;
    let i = 0;
    for (let k = 0; k < g.t.length; k++) if (Math.abs(g.t[k] - t) < Math.abs(g.t[i] - t)) i = k;
    cross.setAttribute("x1", x(g.t[i]));
    cross.setAttribute("x2", x(g.t[i]));
    cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", ptsOurs[i][0]);
    dot.setAttribute("cy", ptsOurs[i][1]);
    dot.setAttribute("visibility", "visible");
    const off = g.off[i] ? g.home : g.away;
    const yl = g.yl[i];
    showTip(e,
      `<b>${g.qtr[i] <= 4 ? `Q${g.qtr[i]}` : "OT"} ${g.clock[i]}</b>, ${g.away} ${g.as[i]}–${g.hs[i]} ${g.home}<br>` +
      `${off} ball, ${ordinal(g.down[i])} and ${g.togo[i] >= yl ? "goal" : g.togo[i]} at ${spot(yl)}<br>` +
      `${g.home} win chance: <b>${pct(g.wp[i] / 1000)}</b>` + (g.nf[i] == null ? "" : ` (nflfastR ${pct(g.nf[i] / 1000)})`));
  });
  hit.addEventListener("pointerleave", () => {
    hideTip();
    cross.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
  });
  box.replaceChildren(svg);
  const low = Math.min(...g.wp), high = Math.max(...g.wp);
  box.setAttribute("aria-label", `${g.home}'s win probability ranged from ${pct(low / 1000)} to ${pct(high / 1000)} over ${g.t.length} snaps. Final: ${g.away} ${g.awayScore}, ${g.home} ${g.homeScore}.`);
  fill("g-swings").innerHTML = g.swings
    .map((s) => {
      const team = s.wpa >= 0 ? g.home : g.away;
      const desc = s.desc.replace(/^\(\d*:\d{2}\)\s*/, "");
      return `<li><span class="sw-when">${g.qtr[s.i] <= 4 ? `Q${g.qtr[s.i]}` : "OT"} ${g.clock[s.i]}</span>` +
        `<span class="sw-amt">${team} +${Math.round(Math.abs(s.wpa) * 100)}%</span><span class="sw-desc">${esc(desc)}</span></li>`;
    })
    .join("");
}

// ------------------------------------------------------------------ track record

function calChart(box, series, opts) {
  const W = 520, H = 380, m = { l: 56, r: 14, t: 12, b: 46 };
  const { lo, hi, step, fmt, xTitle, yTitle } = opts;
  const x = (v) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((v - lo) / (hi - lo)) * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  for (let v = lo; v <= hi + 1e-9; v += step) {
    el("line", { class: "grid", x1: x(lo), x2: x(hi), y1: y(v), y2: y(v) }, svg);
    el("line", { class: "grid", x1: x(v), x2: x(v), y1: y(lo), y2: y(hi) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = fmt(v);
    el("text", { x: x(v), y: H - m.b + 18, "text-anchor": "middle" }, svg).textContent = fmt(v);
  }
  el("line", { class: "diag", x1: x(lo), y1: y(lo), x2: x(hi), y2: y(hi) }, svg);
  el("text", { class: "axis-title", x: (x(lo) + x(hi)) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = xTitle;
  el("text", { class: "axis-title", x: 12, y: (y(lo) + y(hi)) / 2, "text-anchor": "middle", transform: `rotate(-90 12 ${(y(lo) + y(hi)) / 2})` }, svg).textContent = yTitle;
  const maxN = Math.max(...series.flatMap((s) => s.bins.map((b) => b.n)));
  for (const s of series) {
    const pts = s.bins.map((b) => [x(b.predicted), y(Math.max(lo, Math.min(hi, b.actual)))]);
    el("polyline", { points: pts.map((p) => p.join(",")).join(" "), fill: "none", stroke: s.color, "stroke-width": s.width, "stroke-linejoin": "round" }, svg);
    s.bins.forEach((b, i) => {
      const r = 3 + 6 * Math.sqrt(b.n / maxN);
      el("circle", { cx: pts[i][0], cy: pts[i][1], r, fill: s.color, stroke: "var(--panel)", "stroke-width": 2, "pointer-events": "none" }, svg);
      const hit = el("circle", { cx: pts[i][0], cy: pts[i][1], r: Math.max(r + 4, 12), fill: "transparent" }, svg);
      hit.addEventListener("pointermove", (e) => showTip(e, `<b>${s.label}</b><br>${int(b.n)} plays<br>Predicted ${opts.tipFmt(b.predicted)}, actual ${opts.tipFmt(b.actual)}`));
      hit.addEventListener("pointerleave", hideTip);
    });
  }
  box.replaceChildren(svg);
}

function renderRecord(R) {
  const w = R.wp.overall;
  fill("record-lede").textContent =
    `The networks were trained on ${int(R.train.plays)} snaps from ${R.train.from} to ${R.train.to}. Everything below is from ${R.test.from} on. ` +
    `Both models are well calibrated; nflfastR's win probabilities are slightly sharper overall (Brier ${num(w.nflfastr.brier, 4)} against ${num(w.ours.brier, 4)}).`;
  const series = (cal) => [
    { label: "nflfastR", bins: cal.nflfastr, color: "var(--ink)", width: 1.5 },
    { label: "This model", bins: cal.ours, color: "var(--sim)", width: 2 },
  ];
  calChart($("#wp-cal"), series(R.wp.calibration), {
    lo: 0, hi: 1, step: 0.2, fmt: (v) => pct(v), tipFmt: (v) => pct(v, 1), xTitle: "Predicted win probability", yTitle: "Offences that won",
  });
  calChart($("#ep-cal"), series(R.ep.calibration), {
    lo: -3, hi: 7, step: 1, fmt: (v) => String(v), tipFmt: (v) => signed(v, 2), xTitle: "Expected points", yTitle: "Average next score",
  });
  const calTable = (cal, f, head) =>
    `<table class="data"><thead><tr><th>Model</th><th>${head}</th><th>Plays</th><th>Predicted</th><th>Actual</th></tr></thead><tbody>` +
    [["This model", cal.ours], ["nflfastR", cal.nflfastr]].flatMap(([n, bins]) => bins.map((b) => `<tr><td>${n}</td><td>${f(b.lo)} to ${f(b.hi)}</td><td>${int(b.n)}</td><td>${f(b.predicted)}</td><td>${f(b.actual)}</td></tr>`)).join("") +
    `</tbody></table>`;
  fill("wp-cal-table").innerHTML = calTable(R.wp.calibration, (v) => pct(v, 1), "Range");
  fill("ep-cal-table").innerHTML = calTable(R.ep.calibration, (v) => num(v, 2), "Range");
  const rows = [
    ["1st quarter", R.wp.byQuarter["1"]], ["2nd quarter", R.wp.byQuarter["2"]], ["3rd quarter", R.wp.byQuarter["3"]],
    ["4th quarter", R.wp.byQuarter["4"]], ["4th quarter, within 8 points", R.wp.closeLate], ["Overtime", R.wp.overtime], ["All snaps", w],
  ];
  fill("by-quarter").innerHTML =
    `<table class="data"><thead><tr><th>Part of the game</th><th>Snaps</th><th><span class="key key-sim"></span>This model</th><th><span class="key key-ink"></span>nflfastR</th><th>Difference</th></tr></thead><tbody>` +
    rows
      .map(([label, b], i) => {
        const ob = better(b.ours.brier, b.nflfastr.brier);
        return `<tr class="${i === rows.length - 1 ? "total" : ""}"><td>${label}</td><td>${int(b.plays)}</td><td class="${ob ? "" : "muted"}">${num(b.ours.brier, 4)}</td><td class="${ob ? "muted" : ""}">${num(b.nflfastr.brier, 4)}</td><td>${signed(b.ours.brier - b.nflfastr.brier, 4)}</td></tr>`;
      })
      .join("") +
    `</tbody></table>`;
  fill("method-test").textContent =
    `Training used ${R.train.from} to ${R.train.to}; the ${R.test.from} to ${R.test.to} seasons were never seen, and each is graded against what actually happened next: ` +
    `${int(R.ep.plays)} snaps for expected points, ${int(w.plays)} for win probability. Ties and unfinished games are left out of the win probability grade.`;
  fill("footer").textContent = `Built ${R.generated} from nflverse play-by-play through the ${R.test.to} season so far.`;
}

// ------------------------------------------------------------------ boot

async function main() {
  try {
    const [M, R] = await Promise.all(["data/model.json", "data/report.json"].map(async (u) => {
      const r = await fetch(u);
      if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
      return r.json();
    }));
    renderScorecard(R);
    setupCalculator(M);
    renderRecord(R);
    await setupGames(R);
  } catch (err) {
    fill("scope").textContent = `The model files didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
