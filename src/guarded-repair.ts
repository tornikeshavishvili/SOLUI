import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { prepareBuild, publish, type BuildOptions } from "./build.js";
import { replaceProperty } from "./repair.js";
import type { Scalar } from "./language.js";
import type { ApiHandler } from "./serve.js";
import { parseSuite, verify } from "./verify.js";

type Change = { id: string; property: string; expected: Scalar | null; value: Scalar | null };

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

export async function guardedRepair(input: string, output: string, definition: unknown, options: BuildOptions = {}, api?: ApiHandler) {
  if (!definition || typeof definition !== "object") throw new Error("Expected changes and a verification suite");
  const config = definition as Record<string, unknown>;
  if (!Array.isArray(config.changes) || !config.changes.length) throw new Error("Expected at least one change");
  const { views, scenarios, exceptions } = parseSuite(config.verify);
  if (!scenarios.length) throw new Error("At least one interaction scenario is required for guarded repair");
  let source = await readFile(input, "utf8");
  const affected = new Set<string>();
  for (const change of config.changes.map(parseChange)) {
    const next = replaceProperty(source, change.id, change.property, change.expected, change.value);
    source = next.source;
    for (const id of next.affected) affected.add(id);
  }
  const build = await prepareBuild(source, options);
  const directory = await mkdtemp(join(tmpdir(), "solui-repair-"));
  try {
    await publish(directory, build);
    const report = await verify(directory, views, scenarios, undefined, api, exceptions);
    if (!report.passed) return { saved: false, affected: [...affected], report };
    await writeFile(output, source, { flag: "wx" });
    return { saved: true, affected: [...affected], report };
  } finally {
    const directories = new Set<string>();
    for (const name of build.files.keys()) {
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
}
