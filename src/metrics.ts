type Call = { input: number; output: number; cachedInput: number; workInput: number | null };
type Run = {
  id: string;
  task: string;
  stack: string;
  model: string;
  tokenizer: string;
  protocol: string;
  mode: "text" | "multimodal";
  verified: boolean;
  elapsedMs: number;
  repairIterations: number;
  defects: number;
  regressions: number;
  calls: Call[];
  usageComplete: boolean;
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a record");
  return value as Record<string, unknown>;
}

function count(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Invalid count " + name);
  return value;
}

function readCall(entry: unknown): Call {
  const call = object(entry);
  const input = count(call.input, "input");
  const output = count(call.output, "output");
  const cachedInput = count(call.cachedInput ?? 0, "cachedInput");
  if (cachedInput > input) throw new Error("Cached input exceeds total input");
  const workInput = call.workInput == null ? null : count(call.workInput, "workInput");
  if (workInput !== null && workInput > input) throw new Error("Work input exceeds total input");
  return { input, output, cachedInput, workInput };
}

function readRun(json: unknown): Run {
  const row = object(json);
  function label(name: string): string {
    const value = row[name];
    if (typeof value !== "string" || !value.trim()) throw new Error("Missing " + name);
    return value;
  }
  if (row.mode !== "text" && row.mode !== "multimodal") throw new Error("Invalid mode");
  if (typeof row.verified !== "boolean") throw new Error("Expected a verified outcome");
  if (!Array.isArray(row.calls) || (row.verified && row.calls.length === 0)) throw new Error("Expected model calls with reported token usage");
  const usageComplete = row.usageComplete ?? (row.calls.length > 0);
  if (typeof usageComplete !== "boolean" || (usageComplete && !row.calls.length)) throw new Error("Invalid model usage coverage");
  const calls = row.calls.map(readCall);
  return {
    id: label("id"), task: label("task"), stack: label("stack"),
    model: label("model"), tokenizer: label("tokenizer"), protocol: label("protocol"),
    mode: row.mode, verified: row.verified, elapsedMs: count(row.elapsedMs, "elapsedMs"),
    repairIterations: count(row.repairIterations, "repairIterations"),
    defects: count(row.defects, "defects"), regressions: count(row.regressions, "regressions"),
    calls, usageComplete,
  };
}

function readRuns(json: unknown) {
  if (!Array.isArray(json) || !json.length) throw new Error("Expected at least one benchmark run");
  const seen = new Set<string>();
  return json.map((entry: unknown) => {
    const row = object(entry);
    const run = readRun(row);
    const identity = JSON.stringify([run.protocol, run.id]);
    if (seen.has(identity)) throw new Error("Duplicate run ID " + run.id + " in " + run.protocol);
    seen.add(identity);
    return { row, run };
  });
}

function workUsage(runs: Run[]) {
  const calls = runs.flatMap(run => run.calls);
  if (!calls.length || runs.some(run => !run.usageComplete) || calls.some(call => call.workInput === null)) return null;
  return {
    tokens: calls.reduce((sum, call) => sum + call.workInput! + call.output, 0),
    peakInputTokens: calls.reduce((peak, call) => Math.max(peak, call.workInput!), 0),
  };
}

export function summarizeRuns(json: unknown) {
  const groups = new Map<string, Run[]>();
  for (const { run } of readRuns(json)) {
    const key = JSON.stringify([run.task, run.stack, run.model, run.tokenizer, run.protocol, run.mode]);
    const group = groups.get(key) ?? [];
    group.push(run);
    groups.set(key, group);
  }
  return [...groups.values()].map((runs) => {
    const { task, stack, model, tokenizer, protocol, mode } = runs[0]!;
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;
    let peakInputTokens = 0;
    let elapsedMs = 0;
    let verified = 0;
    let repairIterations = 0;
    let defects = 0;
    let regressions = 0;
    let incompleteUsage = 0;
    for (const run of runs) {
      if (run.verified) verified++;
      if (!run.usageComplete) incompleteUsage++;
      elapsedMs += run.elapsedMs;
      repairIterations += run.repairIterations;
      defects += run.defects;
      regressions += run.regressions;
      for (const call of run.calls) {
        inputTokens += call.input;
        outputTokens += call.output;
        cachedInputTokens += call.cachedInput;
        peakInputTokens = Math.max(peakInputTokens, call.input);
      }
    }
    const totalTokens = inputTokens + outputTokens;
    const work = workUsage(runs);
    return {
      task, stack, model, tokenizer, protocol, mode, runs: runs.length, verified,
      successRate: verified / runs.length,
      inputTokens, outputTokens, totalTokens, cachedInputTokens, peakInputTokens, elapsedMs,
      incompleteUsage,
      tokensPerVerifiedTask: verified && !incompleteUsage ? totalTokens / verified : null,
      ...(work && {
        estimatedWorkTokens: work.tokens,
        estimatedPeakWorkInputTokens: work.peakInputTokens,
        estimatedWorkTokensPerVerifiedTask: verified ? work.tokens / verified : null,
      }),
      msPerVerifiedTask: verified ? elapsedMs / verified : null,
      repairIterations, defects, regressions,
    };
  });
}

function pairKey(run: Run, row: Record<string, unknown>) {
  if (typeof row.pair === "string" && row.pair.trim()) return row.pair;
  if (row.pair !== undefined) throw new Error("Expected a pair identifier for " + run.id);
  const suffix = "/" + run.stack;
  for (const prefix of [run.model + "/" + run.task + "/", run.model + "/"]) {
    if (run.id.startsWith(prefix) && run.id.endsWith(suffix)) {
      const seed = run.id.slice(prefix.length, -suffix.length);
      if (/^[1-9]\d*$/.test(seed)) return seed;
    }
  }
  throw new Error("Missing pair identifier for " + run.id);
}

function labels(value: unknown) {
  if (!Array.isArray(value) || value.some(label => typeof label !== "string")) throw new Error("Expected diagnostic messages");
  return value as string[];
}

function roundEvidence(value: unknown) {
  if (value === undefined) return null;
  if (!Array.isArray(value) || !value.length) throw new Error("Expected benchmark rounds");
  const rounds = value.map((entry: unknown) => {
    const round = object(entry);
    if (typeof round.revision !== "boolean") throw new Error("Expected a revision phase");
    const tokens = round.tokens == null ? null : readCall(round.tokens);
    return {
      revision: round.revision,
      defects: labels(round.defects),
      manual: round.manualChecks === undefined ? null : labels(round.manualChecks),
      tokens: tokens && tokens.input + tokens.output,
      elapsedMs: round.elapsedMs === undefined ? null : count(round.elapsedMs, "round elapsedMs"),
    };
  });
  const revision = rounds.filter(round => round.revision);
  const accepted = rounds.filter(round => !round.defects.length);
  return {
    failedRounds: rounds.filter(round => round.defects.length).length,
    defectReports: rounds.reduce((sum, round) => sum + round.defects.length, 0),
    manualChecks: [...new Set(accepted.flatMap(round => round.manual ?? []))],
    manualCoverageComplete: accepted.length > 0 && accepted.every(round => round.manual !== null),
    revision: revision.length ? {
      rounds: revision.length,
      totalTokens: revision.every(round => round.tokens !== null) ? revision.reduce((sum, round) => sum + round.tokens!, 0) : null,
      elapsedMs: revision.every(round => round.elapsedMs !== null) ? revision.reduce((sum, round) => sum + round.elapsedMs!, 0) : null,
    } : null,
  };
}

function outcome(run: Run, row: Record<string, unknown>) {
  const work = workUsage([run]);
  return {
    id: run.id, verified: run.verified, usageComplete: run.usageComplete,
    observedTokens: run.calls.reduce((sum, call) => sum + call.input + call.output, 0),
    peakInputTokens: run.calls.length ? run.calls.reduce((peak, call) => Math.max(peak, call.input), 0) : null,
    ...(work && { estimatedWorkTokens: work.tokens, estimatedPeakWorkInputTokens: work.peakInputTokens }),
    elapsedMs: run.elapsedMs, defects: run.defects, repairIterations: run.repairIterations, regressions: run.regressions,
    evidence: roundEvidence(row.rounds),
  };
}

export function compareRuns(json: unknown, candidate = "solui") {
  const data = readRuns(json);
  type Outcome = ReturnType<typeof outcome>;
  const trials = new Map<string, Map<string, Map<string, Outcome>>>();
  for (const { row, run } of data) {
    const key = JSON.stringify([run.task, run.model, run.tokenizer, run.protocol, run.mode]);
    const stacks = trials.get(key) ?? new Map<string, Map<string, Outcome>>();
    const pairs = stacks.get(run.stack) ?? new Map<string, Outcome>();
    const pair = pairKey(run, row);
    if (pairs.has(pair)) throw new Error("Duplicate benchmark pair " + pair + " for " + run.stack + " in " + run.protocol);
    pairs.set(pair, outcome(run, row));
    stacks.set(run.stack, pairs);
    trials.set(key, stacks);
  }
  const comparisons = [];
  for (const [key, stacks] of trials) {
    const reference = stacks.get(candidate);
    if (!reference) continue;
    const [task, model, tokenizer, protocol, mode] = JSON.parse(key) as string[];
    for (const [baseline, other] of stacks) {
      if (baseline === candidate) continue;
      const pairs = [...new Set([...reference.keys(), ...other.keys()])].map(pair => ({
        pair, candidate: reference.get(pair) ?? null, baseline: other.get(pair) ?? null,
      }));
      const verifiedPairs = pairs.filter(pair => pair.candidate?.verified && pair.baseline?.verified);
      const exactUsage = verifiedPairs.length > 0 &&
        verifiedPairs.every(pair => pair.candidate!.usageComplete && pair.baseline!.usageComplete);
      const workUsageAvailable = verifiedPairs.length > 0 && verifiedPairs.every(pair =>
        pair.candidate!.estimatedWorkTokens !== undefined && pair.baseline!.estimatedWorkTokens !== undefined);
      comparisons.push({
        task, model, tokenizer, protocol, mode, candidate, baseline,
        pairedRuns: pairs.filter(pair => pair.candidate && pair.baseline).length,
        verifiedPairs: verifiedPairs.length,
        verifiedPairTokens: exactUsage ? {
          candidate: verifiedPairs.reduce((sum, pair) => sum + pair.candidate!.observedTokens, 0),
          baseline: verifiedPairs.reduce((sum, pair) => sum + pair.baseline!.observedTokens, 0),
        } : null,
        ...(workUsageAvailable && { estimatedVerifiedPairWorkTokens: {
          candidate: verifiedPairs.reduce((sum, pair) => sum + pair.candidate!.estimatedWorkTokens!, 0),
          baseline: verifiedPairs.reduce((sum, pair) => sum + pair.baseline!.estimatedWorkTokens!, 0),
        } }),
        verifiedPairPeakInputTokens: exactUsage ? {
          candidate: verifiedPairs.reduce((peak, pair) => Math.max(peak, pair.candidate!.peakInputTokens!), 0),
          baseline: verifiedPairs.reduce((peak, pair) => Math.max(peak, pair.baseline!.peakInputTokens!), 0),
        } : null,
        verifiedPairElapsedMs: verifiedPairs.length ? {
          candidate: verifiedPairs.reduce((sum, pair) => sum + pair.candidate!.elapsedMs, 0),
          baseline: verifiedPairs.reduce((sum, pair) => sum + pair.baseline!.elapsedMs, 0),
        } : null,
        pairs,
      });
    }
  }
  return { totals: summarizeRuns(json), comparisons };
}

export function estimateSavings(comparison: ReturnType<typeof compareRuns>["comparisons"][number], observed: number,
  scope: "matched-task" | "benchmark-projection" = "matched-task") {
  const counts = comparison.verifiedPairTokens;
  if (!counts || !counts.candidate || !counts.baseline || !Number.isSafeInteger(observed) || observed <= 0 ||
      comparison.verifiedPairs !== comparison.pairs.length) return undefined;

  // Only the explicitly labeled projection can extend past observed task sizes.
  if (scope === "matched-task" && observed > Math.max(...comparison.pairs.map(pair => pair.candidate!.observedTokens))) return undefined;
  const projected = observed * counts.baseline / counts.candidate;
  const wholeTokens = Math.round(projected);
  if (!Number.isSafeInteger(wholeTokens)) return undefined;
  const baseline = scope === "matched-task" ? wholeTokens : projected;
  return { baseline, saved: baseline - observed };
}
