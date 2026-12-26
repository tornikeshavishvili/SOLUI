type Call = { input: number; output: number; cachedInput: number };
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
  const calls = row.calls.map((entry: unknown) => {
    const call = object(entry);
    const input = count(call.input, "input");
    const output = count(call.output, "output");
    const cachedInput = count(call.cachedInput ?? 0, "cachedInput");
    if (cachedInput > input) throw new Error("Cached input exceeds total input");
    return { input, output, cachedInput };
  });
  return {
    id: label("id"), task: label("task"), stack: label("stack"),
    model: label("model"), tokenizer: label("tokenizer"), protocol: label("protocol"),
    mode: row.mode, verified: row.verified, elapsedMs: count(row.elapsedMs, "elapsedMs"),
    repairIterations: count(row.repairIterations, "repairIterations"),
    defects: count(row.defects, "defects"), regressions: count(row.regressions, "regressions"),
    calls, usageComplete,
  };
}

export function summarizeRuns(json: unknown) {
  if (!Array.isArray(json) || !json.length) throw new Error("Expected at least one benchmark run");
  const groups = new Map<string, Run[]>();
  const seen = new Set<string>();
  for (const row of json) {
    const run = readRun(row);
    const identity = JSON.stringify([run.protocol, run.id]);
    if (seen.has(identity)) throw new Error("Duplicate run ID " + run.id + " in " + run.protocol);
    seen.add(identity);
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
    return {
      task, stack, model, tokenizer, protocol, mode, runs: runs.length, verified,
      successRate: verified / runs.length,
      inputTokens, outputTokens, totalTokens, cachedInputTokens, peakInputTokens, elapsedMs,
      incompleteUsage,
      tokensPerVerifiedTask: verified && !incompleteUsage ? totalTokens / verified : null,
      msPerVerifiedTask: verified ? elapsedMs / verified : null,
      repairIterations, defects, regressions,
    };
  });
}
