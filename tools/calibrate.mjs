// Pace calibration: scale the play clock so simulated scrimmage plays per team-game match the
// league's real number over the fitting window (params.meta.target). Everything else is fitted
// directly from play-by-play; this is the one quantity set by matching simulation to data.
import { buildModel, simulateGame } from "../web/engine.js";

export function leagueAverages(P, games = 600, seed = 99) {
  const model = buildModel(P);
  const teams = P.teams;
  const keys = ["dropbacks", "runs", "passYds", "rushYds", "td", "fga", "punts", "turnovers", "sacks", "firstDowns", "thirdAtt", "thirdConv", "fourthAtt", "fourthConv", "rzTrips", "rzTd", "fg"];
  const tot = Object.fromEntries(keys.map((k) => [k, 0]));
  let pts = 0;
  for (let i = 0; i < games; i++) {
    const h = teams[i % teams.length];
    const a = teams[(i * 7 + 3 + Math.floor(i / teams.length)) % teams.length];
    if (h === a) continue;
    const g = simulateGame(model, h, a, { seed: seed + i, stats: true });
    pts += g.home + g.away;
    for (const t of [h, a]) {
      const s = g.stats.get("team:" + t) || {};
      for (const k of keys) tot[k] += s[k] || 0;
    }
  }
  const out = { pointsPerGame: pts / games };
  for (const k of keys) out[k] = tot[k] / games / 2;
  out.scrimmage = out.dropbacks + out.runs;
  return out;
}

export function calibratePace(P, iterations = 3) {
  const target = P.meta.target.scrimmagePerTeamGame;
  P.clock.pace = P.clock.pace || 1;
  for (let i = 0; i < iterations; i++) {
    const avg = leagueAverages(P, 500, 1000 + i);
    P.clock.pace = +(P.clock.pace * (avg.scrimmage / target)).toFixed(4);
  }
  return P;
}
