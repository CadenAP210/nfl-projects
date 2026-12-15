// Runs matchups off the main thread so the page stays responsive.
import { applyScenario, buildModel, simulateMany } from "./engine.js";

let model = null;

self.onmessage = async (e) => {
  const { home, away, neutral, sims, seed, scenario } = e.data;
  try {
    if (!model) {
      const res = await fetch("data/params.json");
      if (!res.ok) throw new Error(`parameters failed to load (${res.status})`);
      model = buildModel(await res.json());
    }
    const changed = applyScenario(model, scenario || {});
    // With changes, the default lineup is simulated too, on the same random numbers, so the
    // difference between the two runs is the effect of the changes rather than noise.
    const runs = changed === model ? [changed] : [changed, model];
    const total = sims * runs.length;
    const chunk = 1000;
    const results = [];
    let done = 0;
    for (const m of runs) {
      const parts = [];
      for (let k = 0; k < sims; k += chunk) {
        const n = Math.min(chunk, sims - k);
        parts.push(simulateMany(m, home, away, n, { seed: seed + k, neutral }));
        done += n;
        self.postMessage({ progress: done / total });
      }
      results.push(merge(parts));
    }
    self.postMessage({ result: results[0], baseline: results[1] || null });
  } catch (err) {
    self.postMessage({ error: String(err.message || err) });
  }
};

// Combine chunked results: means and probabilities weight by games; player percentiles average
// across chunks, which is close enough at 1,000 games a chunk.
function merge(parts) {
  const N = parts.reduce((a, p) => a + p.n, 0);
  const w = (key) => parts.reduce((a, p) => a + p[key] * p.n, 0) / N;
  const out = { ...parts[0], n: N };
  for (const k of ["homeWin", "tie", "homeMean", "awayMean", "marginMean", "totalMean"]) out[k] = w(k);
  out.margins = { ...parts[0].margins, counts: parts[0].margins.counts.map((_, i) => parts.reduce((a, p) => a + p.margins.counts[i], 0)) };
  out.players = parts[0].players.map((pl, j) => {
    const merged = { ...pl };
    for (const [k, v] of Object.entries(pl)) {
      if (v && typeof v === "object" && "p50" in v) {
        merged[k] = {};
        for (const q of ["mean", "p10", "p50", "p90"]) merged[k][q] = parts.reduce((a, p) => a + p.players[j][k][q] * p.n, 0) / N;
      }
    }
    merged.anyTd = parts.reduce((a, p) => a + p.players[j].anyTd * p.n, 0) / N;
    return merged;
  });
  return out;
}
