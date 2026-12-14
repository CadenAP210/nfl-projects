// Reads situations + params from a JSON file and prints the engine's features and probabilities.
import fs from "node:fs";
import { situationFeatures, passCallProb, passOutcomeProbs, fourthDownProbs } from "../web/engine.js";
const { rows, params } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const out = rows.map((r) => ({
  features: situationFeatures(r.state),
  call: passCallProb(params, r.state, r.off, r.def),
  pass: passOutcomeProbs(params, r.state, r.off, r.def),
  fourth: fourthDownProbs(params, r.state),
}));
process.stdout.write(JSON.stringify(out));
