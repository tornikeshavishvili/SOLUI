#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildFile } from "./build.js";
import { readConfig, writeConfig } from "./config.js";
import { applyProjectChanges, guardedProjectRepair, guardedRepair, parseChange, parseChanges } from "./guarded-repair.js";
import { exportSite } from "./export.js";
import { languageGuide } from "./guide.js";
import { loadProject } from "./project.js";
import { compactSource, SourceError, type DiagnosticEdit } from "./language.js";
import { watchApp } from "./live.js";
import { initProject } from "./init.js";
import { importProject } from "./import.js";
import { compareImport } from "./import-compare.js";
import { loadRestProxy, proxyRoute } from "./proxy.js";
import { parseProxyConfig } from "./proxy-config.js";
import { compareRuns, summarizeRuns } from "./metrics.js";
import { startPreviewMetrics, trackVerification, watchMetrics } from "./live-metrics.js";
import { applyDiagnosticEdit, removeRedundantAssignment, replaceProperty, sourceEntry } from "./repair.js";
import { serve, type ApiHandler } from "./serve.js";
import { compareLayouts, formatLayoutRows, predictLayout, type SpatialOptions } from "./spatial.js";
import { defaultViews, parseScenarios, parseSuite, summarizeVerification, verify } from "./verify.js";

async function main() {
  const [command, input, ...args] = process.argv.slice(2);
  if (command === "init") {
    if (!input || input.startsWith("-") || args.length) throw new Error("Usage: solui init <new-directory>");
    console.log(JSON.stringify(await initProject(input), null, 2));
    return;
  }
  if (command === "import") {
    const [output, trust, ...extra] = args;
    if (!input || !output || trust !== undefined && trust !== "--trust-scripts" || extra.length) {
      throw new Error("Usage: solui import <local-document> <new-directory> [--trust-scripts]");
    }
    console.log(JSON.stringify(await importProject(input, output, { trustedScripts: trust === "--trust-scripts" }), null, 2));
    return;
  }
  if (command === "compare-import") {
    if (!input || args.length > 1) throw new Error("Usage: solui compare-import <project> [scenarios.toon]");
    const comparison = await compareImport(input, args[0]);
    console.log(JSON.stringify(comparison, null, 2));
    process.exitCode = comparison.passed ? 0 : 1;
    return;
  }
  if (command === "proxy") {
    const operation = args[0] && !args[0].startsWith("--") ? args.shift() : undefined;
    if (!input || args.length && (args.length !== 2 || args[0] !== "--proxy-fixtures")) {
      throw new Error("Usage: solui proxy <proxy.toon|proxy.json> [operation] [--proxy-fixtures <file>]");
    }
    await loadRestProxy(input, { fixturesFile: args[1] });
    const config = parseProxyConfig(await readConfig(input));
    if (operation && !Object.hasOwn(config.operations, operation)) throw new Error("Unknown proxy operation.");
    const operations = operation ? { [operation]: config.operations[operation] } : config.operations;
    console.log(JSON.stringify({ version: 1, routePrefix: proxyRoute, operations }, null, 2));
    return;
  }
  const acceptsApi = ["serve", "verify", "repair", "repair-project", "dev", "inspect"].includes(command ?? "");
  let api: ApiHandler | undefined;
  if (acceptsApi) api = await apiOptions(args);
  if (command === "verify" && input) {
    const suitePath = args[0]?.startsWith("--") ? undefined : args.shift();
    let reportPath: string | undefined;
    let summary = false;
    let track = false;
    for (let index = 0; index < args.length; index++) {
      const option = args[index];
      if (option === "--summary" && !summary) summary = true;
      else if (option === "--track" && !track) track = true;
      else if (option === "--report" && !reportPath && args[index + 1]) reportPath = args[++index];
      else throw new Error("Invalid verification option " + option);
    }
    const finish = await trackVerification().catch(error => {
      if (track) throw error;
      return undefined;
    });
    const publish = async (passed: boolean, details?: { views: number; manual: number }) => {
      await finish?.(passed, details).catch(error => {
        if (track) throw error;
      });
    };
    const report = await (async () => {
      const { views, scenarios, exceptions } = parseSuite(suitePath ? await readConfig(suitePath) : []);
      return verify(input, views, scenarios, undefined, api, exceptions);
    })().catch(async error => {
      await publish(false);
      throw error;
    });
    const details = summary || finish ? summarizeVerification(report) : undefined;
    if (finish && details) await publish(report.passed, { views: details.views.length, manual: details.accessibilityReview.length });
    if (reportPath) await writeConfig(reportPath, report);
    console.log(summary ? JSON.stringify(details) : JSON.stringify(report, null, 2));
    process.exitCode = report.passed ? 0 : 1;
    return;
  }
  const [output, ...flags] = args;
  if (command === "config") {
    if (!input || !output || flags.length ||
      ![input, output].every(path => [".toon", ".json"].includes(extname(path).toLowerCase()))) {
      throw new Error("Usage: solui config <input.toon|input.json> <output.toon|output.json>");
    }
    await writeConfig(output, await readConfig(input));
    return;
  }
  if (command === "compact" && input && output && !flags.length) {
    await writeFile(output, compactSource(await readFile(input, "utf8")), { flag: "wx" });
    return;
  }
  if (command === "fix-syntax" && input && output && !flags.length) {
    const fix = removeRedundantAssignment(await readFile(input, "utf8"));
    if (!fix) throw new Error("No redundant assignment found");
    await writeFile(output, fix.source, { flag: "wx" });
    console.log(JSON.stringify({ removed: fix.removed.location }));
    return;
  }
  if (command === "apply-diagnostic" && input && output && flags.length === 1) {
    const { edit, choice } = await readConfig(output) as { edit: DiagnosticEdit; choice: string };
    const fixed = applyDiagnosticEdit(await readFile(input, "utf8"), edit, choice);
    await writeFile(flags[0]!, fixed.source, { flag: "wx" });
    console.log(JSON.stringify({ status: "patched", location: fixed.location }));
    return;
  }
  if (command === "plan" && input) {
    const optionsFile = args[0]?.startsWith("--") ? undefined : args.shift();
    const options = optionsFile ? await readSpatialOptions(optionsFile) : {};
    const rows = args[0] === "--rows" && args.length === 1;
    const comparison = new Map<string, string>();
    for (let index = 0; !rows && index < args.length; index += 2) {
      const flag = args[index]!;
      const path = args[index + 1];
      if (!["--against", "--changes", "--after"].includes(flag) || !path || comparison.has(flag)) {
        throw new Error("Expected --rows, --against <candidate.solui>, --changes <changes.json> or --after <options.json>");
      }
      comparison.set(flag, path);
    }
    const candidateFile = comparison.get("--against");
    const changeFile = comparison.get("--changes");
    if (candidateFile && changeFile) throw new Error("Choose --against or --changes");
    const compileOptions = { spatial: true };
    const project = await loadProject(input, undefined, compileOptions);
    const before = predictLayout(project.app, options);
    if (comparison.size) {
      const afterFile = comparison.get("--after");
      const edits = changeFile ? await applyProjectChanges(input, project,
        parseChanges(await readConfig(changeFile)), compileOptions) : undefined;
      const candidate = candidateFile ? await loadProject(candidateFile, undefined, compileOptions) : edits?.project ?? project;
      const after = predictLayout(candidate.app, afterFile ? { ...options, ...await readSpatialOptions(afterFile) } : options, options.id);
      console.log(JSON.stringify({ authority: before.authority, page: before.page, schema: before.schema.slice(1),
        findingSchema: before.findingSchema, relationSchema: before.relationSchema, origin: before.origin,
        ...(edits && { editedFiles: edits.files }), unverified: before.unverified, comparison: compareLayouts(before, after) }));
    } else if (rows) {
      console.log(formatLayoutRows(before));
    } else {
      console.log(JSON.stringify(before));
    }
    return;
  }
  if (command === "guide" && !output) {
    console.log(JSON.stringify(await languageGuide(input), null, 2));
    return;
  }
  if (command === "metrics" && input === "--watch") {
    await watchMetrics(args);
    return;
  }
  if (command === "metrics" && input && (!output || output === "--paired" && flags.length <= 1)) {
    const runs = await readConfig(input);
    console.log(JSON.stringify(output === "--paired" ? compareRuns(runs, flags[0]) : summarizeRuns(runs), null, 2));
    return;
  }
  if (command === "export" && input && output && (!flags.length || flags.length === 2 && flags[0] === "--proof")) {
    const proof = flags[1] ? await readConfig(flags[1]) : undefined;
    console.log(JSON.stringify(await exportSite(input, output, proof)));
    return;
  }
  if (command === "serve" && input && flags.length === 0) {
    const port = Number(output ?? 4173);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid preview port");
    console.log((await serve(input, port, api)).url);
    return;
  }
  if (command === "inspect" && input) {
    const id = output && !output.startsWith("--") ? args.shift() : undefined;
    const route = args[0] && !args[0].startsWith("--") ? args.shift() : undefined;
    const options = new Map<string, string>();
    for (let index = 0; index < args.length; index += 2) {
      const flag = args[index]!;
      if (flag === "--aria" && !options.has(flag)) {
        options.set(flag, "true");
        index--;
        continue;
      }
      const value = args[index + 1];
      if (!["--offset", "--limit", "--after"].includes(flag) || !value || options.has(flag)) throw new Error("Invalid inspection option " + flag);
      options.set(flag, value);
    }
    const after = options.get("--after");
    const scenario = after ? parseScenarios(await readConfig(after))[0] : undefined;
    if (after && !scenario) throw new Error("Expected an inspection scenario");
    const limit = options.get("--limit");
    console.log(JSON.stringify(await verify(input, [defaultViews[0]!], [], {
      id, route, offset: Number(options.get("--offset") ?? 0), limit: limit === undefined ? undefined : Number(limit),
      scenario, accessibility: options.has("--aria"),
    }, api), null, 2));
    return;
  }
  if (command === "source" && input && output && flags.length === 0) {
    const project = await loadProject(input);
    const entry = project.materialize(sourceEntry(project.source, output, project.map));
    const { start, end } = entry.location;
    const source = project.documents.get(entry.file ?? project.entry)!.source;
    console.log(JSON.stringify({ id: output, kind: entry.kind, file: entry.file, location: entry.location, source: source.slice(start, end) }));
    return;
  }
  if (command === "patch" && input && output && flags.length === 1) {
    const change = parseChange(await readConfig(output));
    const result = replaceProperty(await readFile(input, "utf8"), change.id, change.property, change.expected, change.value);
    await writeFile(flags[0]!, result.source, { flag: "wx" });
    console.log(JSON.stringify({ status: "patched", affected: result.affected }));
    return;
  }
  if ((command === "repair" || command === "repair-project") && input && output && flags.length >= 1) {
    const [target, ...options] = flags;
    const repair = command === "repair-project" ? guardedProjectRepair : guardedRepair;
    const repaired = await repair(input, target!, await readConfig(output), buildOptions(options), api);
    console.log(JSON.stringify(repaired, null, 2));
    process.exitCode = repaired.saved ? 0 : 1;
    return;
  }
  if (command === "dev" && input && output) {
    const hasPort = flags[0] && !flags[0].startsWith("--");
    const port = Number(hasPort ? flags.shift() : 4173);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid preview port");
    const preview = await watchApp(input, output, port, buildOptions(flags), api);
    console.log(preview.url);
    preview.server.once("close", startPreviewMetrics(process.cwd()));
    return;
  }
  if (command !== "build" || !input || !output) {
    throw new Error([
      "Usage:",
      "  solui init <new-directory>",
      "  solui import <local-document> <new-directory> [--trust-scripts]",
      "  solui compare-import <project> [scenarios.toon]",
      "  solui config <input.toon|input.json> <output.toon|output.json>",
      "  solui proxy <proxy.toon|proxy.json> [operation] [--proxy-fixtures <file>]",
      "  solui build <source.solui> <output-directory> [--css <trusted.css>] [--host <trusted.js>] [--assets <directory>]",
      "  solui serve <output-directory> [port] [--api <trusted.mjs>]",
      "  solui dev <source.solui> <output-directory> [port] [build options] [--api <trusted.mjs>]",
      "  solui inspect <output-directory> [element-id] [page-id] [--offset n] [--limit n] [--after scenarios.json] [--aria]",
      "  solui plan <source.solui> [options.json] [--rows | [--against <candidate.solui> | --changes <changes.json>] [--after <options.json>]]",
      "  solui verify <output-directory> [scenarios.json] [--summary] [--report report.json] [--track] [--api <trusted.mjs>]",
      "  solui source <source.solui> <element-id>",
      "  solui compact <source.solui> <new-source.solui>",
      "  solui fix-syntax <source.solui> <new-source.solui>",
      "  solui apply-diagnostic <source.solui> <choice.json> <new-source.solui>",
      "  solui patch <source.solui> <change.json> <new-source.solui>",
      "  solui repair <source.solui> <repair.json> <new-source.solui> [build options] [--api <trusted.mjs>]",
      "  solui repair-project <entry.solui> <repair.json> <new-source-directory> [build options] [--api <trusted.mjs>]",
      "  solui metrics <runs.json> [--paired [candidate-stack]]",
      "  solui metrics --watch [--provider codex|claude] [--session <id-or-session.jsonl>] [--benchmark <runs.json>] [--once]",
      "  solui export <build-directory> <new-public-directory> [--proof report.json]",
      "  solui guide [topic]",
      "Structured input files accept JSON or TOON according to the extension.",
      "Server commands also accept --proxy <file> [--proxy-env <.env>] [--proxy-fixtures <file>].",
    ].join("\n"));
  }
  console.log(JSON.stringify(await buildFile(input, output, buildOptions(flags))));
}

async function apiOptions(args: string[]): Promise<ApiHandler | undefined> {
  const options = new Map<string, string>();
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]!;
    if (!["--api", "--proxy", "--proxy-env", "--proxy-fixtures"].includes(flag)) continue;
    const path = args[index + 1];
    if (!path || path.startsWith("--") || options.has(flag)) throw new Error("Invalid server option " + flag);
    options.set(flag, path);
    args.splice(index--, 2);
  }
  const proxyPath = options.get("--proxy");
  if (!proxyPath && (options.has("--proxy-env") || options.has("--proxy-fixtures"))) {
    throw new Error("Proxy environment and fixtures options require --proxy.");
  }
  const apiPath = options.get("--api");
  let api: ApiHandler | undefined;
  if (apiPath) {
    const { default: handler } = await import(pathToFileURL(resolve(apiPath)).href);
    if (typeof handler !== "function") throw new Error("The API module must export a default request handler");
    api = handler as ApiHandler;
  }
  if (!proxyPath) return api;
  const proxy = await loadRestProxy(proxyPath, { envFile: options.get("--proxy-env"), fixturesFile: options.get("--proxy-fixtures") });
  return (req, res) => req.url?.startsWith(proxyRoute) ? proxy(req, res) : api?.(req, res);
}

async function readSpatialOptions(path: string): Promise<SpatialOptions> {
  const options = await readConfig(path);
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Expected a spatial options object");
  return options;
}

function buildOptions(flags: string[]) {
  const options = new Map<string, string>();
  for (let index = 0; index < flags.length; index += 2) {
    const flag = flags[index]!;
    const file = flags[index + 1];
    if (!["--css", "--host", "--assets"].includes(flag) || !file || options.has(flag)) throw new Error("Invalid build option " + flag);
    options.set(flag, file);
  }
  return {
    host: options.get("--host"), css: options.get("--css"), assets: options.get("--assets"),
  };
}

main().catch((error: unknown) => {
  const diagnostic = error instanceof SourceError
    ? { error: error.message, location: error.location, file: error.file, ...error.detail }
    : { error: error instanceof Error ? error.message : String(error) };
  console.error(JSON.stringify(diagnostic));
  process.exitCode = 1;
});
