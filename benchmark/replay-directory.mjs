import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { firefox, webkit } from "playwright";
import { assessDirectory, directoryCopy } from "./directory-case.mjs";
import { previewArtifact } from "./artifact-preview.mjs";

const [reportPath, ...cohorts] = process.argv.slice(2);
if (!reportPath || !cohorts.length) throw new Error("Usage: node benchmark/replay-directory.mjs <report.json> <paired-workspace> [...]");

const cases = [];
const experiments = [];
for (const root of cohorts) {
  const metadata = JSON.parse(await readFile(join(root, "metadata.json"), "utf8"));
  const runs = JSON.parse(await readFile(join(root, "runs.json"), "utf8"));
  const dirs = await Promise.all((await readdir(root, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && /^(solui|html-css-js|react-mui)-/.test(entry.name))
    .map(async entry => ({ name: entry.name, created: (await stat(join(root, entry.name))).birthtimeMs })));
  dirs.sort((a, b) => a.created - b.created);
  const names = new Set(dirs.map(dir => dir.name));
  const hasManifest = runs.every(run => names.has(run.artifactDirectory)) && new Set(runs.map(run => run.artifactDirectory)).size === runs.length;
  const hasUniqueOrder = dirs.length === runs.length && !dirs.some((dir, index) => dir.created === dirs[index - 1]?.created);
  if (metadata.task !== "arabic-directory-generation-and-targeted-revision" || !metadata.persistentStatus ||
    runs.length !== metadata.repeats * 3 || (!hasManifest && !hasUniqueOrder)) {
    throw new Error("A completed directory cohort with identifiable artifacts is required: " + root);
  }
  experiments.push({ model: metadata.model, protocol: metadata.protocol, compilerSha256: metadata.compilerSha256,
    runnerSha256: metadata.runnerSha256, accepted: runs.filter(run => run.verified).length });
  for (const [index, run] of runs.entries()) {
    const name = hasManifest ? run.artifactDirectory : dirs[index].name;
    if (!name.startsWith(run.stack + "-")) throw new Error("Unexpected artifact order at " + run.id);
    if (!run.verified) continue;
    const output = join(root, name);
    const files = {};
    const assets = ["index.html", "app.js"];
    if (run.stack !== "react-mui") assets.push("app.css");
    if (run.stack === "solui") assets.push("host.js", "roboto.woff2");
    for (const file of assets) {
      files[file] = createHash("sha256").update(await readFile(join(output, file))).digest("hex");
    }
    cases.push({ id: run.id, model: run.model, stack: run.stack, pair: run.pair, artifact: name, output, files });
  }
}
if (!cases.length) throw new Error("No accepted artifacts were found.");

const engines = await Promise.all([firefox, webkit].map(async engine => {
  const browser = await engine.launch();
  const results = [];
  try {
    for (const item of cases) {
      const boundary = await previewArtifact(item.output, true);
      try {
        for (const viewport of [{ width: 360, height: 780 }, { width: 1200, height: 800 }]) {
          const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
          try {
            await context.route("**/*", route =>
              new URL(route.request().url()).origin === new URL(boundary.url).origin ? route.continue() : route.abort());
            const page = await context.newPage();
            page.setDefaultTimeout(2500);
            const errors = [];
            page.on("pageerror", error => errors.push(error.message));
            await page.addInitScript(() => {
              window.securityViolations = [];
              document.addEventListener("securitypolicyviolation", event => window.securityViolations.push(event.effectiveDirective));
            });
            await page.goto(boundary.url);
            const contrast = [];
            const manual = new Set();
            const defects = await assessDirectory(page, viewport, directoryCopy.revision, manual, undefined, {
              checkRenderedText: true,
              inputChecks: contrast,
              holdEditorial: boundary.directory.holdEditorial,
              persistentStatus: true,
              copyDiagnostics: true,
            });
            const securityViolations = await page.evaluate(() => [...new Set(window.securityViolations)]);
            results.push({ id: item.id, width: viewport.width, height: viewport.height, defects, manualChecks: [...manual],
              errors, securityViolations, contrast });
          } finally { await context.close(); }
        }
      } finally {
        await new Promise(resolve => boundary.server.close(resolve));
        boundary.directory.close();
      }
    }
    return { engine: engine.name(), version: browser.version(), results };
  } finally { await browser.close(); }
}));
await writeFile(reportPath, JSON.stringify({
  preview: "Same artifact server and content security policy as the paired benchmark",
  experiments,
  comparedRevision: directoryCopy.revision,
  cases: cases.map(({ output, ...evidence }) => evidence),
  engines,
}, null, 2) + "\n");
for (const { engine, results } of engines) {
  const failed = results.filter(result => result.defects.length || result.errors.length || result.securityViolations.length);
  console.log(engine, results.length - failed.length, results.length, "manual checks", results.filter(result => result.manualChecks.length).length);
  for (const item of failed) console.log(item.id, item.width, item.defects, item.errors, item.securityViolations);
  if (failed.length) process.exitCode = 1;
}
