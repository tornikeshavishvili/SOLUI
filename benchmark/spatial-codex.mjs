import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { compile, formatLayoutRows, predictLayout } from "../dist/index.js";
import { codexTrial } from "./codex-trial.mjs";
import { gridCase, nestedCase, spatialCase } from "./spatial-cases.mjs";
import { contentCase } from "./spatial-content.mjs";
import { compositionCases } from "./spatial-composition.mjs";
import { compareStatic } from "./spatial-score.mjs";

const [clientPath, model, output] = process.argv.slice(2);
if (!clientPath || !model || !output) {
  throw new Error("Usage: node benchmark/spatial-codex.mjs <installed-codex.js> <model> <new-report.json>");
}

const firstSeed = Number(process.env.SOLUI_SPATIAL_SEED ?? 6);
if (!Number.isInteger(firstSeed) || firstSeed < 0 || firstSeed > 26) throw new Error("Invalid spatial seed range");
const seeds = Array.from({ length: 6 }, (_, index) => firstSeed + index);
const contentOnly = process.env.SOLUI_SPATIAL_CONTENT_ONLY === "1";
const compositionOnly = process.env.SOLUI_SPATIAL_COMPOSITION_ONLY === "1";
if (contentOnly && compositionOnly) throw new Error("Select one focused spatial comparison");
const guide = "A SOLUI stack is a box. With position=absolute, x and y are offsets from the nearest positioned ancestor. Numeric dimensions are CSS pixels. bg is fill. Inline @ properties style the element. A page supplies a main container.";
const gridGuide = "Grid columns divide the content width evenly after gaps. At compact applies below 600px. Column one is on the right in RTL. Numeric dimensions are CSS pixels.";
const rowsGuide = "The box table gives x,y,width,height relative to the named origin. A proposed move relative to a parent changes the corresponding local offset.";
const system = "Answer each question from the supplied representation only. Do not render, run programs, or access files. Return only JSON with a single answers object keyed by the question identifiers. Rectangles are [x,y,width,height].";
const desktop = { width: 844, height: 390 };
const phone = { width: 390, height: 844 };
const baselines = { static: "svg", nested: "svg", composition: "svg", "responsive-grid": "html-css", "responsive-content": "solui-source" };
const modelVersion = spawnSync(process.execPath, [clientPath, "--version"], { encoding: "utf8", windowsHide: true });
if (modelVersion.status !== 0) throw new Error("Could not identify the installed Codex version.");

function plan(source, views) {
  const app = compile(source, { spatial: true });
  return formatLayoutRows(predictLayout(app, { id: "frame", origin: "frame", views }));
}

const content = contentOnly ? await contentCase([phone, desktop]) : undefined;
const composition = compositionOnly ? await compositionCases() : undefined;
const layouts = composition ? { composition: composition.fixtures } : content ? { "responsive-content": [content.fixture] } : {
  static: seeds.map(seed => {
    const fixture = spatialCase(seed);
    return { seed, questions: fixture.questions, expected: fixture.answers, bodies: {
      svg: fixture.svg, "solui-source": fixture.inline, "solui-rows": plan(fixture.inline, [desktop]),
    } };
  }),
  nested: seeds.map(seed => {
    const fixture = nestedCase(seed);
    return { seed, questions: fixture.questions, expected: fixture.answers, bodies: {
      svg: fixture.svg, "solui-source": fixture.source, "solui-rows": plan(fixture.source, [desktop]),
    } };
  }),
  "responsive-grid": seeds.map(seed => {
    const rtl = seed % 2 === 1;
    const fixture = gridCase(rtl, seed);
    return { seed, questions: [
      "In portrait (390x844), what is teal's rectangle relative to frame?",
      "In landscape (844x390), which of amber, teal and coral is farthest right?",
      "In portrait, what is frame's width in CSS pixels?",
      "In portrait, is teal entirely below amber?",
    ], expected: [fixture.phone.teal, rtl ? "amber" : "coral", fixture.phone.frame[2], true], bodies: {
      "html-css": fixture.html, "solui-source": fixture.source, "solui-rows": plan(fixture.source, [phone, desktop]),
    } };
  }),
};

const hashes = Object.fromEntries(await Promise.all([
  "spatial-codex.mjs", "spatial-cases.mjs", "spatial-score.mjs", "codex-trial.mjs", "../dist/spatial.js",
  ...(content ? ["spatial-content.mjs"] : []),
  ...(composition ? ["spatial-composition.mjs", "../dist/compiler.js", "../styles/material.css"] : []),
].map(async file => [file, createHash("sha256").update(await readFile(new URL(file, import.meta.url))).digest("hex")])));
const report = {
  protocol: composition ? "spatial-codex-composition-v1" : content ? "spatial-codex-content-v1" : "spatial-codex-v1",
  started: new Date().toISOString(), model, effort: "medium", inference: modelVersion.stdout.trim(),
  ...(composition ? { composition: composition.evidence } : content ? { content: content.evidence } : { firstSeed, seeds }),
  views: composition ? [composition.evidence.view] : [phone, desktop], system, hashes,
  batches: [], runs: [], summary: {}, comparisons: [], setup: {},
};
await writeFile(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
if ((composition ?? content)?.evidence.browserProof.some(view => !view.agrees)) throw new Error("The browser contradicted the authored answers.");
const client = await codexTrial(clientPath, model, { continuing: true });
const sessions = new Map();
try {
  for (const [index, [task, fixtures]] of Object.entries(layouts).entries()) {
    const baseline = baselines[task];
    const arms = [...new Set([baseline, "solui-source", "solui-rows"])];
    const responsive = task.startsWith("responsive-");
    for (let offset = 0; offset < arms.length; offset++) {
      const representation = arms[(index + offset) % arms.length];
      const session = (responsive ? "responsive/" : "static/") + representation;
      const calls = sessions.get(session) ?? [];
      sessions.set(session, calls);
      const documentation = representation === "solui-rows" ? rowsGuide : representation === "solui-source"
        ? guide + (task === "responsive-grid" ? " " + gridGuide : "") : "";
      const properties = {};
      const prompt = [documentation, ...fixtures.map(({ seed, bodies, questions, expected }) => {
        const lines = questions.map((question, q) => {
          const id = "s" + seed + "q" + (q + 1);
          properties[id] = Array.isArray(expected[q])
            ? { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 }
            : { type: typeof expected[q] };
          return id + " " + question;
        });
        return "Layout " + seed + "\n" + bodies[representation] + "\n" + lines.join("\n");
      })].filter(Boolean).join("\n\n");
      const schema = { type: "object", required: ["answers"], additionalProperties: false,
        properties: { answers: { type: "object", properties, required: Object.keys(properties), additionalProperties: false } } };
      const before = calls.length;
      const started = performance.now();
      const batch = { task, representation, prompt };
      let answers;
      try {
        const response = await client.ask([{ role: "system", content: system }, { role: "user", content: prompt }], calls, { json_schema: schema });
        batch.answer = response.answer;
        answers = JSON.parse(response.answer).answers;
      } catch (error) {
        batch.error = String(error);
      }
      batch.usage = calls[before] ?? null;
      batch.elapsedMs = Math.round(performance.now() - started);
      report.batches.push(batch);
      report.setup[session] = client.setup(calls) ?? null;
      let correct = 0;
      let questions = 0;
      for (const fixture of fixtures) {
        const actual = fixture.expected.map((_, q) => answers?.["s" + fixture.seed + "q" + (q + 1)] ?? null);
        const matched = fixture.expected.map((value, q) => JSON.stringify(value) === JSON.stringify(actual[q]));
        questions += matched.length;
        correct += matched.filter(Boolean).length;
        report.runs.push({ seed: fixture.seed, task, representation, expected: fixture.expected, actual, correct: matched });
      }
      report.summary[task + ":" + representation] = { correct, questions };
      await writeFile(output, JSON.stringify(report, null, 2) + "\n");
      console.log(JSON.stringify({ task, representation, correct, questions, elapsedMs: batch.elapsedMs, error: batch.error }));
    }
    for (const representation of arms.filter(arm => arm !== baseline)) {
      const result = compareStatic(report.runs, task, representation, baseline);
      if (responsive) delete result.passed;
      report.comparisons.push(result);
    }
  }
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report.comparisons));
} finally {
  await client.close();
}
