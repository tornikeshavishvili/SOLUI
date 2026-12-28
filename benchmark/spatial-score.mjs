export function compareStatic(runs, task, candidate, baseline = "svg") {
  const reference = new Map(runs.filter(run => run.task === task && run.representation === baseline)
    .map(run => [run.seed, run]));
  const pairs = runs.filter(run => run.task === task && run.representation === candidate).map(run => {
    const other = reference.get(run.seed);
    if (!other || JSON.stringify(other.expected) !== JSON.stringify(run.expected)) {
      throw new Error("Unmatched spatial questions for " + run.seed);
    }
    return [run.correct.filter(Boolean).length, other.correct.filter(Boolean).length, run.expected.length];
  });
  const questions = pairs.reduce((sum, pair) => sum + pair[2], 0);
  const observed = pairs.reduce((sum, pair) => sum + pair[0], 0);
  const baselineCorrect = pairs.reduce((sum, pair) => sum + pair[1], 0);
  let sample = 1;
  const draws = Array.from({ length: 10000 }, () => {
    let difference = 0;
    let denominator = 0;
    for (let draw = 0; draw < pairs.length; draw++) {
      sample = (Math.imul(1664525, sample) + 1013904223) >>> 0;
      const [soluiCorrect, svgCorrect, count] = pairs[Math.floor(sample * pairs.length / 2 ** 32)];
      difference += soluiCorrect - .95 * svgCorrect;
      denominator += count;
    }
    return difference / denominator;
  }).sort((a, b) => a - b);
  const lower95 = draws[Math.floor(draws.length * .025)];
  return { task, candidate, baseline, seeds: pairs.length, questions, observed,
    ...(baseline === "svg" ? { svg: baselineCorrect } : { baselineCorrect }), lower95,
    passed: questions >= 30 && baselineCorrect > 0 && observed >= baselineCorrect && lower95 >= 0 };
}
