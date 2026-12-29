import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import test from "node:test";

const cli = resolve("dist/cli.js");
const id = "a1234567-2345-3456-4567-567890abcdef";

function event(type, payload) {
  return JSON.stringify({ type, timestamp: new Date().toISOString(), payload }) + "\n";
}

function counters(input, output) {
  return { input_tokens: input, output_tokens: output, total_tokens: input + output };
}

function run(cwd, env, ...args) {
  return spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
}

test("live metrics follow one project rollout and distinguish it from reference benchmarks", { timeout: 30_000 }, async t => {
  await mkdir(".solui", { recursive: true });
  const cwd = resolve(await mkdtemp(join(".solui", "live-metrics-")));
  const home = join(cwd, "codex-home");
  const sessions = join(home, "sessions", "2026", "12", "29");
  await mkdir(sessions, { recursive: true });
  const rollout = join(sessions, "rollout-2026-12-29-" + id + ".jsonl");
  const other = join(sessions, "rollout-2026-12-29-b1234567-2345-3456-4567-567890abcdef.jsonl");
  const legacy = (input, output) => event("event_msg", { type: "token_count", info: { total_token_usage: counters(input, output) } });
  const modern = (input, output) => event("token_usage_record", { thread_token_usage: counters(input, output) });
  await writeFile(rollout, event("session_meta", { id, cwd }) + legacy(20, 5));
  await writeFile(other, event("session_meta", { cwd: join(cwd, "unrelated") }) + legacy(9001, 0));

  const env = { ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: "" };
  const child = run(cwd, env, cli, "metrics", "--watch");
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  let output = "", errors = "";
  child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
  child.stderr.setEncoding("utf8").on("data", chunk => { errors += chunk; });

  async function seen(pattern) {
    const deadline = Date.now() + 8_000;
    while (!pattern.test(output) && child.exitCode === null && Date.now() < deadline) await wait(40);
    assert.match(output, pattern, errors || String(pattern));
  }

  await seen(/Tokens: 25 · Since opening: \+0/);
  assert.match(output, /Reference benchmark · separate from your session/);
  assert.match(output, /28,217 vs 29,387 tokens · 4.0% fewer · 1\/1 verified pairs/);
  assert.doesNotMatch(output, /9,001/);

  const next = modern(31, 9);
  await appendFile(rollout, event("event_msg", { type: "task_started" }) + next.slice(0, -2));
  await seen(/Since opening: \+0 · working/);
  await appendFile(rollout, next.slice(-2) + legacy(31, 9) + event("response_item", { private: "DO_NOT_PRINT_THIS" }));
  await seen(/Tokens: 40 · Since opening: \+15 · working/);
  assert.doesNotMatch(output, /DO_NOT_PRINT_THIS|Tokens: 80/);

  const track = new URL("../dist/live-metrics.js", import.meta.url).href;
  const checker = run(cwd, env, "--input-type=module", "-e", `
    const { trackVerification } = await import(${JSON.stringify(track)});
    const finish = await trackVerification();
    await new Promise(resolve => setTimeout(resolve, 1500));
    await finish(true, { views: 3, manual: 1 });
  `);
  const checked = once(checker, "close");
  t.after(async () => { checker.kill(); await checked; });
  await seen(/Tests: running/);
  assert.equal((await checked)[0], 0);
  await seen(/Tests: passed \(3 views\); 1 manual findings/);
  await appendFile(rollout, event("event_msg", { type: "task_started" }) + modern(34, 10));
  await seen(/Tokens: 44 .*Tests: previous passed/);
  await appendFile(rollout, modern(1, 1));
  await seen(/Tokens: 2 · Since opening: unavailable/);
  assert.equal(errors, "");
});

test("Claude Code uses per-message totals including cache reads and writes", { timeout: 25_000 }, async t => {
  await mkdir(".solui", { recursive: true });
  const cwd = resolve(await mkdtemp(join(".solui", "claude-metrics-")));
  const home = join(cwd, "claude-home");
  const sessions = join(home, "projects", "local-project");
  await mkdir(sessions, { recursive: true });
  const file = join(sessions, id + ".jsonl");
  const message = (id, input, output, created, cached, isSidechain = false) => JSON.stringify({
    type: "assistant", cwd, isSidechain, message: { id, stop_reason: "end_turn", usage: {
      input_tokens: input, output_tokens: output, cache_creation_input_tokens: created, cache_read_input_tokens: cached,
    } },
  }) + "\n";
  await writeFile(file, message("msg_1", 2, 1, 20, 50) + message("msg_1", 2, 6, 20, 50));
  const child = run(cwd, { ...process.env, CLAUDE_CONFIG_DIR: home }, cli, "metrics", "--watch", "--provider", "claude");
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
  const deadline = Date.now() + 8_000;
  while (!output.includes("Tokens: 78") && child.exitCode === null && Date.now() < deadline) await wait(40);
  assert.match(output, /Claude Code session/);
  assert.match(output, /Tokens: 78 · Since opening: \+0/);
  await appendFile(file, message("msg_1", 2, 1, 20, 50) + message("msg_2", 5, 7, 0, 33) + message("agent", 1000, 1000, 0, 0, true));
  while (!output.includes("Tokens: 123") && child.exitCode === null && Date.now() < deadline) await wait(40);
  assert.match(output, /Tokens: 123 · Since opening: \+45/);
});

test("the normal dev command reports token usage from both clients and keeps serving", { timeout: 25_000 }, async t => {
  await mkdir(".solui", { recursive: true });
  const cwd = resolve(await mkdtemp(join(".solui", "dev-metrics-")));
  const codex = join(cwd, "codex-home");
  const claude = join(cwd, "claude-home");
  await mkdir(join(codex, "sessions"), { recursive: true });
  await mkdir(join(claude, "projects"), { recursive: true });
  await writeFile(join(cwd, "app.solui"), 'app demo "Demo" version=1 { page home "Home" { heading title "Preview is working"; } }');
  const rollout = join(codex, "sessions", `rollout-2026-12-29-${id}.jsonl`);
  const log = join(claude, "projects", `${id}.jsonl`);
  await writeFile(rollout, event("session_meta", { cwd, id }) + event("token_usage_record", { thread_token_usage: counters(24, 6) }));
  await writeFile(log, JSON.stringify({ type: "assistant", cwd, message: { id: "msg_1", usage: counters(60, 10) } }) + "\n");
  const env = { ...process.env, CODEX_HOME: codex, CLAUDE_CONFIG_DIR: claude };
  const child = run(cwd, env, cli, "dev", "app.solui", "site", "0");
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  let output = "", errors = "";
  child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
  child.stderr.setEncoding("utf8").on("data", chunk => { errors += chunk; });
  async function seen(pattern) {
    const deadline = Date.now() + 8_000;
    while (!pattern.test(output) && child.exitCode === null && Date.now() < deadline) await wait(40);
    assert.match(output, pattern, errors || String(pattern));
  }
  await seen(/^http:\/\/127\.0\.0\.1:\d+\//);
  await seen(/\[SOLUI metrics\] Codex: 30 session tokens.*Claude Code: 70 session tokens.*Tests: pending.*Rough savings: waiting for tokens since attachment/);
  await seen(/Preferences reference benchmark \(separate from your session\).*HTML\/CSS\/JS: 4\.0% fewer tokens/);
  await seen(/HTML\/CSS\/JS\s*\| ~20,830 estimated\s*\| ~830 saved/);
  await seen(/React \+ MUI\s*\| ~20,380 estimated\s*\| ~380 saved/);
  await appendFile(rollout, event("token_usage_record", { thread_token_usage: counters(480_000, 23_120) }));
  await seen(/Codex: 503,120 session tokens \(\+503,090 since attached\).*Rough savings if Preferences benchmark rates apply: HTML\/CSS\/JS ~21,000 saved; React \+ MUI ~9,500 saved/);
  await appendFile(log, JSON.stringify({ type: "assistant", cwd, message: { id: "msg_2", usage: counters(9_000, 1_000) } }) + "\n");
  await seen(/Claude Code: 10,070 session tokens.*Rough savings if Preferences benchmark rates apply: Codex \(HTML\/CSS\/JS ~21,000 saved; React \+ MUI ~9,500 saved\) · Claude Code \(HTML\/CSS\/JS ~410 saved; React \+ MUI ~190 saved\)/);
  assert.doesNotMatch(output, /no comparable task selected/);
  const response = await fetch(output.match(/^http:\/\/127\.0\.0\.1:\d+\//)[0]);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Preview is working/);
});

test("preview uses a verified task estimate in range and a rough projection outside it", { timeout: 22_000 }, async t => {
  await mkdir(".solui", { recursive: true });
  const cwd = resolve(await mkdtemp(join(".solui", "savings-preview-")));
  const home = join(cwd, "codex-home");
  const sessions = join(home, "sessions");
  const checks = join(cwd, ".solui", "metrics");
  await mkdir(sessions, { recursive: true });
  await mkdir(checks, { recursive: true });
  await writeFile(join(cwd, "app.solui"), 'app demo "Demo" version=1 { page home "Home" { heading title "Preview"; } }');
  await writeFile(join(cwd, "solui.metrics.toon"), "task: preferences-generation-and-revision\n");
  const log = join(sessions, `rollout-2026-12-29-${id}.jsonl`);
  const use = (input, output, cached) => event("token_usage_record", {
    model: "gpt-6.2-sol", thread_token_usage: { ...counters(input, output), cached_input_tokens: cached },
  });
  await writeFile(log, event("session_meta", { cwd, id }) + use(100, 10, 10));
  const child = run(cwd, { ...process.env, CODEX_HOME: home, CLAUDE_CONFIG_DIR: join(cwd, "empty") }, cli, "dev", "app.solui", "site", "0");
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  let output = "", errors = "";
  child.stdout.setEncoding("utf8").on("data", data => { output += data; });
  child.stderr.setEncoding("utf8").on("data", data => { errors += data; });
  async function seen(pattern) {
    const deadline = Date.now() + 6_000;
    while (!pattern.test(output) && child.exitCode === null && Date.now() < deadline) await wait(35);
    assert.match(output, pattern, errors || String(pattern));
  }
  async function pass() {
    const now = Date.now();
    await writeFile(join(checks, `${now}-${id}.json`), JSON.stringify({ startedAt: now, state: "passed", views: 3 }));
  }
  await seen(/110 session tokens \(10 cached input\)/);
  await appendFile(log, event("event_msg", { type: "task_started" }) + use(19_100, 1_010, 18_000));
  await seen(/20,110 session tokens \(18,000 cached input\) \(\+20,000 since attached\).*Rough savings if Preferences benchmark rates apply/);
  assert.doesNotMatch(output, /at the verified checkpoint/);
  await pass();
  await seen(/20,110 session tokens.*Tests: passed.*Estimated savings at 20,000-token check: HTML\/CSS\/JS ~830 saved; React \+ MUI ~380 saved/);
  await seen(/at the verified checkpoint[^\n]+\n[^\n]+\n\s+SOLUI\s+\| 20,000 measured/);
  await appendFile(log, use(21_100, 1_010, 18_200));
  await seen(/22,110 session tokens.*Estimated savings at 20,000-token check: HTML\/CSS\/JS ~830 saved/);
  await appendFile(log, event("event_msg", { type: "task_started" }) + use(2_145_303, 17_476, 2_069_180));
  await seen(/2,162,779 session tokens \(2,069,180 cached input\).*Rough savings if Preferences benchmark rates apply: HTML\/CSS\/JS ~90,000 saved; React \+ MUI ~41,000 saved/);
  await pass();
  await seen(/2,162,779 session tokens.*Tests: passed.*Rough savings if Preferences benchmark rates apply: HTML\/CSS\/JS ~90,000 saved; React \+ MUI ~41,000 saved/);
  assert.equal(output.match(/at the verified checkpoint/g).length, 1);
});
