import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { clearLine, cursorTo } from "node:readline";
import { StringDecoder } from "node:string_decoder";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { readConfig } from "./config.js";
import { compareRuns, estimateSavings } from "./metrics.js";

const sessionId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const number = new Intl.NumberFormat("en-US");
const roughNumber = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 2 });
const benchmark = fileURLToPath(new URL("../benchmark/results/codex-preferences-cli-0.1.1.runs.json", import.meta.url));
const chunkBytes = 64 * 1024;
const metricsDirectory = join(".solui", "metrics");

type Usage = { input: number; output: number; cached: number };
type Provider = "codex" | "claude";
const assistants = { codex: "Codex", claude: "Claude Code" } satisfies Record<Provider, string>;
type VerificationState = { startedAt: number; state: "running" | "passed" | "failed"; views?: number; manual?: number };

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function parse(line: string) {
  try { return record(JSON.parse(line)); }
  catch { return undefined; }
}

function usage(value: unknown, includeCache = false): Usage | undefined {
  const row = record(value);
  const parts = [row?.input_tokens, row?.output_tokens];
  parts.push(includeCache ? row?.cache_creation_input_tokens ?? 0 : 0,
    (includeCache ? row?.cache_read_input_tokens : row?.cached_input_tokens) ?? 0);
  if (!parts.every((entry): entry is number => typeof entry === "number" && entry >= 0 && Number.isSafeInteger(entry))) return undefined;
  const [input, output, written = 0, cached = 0] = parts;
  if (input === undefined || output === undefined || !Number.isSafeInteger(input + output + written + (includeCache ? cached : 0)) ||
      !includeCache && cached > input) return undefined;
  return { input: input + written + (includeCache ? cached : 0), output, cached };
}

function isMissing(error: unknown) {
  return record(error)?.code === "ENOENT";
}

function sameDirectory(left: string, right: string) {
  const a = resolve(left), b = resolve(right);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

async function locateSession(provider: Provider, cwd: string, selected?: string, projectOnly = false) {
  if (selected && !sessionId.test(selected)) return resolve(selected);
  const codex = provider === "codex";
  const home = codex ? process.env.CODEX_HOME || join(homedir(), ".codex") :
    process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const directory = join(home, codex ? "sessions" : "projects");
  const entries = await readdir(directory, { recursive: true, withFileTypes: true }).catch(error => {
    if (isMissing(error)) return [];
    throw error;
  });
  const sessions = entries.filter(entry => entry.isFile() && entry.name.endsWith(".jsonl") &&
    (codex ? entry.name.startsWith("rollout-") : sessionId.test(entry.name.slice(0, -6))));
  const id = selected ?? (codex && !projectOnly ? process.env.CODEX_THREAD_ID : undefined);
  const exact = id && sessionId.test(id) ? sessions.find(entry => codex
    ? entry.name.toLowerCase().endsWith("-" + id.toLowerCase() + ".jsonl")
    : entry.name.toLowerCase() === id.toLowerCase() + ".jsonl") : undefined;
  if (exact) return join(exact.parentPath, exact.name);
  if (selected) return undefined;
  const candidates = await Promise.all(sessions.map(async entry => {
    const path = join(entry.parentPath, entry.name);
    const info = await stat(path).catch(error => {
      if (isMissing(error)) return undefined;
      throw error;
    });
    return { path, modified: info?.mtimeMs ?? 0 };
  }));
  candidates.sort((a, b) => b.modified - a.modified);
  const buffer = Buffer.alloc(chunkBytes);
  for (const { path } of candidates) {
    const file = await open(path, "r").catch(error => {
      if (isMissing(error)) return undefined;
      throw error;
    });
    if (!file) continue;
    try {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      const end = buffer.subarray(0, bytesRead).indexOf(10);
      if (end < 0) continue;
      if (codex) {
        const meta = parse(buffer.toString("utf8", 0, end));
        const payload = record(meta?.payload);
        if (meta?.type === "session_meta" && !record(payload?.source) && typeof payload?.cwd === "string" && sameDirectory(payload.cwd, cwd)) return path;
      } else {
        for (const line of buffer.toString("utf8", 0, bytesRead).split("\n")) {
          const row = parse(line);
          if (typeof row?.cwd === "string" && row.isSidechain !== true && sameDirectory(row.cwd, cwd)) return path;
        }
      }
    } finally {
      await file.close();
    }
  }
}

class SessionUsage {
  private offset = 0;
  private partial = "";
  private skipLine = false;
  private decoder = new StringDecoder("utf8");
  private structured = false;
  private initial?: Usage;
  private initialized = false;
  private reset = false;
  private messages = new Map<string, Usage>();
  private models = new Set<string>();
  private modelUnknown = false;
  current?: Usage;
  attachedAt?: number;
  turnStarted?: number;
  phase?: "working" | "finished" | "interrupted";

  constructor(private readonly provider: Provider) {}

  private recordUsage(next: Usage, model: unknown) {
    const current = this.current;
    if (this.initialized && (next.input !== (current?.input ?? 0) || next.output !== (current?.output ?? 0))) {
      if (typeof model === "string" && model) this.models.add(model);
      else this.modelUnknown = true;
      if (current && (next.input < current.input || next.output < current.output)) this.reset = true;
    }
    this.current = next;
  }

  private acceptClaude(row: Record<string, unknown>) {
    if (row.isSidechain === true || row.isMeta === true) return;
    const message = record(row.message);
    if (row.type === "user" && message && (typeof message.content === "string" ||
        Array.isArray(message.content) && message.content.some(block => record(block)?.type === "text"))) {
      this.phase = "working";
      const timestamp = typeof row.timestamp === "string" ? Date.parse(row.timestamp) : NaN;
      this.turnStarted = Number.isFinite(timestamp) ? timestamp : undefined;
    }
    if (row.type !== "assistant" || typeof message?.id !== "string") return;
    const part = usage(message.usage, true);
    if (!part) return;
    const previous = this.messages.get(message.id) ?? { input: 0, output: 0, cached: 0 };
    const next = { input: Math.max(part.input, previous.input), output: Math.max(part.output, previous.output),
      cached: Math.max(part.cached, previous.cached) };
    const current = this.current ?? { input: 0, output: 0, cached: 0 };
    this.messages.set(message.id, next);
    this.recordUsage({ input: current.input + next.input - previous.input, output: current.output + next.output - previous.output,
      cached: current.cached + next.cached - previous.cached }, message.model);
    if (message.stop_reason && message.stop_reason !== "tool_use") this.phase = "finished";
  }

  private accept(line: string) {
    if (this.provider === "claude") {
      if (/"(?:assistant|user)"/.test(line)) {
        const row = parse(line);
        if (row) this.acceptClaude(row);
      }
      return;
    }
    if (!/"(?:token_usage_record|token_count|task_started|task_complete|turn_started|turn_complete|turn_aborted)"/.test(line)) return;
    const row = parse(line);
    const payload = record(row?.payload);
    const kind = row?.type === "event_msg" ? payload?.type : row?.type;
    const timestamp = typeof row?.timestamp === "string" ? Date.parse(row.timestamp) : NaN;
    if (kind === "task_started" || kind === "turn_started") {
      this.phase = "working";
      this.turnStarted = Number.isFinite(timestamp) ? timestamp : undefined;
    }
    if (kind === "task_complete" || kind === "turn_complete") this.phase = "finished";
    if (kind === "turn_aborted") this.phase = "interrupted";

    const modern = kind === "token_usage_record";
    const next = modern ? usage(payload?.thread_token_usage) : kind === "token_count" && !this.structured
      ? usage(record(payload?.info)?.total_token_usage) : undefined;
    if (!next) return;
    this.structured ||= modern;
    this.recordUsage(next, payload?.model);
  }

  async refresh(path: string) {
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      if (size < this.offset) {
        this.offset = 0;
        this.decoder = new StringDecoder("utf8");
        this.partial = "";
        this.skipLine = this.structured = false;
        this.messages.clear();
        this.current = this.turnStarted = this.phase = undefined;
        this.reset = true;
      }
      const buffer = Buffer.alloc(chunkBytes);
      while (this.offset < size) {
        const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, size - this.offset), this.offset);
        if (!bytesRead) break;
        this.offset += bytesRead;
        const lines = (this.partial + this.decoder.write(buffer.subarray(0, bytesRead))).split("\n");
        this.partial = lines.pop()!;
        if (this.skipLine && lines.length) {
          lines.shift();
          this.skipLine = false;
        }
        for (const line of lines) this.accept(line);
        if (this.partial.length > chunkBytes * 4) {
          this.partial = "";
          this.skipLine = true;
        }
      }
    } finally {
      await file.close();
    }
    if (!this.initialized) {
      this.initial = this.current;
      this.initialized = true;
      this.attachedAt = Date.now();
    }
  }

  get extra() {
    if (!this.current || this.reset) return undefined;
    return this.current.input + this.current.output - (this.initial?.input ?? 0) - (this.initial?.output ?? 0);
  }

  get model() {
    return !this.modelUnknown && this.models.size === 1 ? this.models.values().next().value : undefined;
  }
}

export async function trackVerification() {
  const startedAt = Date.now();
  await mkdir(metricsDirectory, { recursive: true });
  const path = join(metricsDirectory, `${startedAt}-${randomUUID()}.json`);
  const publish = async (state: VerificationState["state"], details?: { views: number; manual: number }) => {
    await writeFile(path + ".tmp", JSON.stringify({ startedAt, state, ...details } satisfies VerificationState), { flag: "wx" });
    await rename(path + ".tmp", path);
  };
  await publish("running");
  return (passed: boolean, details?: { views: number; manual: number }) => publish(passed ? "passed" : "failed", details);
}

async function readVerification(): Promise<VerificationState | undefined | null> {
  const files = await readdir(metricsDirectory).catch(error => {
    if (isMissing(error)) return [];
    throw error;
  });
  const latest = files.filter(file => /^\d{13}-[\da-f-]+\.json$/i.test(file)).sort().at(-1);
  if (!latest) return undefined;
  const check = parse(await readFile(join(metricsDirectory, latest), "utf8"));
  if (!check || typeof check.startedAt !== "number" || !["running", "passed", "failed"].includes(String(check.state))) return null;
  return check as VerificationState;
}

function verificationLabel(check: Awaited<ReturnType<typeof readVerification>>, turnStarted?: number) {
  if (!check) return check === null ? "Tests: status unavailable" : "Tests: pending (npm run verify)";
  if (turnStarted && check.startedAt < turnStarted) return `Tests: previous ${check.state}`;
  const views = typeof check.views === "number" ? ` (${number.format(check.views)} views)` : "";
  const manual = typeof check.manual === "number" && check.manual > 0 ? `; ${number.format(check.manual)} manual findings` : "";
  return `Tests: ${check.state}${views}${manual}`;
}

function plainLabel(value: string) {
  return value.replace(/[\p{Cc}\p{Cf}]/gu, " ");
}

type Benchmark = ReturnType<typeof compareRuns>["comparisons"][number];
type EstimateProfile = { task: string; comparisons: Benchmark[] };
type SavingsRow = { stack: string; baseline: number; saved: number };

function percentageChange(item: Benchmark) {
  const counts = item.verifiedPairTokens;
  if (!counts || !counts.baseline) return undefined;
  const delta = counts.baseline - counts.candidate;
  if (delta === 0) return "same token count";
  return `${(Math.abs(delta) / counts.baseline * 100).toFixed(1)}% ${delta < 0 ? "more" : "fewer"} tokens`;
}

function stackName(stack: string) {
  return plainLabel(stack === "html-css-js" ? "HTML/CSS/JS" : stack === "react-mui" ? "React + MUI" : stack);
}

function savingsRows(comparisons: Benchmark[], observed: number, scope?: Parameters<typeof estimateSavings>[2]): SavingsRow[] {
  return comparisons.flatMap(item => {
    const estimate = estimateSavings(item, observed, scope);
    return estimate ? [{ stack: stackName(item.baseline), ...estimate }] : [];
  });
}

function rounded(value: number) {
  return number.format(Math.round(value / 10) * 10);
}

function savingsLabel(value: number) {
  return Math.abs(value) < 5 ? "About the same" : `~${rounded(Math.abs(value))} ${value >= 0 ? "saved" : "more"}`;
}

function estimateTable(estimates: SavingsRow[], observed: number, example = false) {
  const rows = [["Stack", "Token count", "Estimated SOLUI savings"],
    ["SOLUI", `${number.format(observed)} ${example ? "example" : "measured"}`, "—"],
    ...estimates.map(({ stack, baseline, saved }) => [stack, `~${rounded(baseline)} estimated`, savingsLabel(saved)])];
  const widths = rows[0]!.map((_, index) => Math.max(...rows.map(row => row[index]!.length)));
  return rows.map(row => "  " + row.map((cell, index) => cell.padEnd(widths[index]!)).join(" | ").trimEnd()).join("\n");
}

async function estimateProfile(cwd: string): Promise<EstimateProfile | undefined> {
  const config = await readConfig(join(cwd, "solui.metrics.toon")).catch(error => {
    if (isMissing(error)) return undefined;
    throw error;
  });
  if (config === undefined) return undefined;
  const row = record(config);
  if (!row || typeof row.task !== "string" || !row.task.trim() ||
      (row.benchmark !== undefined && (typeof row.benchmark !== "string" || !row.benchmark.trim()))) {
    throw new Error("Expected a task and optional benchmark path in solui.metrics.toon.");
  }
  const { comparisons } = compareRuns(await readConfig(typeof row.benchmark === "string" ? resolve(cwd, row.benchmark) : benchmark));
  const matched = comparisons.filter(item => item.task === row.task);
  if (!matched.length) throw new Error("The selected task is absent from the benchmark.");
  return { task: row.task, comparisons: matched };
}

export function startPreviewMetrics(cwd: string) {
  const readers = (["codex", "claude"] as const).map(provider => ({
    provider, path: undefined as string | undefined, session: new SessionUsage(provider), nextLookup: 0,
  }));
  let latest = "";
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let checkpoint: { check: number; session: SessionUsage; tokens: number; estimates: SavingsRow[] } | undefined;
  const reference = readConfig(benchmark).then(runs => compareRuns(runs).comparisons).catch((): Benchmark[] => []);
  const profile = estimateProfile(cwd).catch(error => {
    if (!stopped) console.log("[SOLUI metrics] Optional task benchmark ignored: " + plainLabel(error instanceof Error ? error.message : String(error)));
    return undefined;
  });

  function previewEstimate(selected: EstimateProfile | undefined, check: Awaited<ReturnType<typeof readVerification>>, turn: number,
    active: { session: SessionUsage; tokens: number }[]) {
    if (!selected || active.length !== 1) return;
    const { session, tokens } = active[0]!;
    const matches = session.model ? selected.comparisons.filter(item => item.model === session.model) : [];
    if (new Set(matches.map(item => JSON.stringify([item.protocol, item.mode, item.tokenizer]))).size !== 1) return;
    const estimates = savingsRows(matches, tokens);
    if (!estimates.length || session.attachedAt === undefined || check?.state !== "passed" ||
        check.startedAt < turn || check.startedAt < session.attachedAt) return;
    const isNew = checkpoint?.check !== check.startedAt || checkpoint.session !== session;
    if (isNew) checkpoint = { check: check.startedAt, session, tokens, estimates };
    const verified = checkpoint!;
    const inline = verified.estimates.map(item => `${item.stack} ${savingsLabel(item.saved)}`).join("; ");
    return {
      label: `Estimated savings at ${number.format(verified.tokens)}-token check: ${inline}`,
      table: isNew ? estimateTable(verified.estimates, verified.tokens) : undefined,
    };
  }

  async function refresh() {
    try {
      const now = Date.now();
      const totals = await Promise.all(readers.map(async reader => {
        try {
          if (now >= reader.nextLookup) {
            const path = await locateSession(reader.provider, cwd, undefined, true);
            reader.nextLookup = now + (path ? 15_000 : 5_000);
            if (path !== reader.path) {
              reader.session = new SessionUsage(reader.provider);
              reader.path = path;
            }
          }
          if (!reader.path) return;
          await reader.session.refresh(reader.path);
          const usage = reader.session.current;
          if (!usage) return;
          const name = assistants[reader.provider];
          const extra = reader.session.extra;
          const label = `${name}: ${number.format(usage.input + usage.output)} session tokens` +
            (usage.cached ? ` (${number.format(usage.cached)} cached input)` : "") +
            (extra === undefined ? "" : ` (+${number.format(extra)} since attached)`);
          return { label, name, session: reader.session, tokens: extra ?? 0 };
        } catch {
          reader.nextLookup = now + 5_000;
          return { label: `${assistants[reader.provider]}: usage unavailable` };
        }
      }));
      const usage = totals.flatMap(total => total ? [total.label] : []).join(" · ") || "Waiting for a Codex or Claude Code session in this project";
      const active = totals.flatMap(total => total?.session && total.tokens > 0 ? [total] : []);
      const turn = Math.max(0, ...readers.map(reader => reader.session.turnStarted ?? 0));
      const [check, selected, comparisons] = await Promise.all([readVerification(), profile, reference]);
      const verified = previewEstimate(selected, check, turn, active);
      const projections = verified ? [] : active.flatMap(({ name, tokens }) => {
        const estimates = savingsRows(comparisons, tokens, "benchmark-projection");
        if (!estimates.length) return [];
        const inline = estimates.map(({ stack, saved }) =>
          `${stack} ${Math.abs(saved) < 1 ? "about the same" : `~${roughNumber.format(Math.abs(saved))} ${saved > 0 ? "saved" : "more"}`}`).join("; ");
        return [active.length === 1 ? inline : `${name} (${inline})`];
      });
      const savings = verified?.label ?? (projections.length
        ? `Rough savings if Preferences benchmark rates apply: ${projections.join(" · ")}`
        : `Rough savings: ${active.length ? "reference benchmark unavailable" : "waiting for tokens since attachment"}`);
      const line = `${usage} · ${verificationLabel(check, turn)} · ${savings}`;
      if (!stopped && latest !== line) {
        latest = line;
        console.log("[SOLUI metrics] " + line);
      }
      if (!stopped && verified?.table && selected) {
        console.log(`[SOLUI metrics] Estimated savings since attachment at the verified checkpoint · ${plainLabel(selected.task)}\n${verified.table}`);
      }
    } catch {
      if (!stopped && latest !== "unavailable") {
        latest = "unavailable";
        console.log("[SOLUI metrics] Local status unavailable");
      }
    } finally {
      if (!stopped) timer = setTimeout(() => void refresh(), 1_000).unref();
    }
  }

  void reference.then(comparisons => {
    const summary = comparisons.flatMap(item => {
      const change = percentageChange(item);
      const name = stackName(item.baseline!);
      return change ? [`${name}: ${change}`] : [];
    }).join(" · ");
    if (!stopped) console.log(summary
      ? `[SOLUI metrics] Preferences reference benchmark (separate from your session) · ${summary}`
      : "[SOLUI metrics] Reference benchmark unavailable");
    const estimates = savingsRows(comparisons, 20_000);
    if (!stopped && estimates.length) {
      console.log(`[SOLUI metrics] Example estimate for a comparable Preferences task · GPT-6.2 Sol\n${estimateTable(estimates, 20_000, true)}`);
    }
  });
  void refresh();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export async function watchMetrics(args: string[]) {
  const flags = new Map<string, string>();
  const once = args.includes("--once");
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]!;
    if (flag === "--once" && args.indexOf(flag) === index) continue;
    const value = args[++index];
    if (!["--provider", "--session", "--benchmark"].includes(flag) || !value || value.startsWith("--") || flags.has(flag)) {
      throw new Error("Usage: solui metrics --watch [--provider codex|claude] [--session <id-or-session.jsonl>] [--benchmark <runs.json>] [--once]");
    }
    flags.set(flag, value);
  }
  const provider = flags.get("--provider") ?? "codex";
  if (provider !== "codex" && provider !== "claude") throw new Error("Expected --provider codex or claude.");
  const assistant = assistants[provider];
  const selected = flags.get("--session");
  let path = await locateSession(provider, process.cwd(), selected);
  if (selected && !path) throw new Error(`Could not find that ${assistant} session.`);
  const session = new SessionUsage(provider);
  if (path) await session.refresh(path);
  const { comparisons } = compareRuns(await readConfig(flags.get("--benchmark") ?? benchmark));
  console.log(`SOLUI live metrics · ${assistant} session and project verification`);
  console.log("Reference benchmark · separate from your session");
  for (const item of comparisons) {
    const counts = item.verifiedPairTokens;
    const title = [item.task, item.baseline, item.model].map(value => plainLabel(value!)).join(" · ");
    if (!counts || !counts.baseline) {
      console.log(`  ${title}: no verified token comparison`);
      continue;
    }
    console.log(`  ${title}: ${number.format(counts.candidate)} vs ${number.format(counts.baseline)} tokens · ` +
      `${percentageChange(item)?.replace(" tokens", "")} · ${item.verifiedPairs}/${item.pairedRuns} verified pairs`);
  }
  if (!comparisons.length) console.log("  No SOLUI baseline pairs in this report.");
  if (path) console.log("Tracking one session. Restart the monitor to switch sessions.");

  let last = "";
  do {
    if (last && !path) path = await locateSession(provider, process.cwd(), selected);
    if (path) await session.refresh(path);
    const used = session.current;
    const extra = session.extra;
    const tokens = used ? `Tokens: ${number.format(used.input + used.output)} · ` +
      `Since opening: ${extra === undefined ? "unavailable" : `+${number.format(extra)}`}` :
      path ? "Waiting for reported token usage" : `Waiting for a ${assistant} session in this project`;
    const pending = session.phase === "working" ? " · working" : session.phase === "interrupted" ? " · interrupted" : "";
    const cached = used?.cached ? ` · ${number.format(used.cached)} cached input` : "";
    const line = `${tokens}${cached}${pending} · ${verificationLabel(await readVerification(), session.turnStarted)}`;
    if (line !== last) {
      const width = process.stdout.columns ?? 0;
      if (!once && process.stdout.isTTY && last.length < width && line.length < width) {
        clearLine(process.stdout, 0);
        cursorTo(process.stdout, 0);
        process.stdout.write(line);
      } else {
        if (process.stdout.isTTY && last && last.length < width) process.stdout.write("\n");
        if (!once && process.stdout.isTTY && line.length < width) process.stdout.write(line);
        else console.log(line);
      }
      last = line;
    }
    if (!once) await delay(1_000);
  } while (!once);
}
