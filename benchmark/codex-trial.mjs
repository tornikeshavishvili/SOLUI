import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export function codexWorkCall(total, previous, setup) {
  const input = total.input - previous.input;
  const output = total.output - previous.output;
  const cachedInput = total.cachedInput - previous.cachedInput;
  if (input < 0 || output < 0 || cachedInput < 0 || cachedInput > input) {
    throw new Error("Codex session token counters are inconsistent.");
  }
  return {
    input, output, cachedInput, promptBytes: total.promptBytes,
    workInput: input >= setup.input ? input - setup.input : null,
    codexUsage: { input: total.input, output: total.output, cachedInput: total.cachedInput },
  };
}

export async function codexTrial(executable, model, { continuing = false } = {}) {
  const client = resolve(executable);
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !["OPENAI_API_KEY", "CODEX_API_KEY"].includes(key.toUpperCase())));
  const login = spawnSync(process.execPath, [client, "login", "status"], { env, windowsHide: true, encoding: "utf8" });
  if (login.status !== 0 || !/^Logged in using ChatGPT\s*$/m.test((login.stdout ?? "") + "\n" + (login.stderr ?? ""))) {
    throw new Error("Use the existing ChatGPT login and confirm included Codex usage before this benchmark.");
  }
  const cwd = await mkdtemp(join(tmpdir(), "solui-codex-benchmark-"));
  const sessions = new WeakMap();
  let attempts = 0;
  async function turn(prompt, constraint, sessionId) {
    const args = [client, "exec", ...(sessionId ? ["resume"] : []), "--model", model, "--effort", "medium", "--json",
      "--ignore-user-config", "--web-search", "disabled", "--skip-git-repo-check"];
    if (!sessionId) args.push("--no-read-memories", "--no-subagents", "--sandbox", "read-only");
    if (!continuing) args.push("--ephemeral");
    let schema;
    if (constraint.json_schema) {
      schema = join(cwd, "output-" + ++attempts + ".json");
      await writeFile(schema, JSON.stringify(constraint.json_schema), { flag: "wx" });
      args.push("--output-schema", schema);
    }
    const result = await new Promise((res, reject) => {
      const child = execFile(process.execPath, [...args, ...(sessionId ? [sessionId] : []), "-"], {
        cwd, env, windowsHide: true, encoding: "utf8", timeout: 90000, maxBuffer: 2_000_000,
      }, (error, stdout) => res({ error, stdout }));
      child.stdin.on("error", reject);
      child.stdin.end(prompt);
    }).finally(() => schema && unlink(schema));
    const events = result.stdout.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    const usage = events.findLast(event => event.type === "turn.completed")?.usage;
    const usageComplete = Number.isSafeInteger(usage?.input_tokens) && usage.input_tokens >= 0 &&
      Number.isSafeInteger(usage.output_tokens) && usage.output_tokens >= 0;
    const tokens = usageComplete ? { input: usage.input_tokens, output: usage.output_tokens,
      cachedInput: usage.cached_input_tokens ?? 0, promptBytes: Buffer.byteLength(prompt) } : null;
    const answer = events.findLast(event => event.type === "item.completed" && event.item.type === "agent_message")?.item.text;
    const id = events.find(event => event.type === "thread.started")?.thread_id;
    const usedTools = events.some(event => event.item && !["agent_message", "reasoning"].includes(event.item.type));
    const detail = events.findLast(event => event.type === "error")?.message;
    return { answer, id, tokens, usedTools, failed: Boolean(result.error) || !tokens, detail };
  }
  async function ask(messages, calls, constraint) {
    let session = sessions.get(calls);
    if (continuing && !session) {
      const setup = await turn("This is a benchmark session. Use only supplied text and answer each task directly. Reply READY.", {});
      if (setup.failed) throw new Error("Codex setup turn failed" + (setup.detail ? ": " + String(setup.detail).slice(0, 180) : "."));
      if (!setup.id) throw new Error("Codex setup did not return a session ID.");
      if (setup.usedTools) throw new Error("Codex setup used tools instead of acknowledging the text.");
      if (!/^\W*ready\W*$/i.test(setup.answer ?? "")) throw new Error("Codex setup did not acknowledge readiness.");
      session = { id: setup.id, setup: setup.tokens, usage: setup.tokens };
      sessions.set(calls, session);
    }
    const first = session?.draft === undefined;
    let supplied = messages;
    if (session && !first && messages.length > 2) {
      const last = messages.at(-1);
      const draft = messages.at(-2);
      supplied = draft.role === "assistant" && draft.content !== session.draft ? [draft, last] : [last];
    }
    const prompt = [
      ...(continuing ? [] : ["This benchmark uses a single response. Read the supplied conversation and produce the requested artifact. Use only the supplied text."]),
      ...supplied.map(({ role, content }) => role + "\n" + content),
    ].join("\n\n");
    const result = await turn(prompt, constraint, session?.id);
    if (result.tokens) {
      calls.push(session ? codexWorkCall(result.tokens, session.usage, session.setup) : result.tokens);
      if (session) session.usage = result.tokens;
    }
    if (result.failed) {
      throw new Error("Codex did not complete the benchmark turn" + (result.detail ? ": " + String(result.detail).slice(0, 180) : "."));
    }
    if (result.usedTools) throw new Error("The benchmark requires an answer using the supplied text.");
    const answer = result.answer;
    if (typeof answer !== "string") throw new Error("Codex returned no artifact.");
    if (session) session.draft = answer;
    return { answer, finish: "stop" };
  }
  return { ask, setup: calls => sessions.get(calls)?.setup, close: () => rmdir(cwd) };
}
