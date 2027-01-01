import { readFile, readdir } from "node:fs/promises";
import { compareRuns } from "../dist/metrics.js";

const directory = new URL("./results/", import.meta.url);
const files = (await readdir(directory)).filter(name => name.endsWith(".runs.json")).sort();
const cohorts = await Promise.all(files.map(async file => {
  const runs = JSON.parse(await readFile(new URL(file, directory), "utf8"));
  return { file, runs: runs.length, comparisons: compareRuns(runs).comparisons };
}));
const comparisons = cohorts.flatMap(({ file, comparisons }) => comparisons.map(comparison => ({ file, ...comparison })));
const rows = new Map();
const wins = [];
for (const comparison of comparisons) {
  const { file, task, baseline, pairs, verifiedPairs, model, tokenizer, protocol, mode } = comparison;
  const key = JSON.stringify([task, baseline]);
  const row = rows.get(key) ?? { task, baseline, comparisons: 0, eligible: 0, wins: 0 };
  rows.set(key, row);
  row.comparisons++;
  if (!verifiedPairs || pairs.some(pair => !pair.candidate?.usageComplete || !pair.baseline?.usageComplete)) continue;
  row.eligible++;

  const outcomes = {};
  for (const stack of ["candidate", "baseline"]) {
    const attempts = pairs.map(pair => pair[stack]);
    const passed = attempts.filter(attempt => attempt.verified).length;
    outcomes[stack] = {
      passed,
      tokensPerPass: attempts.reduce((sum, attempt) => sum + attempt.observedTokens, 0) / passed,
      msPerPass: attempts.reduce((sum, attempt) => sum + attempt.elapsedMs, 0) / passed,
      peakInput: Math.max(...attempts.map(attempt => attempt.peakInputTokens)),
      defects: attempts.reduce((sum, attempt) => sum + attempt.defects, 0),
      regressions: attempts.reduce((sum, attempt) => sum + attempt.regressions, 0),
    };
  }
  const { candidate, baseline: control } = outcomes;
  if (candidate.tokensPerPass < control.tokensPerPass && candidate.msPerPass < control.msPerPass &&
      candidate.peakInput < control.peakInput && candidate.passed >= control.passed &&
      candidate.defects <= control.defects && candidate.regressions <= control.regressions) {
    row.wins++;
    wins.push({ file, task, baseline, model, tokenizer, protocol, mode, attempts: pairs.length, verifiedPairs, ...outcomes });
  }
}
console.log(JSON.stringify({
  eligible: "Require complete token data on both stacks for every paired seed and at least one shared automated pass.",
  win: "Count all attempts. Require lower total tokens and elapsed time per pass, a lower peak input, at least as many passes, and no additional reported defects or regressions.",
  archive: { files: files.length, runs: cohorts.reduce((total, cohort) => total + cohort.runs, 0), comparisons: comparisons.length },
  byTaskAndBaseline: [...rows.values()],
  wins,
}, null, 2));
