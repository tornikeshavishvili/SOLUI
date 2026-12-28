import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { firefox, webkit } from "playwright";
import { prepareBuild, publish, removeRedundantAssignment } from "../dist/index.js";
import { previewArtifact } from "./artifact-preview.mjs";
import { assessBooking, probeDateInput } from "./booking.mjs";
import { bookingNotice, revisedBookingNotice } from "./booking-locale.mjs";

const args = process.argv.slice(2);
const allowDateFallback = args.includes("--date-fallback");
const repairRedundant = args.includes("--repair-redundant");
const [reportPath, ...cohorts] = args.filter(arg => arg !== "--date-fallback" && arg !== "--repair-redundant");
if (!reportPath || !cohorts.length) {
  throw new Error("Usage: node benchmark/replay-booking.mjs [--date-fallback] [--repair-redundant] <report.json> <paired-workspace> [...]");
}

const cases = [];
const experiments = [];
const repairs = [];

async function repairDraft(run, directory) {
  for (const [index, round] of run.rounds.entries()) {
    if (round.revision || round.repairing || !round.tokens) continue;
    const answer = await readFile(join(directory, "answer-" + index + ".txt"), "utf8");
    let source;
    try {
      source = run.stack === "solui-plain" ? answer : JSON.parse(answer)?.source;
    } catch {
      continue;
    }
    if (typeof source !== "string") continue;
    const original = source;
    const removed = [];
    try {
      while (removed.length < 32) {
        const change = removeRedundantAssignment(source);
        if (!change) break;
        removed.push(change.removed);
        source = change.source;
      }
      if (!removed.length) continue;
      const output = await mkdtemp(join(".solui", "booking-redundant-"));
      await publish(output, await prepareBuild(source, {}));
      repairs.push({ id: run.id, attempt: index, removed,
        originalSha256: createHash("sha256").update(original).digest("hex"), sourceSha256: createHash("sha256").update(source).digest("hex") });
      return output;
    } catch (error) {
      if (!removed.length) continue;
      repairs.push({ id: run.id, attempt: index, removed, error: error.message });
      return;
    }
  }
  repairs.push({ id: run.id, removed: [] });
}

for (const root of cohorts) {
  const metadata = JSON.parse(await readFile(join(root, "metadata.json"), "utf8"));
  const runs = JSON.parse(await readFile(join(root, "runs.json"), "utf8"));
  const stacks = metadata.encodingComparison?.stacks ?? ["solui", "html-css-js", "react-mui"];
  if (metadata.task !== "mixed-locale-booking-generation-and-targeted-revision" ||
    runs.length !== metadata.repeats * stacks.length ||
    stacks.some(stack => new Set(runs.filter(run => run.stack === stack).map(run => run.pair)).size !== metadata.repeats)) {
    throw new Error("Expected a complete mixed-language booking cohort in " + root);
  }
  const accepted = runs.filter(run => run.verified);
  experiments.push({ model: metadata.model, protocol: metadata.protocol, compilerSha256: metadata.compilerSha256,
    runnerSha256: metadata.runnerSha256, accepted: accepted.length });
  for (const run of repairRedundant ? runs.filter(run => run.stack.startsWith("solui")) : accepted) {
    if (!/^(solui(?:-compact|-plain)?|react-mui|html-css-js)-[a-zA-Z0-9]+$/.test(run.artifactDirectory) ||
        !run.artifactDirectory.startsWith(run.stack + "-")) throw new Error("Invalid artifact directory for " + run.id);
    const directory = join(root, run.artifactDirectory);
    const output = repairRedundant ? await repairDraft(run, directory) : directory;
    if (!output) continue;
    const assets = ["index.html", "app.js"];
    if (run.stack !== "react-mui") assets.push("app.css");
    if (run.stack.startsWith("solui")) assets.push("roboto.woff2");
    const files = Object.fromEntries(await Promise.all(assets.map(async file =>
      [file, createHash("sha256").update(await readFile(join(output, file))).digest("hex")])));
    cases.push({ id: run.id, protocol: run.protocol, stack: run.stack, pair: run.pair, output, files });
  }
}
if (!cases.length && !repairRedundant) throw new Error("No accepted artifacts were found.");

const engines = await Promise.all([firefox, webkit].map(async engine => {
  const browser = await engine.launch();
  const results = [];
  try {
    const dateInputType = await probeDateInput(browser);
    for (const item of cases) {
      const protocol = item.protocol.replace(/(?:-compiler-edit)?(?:-codex(?:-continuing)?)?$/, "");
      const focusDiagnostics = ["paired-v48", "paired-v49", "paired-booking-encoding-v1", "paired-booking-encoding-v2"].includes(protocol);
      const submitDiagnostics = protocol === "paired-v47" || focusDiagnostics;
      const routeDiagnostics = ["paired-v44", "paired-v45"].includes(protocol) || submitDiagnostics;
      const twoBrowserProtocol = protocol === "paired-v42" || protocol === "paired-v43" || routeDiagnostics;
      const replayDateFallback = (allowDateFallback || twoBrowserProtocol) && dateInputType === "text";
      const boundary = await previewArtifact(item.output);
      try {
        for (const viewport of [{ width: 360, height: 780 }, { width: 1200, height: 800 }]) {
          const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
          try {
            const origin = new URL(boundary.url).origin;
            await context.route("**/*", route =>
              new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
            const page = await context.newPage();
            page.setDefaultTimeout(2500);
            const errors = [];
            page.on("pageerror", error => errors.push(error.message));
            await page.addInitScript(() => {
              window.replayPolicyViolations = [];
              document.addEventListener("securitypolicyviolation", event =>
                window.replayPolicyViolations.push(event.effectiveDirective));
            });
            await page.goto(boundary.url);
            const manualChecks = new Set();
            const observations = new Set();
            const focusPaint = item.protocol === "paired-v41" || twoBrowserProtocol;
            const defects = await assessBooking(page, viewport, repairRedundant ? bookingNotice : revisedBookingNotice, manualChecks, observations, {
              mixedLocale: true, routeFocus: true, targetedRepair: true, visualChecks: true,
              formDiagnostics: focusPaint || item.protocol === "paired-v40", focusPaint,
              allowDateFallback: replayDateFallback, routeDiagnostics, submitDiagnostics, focusDiagnostics,
            })
              .catch(error => [error.message.split("\n")[0]]);
            const policyViolations = await page.evaluate(() => [...new Set(window.replayPolicyViolations)]);
            results.push({ id: item.id, protocol: item.protocol, width: viewport.width, height: viewport.height,
              defects, manualChecks: [...manualChecks], errors, policyViolations,
              ...(replayDateFallback && { dateFallback: [...observations].map(entry => JSON.parse(entry))
                .filter(entry => entry.dateFallback).map(entry => entry.dateFallback) }),
            });
          } finally {
            await context.close();
          }
        }
      } finally {
        await new Promise(resolve => boundary.server.close(resolve));
      }
    }
    return { engine: engine.name(), version: browser.version(), dateInputType, results };
  } finally {
    await browser.close();
  }
}));

const failed = engines.flatMap(engine => engine.results).filter(result =>
  result.defects.length || result.errors.length || result.policyViolations.length);
await writeFile(reportPath, JSON.stringify({ ...(allowDateFallback && { allowDateFallback }), experiments,
  ...(repairRedundant && { repairs }),
  cases: cases.map(({ output, ...item }) => item), engines }, null, 2) + "\n");
console.log(JSON.stringify({ artifacts: cases.length, views: engines.flatMap(engine => engine.results).length, failed: failed.length }));
if (failed.length) process.exitCode = 1;
