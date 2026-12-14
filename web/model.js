// The expected points and win probability networks, evaluated in the browser (and in Node for tests).
// Inputs mirror epwp/features.py exactly; see that file for what each state field means.

export function epFeatures(s) {
  const yl = s.yardline_100 / 100;
  const ht = Math.min(Math.max(s.half_seconds, 0), 1800) / 1800;
  const togo = Math.min(Math.max(s.ydstogo, 1), 30);
  const d = s.down;
  return [
    yl, ht, +(d === 1), +(d === 2), +(d === 3), +(d === 4), togo / 10, Math.log(togo), +(s.ydstogo >= s.yardline_100),
    Math.min(Math.max(s.pos_to, 0), 3) / 3, Math.min(Math.max(s.def_to, 0), 3) / 3, s.home, ht * yl,
  ];
}

export function wpFeatures(s, ep) {
  const ot = s.qtr >= 5 ? 1 : 0;
  const gameT = ot ? 0 : Math.min(Math.max(s.game_seconds, 0), 3600) / 3600;
  const decay = Math.exp(-4 * (1 - gameT));
  const sd = s.score_diff / 14;
  const togo = Math.min(Math.max(s.ydstogo, 1), 30);
  const d = s.down;
  return [
    ep / 7, sd, gameT, Math.min(Math.max(s.half_seconds, 0), 1800) / 1800, s.qtr >= 3 ? 1 : 0, ot,
    (s.spread / 14) * decay, Math.min(Math.max(sd / decay, -10), 10),
    Math.min(Math.max(s.score_diff / (7 * Math.sqrt(gameT + ot * 0.1 + 0.004)), -12), 12), +(d === 1), +(d === 2), +(d === 3), +(d === 4),
    togo / 10, s.yardline_100 / 100, Math.min(Math.max(s.pos_to, 0), 3) / 3, Math.min(Math.max(s.def_to, 0), 3) / 3,
    s.home, s.receive_2h, kneelMargin(s),
  ];
}

// Minutes the offence could still kneel off beyond what is left, if it leads in the 4th quarter.
export function kneelMargin(s) {
  if (!(s.qtr === 4 && s.score_diff > 0)) return -3;
  const downsLeft = 4 - Math.min(Math.max(s.down, 1), 4) + 1;
  const stops = Math.min(Math.min(Math.max(s.def_to, 0), 3), downsLeft);
  const burn = 40 * (downsLeft - stops) + 2 * stops;
  return Math.min(Math.max((burn - s.game_seconds) / 60, -3), 1);
}

function forward(layers, x) {
  let h = x;
  layers.forEach((L, li) => {
    const out = L.b.slice();
    for (let i = 0; i < h.length; i++) {
      const hi = h[i];
      if (hi === 0) continue;
      const row = L.W[i];
      for (let j = 0; j < out.length; j++) out[j] += hi * row[j];
    }
    h = li < layers.length - 1 ? out.map((v) => (v > 0 ? v : 0)) : out;
  });
  return h;
}

const softmax = (z) => {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
};

// Average of the ensemble's probabilities, like the Python side.
function predict(model, x) {
  const z = x.map((v, i) => (v - model.mean[i]) / model.scale[i]);
  const outs = model.nets.map((layers) => {
    const o = forward(layers, z);
    return model.output === "softmax" ? softmax(o) : [1 / (1 + Math.exp(-o[0]))];
  });
  return outs[0].map((_, j) => outs.reduce((a, o) => a + o[j], 0) / outs.length);
}

// Next-score probabilities (in model.classes order), expected points, and win probability for one state.
export function evaluate(model, s) {
  const probs = predict(model.ep, epFeatures(s));
  const ep = probs.reduce((a, p, i) => a + p * model.points[i], 0);
  const wp = predict(model.wp, wpFeatures(s, ep))[0];
  return { probs, ep, wp };
}
