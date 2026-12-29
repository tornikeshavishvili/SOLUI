import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { clearLine, cursorTo } from "node:readline";
import { StringDecoder } from "node:string_decoder";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { readConfig } from "./config.js";
import { compareRuns } from "./metrics.js";

const sessionId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const number = new Intl.NumberFormat("en-US");
const benchmark = fileURLToPath(new URL("../benchmark/results/codex-preferences-cli-0.1.1.runs.json", import.meta.url));
const chunkBytes = 64 * 1024;
const metricsDirectory = join(".solui", "metrics");

type Usage = { input: number; output: number };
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
  if (includeCache) parts.push(row?.cache_creation_input_tokens ?? 0, row?.cache_read_input_tokens ?? 0);
  if (!parts.every((entry): entry is number => typeof entry === "number" && entry >= 0 && Number.isSafeInteger(entry))) return undefined;
  const [input, output, written = 0, cached = 0] = parts;
  if (input === undefined || output === undefined || !Number.isSafeInteger(input + output + written + cached)) return undefined;
  return { input: input + written + cached, output };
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
  current?: Usage;
  turnStarted?: number;
  phase?: "working" | "finished" | "interrupted";

  constructor(private readonly provider: Provider) {}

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
    const previous = this.messages.get(message.id) ?? { input: 0, output: 0 };
    const next = { input: Math.max(part.input, previous.input), output: Math.max(part.output, previous.output) };
    const current = this.current ?? { input: 0, output: 0 };
    this.messages.set(message.id, next);
    this.current = { input: current.input + next.input - previous.input, output: current.output + next.output - previous.output };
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
    if (this.initialized && this.current && (next.input < this.current.input || next.output < this.current.output)) {
      this.reset = true;
    }
    this.current = next;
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
    }
  }

  get extra() {
    if (!this.current || this.reset) return undefined;
    return this.current.input + this.current.output - (this.initial?.input ?? 0) - (this.initial?.output ?? 0);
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

async function verificationLabel(turnStarted?: number) {
  const files = await readdir(metricsDirectory).catch(error => {
    if (isMissing(error)) return [];
    throw error;
  });
  const latest = files.filter(file => /^\d{13}-[\da-f-]+\.json$/i.test(file)).sort().at(-1);
  if (!latest) return "Tests: pending (npm run verify)";
  const check = parse(await readFile(join(metricsDirectory, latest), "utf8"));
  if (!check || typeof check.startedAt !== "number" || !["running", "passed", "failed"].includes(String(check.state))) {
    return "Tests: status unavailable";
  }
  if (turnStarted && check.startedAt < turnStarted) return `Tests: previous ${check.state}`;
  const views = typeof check.views === "number" ? ` (${number.format(check.views)} views)` : "";
  const manual = typeof check.manual === "number" && check.manual > 0 ? `; ${number.format(check.manual)} manual findings` : "";
  return `Tests: ${check.state}${views}${manual}`;
}

function plainLabel(value: string) {
  return value.replace(/[\p{Cc}\p{Cf}]/gu, " ");
}

type Benchmark = ReturnType<typeof compareRuns>["comparisons"][number];

function percentageChange(item: Benchmark) {
  const counts = item.verifiedPairTokens;
  if (!counts || !counts.baseline) return undefined;
  const delta = counts.baseline - counts.candidate;
  if (delta === 0) return "same token count";
  return `${(Math.abs(delta) / counts.baseline * 100).toFixed(1)}% ${delta < 0 ? "more" : "fewer"} tokens`;
}

export function startPreviewMetrics(cwd: string) {
  const readers = (["codex", "claude"] as const).map(provider => ({
    provider, path: undefined as string | undefined, session: new SessionUsage(provider), nextLookup: 0,
  }));
  let latest = "";
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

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
          return `${name}: ${number.format(usage.input + usage.output)} session tokens` +
            (extra === undefined ? "" : ` (+${number.format(extra)} since attached)`);
        } catch {
          reader.nextLookup = now + 5_000;
          return `${assistants[reader.provider]}: usage unavailable`;
        }
      }));
      const active = totals.filter(Boolean).join(" · ") || "Waiting for a Codex or Claude Code session in this project";
      const turn = Math.max(0, ...readers.map(reader => reader.session.turnStarted ?? 0));
      const line = `${active} · ${await verificationLabel(turn)}`;
      if (!stopped && latest !== line) {
        latest = line;
        console.log("[SOLUI metrics] " + line);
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

  void readConfig(benchmark).then(runs => {
    const comparisons = compareRuns(runs).comparisons;
    const summary = comparisons.flatMap(item => {
      const change = percentageChange(item);
      const name = item.baseline === "html-css-js" ? "HTML/CSS/JS" : item.baseline === "react-mui" ? "React + MUI" : item.baseline!;
      return change ? [`${name}: ${change}`] : [];
    }).join(" · ");
    if (!stopped && summary) console.log(`[SOLUI metrics] Preferences reference benchmark (separate from your session) · ${summary}`);
  }).catch(() => {
    if (!stopped) console.log("[SOLUI metrics] Reference benchmark unavailable");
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
    const line = `${tokens}${pending} · ${await verificationLabel(session.turnStarted)}`;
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
