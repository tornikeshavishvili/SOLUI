import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildFile } from "./build.js";
import { compile } from "./compiler.js";
import { SourceError } from "./language.js";
import { summarizeRuns } from "./metrics.js";
import { locate, replaceProperty } from "./repair.js";
import { serve, type ApiHandler } from "./serve.js";
import { parseScenarios, verify, type View } from "./verify.js";

async function main() {
  const [command, input, ...args] = process.argv.slice(2);
  const acceptsApi = command === "serve" || command === "verify";
  let api: ApiHandler | undefined;
  if (acceptsApi && args.at(-2) === "--api") {
    const { default: handler } = await import(pathToFileURL(resolve(args.at(-1)!)).href);
    if (typeof handler !== "function") throw new Error("The API module must export a default request handler");
    api = handler as ApiHandler;
    args.splice(-2);
  }
  const [output, ...flags] = args;
  if (command === "metrics" && input && !output) {
    console.log(JSON.stringify(summarizeRuns(JSON.parse(await readFile(input, "utf8"))), null, 2));
    return;
  }
  if (command === "serve" && input && flags.length === 0) {
    const port = Number(output ?? 4173);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid preview port");
    console.log((await serve(input, port, api)).url);
    return;
  }
  if (command === "inspect" && input && flags.length <= 1) {
    console.log(JSON.stringify(await verify(input, [{ width: 390, height: 844 }], [], { id: output, route: flags[0] }), null, 2));
    return;
  }
  if (command === "verify" && input && flags.length === 0) {
    const views: View[] = [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390, scheme: "dark" }];
    const scenarios = output ? parseScenarios(JSON.parse(await readFile(output, "utf8"))) : [];
    const report = await verify(input, views, scenarios, undefined, api);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.passed ? 0 : 1;
    return;
  }
  if (command === "source" && input && output && flags.length === 0) {
    const source = await readFile(input, "utf8");
    const entry = locate(compile(source).sourceMap, output);
    const { start, end } = entry.location;
    console.log(JSON.stringify({ id: output, kind: entry.kind, location: entry.location, source: source.slice(start, end) }));
    return;
  }
  if (command === "patch" && input && output && flags.length === 1) {
    const change = JSON.parse(await readFile(output, "utf8")) as Record<string, unknown> | null;
    if (!change || typeof change.id !== "string" || typeof change.property !== "string" ||
      !isScalar(change.expected) || !isScalar(change.value)) throw new Error("Patch must specify id, property, expected and value");
    const result = replaceProperty(await readFile(input, "utf8"), change.id, change.property, change.expected, change.value);
    await writeFile(flags[0]!, result.source, { flag: "wx" });
    console.log(JSON.stringify({ status: "patched", affected: result.affected }));
    return;
  }
  if (command !== "build" || !input || !output) {
    throw new Error([
      "Usage:",
      "  solui build <source.solui> <output-directory> [--css <trusted.css>] [--host <trusted.js>] [--assets <directory>]",
      "  solui serve <output-directory> [port] [--api <trusted.mjs>]",
      "  solui inspect <output-directory> [element-id] [page-id]",
      "  solui verify <output-directory> [scenarios.json] [--api <trusted.mjs>]",
      "  solui source <source.solui> <element-id>",
      "  solui patch <source.solui> <change.json> <new-source.solui>",
      "  solui metrics <runs.json>",
    ].join("\n"));
  }
  const options = new Map<string, string>();
  for (let index = 0; index < flags.length; index += 2) {
    const flag = flags[index]!;
    const file = flags[index + 1];
    if (!["--css", "--host", "--assets"].includes(flag) || !file || options.has(flag)) throw new Error("Invalid build option " + flag);
    options.set(flag, file);
  }
  console.log(JSON.stringify(await buildFile(input, output, {
    host: options.get("--host"), css: options.get("--css"), assets: options.get("--assets"),
  })));
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
}

main().catch((error: unknown) => {
  const diagnostic = error instanceof SourceError
    ? { error: error.message, location: error.location }
    : { error: error instanceof Error ? error.message : String(error) };
  console.error(JSON.stringify(diagnostic));
  process.exitCode = 1;
});
