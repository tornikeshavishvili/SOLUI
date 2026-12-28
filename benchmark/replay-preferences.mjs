import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { firefox, webkit } from "playwright";
import { previewArtifact } from "./artifact-preview.mjs";
import { assessPreferences, preferencesCopy } from "./preferences.mjs";

const [reportPath, ...cohorts] = process.argv.slice(2);
if (!reportPath || !cohorts.length) {
  throw new Error("Usage: node benchmark/replay-preferences.mjs <report.json> <paired-workspace> [...]");
}
const tasks = new Set(["preferences-generation-and-revision", "seeded-mobile-clipping-repair", "seeded-form-state-repair"]);
const cases = [];
const experiments = [];
for (const root of cohorts) {
  const metadata = JSON.parse(await readFile(join(root, "metadata.json"), "utf8"));
  const runs = JSON.parse(await readFile(join(root, "runs.json"), "utf8"));
  const encoding = metadata.encodingComparison;
  const four = ["solui", "solui-compact", "html-css-js", "react-mui"];
  const stacks = encoding
    ? encoding.mode === "direct" ? ["solui", "solui-compact", "solui-plain"] :
      encoding.mode === "syntax" || encoding.mode === undefined && runs.length === metadata.repeats * 2 ? four.slice(0, 2) : four
    : four.filter(stack => stack !== "solui-compact");
  if (!tasks.has(metadata.task) || runs.length !== metadata.repeats * stacks.length ||
    stacks.some(stack => new Set(runs.filter(run => run.stack === stack).map(run => run.pair)).size !== metadata.repeats)) {
    throw new Error("Expected a completed Preferences cohort in " + root);
  }
  const accepted = runs.filter(run => run.verified);
  experiments.push({ model: metadata.model, task: metadata.task, protocol: metadata.protocol,
    compilerSha256: metadata.compilerSha256, runnerSha256: metadata.runnerSha256, accepted: accepted.length });
  const expected = metadata.task === "preferences-generation-and-revision" ? preferencesCopy.revision : preferencesCopy.original;
  for (const run of accepted) {
    if (!/^(solui(?:-compact|-plain)?|react-mui|html-css-js)-[a-zA-Z0-9]+$/.test(run.artifactDirectory) ||
        !run.artifactDirectory.startsWith(run.stack + "-")) throw new Error("Invalid artifact directory for " + run.id);
    const output = join(root, run.artifactDirectory);
    const names = ["index.html", "app.js"];
    if (run.stack !== "react-mui") names.push("app.css");
    if (run.stack.startsWith("solui")) names.push("roboto.woff2");
    const files = Object.fromEntries(await Promise.all(names.map(async file =>
      [file, createHash("sha256").update(await readFile(join(output, file))).digest("hex")])));
    cases.push({ id: run.id, protocol: run.protocol, stack: run.stack, pair: run.pair, expected, output, files });
  }
}
if (!cases.length) throw new Error("No accepted artifacts were found.");

const engines = await Promise.all([firefox, webkit].map(async engine => {
  const browser = await engine.launch();
  const results = [];
  try {
    for (const item of cases) {
      const boundary = await previewArtifact(item.output);
      try {
        const origin = new URL(boundary.url).origin;
        for (const viewport of [{ width: 360, height: 780 }, { width: 1200, height: 800 }]) {
          const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
          try {
            await context.route("**/*", route =>
              new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
            const page = await context.newPage();
            page.setDefaultTimeout(2500);
            const errors = [];
            const manualChecks = new Set();
            page.on("pageerror", error => errors.push(error.message));
            page.on("console", message => {
              if (message.text().includes("Content Security Policy")) errors.push(message.text());
            });
            await page.goto(boundary.url);
            const defects = await assessPreferences(page, viewport, item.expected, boundary.url, manualChecks);
            results.push({ id: item.id, protocol: item.protocol, viewport, defects, errors, manualChecks: [...manualChecks] });
          } finally { await context.close(); }
        }
      } finally { await new Promise(resolve => boundary.server.close(resolve)); }
    }
    return { engine: engine.name(), version: browser.version(), results };
  } finally { await browser.close(); }
}));
const results = engines.flatMap(engine => engine.results);
const failed = results.filter(result => result.defects.length || result.errors.length);
await writeFile(reportPath, JSON.stringify({ experiments, cases: cases.map(({ output, ...item }) => item), engines }, null, 2) + "\n");
console.log(JSON.stringify({ artifacts: cases.length, views: results.length, failed: failed.length,
  manualChecks: results.filter(result => result.manualChecks.length).length }));
if (failed.length) process.exitCode = 1;
