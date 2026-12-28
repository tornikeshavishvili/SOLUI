import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { compile, compactSource, formatLayoutRows, parse, predictLayout, replaceProperty } from "../dist/index.js";
import { gridCase, nestedCase, spatialCase } from "./spatial-cases.mjs";
import { layoutTable } from "./spatial-tables.mjs";
import { layoutRecords } from "./spatial-records.mjs";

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
const withRelations = process.env.SOLUI_SPATIAL_RELATIONS === "1";
const withGrid = process.env.SOLUI_SPATIAL_GRID === "1";
const withNested = process.env.SOLUI_SPATIAL_NESTED === "1";
const withTables = process.env.SOLUI_SPATIAL_TABLE === "1";
const withRecords = process.env.SOLUI_SPATIAL_RECORDS === "1";
const firstSeed = Number(process.env.SOLUI_SPATIAL_SEED ?? 0);
if (!Number.isInteger(firstSeed) || firstSeed < 0 || firstSeed + repeats > 32) throw new Error("Invalid spatial seed range");
const protocol = withRecords ? "spatial-model-v8" : withTables ? "spatial-model-v7" : withNested ? "spatial-model-v6" : withGrid ? "spatial-model-v5" :
  withRelations ? "spatial-model-v4" : "spatial-model-v3";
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
  const report = predictLayout(app, { id: "frame", origin: "frame", views: [{ width, height: 800 }] });
  return "Boxes relative to frame (id x y width height fill):\n" +
    report.results[0].elements.map(([id, , , [x, y, w, h], , , paint]) =>
      [id, x, y, w, h, paint.bg].join(" ")).join("\n");
}

function tableCases(source, widths) {
  const projection = predictLayout(compile(source, { spatial: true }), {
    id: "frame", origin: "frame", views: widths.map(width => ({ width, height: 800 })),
  });
  const guide = "Rectangle coordinates are relative to the origin. Moves relative to a parent change its local offset.";
  return [
    ...(withTables ? [["solui-table", layoutTable(projection), guide], ["solui-geometry", layoutTable(projection, true), guide]] : []),
    ...(withRecords ? [["solui-records", layoutRecords(projection), guide + " Each v-label names a viewport."]] : []),
  ];
}

function relationsForSolui(source, targetX) {
  const opts = { id: "frame", views: [{ width: 800, height: 800 }], relations: [{ from: "amber", to: "teal" }] };
  const report = predictLayout(compile(source, { spatial: true }), opts);
  const old = report.results[0].elements.find(([id]) => id === "teal");
  const frame = report.results[0].elements[0][3];
  const revision = replaceProperty(source, "teal", "@x", Number((old[3][0] - frame[0]).toFixed(1)), targetX);
  const candidate = predictLayout(compile(revision.source, { spatial: true }), opts);
  return evidenceText(report.results[0].relations[0][4], candidate.results[0].relations[0][6], targetX);
}

function svgBoxes(markup) {
  return new Map([...markup.matchAll(/<rect\b([^<>]*)\/>/g)].map(([, attributes]) => {
    const values = Object.fromEntries([...attributes.matchAll(/([a-z]+)="([^"]*)"/g)].map(([, key, value]) => [key, value]));
    const box = [values.x, values.y, values.width, values.height].map(Number);
    if (!box.every(Number.isFinite)) throw new Error("SVG geometry benchmark expects explicit rect attributes");
    return [values.id, box];
  }));
}

function relationsForSvg(original, revision) {
  const current = svgBoxes(original);
  const candidate = svgBoxes(revision);
  const [x, , w] = current.get("amber");
  const [tx] = current.get("teal");
  const [x1, y1, w1, h1] = candidate.get("amber");
  const [x2, y2, w2, h2] = candidate.get("teal");
  const overlap = Math.min(x1 + w1, x2 + w2) > Math.max(x1, x2) && Math.min(y1 + h1, y2 + h2) > Math.max(y1, y2);
  return evidenceText(tx - x - w, overlap, x2);
}

function evidenceText(gap, overlap, targetX) {
  return "Derived from the layout: current horizontal gap amber to teal = " + gap +
    "px. If teal's x is " + targetX + "px, amber and teal overlap = " + overlap + ".";
}

async function digest(file) {
  const sha = createHash("sha256");
  for await (const chunk of createReadStream(file)) sha.update(chunk);
  return sha.digest("hex");
}

function compareStatic(runs, task, candidate, baseline = "svg") {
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

try {
  await ready();
  const tokenCounts = [];
  for (const path of researchSources) {
    const source = await readFile(path, "utf8");
    const tree = parse(source);
    const variants = { original: source, compact: compactSource(source), positionalTuples: JSON.stringify(tuple(tree)) };
    const projection = predictLayout(compile(source, { spatial: true }));
    const planFormats = { json: JSON.stringify(projection), rows: formatLayoutRows(projection),
      ...(withTables && { table: layoutTable(projection), geometry: layoutTable(projection, true) }),
      ...(withRecords && { records: layoutRecords(projection) }) };
    tokenCounts.push({ path, variants: Object.fromEntries(await Promise.all(Object.entries(variants).map(async ([id, value]) =>
      [id, { characters: value.length, tokens: await count(value) }]))),
      plans: Object.fromEntries(await Promise.all(Object.entries(planFormats).map(async ([id, value]) =>
        [id, { characters: value.length, tokens: await count(value) }]))),
    });
  }
  const runs = [];
  const reportCases = withTables || withRecords;
  for (let seed = firstSeed; seed < firstSeed + repeats; seed++) {
    const fixture = spatialCase(seed);
    const staticCases = [
      ["svg", fixture.svg, ""],
      ["solui", fixture.source, guide],
      ["solui-plan", fixture.source + "\n" + viewText(fixture.source, 800), guide],
      ["plan", viewText(fixture.source, 800), ""],
      ["solui-inline", fixture.inline, inlineGuide],
      ...(reportCases ? tableCases(fixture.inline, [800]) : []),
    ];
    if (withRelations) {
      const svg = fixture.svg + "\n" + relationsForSvg(fixture.svg, fixture.revisedSvg);
      const solui = fixture.inline + "\n" + relationsForSolui(fixture.inline, fixture.revised.teal[0]);
      staticCases.push(["svg-relations", svg, ""], ["solui-relations", solui, inlineGuide]);
    }
    for (let i = 0; i < staticCases.length; i++) {
      const [name, body, doc] = staticCases[(i + seed) % staticCases.length];
      runs.push(await ask(seed, "static", name, body, fixture.questions, fixture.answers, doc));
    }
    if (withNested) {
      const nested = nestedCase(seed);
      const projected = formatLayoutRows(predictLayout(compile(nested.source, { spatial: true }), {
        id: "frame", origin: "frame", views: [{ width: 800, height: 800 }],
      }));
      const variants = [
        ["svg", nested.svg, ""],
        ["solui-inline", nested.source, inlineGuide],
        ["solui-rows", projected, "The box table gives each rectangle relative to the named origin. Moves relative to a parent change its local offset."],
        ...(reportCases ? tableCases(nested.source, [800]) : []),
      ];
      for (let i = 0; i < variants.length; i++) {
        const [name, body, doc] = variants[(i + seed) % variants.length];
        runs.push(await ask(seed, "nested", name, body, nested.questions, nested.answers, doc));
      }
    }
    const questions = [
      "At 390px viewport width, what is the x,y,width,height of coral relative to frame?",
      "At 800px viewport width, what is the x,y,width,height of coral relative to frame?",
      "What is the frame's width at 390px viewport width?",
    ];
    const expected = [fixture.phone.coral, fixture.base.coral, fixture.phone.frame[2]];
    const responsive = [
      ["solui", fixture.source, guide],
      ["solui-plan", fixture.source + "\n390px: " + viewText(fixture.source, 390) + "\n800px: " + viewText(fixture.source, 800), guide],
      ...(reportCases ? tableCases(fixture.source, [390, 800]) : []),
    ];
    for (let i = 0; i < responsive.length; i++) {
      const [name, body, doc] = responsive[(i + seed) % responsive.length];
      runs.push(await ask(seed, "responsive", name, body, questions, expected, doc));
    }
    if (withGrid) {
      const fixture = gridCase(seed % 2 === 1, seed);
      const questions = [
        "At 390px viewport width, what is the x,y,width,height of teal relative to frame?",
        "At 800px viewport width, which of amber, teal and coral is farthest to the right?",
        "What is the viewport-dependent frame width at 390px?",
      ];
      const expected = [fixture.phone.teal, seed % 2 ? "amber" : "coral", fixture.phone.frame[2]];
      const gridGuide = "SOLUI grid columns divide inner width evenly after subtracting gaps. The compact override applies through 599px. Numeric dimensions are CSS pixels. Logical first column is rightmost in RTL.";
      const variants = [
        ["html-css", fixture.html, ""],
        ["solui", fixture.source, gridGuide],
        ["solui-plan", fixture.source + "\n390px: " + viewText(fixture.source, 390) + "\n800px: " + viewText(fixture.source, 800), gridGuide],
        ...(reportCases ? tableCases(fixture.source, [390, 800]) : []),
      ];
      for (let i = 0; i < variants.length; i++) {
        const [name, body, doc] = variants[(i + seed) % variants.length];
        runs.push(await ask(seed, "responsive-grid", name, body, questions, expected, doc));
      }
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
  const result = { protocol, started, model, device, firstSeed, repeats, maxTokens, system: systems, tokenizer: "GGUF /tokenize",
    serverVersion: spawnSync(binary, ["--version"], { encoding: "utf8", windowsHide: true }).stderr?.trim(),
    modelSha256: await digest(modelFile), benchmarkSha256: await digest(new URL(import.meta.url)),
    fixturesSha256: await digest(new URL("./spatial-cases.mjs", import.meta.url)),
    plannerSha256: await digest(new URL("../dist/spatial.js", import.meta.url)), tokenCounts, summary,
    ...(withTables && { tableSha256: await digest(new URL("./spatial-tables.mjs", import.meta.url)) }),
    ...(withRecords && { recordsSha256: await digest(new URL("./spatial-records.mjs", import.meta.url)) }),
    staticComparisons: [
      ...["solui-inline", "solui-plan", "plan"].map(arm => compareStatic(runs, "static", arm)),
      ...(withNested ? ["solui-inline", "solui-rows"].map(arm => compareStatic(runs, "nested", arm)) : []),
      ...[...(withTables ? ["solui-table", "solui-geometry"] : []), ...(withRecords ? ["solui-records"] : [])].flatMap(arm => [
        compareStatic(runs, "static", arm),
        ...(withNested ? [compareStatic(runs, "nested", arm), compareStatic(runs, "nested", arm, "solui-rows")] : []),
      ]),
    ],
    runs };
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({ model, tokenCounts, summary }));
} finally {
  server.kill();
  await stopped;
}
