import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { prepareBuild, publish, type BuildOptions } from "./build.js";
import { replaceDeclaration, replaceProperty } from "./repair.js";
import type { Scalar } from "./language.js";
import type { ApiHandler } from "./serve.js";
import { parseSuite, verify, type Preservation } from "./verify.js";
import { loadProject } from "./project.js";

type Change = { id: string; property: string; expected: Scalar | null; value: Scalar | null };
type DeclarationChange = { id: string; op: "declaration"; expected: string; value: string | null };

function scalar(value: unknown): value is Scalar | null {
  return value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
}

export function parseChange(json: unknown): Change {
  if (!json || typeof json !== "object") throw new Error("Expected a repair change");
  const change = json as Record<string, unknown>;
  if (typeof change.id !== "string" || typeof change.property !== "string" || !scalar(change.expected) || !scalar(change.value)) {
    throw new Error("Patch must specify id, property, expected and value");
  }
  return { id: change.id, property: change.property, expected: change.expected, value: change.value };
}

function parseGuardedChange(value: unknown): Change | DeclarationChange {
  if (value && typeof value === "object" && "op" in value && value.op === "declaration") {
    const change = value as Record<string, unknown>;
    if (typeof change.id !== "string" || typeof change.expected !== "string" ||
      (change.value !== null && typeof change.value !== "string")) {
      throw new Error("Declaration change must specify id, exact expected source, and replacement source or null");
    }
    return { id: change.id, op: "declaration", expected: change.expected, value: change.value };
  }
  return parseChange(value);
}

export function parseChanges(definition: unknown) {
  if (!definition || typeof definition !== "object") throw new Error("Expected a change set");
  const config = definition as Record<string, unknown>;
  if (!Array.isArray(config.changes) || !config.changes.length) throw new Error("Expected at least one change");
  return config.changes.map(parseGuardedChange);
}

function repairDefinition(definition: unknown) {
  const changes = parseChanges(definition);
  const { views, scenarios, exceptions } = parseSuite((definition as Record<string, unknown>).verify);
  if (!scenarios.length) throw new Error("At least one interaction scenario is required for guarded repair");
  const preservationChecks = scenarios.reduce((total, scenario) =>
    total + scenario.steps.filter(step => step.op === "preserve").length, 0) * views.length;
  return { changes, suite: { views, scenarios, exceptions }, preservationChecks };
}

function apply(source: string, change: Change | DeclarationChange) {
  return "op" in change ? replaceDeclaration(source, change.id, change.expected, change.value) :
    replaceProperty(source, change.id, change.property, change.expected, change.value);
}

export async function guardedRepair(input: string, output: string, definition: unknown, options: BuildOptions = {}, api?: ApiHandler) {
  const { changes, suite, preservationChecks } = repairDefinition(definition);
  const original = await readFile(input, "utf8");
  let source = original;
  const affected = new Set<string>();
  for (const change of changes) {
    const next = apply(source, change);
    source = next.source;
    for (const id of next.affected) affected.add(id);
  }
  const build = await prepareBuild(source, options);
  const preservation = preservationChecks
    ? await capturePreservation(await prepareBuild(original, options), suite, preservationChecks, api) : undefined;
  const report = await checkCandidate(build, suite, api, preservation);
  if (report.passed) await writeFile(output, source, { flag: "wx" });
  return { saved: report.passed, affected: [...affected], report };
}

export async function applyProjectChanges(input: string, original: Awaited<ReturnType<typeof loadProject>>,
  changes: ReturnType<typeof parseChanges>, options?: Parameters<typeof loadProject>[2]) {
  const sources = new Map([...original.documents].map(([file, document]) => [file, document.source]));
  const files = new Set<string>();
  const affected = new Set<string>();
  let project = original;
  for (const change of changes) {
    const next = apply(project.source, change);
    const origin = project.origin({ ...next.edit, line: 0, column: 0 });
    if (!origin) throw new Error("Edit spans multiple source documents");
    const old = project.documents.get(origin.file)!.source;
    sources.set(origin.file, old.slice(0, origin.location.start) + next.edit.text + old.slice(origin.location.end));
    files.add(origin.file);
    project = await loadProject(input, sources, options);
    if (project.documents.size !== original.documents.size || [...project.documents].some(([name, document]) =>
      original.documents.get(name)?.filename !== document.filename)) throw new Error("Project files changed since inspection");
    for (const id of next.affected) affected.add(id);
  }
  return { project, affected: [...affected], files: [...files] };
}

export async function guardedProjectRepair(input: string, output: string, definition: unknown, options: BuildOptions = {}, api?: ApiHandler) {
  const { changes, suite, preservationChecks } = repairDefinition(definition);
  const original = await loadProject(input);
  const { project, affected, files } = await applyProjectChanges(input, original, changes);
  const build = await prepareBuild(project.source, options, project.app);
  const preservation = preservationChecks
    ? await capturePreservation(await prepareBuild(original.source, options, original.app), suite, preservationChecks, api) : undefined;
  const report = await checkCandidate(build, suite, api, preservation);
  const directory = resolve(output);
  if (report.passed) {
    await mkdir(directory);
    const sources = new Map([...project.documents].map(([name, document]) => [name, document.source]));
    try {
      for (const [name, source] of sources) {
        const path = join(directory, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, source, { flag: "wx" });
      }
    } catch (error) {
      await removeWrittenFiles(directory, sources.keys());
      throw error;
    }
  }
  return { saved: report.passed, affected, files, report };
}

type PreparedBuild = Awaited<ReturnType<typeof prepareBuild>>;
type Suite = ReturnType<typeof parseSuite>;

async function capturePreservation(build: PreparedBuild, suite: Suite, checks: number, api?: ApiHandler): Promise<Preservation> {
  const readings: Preservation["readings"] = new Map();
  const baseline = await checkCandidate(build, suite, api, { mode: "capture", readings });
  if (readings.size !== checks) {
    const failure = baseline.results.flatMap(result => result.diagnostics).find(entry => entry.code === "scenario");
    throw new Error("Could not measure every preserved property on the original app" + (failure ? ". " + failure.message : "."));
  }
  return { mode: "compare", readings };
}

async function checkCandidate(build: PreparedBuild, suite: Suite, api?: ApiHandler, preservation?: Preservation) {
  const directory = await mkdtemp(join(tmpdir(), "solui-repair-"));
  try {
    await publish(directory, build);
    return await verify(directory, suite.views, suite.scenarios, undefined, api, suite.exceptions, preservation);
  } finally {
    await removeWrittenFiles(directory, build.files.keys());
  }
}

async function removeWrittenFiles(directory: string, files: Iterable<string>) {
  const directories = new Set<string>();
  for (const name of files) {
    const path = join(directory, name);
    await unlink(path).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    for (let parent = dirname(path); parent !== directory; parent = dirname(parent)) directories.add(parent);
  }
  for (const parent of [...directories].sort((a, b) => b.length - a.length)) {
    await rmdir(parent).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  await rmdir(directory);
}
