import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { compile, compactSource, formatLayoutRows, parse, predictLayout } from "../dist/index.js";
import { spatialCase } from "./spatial-cases.mjs";

const [binary, modelFile, model, output, n = "3"] = process.argv.slice(2);
const repeats = Number(n);
if (!binary || !modelFile || !model || !output || !Number.isInteger(repeats) || repeats < 1 || repeats > 20) {
  throw new Error("Usage: node benchmark/spatial-model.mjs <llama-server> <model.gguf> <label> <new-report.json> [seeds]");
}
const researchSources = ["examples/appointment.solui", "examples/workboard.solui", "examples/availability.solui", "examples/directory.solui"];
const guide = "SOLUI stack elements are boxes. style assigns declarations to an element ID. A style's x and y locate a child with position=absolute in its nearest positioned ancestor; width and height are CSS pixels when numeric. bg is fill. At compact applies below 600px. Other declarations keep their values.";
const systems = "Answer questions about layouts from text. Put answers in a JSON object called answers, keyed q1, q2 and so on. Rectangles are [x,y,width,height]. Do not run or render anything.";
const maxTokens = 300;
const device = process.env.SOLUI_BENCH_DEVICE ?? "Vulkan1";
const protocol = "spatial-model-v3";
const inlineGuide = "A SOLUI stack is a box. In @position=absolute, @x and @y are offsets from the nearest positioned ancestor. Numeric @width and @height are pixels. @bg is fill.";
const started = new Date().toISOString();
const port = await new Promise((resolve, reject) => {
  const listener = createServer().once("error", reject).listen(0, "127.0.0.1", () => {
    const port = listener.address().port;
    listener.close(error => error ? reject(error) : resolve(port));
  });
});
const origin = "http://127.0.0.1:" + port;
const server = spawn(binary, ["-m", modelFile, "--host", "127.0.0.1", "--port", String(port), "--no-webui",
  "--device", device, "-ngl", "99", "-c", "8192", "-np", "1", "--reasoning", "off"], { windowsHide: true });
let failure;
let tail = "";
server.on("error", error => { failure = error; });
server.stdout.resume();
server.stderr.on("data", data => { tail = (tail + data).slice(-3000); });
const stopped = new Promise(resolve => server.once("close", resolve));

async function ready() {
  for (let n = 0; n < 120; n++) {
    if (failure) throw failure;
    if (server.exitCode !== null) throw new Error(tail);
    const response = await fetch(origin + "/health", { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
    if (response?.ok) return;
    await delay(1000);
  }
  throw new Error("Timed out loading the local model");
}

async function post(path, data, timeout = 120000) {
  const response = await fetch(origin + path, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(data), signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(path + " " + response.status + " " + (await response.text()).slice(0, 500));
  return response.json();
}

async function count(content) {
  const result = await post("/tokenize", { content, add_special: false }, 20000);
  if (!Array.isArray(result.tokens)) throw new Error("Missing tokenizer evidence");
  return result.tokens.length;
}

function tuple(node) {
  return [node.kind, node.id, node.props, node.children.map(tuple)];
}

async function ask(seed, task, representation, source, questions, expected, documentation = "") {
  const prompt = [documentation, source, "Questions:", ...questions.map((question, index) => (index + 1) + ". " + question)]
    .filter(Boolean).join("\n");
  const start = performance.now();
  const run = { seed, task, representation, prompt, expected, guideTokens: await count(documentation) };
  try {
    const promptAnswers = Object.fromEntries(expected.map((value, i) => ["q" + (i + 1),
      Array.isArray(value) ? { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 } : { type: typeof value }]));
    const response = await post("/v1/chat/completions", {
      messages: [{ role: "system", content: systems }, { role: "user", content: prompt }],
      seed, temperature: 0.15, cache_prompt: false, max_tokens: maxTokens, json_schema: {
        type: "object", required: ["answers"], additionalProperties: false,
        properties: { answers: { type: "object", properties: promptAnswers, required: Object.keys(promptAnswers), additionalProperties: false } },
      },
    });
    run.answer = response.choices[0].message.content;
    run.finish = response.choices[0].finish_reason;
    run.usage = { input: response.usage.prompt_tokens, output: response.usage.completion_tokens };
    const parsed = JSON.parse(run.answer);
    run.correct = expected.map((answer, index) => JSON.stringify(parsed.answers?.["q" + (index + 1)]) === JSON.stringify(answer));
  } catch (error) {
    run.error = String(error);
    run.correct = expected.map(() => false);
  }
  run.elapsedMs = performance.now() - start;
  return run;
}

function viewText(source, width) {
  const app = compile(source, { spatial: true });
  const report = predictLayout(app, { id: "frame", views: [{ width, height: 800 }] });
  const frame = report.results[0].elements[0][3];
  return "Boxes relative to frame (id x y width height fill):\n" +
    report.results[0].elements.map(([id, , , [x, y, w, h], , , paint]) =>
      [id, Number((x - frame[0]).toFixed(1)), Number((y - frame[1]).toFixed(1)), w, h, paint.bg].join(" ")).join("\n");
}

async function digest(file) {
  const sha = createHash("sha256");
  for await (const chunk of createReadStream(file)) sha.update(chunk);
  return sha.digest("hex");
}

try {
  await ready();
  const tokenCounts = [];
  for (const path of researchSources) {
    const source = await readFile(path, "utf8");
    const tree = parse(source);
    const variants = { original: source, compact: compactSource(source), positionalTuples: JSON.stringify(tuple(tree)) };
    const projection = predictLayout(compile(source, { spatial: true }));
    const planFormats = { json: JSON.stringify(projection), rows: formatLayoutRows(projection) };
    tokenCounts.push({ path, variants: Object.fromEntries(await Promise.all(Object.entries(variants).map(async ([id, value]) =>
      [id, { characters: value.length, tokens: await count(value) }]))),
      plans: Object.fromEntries(await Promise.all(Object.entries(planFormats).map(async ([id, value]) =>
        [id, { characters: value.length, tokens: await count(value) }]))),
    });
  }
  const runs = [];
  for (let seed = 0; seed < repeats; seed++) {
    const fixture = spatialCase(seed);
    const staticCases = [
      ["svg", fixture.svg, ""],
      ["solui", fixture.source, guide],
      ["solui-plan", fixture.source + "\n" + viewText(fixture.source, 800), guide],
      ["plan", viewText(fixture.source, 800), ""],
      ["solui-inline", fixture.inline, inlineGuide],
    ];
    for (let i = 0; i < staticCases.length; i++) {
      const [name, body, doc] = staticCases[(i + seed) % staticCases.length];
      runs.push(await ask(seed, "static", name, body, fixture.questions, fixture.answers, doc));
    }
    const questions = [
      "At 390px viewport width, what is the x,y,width,height of coral relative to frame?",
      "At 800px viewport width, what is the x,y,width,height of coral relative to frame?",
      "What is the frame's width at 390px viewport width?",
    ];
    const expected = [fixture.phone.coral, fixture.base.coral, fixture.phone.frame[2]];
    const responsive = [
      ["solui", fixture.source],
      ["solui-plan", fixture.source + "\n390px: " + viewText(fixture.source, 390) + "\n800px: " + viewText(fixture.source, 800)],
    ];
    for (let i = 0; i < responsive.length; i++) {
      const [name, body] = responsive[(i + seed) % responsive.length];
      runs.push(await ask(seed, "responsive", name, body, questions, expected, guide));
    }
  }
  const summary = {};
  for (const run of runs) {
    const key = run.task + ":" + run.representation;
    const record = summary[key] ??= { attempts: 0, passes: 0, correct: 0, questions: 0, input: 0, output: 0, missingUsage: 0, elapsedMs: 0 };
    record.attempts++;
    if (run.correct.every(Boolean)) record.passes++;
    record.correct += run.correct.filter(Boolean).length;
    record.questions += run.expected.length;
    record.elapsedMs += run.elapsedMs;
    record.input += run.usage?.input ?? 0;
    record.output += run.usage?.output ?? 0;
    if (!run.usage) record.missingUsage++;
  }
  const result = { protocol, started, model, device, repeats, maxTokens, system: systems, tokenizer: "GGUF /tokenize",
    serverVersion: spawnSync(binary, ["--version"], { encoding: "utf8", windowsHide: true }).stderr?.trim(),
    modelSha256: await digest(modelFile), benchmarkSha256: await digest(new URL(import.meta.url)), tokenCounts, summary, runs };
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ model, tokenCounts, summary }));
} finally {
  server.kill();
  await stopped;
}
