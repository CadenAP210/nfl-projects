// Page logic for NFL draft pick value.
const $ = (sel, root = document) => root.querySelector(sel);
const fill = (name) => document.querySelector(`[data-fill="${name}"]`);
const SVG = "http://www.w3.org/2000/svg";
const pct = (p) => `${Math.round(p * 100)}%`;
const one = (x) => (x >= 10 ? Math.round(x).toString() : x.toFixed(1));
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

let D;
const curve = (p, c) => 100 * Math.exp(-c.a * Math.max(p - 1, 0) ** c.b);
const field = (p) => curve(p, D.field);
const market = (p, years = 0) => curve(p, D.market) * D.market.discount ** years;
const roundOf = (p) => Math.min(7, Math.ceil(p / 32));

// ------------------------------------------------------------------ intro

function renderIntro() {
  const F = D.field, M = D.market, R = D.realized;
  fill("scope").textContent = `On the field: ${D.players.toLocaleString("en-US")} players drafted ${D.fieldClasses[0]}–${D.fieldClasses[1]}. In trades: ${M.fit.trades} pick-for-pick trades, ${M.from}–${M.to}.`;
  fill("scorecard").innerHTML = [10, 32, 64, 100].map((p) =>
    `<tr><td>Pick ${p}<small>${["", "1st", "2nd", "3rd", "4th"][roundOf(p)]} round</small></td><td>${one(100 / field(p))}</td><td class="worse">${one(100 / market(p))}</td></tr>`).join("");
  fill("scorecard-note").textContent =
    `On the field means value delivered to the drafting team (Pro Football Reference's approximate value), averaged by slot. In trades means the curve that best balances what teams actually swapped.`;
  fill("lede").textContent =
    `In trades, the first pick costs ${one(100 / market(32))} late first-rounders. On the field it has been worth about ${one(100 / field(32))}. ` +
    `Teams pay far too much to move up. In ${R.trades} real draft-day trades, the side trading down came away with ${pct(R.realRatio - 1)} more value.`;
}

// ------------------------------------------------------------------ curves

function renderCurves() {
  const F = D.field, M = D.market;
  fill("curves-lede").textContent =
    `Both curves start at 100 for the first pick. The trade market's falls away far faster: it values pick 64 at ${one(market(64))}, while players taken there have delivered ${one(field(64))}% as much as first picks. ` +
    `Late picks are where the gap is widest: a mid-fifth-rounder (pick 144) is worth ${one(market(144))} in trades but has produced ${one(field(144))}, about 1/${Math.round(100 / field(144))} of a first pick.`;
  fill("curves-note").textContent =
    `Faint dots are the average at each slot, smoothed over five neighbouring picks. Shaded bands are 95% ranges from resampling whole draft classes (field) and whole trades (market). The market curve balances ${pct(M.fit.within10)} of real trades to within 10%, and ${pct(M.fit.within25)} to within 25%.`;
  const box = $("#curve-chart");
  const narrow = box.clientWidth < 520;
  const W = 1000, H = narrow ? 1050 : 420, m = { l: narrow ? 80 : 46, r: 16, t: 16, b: narrow ? 60 : 36 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}` });
  const x = (p) => m.l + ((p - 1) / 255) * (W - m.l - m.r);
  const y = (v) => H - m.b - (Math.min(Math.max(v, 0), 110) / 110) * (H - m.t - m.b);
  for (const v of [0, 25, 50, 75, 100]) {
    el("line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, svg);
    el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }, svg).textContent = v;
  }
  for (let rd = 1; rd <= 8; rd++) {
    const p = (rd - 1) * 32 + 1;
    if (rd > 1) el("line", { class: "guide", x1: x(p - 0.5), x2: x(p - 0.5), y1: m.t, y2: H - m.b }, svg);
    if (rd <= 7 && (!narrow || rd % 2 === 1)) el("text", { x: x(p + 15.5), y: H - m.b + (narrow ? 34 : 22), "text-anchor": "middle" }, svg).textContent = narrow ? `Rd ${rd}` : `Round ${rd}`;
  }
  const P = Array.from({ length: 256 }, (_, i) => i + 1);
  const area = (lo, hi) => `M${P.map((p, i) => `${x(p)},${y(hi[i])}`).join("L")}L${P.slice().reverse().map((p) => `${x(p)},${y(lo[p - 1])}`).join("L")}Z`;
  el("path", { class: "band-sim", d: area(F.lo, F.hi) }, svg);
  el("path", { class: "band-vegas", d: area(M.lo, M.hi) }, svg);
  F.raw.forEach((v, i) => v != null && el("circle", { class: "rawdot", cx: x(i + 1), cy: y(v), r: narrow ? 4 : 2.2 }, svg));
  el("polyline", { class: "line-sim", points: P.map((p) => `${x(p)},${y(field(p))}`).join(" ") }, svg);
  el("polyline", { class: "line-vegas", points: P.map((p) => `${x(p)},${y(market(p))}`).join(" ") }, svg);
  if (!narrow) {
    el("text", { class: "lbl sim", x: x(110), y: y(field(110)) - 14 }, svg).textContent = "On the field";
    el("text", { class: "lbl vegas", x: x(70), y: y(market(70)) + 26 }, svg).textContent = "In trades";
  }
  const cross = el("line", { class: "guide", y1: m.t, y2: H - m.b, visibility: "hidden" }, svg);
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", (e) => {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    const p = Math.max(1, Math.min(256, Math.round(1 + ((q.x - m.l) / (W - m.l - m.r)) * 255)));
    cross.setAttribute("x1", x(p)); cross.setAttribute("x2", x(p)); cross.setAttribute("visibility", "visible");
    showTip(e, `<b>Pick ${p}</b> (round ${roundOf(p)})<br>On the field: ${one(field(p))}, 95% range ${one(F.lo[p - 1])}–${one(F.hi[p - 1])}<br>In trades: ${one(market(p))}`);
  });
  hit.addEventListener("pointerleave", () => { hideTip(); cross.setAttribute("visibility", "hidden"); });
  box.replaceChildren(svg);
  readableText(svg, box, W);
  box.setAttribute("aria-label", `Pick value curves with pick 1 at 100. On the field: pick 32 ${one(field(32))}, pick 64 ${one(field(64))}, pick 128 ${one(field(128))}. In trades: ${one(market(32))}, ${one(market(64))}, ${one(market(128))}.`);
  fill("curve-table").innerHTML =
    `<table class="data"><thead><tr><th scope="col">Pick</th><th scope="col">On the field</th><th scope="col">95% range</th><th scope="col">In trades</th><th scope="col">Trade value ÷ field value</th></tr></thead><tbody>` +
    D.marks.map((k) => `<tr><td>${k.pick}</td><td>${one(k.field)}</td><td class="muted">${one(F.lo[k.pick - 1])}–${one(F.hi[k.pick - 1])}</td><td>${one(k.market)}</td><td class="muted">${(k.market / k.field).toFixed(2)}</td></tr>`).join("") +
    `</tbody></table>`;
}

// ------------------------------------------------------------------ calculator

const sides = [[], []];
function presets() {
  const ex = D.examples;
  const real = (t, label) => ({ label, a: t.upPicks.map((p) => [p.pick, 0]), b: t.downPicks.map((p) => [p.pick, 0]) });
  return [
    { label: "Move up from 10 to 5", a: [[5, 0]], b: [[10, 0], [58, 0]] },
    { label: "Next year's first for a second now", a: [[40, 0]], b: [[20, 1]] },
    real(ex.bestDown[0], `${ex.bestDown[0].down} trades down, ${ex.bestDown[0].season}`),
    real(ex.bestUp[2], `${ex.bestUp[2].up} trades up, ${ex.bestUp[2].season}`),
  ];
}

function setupCalc() {
  const P = presets();
  $("#presets").innerHTML = P.map((p, i) => `<button type="button" class="chip" data-preset="${i}">${esc(p.label)}</button>`).join(" ");
  $("#presets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-preset]");
    if (!b) return;
    const p = P[+b.dataset.preset];
    sides[0] = p.a.map((x) => [...x]);
    sides[1] = p.b.map((x) => [...x]);
    drawSides();
  });
  document.querySelectorAll(".side").forEach((s) => {
    const i = +s.dataset.side;
    $(".add", s).addEventListener("click", () => {
      if (sides[i].length >= 6) return;
      const last = sides[i][sides[i].length - 1];
      sides[i].push([Math.min(257, (last ? last[0] : 32) + 32), 0]);
      drawSides();
      $(".pick-list li:last-child input", s)?.focus();
    });
  });
  sides[0] = P[0].a.map((x) => [...x]);
  sides[1] = P[0].b.map((x) => [...x]);
  drawSides();
}

function drawSides() {
  document.querySelectorAll(".side").forEach((s) => {
    const i = +s.dataset.side;
    const list = $(".pick-list", s);
    list.innerHTML = sides[i].map(([p, y], j) =>
      `<li data-j="${j}"><input type="number" min="1" max="257" step="1" value="${p}" aria-label="Pick number"><select aria-label="Which draft"><option value="0"${y === 0 ? " selected" : ""}>This year</option><option value="1"${y === 1 ? " selected" : ""}>Next year</option><option value="2"${y === 2 ? " selected" : ""}>In two years</option></select>` +
      `<button type="button" class="rm" aria-label="Remove pick ${p}">Remove</button><span class="pv"></span></li>`).join("");
    $(".add", s).disabled = sides[i].length >= 6;
    list.querySelectorAll("li").forEach((li) => {
      const j = +li.dataset.j;
      $("input", li).addEventListener("input", (e) => {
        const v = Math.round(+e.target.value);
        const ok = v >= 1 && v <= 257;
        e.target.setAttribute("aria-invalid", ok ? "false" : "true");
        if (ok) { sides[i][j][0] = v; renderTrade(); }
      });
      $("select", li).addEventListener("change", (e) => { sides[i][j][1] = +e.target.value; renderTrade(); });
      $(".rm", li).addEventListener("click", () => { sides[i].splice(j, 1); drawSides(); });
    });
  });
  renderTrade();
}

function renderTrade() {
  const tot = (i, f) => sides[i].reduce((a, [p, y]) => a + f(p, y), 0);
  const mA = tot(0, market), mB = tot(1, market), fA = tot(0, (p) => field(p)), fB = tot(1, (p) => field(p));
  document.querySelectorAll(".side").forEach((s) => {
    const i = +s.dataset.side;
    $(".pick-list", s).querySelectorAll("li").forEach((li, j) => {
      const [p, y] = sides[i][j];
      $(".pv", li).textContent = `Round ${roundOf(p)}${y ? `, ${y === 1 ? "next year" : "in two years"}` : ""}: ${one(market(p, y))} in trades, ${one(field(p))} on the field`;
    });
  });
  const verdict = (a, b, kind) => {
    if (!a && !b) return ["Add picks to both sides", ""];
    if (!a || !b) return [`Team ${a ? "B" : "A"} gets nothing`, ""];
    const r = a / b;
    if (Math.abs(Math.log(r)) < Math.log(1.1)) return ["About even", `${one(a)} against ${one(b)}${kind === "market" ? ", which is how most real trades land." : "."}`];
    const win = r > 1 ? "A" : "B";
    return [`Team ${win} gets ${pct(Math.max(r, 1 / r) - 1)} more`, `${one(a)} against ${one(b)}.`];
  };
  const [mv, mn] = verdict(mA, mB, "market"), [fv, fn] = verdict(fA, fB, "field");
  fill("vd-market").textContent = mv;
  fill("vd-market-note").textContent = mn;
  fill("vd-field").textContent = fv;
  fill("vd-field-note").textContent = fn + (sides.flat().some(([, y]) => y > 0) ? " Field value doesn't discount future picks for the wait." : "");
  const setBal = (k, a, b) => {
    const s = a + b || 1;
    $(`[data-bal="${k}-a"]`).style.flexBasis = `${(a / s) * 100}%`;
    $(`[data-bal="${k}-b"]`).style.flexBasis = `${(b / s) * 100}%`;
  };
  setBal("market", mA, mB);
  setBal("field", fA, fB);
}

// ------------------------------------------------------------------ real trades

function renderProof() {
  const R = D.realized;
  fill("proof-lede").textContent =
    `In ${R.trades} pick-for-pick trades made on draft day in ${D.fieldClasses[0]}–${D.fieldClasses[1]}, the team trading down got players worth ${one(R.downAv)} on average to the team trading up's ${one(R.upAv)}. ` +
    `That gap is ${one(R.meanDiff)} points of approximate value per trade (95% range ${one(R.lo)} to ${one(R.hi)}). The market curve rated these trades as even (${R.expMarketRatio.toFixed(2)}); the field curve expected the down side to get ${R.expFieldRatio.toFixed(2)}× as much, and it got ${R.realRatio.toFixed(2)}×.`;
  const card = (t) => {
    const side = (team, picks, av) => `<span class="tx-side"><b>${team}</b> got ${picks.map((p) => `${p.pick} (${esc(p.name || "no player")})`).join(", ")}: ${av} AV</span>`;
    return `<div class="trade-ex"><span class="tx-head">${t.season}: ${t.down} traded down with ${t.up}</span>${side(t.up, t.upPicks, t.upAv)}${side(t.down, t.downPicks, t.downAv)}</div>`;
  };
  fill("ex-down").innerHTML = D.examples.bestDown.map(card).join("");
  fill("ex-up").innerHTML = D.examples.bestUp.map(card).join("");
  fill("proof-note").textContent =
    `Single trades are mostly luck: the side trading down did better in ${pct(R.downWon)} of them, worse in ${pct(1 - R.downWon - R.tie)}. The edge only shows across many trades, which is why it can persist.`;
}

function renderRounds() {
  const R = D.rounds;
  fill("rounds-lede").textContent =
    `Players drafted ${D.fieldClasses[0]}–${D.fieldClasses[1]}. Even first-rounders miss often, and good players keep turning up late; that spread is why the field curve falls slowly.`;
  fill("rounds-table").innerHTML =
    `<table class="data"><thead><tr><th scope="col">Round</th><th scope="col">Players</th><th scope="col">Started 4+ seasons</th><th scope="col">Made a Pro Bowl</th><th scope="col">First-team All-Pro</th><th scope="col">Never played</th><th scope="col">Average value to drafting team</th></tr></thead><tbody>` +
    R.map((x) => `<tr><td>${x.round}</td><td class="muted">${x.picks}</td><td>${pct(x.starter)}</td><td>${pct(x.probowl)}</td><td>${pct(x.allpro)}</td><td>${pct(x.neverPlayed)}</td><td>${x.drAv.toFixed(1)}</td></tr>`).join("") +
    `</tbody></table>`;
}

function renderMethod() {
  const F = D.field, M = D.market, H = D.halves;
  fill("method-field").textContent =
    `Each player's approximate value for the team that drafted him (a Pro Football Reference measure that adds up a player's seasons) is averaged by slot for classes ${D.fieldClasses[0]}–${D.fieldClasses[1]}, whose careers are mostly played out. Players who never played count as zero. ` +
    `A smooth curve, value = exp(−a × (pick − 1)^b), is fitted to them, and the first pick (worth ${F.pick1Av} on average) is set to 100. Using whole-career value instead gives a similar curve.`;
  fill("method-market").textContent =
    `The same shape is fitted to ${M.fit.trades} trades made only of picks, choosing the curve that makes each trade's two sides as close to equal as possible. Picks in a later draft count a fixed fraction per year of wait, fitted too: next year's pick is worth ${pct(M.discount)} (95% range ${pct(M.discountLo)}–${pct(M.discountHi)}) of the same slot now, roughly a round lower. ` +
    `The market hasn't moved toward the field curve: in ${H[0].from}–${H[0].to} trades valued pick 32 at ${H[0].p32}, and in ${H[1].from}–${H[1].to} at ${H[1].p32}.`;
  fill("method-real").textContent =
    `Draft-day trades made only of that day's picks are scored with what the drafted players actually did for their teams. The team trading up is the one that received the earliest pick. Players later traded away stop counting for the team that drafted them, the same for both sides.`;
  fill("footer").textContent = `Built ${D.generated} from nflverse data.`;
}

async function main() {
  try {
    const r = await fetch("data/draft.json");
    if (!r.ok) throw new Error(`data/draft.json: HTTP ${r.status}`);
    D = await r.json();
    renderIntro();
    renderCurves();
    setupCalc();
    renderProof();
    renderRounds();
    renderMethod();
  } catch (err) {
    fill("scope").textContent = `The data didn't load (${err.message}). Run scripts/build.py, then serve the web folder.`;
    console.error(err);
  }
}
main();
