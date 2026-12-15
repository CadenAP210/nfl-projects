// Page logic for the fourth-down bot.
import { options, best } from "./fourth.js";

const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const pct = (p, d = 0) => `${(p * 100).toFixed(d)}%`;
const num = (x, d = 1) => (x == null ? "–" : x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const int = (x) => Math.round(x).toLocaleString("en-US");
const pts = (x) => num(x * 100, 1); // win probability difference, in percentage points
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const spot = (yl) => (yl === 50 ? "midfield" : yl > 50 ? `own ${100 - yl}` : `opp ${yl}`);
const NAMES = { go: "Go for it", fg: "Field goal", punt: "Punt" };
const VERB = { go: "went for it", fg: "kicked a field goal", punt: "punted" };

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
// Charts scale with their box; on narrow screens grow the text back to a readable size.
function readableText(svg, box, viewWidth) {
  const w = box.clientWidth;
  if (!w || w >= 520) return;
  const size = `${Math.round((13 * viewWidth) / w)}px`;
  svg.querySelectorAll("text").forEach((t) => (t.style.fontSize = size));
}
function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

let W, M, R;

// ------------------------------------------------------------------ report card

function renderScorecard() {
  const P = R.pieces;
  fill("scope").textContent = `Held-out plays from 2023 to week ${R.latestWeek} of ${R.season}; fitted on earlier seasons`;
  const rows = [
    ["Conversion chance", `Brier score, ${int(P.conversion.attempts)} fourth-down tries`, P.conversion.brier, P.conversion.baselineBrier, (x) => num(x, 4)],
    ["Field goal chance", `Brier score, ${int(P.fieldGoal.attempts)} kicks`, P.fieldGoal.brier, P.fieldGoal.baselineBrier, (x) => num(x, 4)],
    ["Punt landing spot", `average miss in yards, ${int(P.punt.punts)} punts`, P.punt.mae, P.punt.baselineMae, (x) => num(x, 1)],
  ];
  fill("scorecard").innerHTML = rows
    .map(([label, sub, a, b, f]) => {
      const ab = a < b;
      return `<tr><td>${label}<small>${sub}</small></td><td class="${ab ? "better" : "worse"}">${f(a)}</td><td class="${ab ? "worse" : "better"}">${f(b)}</td></tr>`;
    })
    .join("");
  fill("scorecard-note").textContent =
    "Lower is better. The simple averages are the league rate for each distance and the average punt spot. " +
    (P.fieldGoal.brier > P.fieldGoal.baselineBrier ? "The field-goal curve is a hair behind plain 5-yard buckets. Both are fitted on 2015 to 2022 kicks, and kickers since have made long field goals more often than that data expects, so the bot leans slightly against kicking from 50 yards and out." : "");
}

// ------------------------------------------------------------------ calculator

function readState() {
  const m = /^(\d{1,2}):(\d{2})$/.exec($("#clock").value.trim());
  const q = +$("#qtr").value;
  const bad = !m || +m[2] > 59 || +m[1] * 60 + +m[2] > 900;
  $("#clock").setAttribute("aria-invalid", bad ? "true" : "false");
  $("#clock-err").hidden = !bad;
  if (bad) return null;
  const secs = +m[1] * 60 + +m[2];
  const yl = +$("#yl").value;
  return {
    down: 4, ydstogo: Math.min(Math.max(1, +$("#togo").value || 1), Math.min(30, yl)), yardline_100: yl,
    half_seconds: q === 1 || q === 3 ? secs + 900 : secs, game_seconds: (4 - q) * 900 + secs, qtr: q,
    score_diff: Math.max(-40, Math.min(40, +$("#lead").value || 0)),
    pos_to: +document.querySelector('input[name="pto"]:checked').value, def_to: +document.querySelector('input[name="dto"]:checked').value,
    home: $("#home").checked ? 1 : 0, receive_2h: q <= 2 && $("#r2h").checked ? 1 : 0, spread: +$("#spread").value || 0,
  };
}

function renderOptions(s) {
  const o = options(W, M, s, R.season);
  const b = best(o);
  const close = b.edge < R.clear;
  fill("verdict").innerHTML =
    `${close ? "Close call: " : ""}${NAMES[b.choice].toLowerCase().replace(/^./, (c) => c.toUpperCase())}` +
    `<small>${b.runnerUp ? `${pts(b.edge)} points of win probability ahead of ${NAMES[b.runnerUp].toLowerCase()}.` : ""}` +
    `${s.qtr === 4 && s.game_seconds < R.lateSeconds ? " Under two minutes, the clock matters more than this model knows; treat this as rough." : ""}</small>`;
  const max = Math.max(o.go, o.fg ?? 0, o.punt ?? 0);
  fill("opts").innerHTML = ["go", "fg", "punt"]
    .map((k) => {
      const v = o[k];
      if (v == null) return `<div class="opt na"><span class="opt-name">${NAMES[k]}</span><span>${k === "fg" ? "Out of range" : "Nobody punts from here"}</span><span class="opt-val">–</span></div>`;
      return `<div class="opt ${k === b.choice ? "best" : ""}"><span class="opt-name">${NAMES[k]}</span><div class="opt-track"><div class="opt-fill" style="width:${(v * 100).toFixed(1)}%"></div></div><span class="opt-val">${pct(v, 1)}</span></div>`;
    })
    .join("");
  const dist = s.yardline_100 + 18;
  fill("pieces").textContent =
    `Win probability for the offence after each choice. It converts ${pct(o.pConvert)} of the time from here` +
    (o.fg != null ? `; a ${dist}-yard field goal is good ${pct(o.pFieldGoal)}` : "") +
    (o.punt != null ? `; a punt leaves the other team at ${spot(Math.round(o.puntSpot))} on average.` : ".");
  return max;
}

let gridTimer = 0;
function scheduleGrid(s) {
  cancelAnimationFrame(gridTimer);
  gridTimer = requestAnimationFrame(() => setTimeout(() => drawGrid(s), 0));
}

function drawGrid(s) {
  const box = $("#grid");
  const cols = [];
  for (let yl = 95; yl >= 5; yl -= 5) cols.push(yl);
  cols.push(2);
  const rows = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const narrow = box.clientWidth < 520;
  const Wd = 600, H = narrow ? 340 : 300, m = { l: narrow ? 58 : 34, r: 4, t: 6, b: narrow ? 70 : 40 };
  const cw = (Wd - m.l - m.r) / cols.length, ch = (H - m.t - m.b) / rows.length;
  const svg = el("svg", { viewBox: `0 0 ${Wd} ${H}`, "aria-hidden": "true" });
  const color = { go: "var(--sim)", fg: "var(--ink)", punt: "#a9b2bd" };
  const pale = { go: "#bcd6f5", fg: "#8a929c", punt: "#dde2e8" };
  const counts = { go: 0, fg: 0, punt: 0 };
  const curCol = cols.reduce((a, c, i) => (Math.abs(c - s.yardline_100) < Math.abs(cols[a] - s.yardline_100) ? i : a), 0);
  const curRow = Math.min(10, Math.max(1, Math.round(s.ydstogo))) - 1;
  rows.forEach((togo, ri) => {
    cols.forEach((yl, ci) => {
      const x = m.l + ci * cw, y = m.t + ri * ch;
      if (togo > yl) {
        el("rect", { x: x + 1, y: y + 1, width: cw - 2, height: ch - 2, fill: "var(--ground)" }, svg);
        return;
      }
      const o = options(W, M, { ...s, ydstogo: togo, yardline_100: yl }, R.season);
      const b = best(o);
      counts[b.choice]++;
      const close = b.edge < R.clear;
      const r = el("rect", { x: x + 1, y: y + 1, width: cw - 2, height: ch - 2, rx: 2, fill: close ? pale[b.choice] : color[b.choice] }, svg);
      r.style.cursor = "pointer";
      r.addEventListener("pointermove", (e) =>
        showTip(e, `<b>4th and ${togo >= yl ? "goal" : togo} at ${spot(yl)}</b><br>Go ${pct(o.go, 1)}` + (o.fg != null ? `, field goal ${pct(o.fg, 1)}` : "") + (o.punt != null ? `, punt ${pct(o.punt, 1)}` : "") + `<br>${close ? "Close call, leaning " : "Call: "}${NAMES[b.choice].toLowerCase()}`));
      r.addEventListener("pointerleave", hideTip);
      r.addEventListener("click", () => {
        $("#yl").value = yl;
        $("#togo").value = togo;
        update();
      });
    });
    el("text", { x: m.l - 8, y: m.t + ri * ch + ch / 2 + 4, "text-anchor": "end" }, svg).textContent = togo;
  });
  el("rect", { x: m.l + curCol * cw - 1, y: m.t + curRow * ch - 1, width: cw + 2, height: ch + 2, rx: 3, fill: "none", stroke: "#fff", "stroke-width": 4 }, svg);
  el("rect", { x: m.l + curCol * cw - 1, y: m.t + curRow * ch - 1, width: cw + 2, height: ch + 2, rx: 3, fill: "none", stroke: "var(--ink)", "stroke-width": 2 }, svg);
  for (const yl of [90, 70, 50, 30, 10]) {
    const ci = cols.indexOf(yl);
    el("text", { x: m.l + ci * cw + cw / 2, y: H - m.b + (narrow ? 26 : 16), "text-anchor": "middle" }, svg).textContent = spot(yl);
  }
  el("text", { class: "axis-title", x: (m.l + Wd) / 2, y: H - 4, "text-anchor": "middle" }, svg).textContent = "Ball on";
  el("text", { class: "axis-title", x: narrow ? 14 : 10, y: (m.t + H - m.b) / 2, "text-anchor": "middle", transform: `rotate(-90 ${narrow ? 14 : 10} ${(m.t + H - m.b) / 2})` }, svg).textContent = "Yards to go";
  box.replaceChildren(svg);
  readableText(svg, box, Wd);
  box.setAttribute("aria-label", `Decision chart for this score and clock: go for it in ${counts.go} of the situations shown, field goal in ${counts.fg}, punt in ${counts.punt}.`);
}

function update() {
  $("#yl-out").textContent = spot(+$("#yl").value);
  $("#r2h-wrap").hidden = +$("#qtr").value > 2;
  const s = readState();
  if (!s) return;
  renderOptions(s);
  scheduleGrid(s);
}

function setupCalculator() {
  const form = $("#calc-form");
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.addEventListener("submit", (e) => e.preventDefault());
  update();
}

// ------------------------------------------------------------------ coaches

function renderCoaches() {
  const seasons = Object.keys(R.bySeason).map(Number);
  const first = R.bySeason[seasons[0]], prev = R.bySeason[R.season - 1];
  fill("lede").textContent =
    `For any fourth down, the bot works out the chance of winning after going for it, trying a field goal and punting, and picks the highest. ` +
    `Graded against every fourth down since ${seasons[0]}: when the bot clearly said go, coaches went for it ${pct(first.goWhenGo)} of the time in ${seasons[0]} and ${pct(prev.goWhenGo)} in ${R.season - 1}.`;
  const all = R.all;
  fill("coaches-lede").textContent =
    `From ${all.from} to ${all.to}, teams made the bot's call on ${pct(all.agree)} of ${int(all.downs)} fourth downs. When kicking was clearly right they nearly always kicked (${pct(all.kickWhenKick)}); ` +
    `when going for it was clearly right they went ${pct(all.goWhenGo)} of the time. The gap is worth about ${num(all.winsLost / (all.to - all.from + 1), 0)} wins a season across the league.`;

  // trend chart
  const box = $("#trend");
  const narrow = box.clientWidth < 420;
  const Wd = 520, H = narrow ? 360 : 300, m = { l: narrow ? 62 : 48, r: narrow ? 140 : 100, t: 14, b: narrow ? 50 : 38 };
  const x = (s) => m.l + ((s - seasons[0]) / (seasons.at(-1) - seasons[0])) * (Wd - m.l - m.r);
  const y = (v) => H - m.b - v * (H - m.t - m.b);
  const svg = el("svg", { viewBox: `0 0 ${Wd} ${H}`, "aria-hidden": "true" });
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    el("line", { class: "grid", x1: m.l, x2: Wd - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = pct(v);
  }
  for (const s of seasons) if (s % (narrow ? 4 : 2) === 0) el("text", { x: x(s), y: H - m.b + (narrow ? 30 : 22), "text-anchor": "middle" }, svg).textContent = s;
  const series = [["goRate", "var(--rule-strong)", "All 4th downs"], ["goWhenGo", "var(--sim)", "Clear go calls"]];
  for (const [key, color, label] of series) {
    const p = seasons.map((s) => [x(s), y(R.bySeason[s][key])]);
    el("polyline", { points: p.map((q) => q.join(",")).join(" "), fill: "none", stroke: color, "stroke-width": key === "goWhenGo" ? 2.5 : 2, "stroke-linejoin": "round" }, svg);
    p.forEach(([a, b]) => el("circle", { cx: a, cy: b, r: 3.5, fill: color, stroke: "var(--panel)", "stroke-width": 1.5 }, svg));
    el("text", { class: "label", x: p.at(-1)[0] + 8, y: p.at(-1)[1] + 4 }, svg).textContent = label;
  }
  seasons.forEach((s) => {
    const b = R.bySeason[s];
    const hit = el("rect", { x: x(s) - 14, y: m.t, width: 28, height: H - m.t - m.b, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) =>
      showTip(e, `<b>${s}${s === R.season ? " so far" : ""}</b><br>Clear go calls taken: ${pct(b.goWhenGo)} of ${int(b.clearGo)}<br>All fourth downs: went for it ${pct(b.goRate)}<br>Wins given up: ${num(b.winsLost, 1)}`));
    hit.addEventListener("pointerleave", hideTip);
  });
  box.replaceChildren(svg);
  readableText(svg, box, Wd);
  box.setAttribute("aria-label", `Coaches went for it on clear go calls ${pct(first.goWhenGo)} of the time in ${seasons[0]} and ${pct(prev.goWhenGo)} in ${R.season - 1}.`);
  fill("trend-table").innerHTML =
    `<table class="data"><thead><tr><th>Season</th><th>4th downs</th><th>Went for it</th><th>Clear go calls</th><th>Taken</th><th>Clear kick calls</th><th>Kicked</th><th>Wins given up</th></tr></thead><tbody>` +
    seasons.map((s) => {
      const b = R.bySeason[s];
      return `<tr><td>${s}${s === R.season ? " so far" : ""}</td><td>${int(b.downs)}</td><td>${pct(b.goRate)}</td><td>${int(b.clearGo)}</td><td>${pct(b.goWhenGo)}</td><td>${int(b.clearKick)}</td><td>${pct(b.kickWhenKick)}</td><td>${num(b.winsLost, 1)}</td></tr>`;
    }).join("") +
    `</tbody></table>`;

  // teams
  const tSel = $("#t-season");
  tSel.innerHTML = Object.keys(R.teams).reverse().map((s) => `<option>${s}</option>`).join("");
  const drawTeams = () => {
    const s = tSel.value;
    fill("teams-title").textContent = `Teams in ${s}${+s === R.season ? " so far" : ""}`;
    fill("teams").innerHTML =
      `<table class="data"><thead><tr><th>Team</th><th class="wide-only">4th downs</th><th>Agreed</th><th>Go calls taken</th><th>Wins given up</th></tr></thead><tbody>` +
      R.teams[s].map((t) => `<tr><td><b>${t.team}</b></td><td class="wide-only">${t.downs}</td><td>${pct(t.agree)}</td><td>${t.clearGo ? `${Math.round(t.goWhenGo * t.clearGo)} of ${t.clearGo}` : "–"}</td><td>${num(t.winsLost, 2)}</td></tr>`).join("") +
      `</tbody></table>`;
  };
  tSel.addEventListener("change", drawTeams);
  drawTeams();
}

// ------------------------------------------------------------------ biggest calls

function renderCalls() {
  const sel = $("#c-season");
  sel.innerHTML = Object.keys(R.worst).reverse().map((s) => `<option>${s}</option>`).join("");
  const draw = () => {
    fill("calls").innerHTML = R.worst[sel.value]
      .map((c) => {
        const lead = c.lead === 0 ? "tied" : c.lead > 0 ? `up ${c.lead}` : `down ${-c.lead}`;
        const opts = ["go", "fg", "punt"]
          .filter((k) => c.wp[k] != null)
          .map((k) => `<div class="${k === c.choice ? "chosen" : ""}"><span>${NAMES[k]}${k === c.best ? '<span class="tag tag-bot">Bot</span>' : ""}${k === c.choice ? '<span class="tag tag-team">Team</span>' : ""}</span><span>${pct(c.wp[k], 1)}</span></div>`)
          .join("");
        const desc = c.desc.replace(/^\(\d*:\d{2}\)\s*/, "");
        return (
          `<li class="call"><div class="call-head">${c.team} ${c.home ? "vs" : "at"} ${c.opp}, week ${c.week}</div>` +
          `<div class="call-sit">${c.qtr <= 4 ? `Q${c.qtr}` : "OT"} ${c.clock}, 4th and ${c.togo >= c.yl ? "goal" : c.togo} at ${spot(c.yl)}, ${lead}. ` +
          `${c.team} ${VERB[c.choice]}; the bot says ${NAMES[c.best].toLowerCase()}. <span class="cost">Cost: ${pts(c.lost)} points of win probability.</span></div>` +
          `<div class="call-desc">${esc(desc)}</div><div class="call-opts">${opts}</div></li>`
        );
      })
      .join("");
  };
  sel.addEventListener("change", draw);
  draw();
}

function renderMethod() {
  const c = M.conversion, f = M.fieldGoal;
  fill("method-pieces").textContent =
    `The conversion model is a logistic regression on distance and field position, fitted on third and fourth downs from ${c.fitFrom} to ${c.fitTo}. ` +
    `Field goals are a curve in kick distance fitted on ${f.fitFrom} to ${f.fitTo} attempts (out to ${f.maxDistance} yards). ` +
    `Where a converted play ends, or a failed one, comes from the yards gained on those same downs at each distance. Kickoffs start the other team at its own ${100 - 69} from 2024 on, after the new kickoff rule, and its own ${100 - 74.5} before.`;
  fill("method-grade").textContent =
    `Every fourth down from ${R.gradeFrom} on where a team ran a play, punted or kicked a field goal is graded, ${int(Object.values(R.bySeason).reduce((a, b) => a + b.downs, 0))} so far, except in overtime and the last ${R.lateSeconds / 60} minutes of the fourth quarter. ` +
    `Overtime has its own rules, and late in a game timeouts, spikes and the clock decide more than the win probability model captures; its answers there are the least trustworthy. ` +
    `A call is clear when the best option beats the next by ${pts(R.clear)} points of win probability or more. ` +
    `Wins given up adds the difference between the bot's choice and the team's choice over every fourth down; a team that always agrees gives up none. Penalties that wiped out a play aren't counted.`;
  fill("footer").textContent = `Graded through week ${R.latestWeek} of the ${R.season} season, built ${R.generated} from nflverse play-by-play.`;
}

async function main() {
  try {
    [W, M, R] = await Promise.all(["data/wp_model.json", "data/models.json", "data/report.json"].map(async (u) => {
      const r = await fetch(u);
      if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
      return r.json();
    }));
    renderScorecard();
    setupCalculator();
    renderCoaches();
    renderCalls();
    renderMethod();
  } catch (err) {
    fill("scope").textContent = `The model files didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
