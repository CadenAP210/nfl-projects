// Page logic for the quarterback rankings.
const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const Z80 = 1.2816;
const int = (x) => Math.round(x).toLocaleString("en-US");
const pct = (p) => `${Math.round(p * 100)}%`;
const epa = (x, d = 3) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(d)}`);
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
// Standard normal CDF (Abramowitz and Stegun 7.1.26).
function phi(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

let D;
const state = { season: null, sort: "mean", backups: false, qb: null };
const minDb = (season) => (season === D.season ? Math.round((150 * D.latestWeek) / 18) : 150);
const ptsPerGame = (x) => x * D.dropbacksPerGame;

// ------------------------------------------------------------------ report card

function renderScorecard() {
  const T = D.test;
  fill("scope").textContent = `${int(T.model.n)} quarterback-seasons, ${T.seasons[0]} to ${T.seasons[1]}; settings tuned on ${D.train[0]} to ${D.train[1]}`;
  const rows = [
    ["model", "This model", "Opponent-adjusted, shrunk toward his history"],
    ["shrink", "Plain shrinkage", "First-half EPA pulled toward the league average"],
    ["passer", "Passer rating", "First-half rating, mapped to EPA"],
    ["league", "Everyone is average", "Predict the league average for all"],
    ["raw", "Raw EPA per dropback", "First-half number, taken as it is"],
  ];
  const best = Math.min(...rows.map(([k]) => T[k].miss));
  fill("scorecard").innerHTML = rows
    .map(([k, label, sub]) => `<tr><td>${k === "model" ? '<span class="key key-sim" aria-hidden="true"></span>' : ""}${label}<small>${sub}</small></td><td class="${T[k].miss === best ? "better" : "worse"}">${T[k].miss.toFixed(3)}</td></tr>`)
    .join("");
  const vs = T.vsShrink;
  fill("scorecard-note").textContent =
    `Typical miss in EPA per dropback, after removing the play-to-play noise no method can avoid. ` +
    (vs.lo < 0 && vs.hi > 0
      ? `This model and plain shrinkage are a statistical tie here: the model does better on small samples, worse on full half-seasons. Both are well ahead of passer rating and raw numbers.`
      : vs.hi < 0 ? `The model's edge over plain shrinkage holds up under resampling.` : `Plain shrinkage beats the model here.`) +
    ` The model's 80% ranges caught the second half ${pct(T.model.coverage80)} of the time.`;
}

// ------------------------------------------------------------------ rankings

function listFor(season, all = false) {
  const rows = D.seasons[season] || [];
  return all ? rows : rows.filter((x) => x.n >= minDb(+season));
}

function renderRankings() {
  const s = state.season;
  const rows = listFor(s, state.backups).slice();
  const rawRank = new Map([...rows].sort((a, b) => b.raw - a.raw).map((x, i) => [x.id, i + 1]));
  rows.sort((a, b) => b[state.sort] - a[state.sort]);
  const current = +s === D.season;
  fill("rank-title").textContent = current ? `${s} rankings, through week ${D.latestWeek}` : `${s} rankings`;
  fill("min-db").textContent = minDb(+s);
  const lo = Math.max(-0.5, Math.min(...rows.map((x) => Math.min(x.mean - Z80 * x.sd, x.raw))) - 0.02);
  const hi = Math.min(0.55, Math.max(...rows.map((x) => Math.max(x.mean + Z80 * x.sd, x.raw))) + 0.02);
  const pos = (v) => `${((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100}%`;
  const ticks = [];
  const tstep = innerWidth < 760 && hi - lo > 0.45 ? 0.2 : 0.1;
  for (let t = Math.ceil(lo / tstep) * tstep; t <= hi + 1e-9; t += tstep) ticks.push(Math.round(t * 10) / 10);
  const box = $("#forest");
  box.innerHTML =
    `<div class="f-head" role="row"><span class="h-rank" role="columnheader">Rank</span><span class="h-name" role="columnheader">Quarterback</span><span class="num wide" role="columnheader">Dropbacks</span>` +
    `<span class="h-track" role="columnheader">EPA per dropback above league average</span><span class="num h-val" role="columnheader">Rating</span><span class="num wide" role="columnheader">Raw (rank)</span></div>` +
    rows
      .map((x, i) => {
        const a = x.mean - Z80 * x.sd, b = x.mean + Z80 * x.sd;
        return (
          `<div class="f-row${x.id === state.qb ? " sel" : ""}" role="row" tabindex="0" data-id="${x.id}">` +
          `<span class="f-rank" role="cell">${i + 1}</span>` +
          `<span class="f-name" role="cell">${esc(x.name)}<small>${x.team}</small></span>` +
          `<span class="num wide" role="cell">${int(x.n)}</span>` +
          `<span class="f-track" role="cell" aria-label="80% range ${epa(a)} to ${epa(b)}"><span class="f-zero" style="left:${pos(0)}"></span>` +
          `<span class="f-band" style="left:${pos(a)};width:calc(${pos(b)} - ${pos(a)})"></span><span class="f-raw" style="left:${pos(x.raw)}"></span><span class="f-dot" style="left:${pos(x.mean)}"></span></span>` +
          `<span class="num f-val" role="cell">${epa(x.mean)}</span>` +
          `<span class="num f-rawval wide" role="cell">${epa(x.raw)} (${rawRank.get(x.id)})</span></div>`
        );
      })
      .join("") +
    `<div class="f-head f-foot" aria-hidden="true"><span class="h-rank"></span><span class="h-name"></span><span class="wide"></span><span class="f-axis">${ticks.map((t) => `<span style="left:${pos(t)}">${t === 0 ? "avg" : epa(t, 1)}</span>`).join("")}</span><span class="h-val"></span><span class="wide"></span></div>`;
  box.querySelectorAll(".f-row").forEach((r) => {
    const x = rows.find((q) => q.id === r.dataset.id);
    r.addEventListener("pointermove", (e) =>
      showTip(e, `<b>${esc(x.name)}, ${x.team}</b><br>Rating ${epa(x.mean)} (80% range ${epa(x.mean - Z80 * x.sd)} to ${epa(x.mean + Z80 * x.sd)})<br>Raw ${epa(x.raw)} on ${int(x.n)} dropbacks<br>Prior going in ${epa(x.prior)}<br>About ${epa(ptsPerGame(x.mean), 1)} points a game vs an average QB`));
    r.addEventListener("pointerleave", hideTip);
    const pick = () => {
      state.qb = x.id;
      renderRankings();
      renderQb();
    };
    r.addEventListener("click", pick);
    r.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick()));
  });
  const top = rows[0], moved = rows.map((x, i) => ({ x, d: rawRank.get(x.id) - (i + 1) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
  fill("rank-lede").textContent =
    `Blue dots are the ratings and bars are the ranges they likely fall in; hollow circles are the raw numbers. ` +
    `A rating sits between the raw number and the prior, closer to the raw number the more dropbacks there are.` +
    (moved && Math.abs(moved.d) >= 3 && state.sort === "mean" ? ` The biggest move from raw rank: ${moved.x.name}, ${rawRank.get(moved.x.id)} raw, ${rows.indexOf(moved.x) + 1} here.` : "");
  fillQbPick();
}

// ------------------------------------------------------------------ one quarterback

function fillQbPick() {
  const rows = listFor(state.season, true).slice().sort((a, b) => a.name.localeCompare(b.name));
  if (!rows.some((x) => x.id === state.qb)) state.qb = listFor(state.season)[0]?.id ?? rows[0]?.id;
  $("#qb-pick").innerHTML = rows.map((x) => `<option value="${x.id}"${x.id === state.qb ? " selected" : ""}>${esc(x.name)} (${x.team})</option>`).join("");
}

function career(id) {
  const out = [];
  for (const [s, rows] of Object.entries(D.seasons)) {
    const x = rows.find((q) => q.id === id);
    if (x && (x.n >= D.minList || +s === D.season)) out.push({ season: +s, ...x });
  }
  return out;
}

function axes(svg, m, W, H, x0, x1, y0, y1, xTicks, fmtX, yStep = 0.1) {
  const x = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  for (let t = Math.ceil(y0 / yStep) * yStep; t <= y1 + 1e-9; t += yStep) {
    const v = Math.round(t * 100) / 100;
    el("line", { class: Math.abs(v) < 1e-9 ? "zero" : "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = Math.abs(v) < 1e-9 ? "avg" : epa(v, 1);
  }
  for (const t of xTicks) el("text", { x: x(t), y: H - m.b + 18, "text-anchor": "middle" }, svg).textContent = fmtX(t);
  return { x, y };
}

function renderQb() {
  const id = state.qb;
  const now = (D.seasons[state.season] || []).find((q) => q.id === id);
  if (!now) return;
  fill("qb-title").textContent = `${now.name}, ${now.team}`;
  // weekly
  const wk = +state.season === D.season ? D.weekly[id] : null;
  const box = $("#weekly");
  fill("week-title").textContent = `Week by week, ${D.season}`;
  if (!wk || wk.length < 2) {
    box.replaceChildren();
    fill("week-note").textContent = +state.season === D.season ? "Not enough games yet this season." : `Week-by-week ratings are kept for the current season only; pick ${D.season} above to see them.`;
  } else {
    fill("week-note").textContent = `His prior going into the season was ${epa(now.prior)}. Early on the rating stays near it; each week of games moves it toward his own numbers.`;
    const W = 520, H = 300, m = { l: 52, r: 16, t: 14, b: 34 };
    const vals = wk.flatMap(([, , raw, mean, sd]) => [raw, mean - Z80 * sd, mean + Z80 * sd]);
    const y0 = Math.min(-0.2, Math.floor(Math.min(...vals) * 10) / 10), y1 = Math.max(0.2, Math.ceil(Math.max(...vals) * 10) / 10);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
    const w0 = wk[0][0], w1 = wk.at(-1)[0];
    const { x, y } = axes(svg, m, W, H, w0, w1, y0, y1, wk.map((r) => r[0]).filter((w) => w % 2 === 0 || wk.length < 8), (w) => `Wk ${w}`, y1 - y0 > 0.8 ? 0.2 : 0.1);
    const band = wk.map(([w, , , mean, sd]) => [x(w), y(mean + Z80 * sd)]).concat(wk.slice().reverse().map(([w, , , mean, sd]) => [x(w), y(mean - Z80 * sd)]));
    el("polygon", { points: band.map((p) => p.join(",")).join(" "), fill: "#bcd6f5", opacity: 0.8 }, svg);
    el("polyline", { points: wk.map(([w, , raw]) => `${x(w)},${y(raw)}`).join(" "), fill: "none", stroke: "var(--ink-2)", "stroke-width": 1.5, "stroke-dasharray": "4 4" }, svg);
    el("polyline", { points: wk.map(([w, , , mean]) => `${x(w)},${y(mean)}`).join(" "), fill: "none", stroke: "var(--sim)", "stroke-width": 2.5 }, svg);
    wk.forEach(([w, n, raw, mean, sd]) => {
      el("circle", { cx: x(w), cy: y(raw), r: 4, fill: "var(--panel)", stroke: "var(--ink-2)", "stroke-width": 2 }, svg);
      el("circle", { cx: x(w), cy: y(mean), r: 4, fill: "var(--sim)", stroke: "var(--panel)", "stroke-width": 1.5 }, svg);
      const hit = el("rect", { x: x(w) - 14, y: m.t, width: 28, height: H - m.t - m.b, fill: "transparent" }, svg);
      hit.addEventListener("pointermove", (e) => showTip(e, `<b>Through week ${w}</b><br>${int(n)} dropbacks<br>Rating ${epa(mean)} (${epa(mean - Z80 * sd)} to ${epa(mean + Z80 * sd)})<br>Raw ${epa(raw)}`));
      hit.addEventListener("pointerleave", hideTip);
    });
    box.replaceChildren(svg);
    readableText(svg, box, W);
    const last = wk.at(-1);
    box.setAttribute("aria-label", `${now.name}'s rating through week ${last[0]} is ${epa(last[3])}, against a raw ${epa(last[2])}.`);
  }
  // career
  const c = career(id);
  const cb = $("#career");
  const W = 520, H = 300, m = { l: 52, r: 16, t: 14, b: 34 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  const vals = c.flatMap((r) => [r.raw, r.mean - Z80 * r.sd, r.mean + Z80 * r.sd]);
  const y0 = Math.min(-0.2, Math.floor(Math.min(...vals) * 10) / 10), y1 = Math.max(0.2, Math.ceil(Math.max(...vals) * 10) / 10);
  const s0 = c[0].season - 0.5, s1 = c.at(-1).season + 0.5;
  const span = s1 - s0;
  const step = span > 14 ? 4 : span > 7 ? 2 : 1;
  const { x, y } = axes(svg, m, W, H, s0, s1, y0, y1, c.map((r) => r.season).filter((s) => (s - c[0].season) % step === 0), (s) => String(s), y1 - y0 > 0.8 ? 0.2 : 0.1);
  c.forEach((r) => {
    el("line", { x1: x(r.season), x2: x(r.season), y1: y(r.mean - Z80 * r.sd), y2: y(r.mean + Z80 * r.sd), stroke: "#bcd6f5", "stroke-width": 8, "stroke-linecap": "round" }, svg);
    el("circle", { cx: x(r.season), cy: y(r.raw), r: 4, fill: "var(--panel)", stroke: "var(--ink-2)", "stroke-width": 2 }, svg);
    el("circle", { cx: x(r.season), cy: y(r.mean), r: 5, fill: "var(--sim)", stroke: "var(--panel)", "stroke-width": 1.5 }, svg);
    const hit = el("rect", { x: x(r.season) - 12, y: m.t, width: 24, height: H - m.t - m.b, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) => showTip(e, `<b>${r.season}, ${r.team}</b><br>${int(r.n)} dropbacks<br>Rating ${epa(r.mean)} (${epa(r.mean - Z80 * r.sd)} to ${epa(r.mean + Z80 * r.sd)})<br>Raw ${epa(r.raw)}`));
    hit.addEventListener("pointerleave", hideTip);
  });
  cb.replaceChildren(svg);
  readableText(svg, cb, W);
  const bestS = c.reduce((a, b) => (b.mean > a.mean ? b : a));
  cb.setAttribute("aria-label", `${now.name}: ${c.length} seasons listed, best rating ${epa(bestS.mean)} in ${bestS.season}.`);
}

// ------------------------------------------------------------------ compare

function setupCompare() {
  const rows = listFor(String(D.season));
  const opts = rows.map((x) => `<option value="${x.id}">${esc(x.name)} (${x.team})</option>`).join("");
  $("#cmp-a").innerHTML = opts;
  $("#cmp-b").innerHTML = opts;
  $("#cmp-a").value = rows[0].id;
  $("#cmp-b").value = rows[1].id;
  const draw = () => {
    const a = rows.find((x) => x.id === $("#cmp-a").value), b = rows.find((x) => x.id === $("#cmp-b").value);
    if (a.id === b.id) {
      fill("cmp-verdict").textContent = "Pick two different quarterbacks.";
      fill("cmp-note").textContent = "";
      return;
    }
    const p = phi((a.mean - b.mean) / Math.sqrt(a.sd ** 2 + b.sd ** 2));
    const [hi, lo, ph] = p >= 0.5 ? [a, b, p] : [b, a, 1 - p];
    fill("cmp-verdict").innerHTML = `${pct(ph)} chance ${esc(hi.name)} has been the better quarterback this season<small>${ph < 0.65 ? "Close to a coin flip on this evidence." : ph < 0.85 ? "A lean, not a certainty." : "A clear gap."}</small>`;
    fill("cmp-note").textContent =
      `Ratings ${epa(hi.mean)} and ${epa(lo.mean)} EPA per dropback, a gap of about ${Math.abs(ptsPerGame(hi.mean - lo.mean)).toFixed(1)} points a game at ${D.dropbacksPerGame} dropbacks. ` +
      `This treats the two ratings as independent; it compares this season's play, not careers.`;
  };
  $("#cmp-a").addEventListener("change", draw);
  $("#cmp-b").addEventListener("change", draw);
  draw();
}

// ------------------------------------------------------------------ sample size

function renderSamples() {
  const P = D.params, s2 = D.sigma2;
  // A long-time starter's prior variance: run the season-to-season update to its steady state at 550 dropbacks.
  let post = P.new_sd ** 2, prior = post;
  for (let i = 0; i < 30; i++) {
    prior = P.rho ** 2 * post + P.omega ** 2;
    post = 1 / (550 / s2 + 1 / prior);
  }
  const weight = (n, pv) => n / (n + s2 / pv);
  const series = [["var(--sim)", P.new_sd ** 2, "Newcomer"], ["var(--ink)", prior, "Starter"]];
  const narrow = $("#weight").clientWidth < 420;
  const W = 520, H = narrow ? 320 : 280, m = { l: narrow ? 62 : 48, r: 16, t: 14, b: narrow ? 64 : 40 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  const x = (n) => m.l + (n / 600) * (W - m.l - m.r), y = (v) => H - m.b - v * (H - m.t - m.b);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    el("line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = pct(v);
  }
  for (const n of narrow ? [0, 200, 400, 600] : [0, 100, 200, 300, 400, 500, 600]) el("text", { x: x(n), y: H - m.b + (narrow ? 26 : 18), "text-anchor": "middle" }, svg).textContent = n;
  el("text", { class: "axis-title", x: (m.l + W - m.r) / 2, y: H - 4, "text-anchor": "middle" }, svg).textContent = "Dropbacks this season";
  for (const [color, pv] of series) {
    const pts = [];
    for (let n = 0; n <= 600; n += 10) pts.push(`${x(n)},${y(weight(n, pv))}`);
    el("polyline", { points: pts.join(" "), fill: "none", stroke: color, "stroke-width": 2.5 }, svg);
  }
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const n = Math.max(0, Math.min(600, Math.round((((e.clientX - r.left) / r.width) * W - m.l) / (W - m.l - m.r) * 600 / 10) * 10));
    showTip(e, `<b>${n} dropbacks</b><br>Newcomer: ${pct(weight(n, P.new_sd ** 2))} his own numbers<br>Starter: ${pct(weight(n, prior))}`);
  });
  hit.addEventListener("pointerleave", hideTip);
  const box = $("#weight");
  box.replaceChildren(svg);
  readableText(svg, box, W);
  const half = (pv) => Math.round(s2 / pv);
  box.setAttribute("aria-label", `A newcomer's own numbers make up half his rating after ${half(P.new_sd ** 2)} dropbacks; a starter's after ${half(prior)}.`);
  fill("samp-lede").textContent =
    `A newcomer's own numbers count for half his rating after about ${half(P.new_sd ** 2)} dropbacks, roughly ${Math.round(half(P.new_sd ** 2) / D.dropbacksPerGame)} games. ` +
    `A starter with years of history needs about ${half(prior)}, ${(half(prior) / D.dropbacksPerGame).toFixed(0)} games, because his past already says a lot.`;
  // buckets
  const B = D.test.bySample;
  const names = [["model", "This model"], ["shrink", "Plain shrinkage"], ["passer", "Passer rating"], ["league", "Everyone average"], ["raw", "Raw EPA"]];
  fill("buckets").innerHTML =
    `<table class="data"><thead><tr><th>Method</th>${B.map((b) => `<th>${b.lo}–${b.hi - 1}<br><small>${b.n} QBs</small></th>`).join("")}</tr></thead><tbody>` +
    names.map(([k, label]) => `<tr><td>${label}</td>${B.map((b) => {
      const best = Math.min(...names.map(([kk]) => b[kk]));
      return `<td class="${b[k] === best ? "better" : ""}">${b[k].toFixed(3)}</td>`;
    }).join("")}</tr>`).join("") +
    `</tbody></table>`;
  fill("bucket-note").textContent = `Same test as the report card, split by how many dropbacks the first half had. Lower is better; the best in each column is bold.`;
}

function renderMethod() {
  const P = D.params;
  fill("lede").textContent =
    `A few hundred dropbacks is a small sample. These ratings adjust each quarterback's EPA per dropback for the defences he faced and pull it toward what his history says, by as much as the sample warrants. ` +
    `Tested on predicting the second half of ${D.test.seasons[1] - D.test.seasons[0] + 1} seasons, they beat raw numbers and passer rating, and tie a simpler shrinkage.`;
  fill("method-model").textContent =
    `Within a season, each dropback's EPA is the league average plus a home edge, a quarterback effect and the opposing defence's effect, plus noise. All of them are solved together as one ridge regression. ` +
    `Each quarterback's effect is pulled toward his prior, harder when the prior is surer; defence effects are pulled toward zero with a spread of ${P.def_sd}. ` +
    `Between seasons the rating carries over like a Kalman filter: ${Math.round(P.rho * 100)}% of the distance above the veteran average (${epa(P.vet_mean, 2)}) is kept, and the uncertainty grows by ${P.omega} each season. ` +
    `A quarterback with no history starts at ${epa(P.new_mean, 2)} with a spread of ${P.new_sd}. The 80% ranges come from the remaining uncertainty.`;
  const T = D.test;
  fill("method-test").textContent =
    `For every quarterback with ${20}+ dropbacks in the first half of a regular season and ${50}+ in the second, each method predicts his second-half EPA per dropback from the first half. ` +
    `Settings were picked on ${D.train[0]} to ${D.train[1]}; the scores are for ${T.seasons[0]} to ${T.seasons[1]} (${D.season} only through week ${D.latestWeek}). ` +
    `A second-half average is itself noisy, so the play-to-play part of every method's error is subtracted, leaving the "typical miss". ` +
    `The passer rating method maps first-half rating to EPA with a straight line fitted on the training seasons.`;
  fill("min-list").textContent = D.minList;
  fill("footer").textContent = `Through week ${D.latestWeek} of the ${D.season} season, built ${D.generated} from nflverse play-by-play.`;
}

async function main() {
  try {
    const r = await fetch("data/qb.json");
    if (!r.ok) throw new Error(`data/qb.json: HTTP ${r.status}`);
    D = await r.json();
    state.season = String(D.season);
    $("#season").innerHTML = Object.keys(D.seasons).reverse().map((s) => `<option>${s}</option>`).join("");
    $("#season").value = state.season;
    renderScorecard();
    renderRankings();
    renderQb();
    setupCompare();
    renderSamples();
    renderMethod();
    $("#season").addEventListener("change", (e) => {
      state.season = e.target.value;
      renderRankings();
      renderQb();
    });
    document.querySelectorAll('input[name="sort"]').forEach((i) => i.addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderRankings();
    }));
    $("#backups").addEventListener("change", (e) => {
      state.backups = e.target.checked;
      renderRankings();
    });
    $("#qb-pick").addEventListener("change", (e) => {
      state.qb = e.target.value;
      renderRankings();
      renderQb();
    });
  } catch (err) {
    fill("scope").textContent = `The data didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
