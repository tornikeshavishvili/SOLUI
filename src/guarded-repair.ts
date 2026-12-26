import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { prepareBuild, publish, type BuildOptions } from "./build.js";
import { replaceDeclaration, replaceProperty } from "./repair.js";
import type { Scalar } from "./language.js";
import type { ApiHandler } from "./serve.js";
import { parseSuite, verify } from "./verify.js";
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

function repairDefinition(definition: unknown) {
  if (!definition || typeof definition !== "object") throw new Error("Expected changes and a verification suite");
  const config = definition as Record<string, unknown>;
  if (!Array.isArray(config.changes) || !config.changes.length) throw new Error("Expected at least one change");
  const { views, scenarios, exceptions } = parseSuite(config.verify);
  if (!scenarios.length) throw new Error("At least one interaction scenario is required for guarded repair");
  return { changes: config.changes.map(parseGuardedChange), suite: { views, scenarios, exceptions } };
}

function apply(source: string, change: Change | DeclarationChange) {
  return "op" in change ? replaceDeclaration(source, change.id, change.expected, change.value) :
    replaceProperty(source, change.id, change.property, change.expected, change.value);
}

export async function guardedRepair(input: string, output: string, definition: unknown, options: BuildOptions = {}, api?: ApiHandler) {
  const { changes, suite } = repairDefinition(definition);
  let source = await readFile(input, "utf8");
  const affected = new Set<string>();
  for (const change of changes) {
    const next = apply(source, change);
    source = next.source;
    for (const id of next.affected) affected.add(id);
  }
  const build = await prepareBuild(source, options);
  const report = await checkCandidate(build, suite, api);
  if (report.passed) await writeFile(output, source, { flag: "wx" });
  return { saved: report.passed, affected: [...affected], report };
}

export async function guardedProjectRepair(input: string, output: string, definition: unknown, options: BuildOptions = {}, api?: ApiHandler) {
  const { changes, suite } = repairDefinition(definition);
  const rewritten = new Map<string, string>();
  const affected = new Set<string>();
  let project = await loadProject(input);
  for (const change of changes) {
    const next = apply(project.source, change);
    const origin = project.origin({ ...next.edit, line: 0, column: 0 });
    if (!origin) throw new Error("Edit spans multiple source documents");
    const old = project.documents.get(origin.file)!.source;
    rewritten.set(origin.file, old.slice(0, origin.location.start) + next.edit.text + old.slice(origin.location.end));
    project = await loadProject(input, rewritten);
    for (const id of next.affected) affected.add(id);
  }
  const build = await prepareBuild(project.source, options, project.app);
  const report = await checkCandidate(build, suite, api);
  const directory = resolve(output);
  if (report.passed) {
    await mkdir(directory);
    const files = new Map([...project.documents].map(([name, document]) => [name, document.source]));
    try {
      for (const [name, source] of files) {
        const path = join(directory, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, source, { flag: "wx" });
      }
    } catch (error) {
      await removeWrittenFiles(directory, files.keys());
      throw error;
    }
  }
  return { saved: report.passed, affected: [...affected], files: [...rewritten.keys()], report };
}

async function checkCandidate(build: Awaited<ReturnType<typeof prepareBuild>>, suite: ReturnType<typeof parseSuite>, api?: ApiHandler) {
  const directory = await mkdtemp(join(tmpdir(), "solui-repair-"));
  try {
    await publish(directory, build);
    return await verify(directory, suite.views, suite.scenarios, undefined, api, suite.exceptions);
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
