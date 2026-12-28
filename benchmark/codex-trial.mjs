import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export async function codexTrial(executable, model) {
  const client = resolve(executable);
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !["OPENAI_API_KEY", "CODEX_API_KEY"].includes(key.toUpperCase())));
  const login = spawnSync(process.execPath, [client, "login", "status"], { env, windowsHide: true, encoding: "utf8" });
  if (login.status !== 0 || !/^Logged in using ChatGPT\s*$/m.test((login.stdout ?? "") + "\n" + (login.stderr ?? ""))) {
    throw new Error("Use the existing ChatGPT login and confirm included Codex usage before this benchmark.");
  }
  const cwd = await mkdtemp(join(tmpdir(), "solui-codex-benchmark-"));
  let attempts = 0;
  async function ask(messages, calls, constraint) {
    const args = [client, "exec", "--model", model, "--effort", "medium", "--json", "--ephemeral",
      "--ignore-user-config", "--no-read-memories", "--no-subagents", "--web-search", "disabled",
      "--sandbox", "read-only", "--skip-git-repo-check"];
    let schema;
    if (constraint.json_schema) {
      schema = join(cwd, "output-" + ++attempts + ".json");
      await writeFile(schema, JSON.stringify(constraint.json_schema), { flag: "wx" });
      args.push("--output-schema", schema);
    }
    const prompt = [
      "This benchmark uses a single response. Read the supplied conversation and produce the requested artifact. Use only the supplied text.",
      ...messages.map(({ role, content }) => role + "\n" + content),
    ].join("\n\n");
    const result = await new Promise((res, reject) => {
      const child = execFile(process.execPath, [...args, "-"], {
        cwd, env, windowsHide: true, encoding: "utf8", timeout: 90000, maxBuffer: 2_000_000,
      }, (error, stdout) => res({ error, stdout }));
      child.stdin.on("error", reject);
      child.stdin.end(prompt);
    }).finally(() => schema && unlink(schema));
    const events = result.stdout.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    const usage = events.findLast(event => event.type === "turn.completed")?.usage;
    const usageComplete = Number.isSafeInteger(usage?.input_tokens) && usage.input_tokens >= 0 &&
      Number.isSafeInteger(usage.output_tokens) && usage.output_tokens >= 0;
    if (usageComplete) {
      calls.push({ input: usage.input_tokens, output: usage.output_tokens, cachedInput: usage.cached_input_tokens ?? 0 });
    }
    if (result.error || !usageComplete) {
      const detail = events.findLast(event => event.type === "error")?.message;
      throw new Error("Codex did not complete the benchmark turn" + (detail ? ": " + String(detail).slice(0, 180) : "."));
    }
    if (events.some(event => event.item && !["agent_message", "reasoning"].includes(event.item.type))) {
      throw new Error("The benchmark requires an answer using the supplied text.");
    }
    const answer = events.findLast(event => event.type === "item.completed" && event.item.type === "agent_message")?.item.text;
    if (typeof answer !== "string") throw new Error("Codex returned no artifact.");
    return { answer, finish: "stop" };
  }
  return { ask, close: () => rmdir(cwd) };
}
